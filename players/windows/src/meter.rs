// How loud the music app is that Aloud follows, for drawing, and only while a visual is on screen. bands.rs gives its low, mid and
// high about 45 times a second. Where that does not work, this reads the one level Windows keeps for it, about 30 times a second.
// Ear reads that level too, for the moment a song in Apple Music starts or comes back after a seek.
// No sound is recorded and no other program is looked at. A browser is never listened to: that would be every page at once.
use crate::apps::{Music, MUSIC};
use crate::bands::BandCapture;
use crate::programs::{pids, roots};
use crate::{now, say};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::{Relaxed, SeqCst}};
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
/// Less than this is no sound at all. While a song loads it is 0, or 0.0000001, and some songs open very quietly.
const SILENCE: f32 = 0.000001;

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

/// `who` is the place in MUSIC of the app that is followed, or past its end for any other.
pub fn work(switch: Receiver<bool>, playing: Arc<AtomicBool>, who: Arc<AtomicUsize>) {
    unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
    let (mut on, mut told, mut bands, mut peak, mut next) = (false, None::<Level>, Bands::default(), Peak::default(), Instant::now());
    let mut on_whom = usize::MAX;
    loop {
        if on { match switch.try_recv() { Ok(v) => on = v, Err(TryRecvError::Disconnected) => return, _ => {} } }
        else { match switch.recv() { Ok(v) => { on = v; next = Instant::now() } Err(_) => return } }
        let i = who.load(Relaxed);
        if i != on_whom { on_whom = i; bands = Bands::default(); peak = Peak::default() }
        let Some(app) = MUSIC.get(i).filter(|_| on && playing.load(Relaxed)) else {
            bands.rest();
            peak = Peak::default();
            if let Some(l) = told.take() { say(l.nothing().line().0) }
            if on { std::thread::sleep(Duration::from_millis(100)); next = Instant::now() }
            continue
        };
        let level = bands.read(&mut peak, app).map(Level::Bands).unwrap_or_else(|| Level::Peak(peak.read(app)));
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
    fn read(&mut self, peak: &mut Peak, app: &Music) -> Option<[f32; 3]> {
        let t = Instant::now();
        if self.looked.is_none_or(|l| t - l >= LOOK) {
            self.looked = Some(t);
            let all = roots(app.sound);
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
        if peak.read(app) > 0.0 { if t - *self.deaf.get_or_insert(t) >= DEAF { self.give_up(pid, t + AGAIN) } } else { self.deaf = None }
        // on another try, the peak meter goes on until something is heard
        if self.bad.is_some() { None } else { Some(levels) }
    }
}

/// Everything that can make the sound of Apple Music.
const APPLE: [&str; 3] = ["applemusic.exe", "itunes.exe", "amplibraryagent.exe"];

/// The level Windows keeps for every program that plays something, read for the ones with these names alone.
#[derive(Default)]
struct Peak { meters: Vec<IAudioMeterInformation>, looked: Option<Instant> }
impl Peak {
    fn read(&mut self, app: &Music) -> f32 { self.read_for(LOOK, &[app.exe, app.sound]) }
    /// Finding the meters takes up to 0.2 s, so they are kept for a while.
    fn read_for(&mut self, keep: Duration, names: &[&str]) -> f32 {
        // it can move to other speakers, or start playing after this did
        let wait = if self.meters.is_empty() { Duration::from_millis(500) } else { keep };
        if self.looked.is_none_or(|l| l.elapsed() > wait) { self.meters = find(names).unwrap_or_default(); self.looked = Some(Instant::now()) }
        let mut level = 0.0f32;
        for m in &self.meters { match unsafe { m.GetPeakValue() } { Ok(v) => level = level.max(v), Err(_) => self.looked = None } }
        level
    }
}

/// Tells whether Apple Music can be heard right now. It has a thread of its own, because finding the meters is slow,
/// and it only reads them while somebody wants to know.
pub struct Ear { on: Arc<AtomicBool>, since: Arc<AtomicU64>, last: Arc<AtomicU64>, thread: std::thread::Thread }
impl Ear {
    pub fn open() -> Self {
        let (on, since, last) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicU64::new(0)), Arc::new(AtomicU64::new(0)));
        let (wanted, began, loud) = (on.clone(), since.clone(), last.clone());
        let thread = std::thread::spawn(move || {
            unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
            let mut peak = Peak::default();
            loop {
                // found while nobody listens, so they are there the moment somebody does
                if !wanted.load(Relaxed) { peak.read_for(AGAIN, &APPLE); if !wanted.load(Relaxed) { std::thread::park() } }
                // sound that is there from the first look on may be older than that, and counts from 0
                let (mut quiet, mut before) = (Instant::now(), f64::INFINITY);
                while wanted.load(Relaxed) {
                    // the sound may have moved to other speakers. but not in the first second, when it is about to start
                    let keep = if quiet.elapsed() < Duration::from_millis(1200) { Duration::MAX } else { LOOK };
                    let sound = peak.read_for(keep, &APPLE) > SILENCE;
                    let n = now();
                    if sound {
                        if before.is_infinite() { began.store(0, SeqCst) } else if n - before > 0.02 { began.store(n.to_bits(), SeqCst) }
                        before = n; quiet = Instant::now(); loud.store(n.to_bits(), SeqCst);
                    } else if before.is_infinite() { before = 0.0 }
                    std::thread::sleep(Duration::from_millis(6));
                }
            }
        }).thread().clone();
        Ear { on, since, last, thread }
    }
    pub fn listen(&self, on: bool) { if self.on.swap(on, Relaxed) != on && on { self.thread.unpark() } }
    /// Since when, or nothing if it is silent.
    pub fn hears(&self) -> Option<f64> { (now() - f64::from_bits(self.last.load(SeqCst)) < 0.03).then(|| f64::from_bits(self.since.load(SeqCst))) }
}

fn find(names: &[&str]) -> Result<Vec<IAudioMeterInformation>> {
    let ours = pids(|n| names.contains(&n));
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
