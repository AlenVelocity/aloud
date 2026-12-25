// Reads Apple Music on Windows through the same system interface the volume flyout uses
// (GlobalSystemMediaTransportControlsSessionManager). Speaks the lines described in ../../README.md.
//
//   player-windows.exe          talks to Aloud
//   player-windows.exe --raw    prints everything Windows says about every player, once a second, to check it by eye
//
// The first version was written on a Mac and has never met a real Apple Music. WINDOWS.md says what to look at first.
mod hand;
use hand::{base64, is_apple, part, Hand, EPOCH, SECOND};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use windows::core::{Result, HSTRING};
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

const APP: &str = "shell:AppsFolder\\AppleInc.AppleMusicWin_nzyj5cx40ttqa!App";

enum Woke { Changed, Line(String), Over }

fn now() -> f64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() }
fn say(v: Value) {
    let mut o = std::io::stdout().lock();
    if writeln!(o, "{v}").and_then(|_| o.flush()).is_err() { std::process::exit(0) }
}

fn apple(m: &Manager) -> Option<Session> {
    let all: Vec<Session> = m.GetSessions().ok()?.into_iter().filter(|s| s.SourceAppUserModelId().is_ok_and(|i| is_apple(&i.to_string()))).collect();
    all.iter().find(|s| status(s) == Some(Status::Playing)).or(all.first()).cloned()
}
fn status(s: &Session) -> Option<Status> { s.GetPlaybackInfo().ok()?.PlaybackStatus().ok() }

fn is_open() -> bool {
    unsafe {
        let Ok(h) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return false };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let (mut more, mut found) = (Process32FirstW(h, &mut e).is_ok(), false);
        while more && !found {
            let end = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
            let n = String::from_utf16_lossy(&e.szExeFile[..end]).to_lowercase();
            found = n == "applemusic.exe" || n == "itunes.exe";
            more = Process32NextW(h, &mut e).is_ok();
        }
        let _ = CloseHandle(h);
        found
    }
}

fn cover(s: &Session) -> Result<Vec<u8>> {
    let stream = s.TryGetMediaPropertiesAsync()?.join()?.Thumbnail()?.OpenReadAsync()?.join()?;
    let size = stream.Size()? as u32;
    let r = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    r.LoadAsync(size)?.join()?;
    let mut b = vec![0u8; r.UnconsumedBufferLength()? as usize];
    r.ReadBytes(&mut b)?;
    Ok(b)
}

struct Player { hand: Hand, heard: Option<Session>, line: String, told: f64, art_for: String, art_last: Vec<u8>, art_since: f64, last: String }

impl Player {
    fn read(&mut self, s: &Session) -> Result<Value> {
        let (m, i, t) = (s.TryGetMediaPropertiesAsync()?.join()?, s.GetPlaybackInfo()?, s.GetTimelineProperties()?);
        let state = match i.PlaybackStatus()? { Status::Playing => "playing", Status::Paused => "paused", Status::Changing | Status::Opened if !self.last.is_empty() => &self.last, Status::Opened => "paused", _ => "stopped" }.to_string();
        let name = m.Title()?.to_string();
        if state == "stopped" || name.is_empty() { return Ok(json!({"type": "state", "state": "stopped"})) }
        self.last = state.clone();
        let given = m.Artist()?.to_string();
        let (artist, album) = part(if given.is_empty() { m.AlbumArtist()?.to_string() } else { given }.as_str(), &m.AlbumTitle()?.to_string());
        let rate = i.PlaybackRate().and_then(|r| r.Value()).ok().filter(|r| *r > 0.0).unwrap_or(1.0);
        let (from, to) = (t.StartTime()?.Duration, t.EndTime()?.Duration);
        let n = now();
        let pos = self.hand.at(&format!("{name}|{artist}"), t.Position()?.Duration - from, t.LastUpdatedTime()?.UniversalTime, state == "playing", rate, n);
        let dur = (to - from) as f64 / SECOND;
        Ok(json!({"type": "state", "state": state, "name": name, "artist": artist, "album": album, "dur": dur, "pos": pos.clamp(0.0, if dur > 0.0 { dur } else { 1e9 }), "at": n * 1000.0}))
    }

    /// Looks once and says what it found. Gives back how long to wait before looking again.
    fn look(&mut self, m: &Manager, tx: &Sender<Woke>) -> Duration {
        let s = apple(m);
        if s != self.heard { if let Some(s) = &s { listen(s, tx) } self.heard = s.clone(); }
        let v = match &s { Some(s) => match self.read(s) { Ok(v) => v, Err(_) => return Duration::from_millis(200) }, None => json!({"type": "state", "state": if is_open() { "stopped" } else { "closed" }}) };
        let state = v["state"].as_str().unwrap_or("").to_string();
        let song = format!("{}|{}", v["name"].as_str().unwrap_or(""), v["artist"].as_str().unwrap_or(""));
        let line = format!("{state}{song}{}", if state == "playing" { String::new() } else { v["pos"].to_string() });
        if state == "playing" || line != self.line || now() - self.told > 5.0 { say(v.clone()); self.line = line; self.told = now(); }
        if let (Some(s), true) = (&s, song != "|") { self.art(s, &v, song) }
        Duration::from_millis(match state.as_str() { "playing" => 250, "paused" => 500, _ => 1000 })
    }

