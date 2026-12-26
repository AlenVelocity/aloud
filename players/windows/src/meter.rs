// How loud Apple Music is, for drawing, and only while a visual is on screen. bands.rs gives its low, mid and high about 45 times
// a second. Where that does not work, this reads the one level Windows keeps for Apple Music, about 30 times a second.
// No sound is recorded and no other program is looked at.
use crate::bands::BandCapture;
use crate::{is_apple_exe, pids, say};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, TryRecvError};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows::core::{Interface, Result};
use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

const LOOK: Duration = Duration::from_secs(3);
const DEAF: Duration = Duration::from_secs(2);
const AGAIN: Duration = Duration::from_secs(30);

#[derive(Clone, Copy)]
enum Level { Bands([f32; 3]), Peak(f32) }
impl Level {
    fn step(self) -> Duration { Duration::from_millis(match self { Level::Bands(_) => 22, Level::Peak(_) => 33 }) }
    fn nothing(self) -> Self { match self { Level::Bands(_) => Level::Bands([0.0; 3]), Level::Peak(_) => Level::Peak(0.0) } }
    /// What to say, and whether there is any sound in it.
    fn line(self) -> (Value, bool) {
        let round = |v: f32, by: f64| (v.clamp(0.0, 1.0) as f64 * by).round() / by;
        match self {
            Level::Bands(b) => {
                let [low, mid, high] = b.map(|v| round(v, 10_000.0));
                let most = low.max(mid).max(high);
                (json!({"type": "level", "value": most, "low": low, "mid": mid, "high": high}), most > 0.0)
            }
            Level::Peak(v) => { let v = round(v, 1000.0); (json!({"type": "level", "value": v}), v > 0.0) }
        }
    }
}

pub fn work(switch: Receiver<bool>, playing: Arc<AtomicBool>) {
    unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
    let (mut on, mut told, mut bands, mut peak, mut next) = (false, None::<Level>, Bands::default(), Peak::default(), Instant::now());
    loop {
        if on { match switch.try_recv() { Ok(v) => on = v, Err(TryRecvError::Disconnected) => return, _ => {} } }
        else { match switch.recv() { Ok(v) => { on = v; next = Instant::now() } Err(_) => return } }
        if !on || !playing.load(Relaxed) {
            bands.rest();
            peak = Peak::default();
            if let Some(l) = told.take() { say(l.nothing().line().0) }
            if on { std::thread::sleep(Duration::from_millis(100)); next = Instant::now() }
            continue
        }
        let level = bands.read(&mut peak).map(Level::Bands).unwrap_or_else(|| Level::Peak(peak.read()));
        let (line, sound) = level.line();
        if sound || told.is_some() { say(line) }
        told = sound.then_some(level);
        next += level.step();
        let t = Instant::now();
        if next > t { std::thread::sleep(next - t) } else { next = t }
    }
}

/// Keeps bands.rs on the program that makes the sound, and knows when not to believe it.
#[derive(Default)]
struct Bands { ear: Option<BandCapture>, pid: Option<u32>, looked: Option<Instant>, deaf: Option<Instant>, bad: Option<(u32, Instant)> }
impl Bands {
    fn rest(&mut self) { self.ear = None; self.looked = None; self.deaf = None }
    fn give_up(&mut self, pid: u32, until: Instant) { self.ear = None; self.deaf = None; self.bad = Some((pid, until)) }

    /// None means the peak meter has to do for now.
    fn read(&mut self, peak: &mut Peak) -> Option<[f32; 3]> {
        let t = Instant::now();
        if self.looked.is_none_or(|l| t - l >= LOOK) {
            self.looked = Some(t);
            let all = pids(|n| n == "amplibraryagent.exe");
            if !self.pid.is_some_and(|p| all.contains(&p)) { self.pid = all.first().copied(); self.deaf = None }
        }
        if self.ear.as_ref().map(|e| e.pid) != self.pid { self.ear = None }
        let pid = self.pid?;
        if self.ear.is_none() {
            if self.bad.is_some_and(|(p, until)| p == pid && t < until) { return None }
            match BandCapture::start(pid) { Ok(e) => self.ear = Some(e), Err(_) => { self.give_up(pid, t + AGAIN); return None } }
        }
        let Some(levels) = self.ear.as_ref()?.levels() else { self.looked = None; self.give_up(pid, t + LOOK); return None };
        if levels.iter().any(|l| *l > 0.0) { self.deaf = None; self.bad = None; return Some(levels) }
        // a quiet moment is fine. hearing nothing while Windows says there is sound is not
        if peak.read() > 0.0 { if t - *self.deaf.get_or_insert(t) >= DEAF { self.give_up(pid, t + AGAIN) } } else { self.deaf = None }
        // on another try, the peak meter goes on until something is heard
        if self.bad.is_some() { None } else { Some(levels) }
    }
}

/// The level Windows keeps for every program that plays something, read for Apple Music alone.
#[derive(Default)]
struct Peak { meters: Vec<IAudioMeterInformation>, looked: Option<Instant> }
impl Peak {
    fn read(&mut self) -> f32 {
        // it can move to other speakers, or start playing after this did
        let wait = if self.meters.is_empty() { Duration::from_millis(500) } else { LOOK };
        if self.looked.is_none_or(|l| l.elapsed() > wait) { self.meters = find().unwrap_or_default(); self.looked = Some(Instant::now()) }
        let mut level = 0.0f32;
        for m in &self.meters { match unsafe { m.GetPeakValue() } { Ok(v) => level = level.max(v), Err(_) => self.looked = None } }
        level
    }
}

fn find() -> Result<Vec<IAudioMeterInformation>> {
    let ours = pids(|n| is_apple_exe(n) || n == "amplibraryagent.exe");
    let mut out = vec![];
    if ours.is_empty() { return Ok(out) }
    unsafe {
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let speakers = all.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for i in 0..speakers.GetCount()? {
            let Ok(list) = speakers.Item(i).and_then(|d| d.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)).and_then(|m| m.GetSessionEnumerator()) else { continue };
            for j in 0..list.GetCount().unwrap_or(0) {
                let Ok(s) = list.GetSession(j).and_then(|s| s.cast::<IAudioSessionControl2>()) else { continue };
                if s.GetProcessId().is_ok_and(|p| ours.contains(&p)) && s.GetState() != Ok(AudioSessionStateExpired) { if let Ok(m) = s.cast() { out.push(m) } }
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn lines() {
        let (v, sound) = Level::Bands([0.12346, 0.2, 0.00001]).line();
        assert_eq!((v, sound), (json!({"type": "level", "value": 0.2, "low": 0.1235, "mid": 0.2, "high": 0.0}), true));
        assert_eq!(Level::Peak(0.5).line(), (json!({"type": "level", "value": 0.5}), true));
        assert!(!Level::Bands([0.2; 3]).nothing().line().1);
    }
}