    /// The cover often arrives after the name, and for a moment it is still the last song's.
    fn art(&mut self, s: &Session, v: &Value, song: String) {
        if self.art_for == song { return }
        if self.art_since == 0.0 { self.art_since = now() }
        let waited = now() - self.art_since;
        let Ok(b) = cover(s) else { if waited > 6.0 { self.art_for = song; self.art_since = 0.0 } return };
        if b.is_empty() || (b == self.art_last && waited < 2.5) { return }
        say(json!({"type": "art", "name": v["name"], "artist": v["artist"], "data": base64(&b)}));
        self.art_for = song; self.art_last = b; self.art_since = 0.0;
    }

    fn obey(&self, m: &Manager, line: &str) -> Result<()> {
        let v: Value = serde_json::from_str(line).unwrap_or(Value::Null);
        let cmd = v["cmd"].as_str().unwrap_or("");
        if cmd == "open" { let _ = std::process::Command::new("explorer.exe").arg(APP).spawn(); return Ok(()) }
        let Some(s) = apple(m) else { return Ok(()) };
        match cmd {
            "toggle" => { s.TryTogglePlayPauseAsync()?.join()?; }
            "next" => { s.TrySkipNextAsync()?.join()?; }
            "back" => { s.TrySkipPreviousAsync()?.join()?; }
            "seek" => { s.TryChangePlaybackPositionAsync((v["at"].as_f64().unwrap_or(0.0).max(0.0) * SECOND) as i64)?.join()?; }
            _ => {}
        }
        Ok(())
    }
}

fn listen(s: &Session, tx: &Sender<Woke>) {
    let (a, b, c) = (tx.clone(), tx.clone(), tx.clone());
    let _ = s.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| { let _ = a.send(Woke::Changed); Ok(()) }));
    let _ = s.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| { let _ = b.send(Woke::Changed); Ok(()) }));
    let _ = s.TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| { let _ = c.send(Woke::Changed); Ok(()) }));
}

fn raw(m: &Manager) -> Result<()> {
    loop {
        println!("---- {:.3}  Apple Music running: {}", now(), is_open());
        for s in m.GetSessions()? {
            let id: HSTRING = s.SourceAppUserModelId()?;
            println!("{} {id}", if is_apple(&id.to_string()) { "USED   " } else { "ignored" });
            if let Ok(p) = s.TryGetMediaPropertiesAsync().and_then(|p| p.join()) { println!("    title {:?}\n    artist {:?}\n    album {:?}\n    album artist {:?}\n    cover {}", p.Title()?.to_string(), p.Artist()?.to_string(), p.AlbumTitle()?.to_string(), p.AlbumArtist()?.to_string(), cover(&s).map(|b| format!("{} bytes", b.len())).unwrap_or("none".into())) }
            if let Ok(t) = s.GetTimelineProperties() { println!("    position {:.3}  written {:.3} s ago  start {:.3}  end {:.3}  status {:?}", t.Position()?.Duration as f64 / SECOND, now() - (t.LastUpdatedTime()?.UniversalTime - EPOCH) as f64 / SECOND, t.StartTime()?.Duration as f64 / SECOND, t.EndTime()?.Duration as f64 / SECOND, status(&s)) }
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

fn main() -> Result<()> {
    unsafe { RoInitialize(RO_INIT_MULTITHREADED)? };
    let m = Manager::RequestAsync()?.join()?;
    if std::env::args().any(|a| a == "--raw") { return raw(&m) }
    let (tx, rx) = channel();
    let (keys, list) = (tx.clone(), tx.clone());
    // when Aloud goes away this closes, and so does the player
    std::thread::spawn(move || { for l in std::io::stdin().lock().lines().map_while(|l| l.ok()) { let _ = keys.send(Woke::Line(l)); } let _ = keys.send(Woke::Over); });
    let _ = m.SessionsChanged(&TypedEventHandler::new(move |_, _| { let _ = list.send(Woke::Changed); Ok(()) }));
    let mut p = Player { hand: Hand::default(), heard: None, line: String::new(), told: 0.0, art_for: String::new(), art_last: vec![], art_since: 0.0, last: String::new() };
    loop {
        let wait = p.look(&m, &tx);
        match rx.recv_timeout(wait) {
            Ok(Woke::Over) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
            Ok(Woke::Line(l)) => { if let Err(e) = p.obey(&m, &l) { eprintln!("{l}: {e}") } }
            Ok(Woke::Changed) => { std::thread::sleep(Duration::from_millis(15)); }
            Err(RecvTimeoutError::Timeout) => {}
        }
        // several changes come at once. one look is enough for all of them
        while let Ok(w) = rx.try_recv() { match w { Woke::Over => return Ok(()), Woke::Line(l) => { let _ = p.obey(&m, &l); } Woke::Changed => {} } }
    }
}
