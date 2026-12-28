// Reads the music app that is playing on Windows through the same system interface the volume flyout uses
// (GlobalSystemMediaTransportControlsSessionManager). Speaks the lines described in ../../README.md.
//
//   player-windows.exe          talks to Aloud
//   player-windows.exe --raw    prints everything Windows says about every player, once a second, to check it by eye
//
// apps.rs says which app is followed. Apple Music's times need a lot of care, in hand.rs. All others are read by plain.rs.
// WINDOWS.md has what a real Apple Music says, and what to look at first.
mod apps;
mod bands;
mod hand;
mod meter;
mod plain;
mod programs;
mod roster;
mod seek;
mod shell;
use apps::{music, Follow, Open, MUSIC};
use hand::{base64, is_apple, part, Hand, EPOCH, SECOND};
use plain::Plain;
use programs::{pids, which};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::core::Result;
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Media::MediaPlaybackType;
use windows::Storage::Streams::DataReader;
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

/// Aloud says which player to stay with as soon as this has started. It is only waited for this long.
const HELLO: Duration = Duration::from_millis(400);

enum Woke { Changed, Line(String), Sought { turn: u64, at: f64, when: Option<f64> }, Over }

fn now() -> f64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() }
fn say(v: Value) {
    let mut o = std::io::stdout().lock();
    if writeln!(o, "{v}").and_then(|_| o.flush()).is_err() { std::process::exit(0) }
}

/// A program that has something to play.
struct Source { id: String, session: Session, status: Option<Status>, video: bool }
/// One for each program. If it has several, the one that plays.
fn sources(m: &Manager) -> Vec<Source> {
    let mut all: Vec<Source> = vec![];
    for session in m.GetSessions().into_iter().flatten() {
        let Ok(id) = session.SourceAppUserModelId() else { continue };
        let (id, status) = (id.to_string(), status(&session));
        let video = session.GetPlaybackInfo().and_then(|i| i.PlaybackType()).and_then(|t| t.Value()) == Ok(MediaPlaybackType::Video);
        let s = Source { id, session, status, video };
        match all.iter_mut().find(|a| a.id == s.id) {
            Some(a) => if a.status != Some(Status::Playing) && status == Some(Status::Playing) { *a = s },
            None => all.push(s),
        }
    }
    all
}
fn followed(f: &mut Follow, all: &[Source]) -> Option<usize> {
    let open: Vec<Open> = all.iter().map(|s| Open { id: &s.id, playing: s.status == Some(Status::Playing), video: s.video, music: shell::for_music(&s.id) }).collect();
    f.pick(&open, now())
}
fn status(s: &Session) -> Option<Status> { s.GetPlaybackInfo().ok()?.PlaybackStatus().ok() }

fn session_song(s: &Session) -> Result<(String, f64)> {
    let t = s.GetTimelineProperties()?;
    Ok((s.TryGetMediaPropertiesAsync()?.join()?.Title()?.to_string(), (t.EndTime()?.Duration - t.StartTime()?.Duration) as f64 / SECOND))
}

fn is_apple_exe(n: &str) -> bool { n == "applemusic.exe" || n == "itunes.exe" }

fn cover(s: &Session) -> Result<Vec<u8>> {
    let stream = s.TryGetMediaPropertiesAsync()?.join()?.Thumbnail()?.OpenReadAsync()?.join()?;
    let size = stream.Size()? as u32;
    let r = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    r.LoadAsync(size)?.join()?;
    let mut b = vec![0u8; r.UnconsumedBufferLength()? as usize];
    r.ReadBytes(&mut b)?;
    Ok(b)
}

struct Player { follow: Follow, on: String, app: String, idle: Option<Value>,
    hand: Hand, plain: Plain, ear: meter::Ear, named: (String, f64, i64), length: i64, heard: Option<Session>, line: String, told: f64, art_for: String, art_last: Vec<u8>, art_since: f64, last: String,
    turn: u64, asked: Option<(Option<i64>, f64)>, seeker: Sender<seek::Job>, meter: Sender<bool>, playing: Arc<AtomicBool>, loud: Arc<AtomicUsize> }

impl Player {
    fn apple(&self) -> bool { is_apple(&self.on) }

    /// Another app from here on. Nothing that was known about the one before is true for it.
    fn turn_to(&mut self, id: &str) {
        self.answer(false);
        self.on = id.into(); self.app = shell::name(id); self.idle = None;
        self.hand = Hand::default(); self.plain = Plain::default(); self.ear.listen(false);
        self.named = Default::default(); self.length = 0; self.last.clear(); self.line.clear();
        self.art_for.clear(); self.art_last.clear(); self.art_since = 0.0;
        self.loud.store(music(id).unwrap_or(usize::MAX), Relaxed);
    }

    /// Nothing has anything to play. Says whether a music app is open, or else which one to open.
    fn rest(&mut self) -> Value {
        // A browser is mostly open, with nothing in it to play. One that isn't stayed with has no say here.
        if let Some(id) = self.follow.stay.as_ref().filter(|id| !shell::for_music(id) && shell::knows(id)) {
            return json!({"type": "state", "state": "stopped", "from": id, "app": shell::name(id)})
        }
        if let Some((id, name)) = self.follow.idle(&which(&MUSIC.iter().map(|a| a.exe).collect::<Vec<_>>())) {
            self.idle = None;
            return json!({"type": "state", "state": "stopped", "from": id, "app": name})
        }
        // looking them up takes a while, and nothing changes meanwhile
        let f = &self.follow;
        self.idle.get_or_insert_with(|| {
            let mut ids = f.stay.iter().chain(&f.last).map(String::as_str).filter(|id| shell::for_music(id)).chain(MUSIC.iter().map(|a| a.home));
            match ids.find(|id| shell::knows(id)) {
                Some(id) => json!({"type": "state", "state": "closed", "from": id, "app": shell::name(id)}),
                None => json!({"type": "state", "state": "closed"}),
            }
        }).clone()
    }

    fn read(&mut self, s: &Session) -> Result<Value> {
        let (m, i, t) = (s.TryGetMediaPropertiesAsync()?.join()?, s.GetPlaybackInfo()?, s.GetTimelineProperties()?);
        let state = match i.PlaybackStatus()? { Status::Playing => "playing", Status::Paused => "paused", Status::Changing | Status::Opened if !self.last.is_empty() => &self.last, Status::Opened => "paused", _ => "stopped" }.to_string();
        let name = m.Title()?.to_string();
        if state == "stopped" || name.is_empty() { return Ok(json!({"type": "state", "state": "stopped", "from": self.on, "app": self.app})) }
        self.last = state.clone();
        let given = m.Artist()?.to_string();
        let (artist, album) = (if given.is_empty() { m.AlbumArtist()?.to_string() } else { given }, m.AlbumTitle()?.to_string());
        let (artist, album) = if self.apple() { part(&artist, &album) } else { (artist, album) };
        let rate = i.PlaybackRate().and_then(|r| r.Value()).ok().filter(|r| *r > 0.0).unwrap_or(1.0);
        let (from, to) = (t.StartTime()?.Duration, t.EndTime()?.Duration);
        let n = now();
        let song = format!("{name}|{artist}");
        if song != self.named.0 { self.named = (song.clone(), n, self.length) }
        self.length = to - from;
        // for a moment a new song can still have the length of the one before, and its words would be looked for with that
        let dur = if self.length == self.named.2 && n - self.named.1 < 1.0 { 0.0 } else { self.length as f64 / SECOND };
        let (playing, wrote) = (state == "playing", (t.Position()?.Duration - from, t.LastUpdatedTime()?.UniversalTime));
        let (pos, can);
        if self.apple() {
            let ear = &self.ear;
            pos = self.hand.at(&song, wrote, playing, rate, dur, n, || ear.hears());
            // a seek while it is paused is only listened for when it plays again
            ear.listen(playing && self.hand.listening());
            // it says it can't be moved, but there is a way. see seek.rs
            can = json!({"seek": true, "whole": true, "next": true, "back": true});
        } else {
            pos = self.plain.at(&song, wrote, playing, rate, n);
            let c = i.Controls()?;
            can = json!({"seek": c.IsPlaybackPositionEnabled()? && self.length > 0, "whole": false, "next": c.IsNextEnabled()?, "back": c.IsPreviousEnabled()?});
        }
        Ok(json!({"type": "state", "state": state, "from": self.on, "app": self.app, "web": music(&self.on).is_none(), "can": can, "name": name, "artist": artist, "album": album, "dur": dur, "pos": pos.clamp(0.0, if dur > 0.0 { dur } else { 1e9 }), "at": n * 1000.0, "waiting": playing && self.apple() && self.hand.waiting()}))
    }

    /// Looks once and says what it found. Gives back how long to wait before looking again.
    fn look(&mut self, m: &Manager, tx: &Sender<Woke>) -> Duration {
        // until it is known where a seek ended, what Windows says is about the old place
        if let Some((_, t)) = self.asked { if now() - t < 6.0 { return Duration::from_millis(200) } self.answer(false) }
        let mut all = sources(m);
        let s = followed(&mut self.follow, &all).map(|i| all.swap_remove(i));
        if self.follow.away { return Duration::from_millis(200) }
        let id = s.as_ref().map_or("", |s| &s.id);
        if id != self.on { self.turn_to(id) }
        let s = s.map(|s| s.session);
        if s != self.heard { if let Some(s) = &s { listen(s, tx) } self.heard = s.clone(); }
        let v = match &s { Some(s) => match self.read(s) { Ok(v) => v, Err(_) => return Duration::from_millis(200) }, None => self.rest() };
        let state = v["state"].as_str().unwrap_or("").to_string();
        let song = format!("{}|{}", v["name"].as_str().unwrap_or(""), v["artist"].as_str().unwrap_or(""));
        let still = v["waiting"] == true;
        let line = format!("{state}{song}{}{}{}{still}", v["from"], v["can"], if state == "playing" { v["dur"].to_string() } else { v["pos"].to_string() });
        self.playing.store(state == "playing", Relaxed);
        // while it listens it looks very often, and nothing changes
        let listening = state == "playing" && self.apple() && self.hand.listening();
        let often = if listening { 0.2 } else if state == "playing" { 0.0 } else { 5.0 };
        if line != self.line || now() - self.told > often { say(v.clone()); self.line = line; self.told = now(); }
        if let (Some(s), true) = (&s, song != "|") { self.art(s, &v, song) }
        Duration::from_millis(match state.as_str() { "playing" if listening => 15, "playing" => 250, "paused" => 500, _ => 1000 })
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

    /// Every seek that came with a number gets one answer.
    fn answer(&mut self, ok: bool) {
        if let Some((Some(id), _)) = self.asked.take() { say(json!({"type": "seek", "id": id, "ok": ok})) }
    }
    fn sought(&mut self, turn: u64, at: f64, when: Option<f64>) {
        if turn != self.turn || self.asked.is_none() { return }
        if let Some(t) = when { if self.apple() { self.hand.sought(at, t) } else { self.plain.sought(at, t) } self.line.clear() }
        self.answer(when.is_some());
    }
    fn seek(&mut self, v: &Value) {
        self.answer(false); // a newer one takes over
        self.turn += 1;
        self.asked = Some((v["id"].as_i64(), now()));
        let apple = self.apple();
        if apple { self.ear.listen(true) }
        let job = v["at"].as_f64().filter(|a| a.is_finite()).zip(self.heard.clone()).map(|(at, session)| seek::Job { turn: self.turn, apple, at: at.max(0.0), name: v["name"].as_str().map(String::from), dur: v["dur"].as_f64(), session });
        if !job.is_some_and(|j| self.seeker.send(j).is_ok()) { self.answer(false) }
    }

    /// Somebody chose this one. If music is playing it goes along: this one goes on with what it has, and the one before stops.
    fn turn(&mut self, m: &Manager, id: &str) -> Result<()> {
        let all = sources(m);
        let Some(to) = all.iter().find(|s| s.id == id) else { return Ok(()) };
        self.follow.turn(id, now());
        let Some(before) = self.heard.clone().filter(|s| id != self.on && status(s) == Some(Status::Playing)) else { return Ok(()) };
        // if it can't start, silence is not what anybody asked for
        if to.status == Some(Status::Playing) || press(&to.session, true)? { press(&before, false)?; }
        Ok(())
    }

    fn obey(&mut self, m: &Manager, line: &str) -> Result<()> {
        let v: Value = serde_json::from_str(line).unwrap_or(Value::Null);
        let cmd = v["cmd"].as_str().unwrap_or("");
        if cmd == "follow" {
            let id = |k: &str| v[k].as_str().filter(|i| !i.is_empty()).map(String::from);
            self.follow.stay = id("stay");
            if self.follow.last.is_none() { self.follow.last = id("last") }
            self.idle = None;
            return Ok(())
        }
        if cmd == "turn" { return v["to"].as_str().map_or(Ok(()), |id| self.turn(m, id)) }
        if cmd == "open" { self.open(false); return Ok(()) }
        if cmd == "meter" { let _ = self.meter.send(v["on"].as_bool().unwrap_or(false)); return Ok(()) }
        if cmd == "seek" { self.seek(&v); return Ok(()) }
        let Some(s) = self.heard.clone() else {
            // It is open with nothing chosen, so there is nothing to play yet. Show it.
            if cmd == "toggle" { self.open(true) }
            return Ok(())
        };
        match cmd {
            "toggle" => {
                let c = s.GetPlaybackInfo()?.Controls()?;
                if self.apple() || c.IsPlayPauseToggleEnabled()? { s.TryTogglePlayPauseAsync()?.join()?; }
                else if status(&s) == Some(Status::Playing) { s.TryPauseAsync()?.join()?; }
                else { s.TryPlayAsync()?.join()?; }
            }
            "next" => { s.TrySkipNextAsync()?.join()?; }
            "back" => { s.TrySkipPreviousAsync()?.join()?; }
            _ => {}
        }
        Ok(())
    }

    /// Brings up the music app that is there, or, unless it has to be `running` already, opens one.
    fn open(&mut self, running: bool) {
        let v = self.rest();
        if running && v["state"] != "stopped" { return }
        if let Some(id) = v["from"].as_str().filter(|id| shell::knows(id)) { shell::open(id) }
    }
}

/// Play, or stop. Says whether it could be done.
fn press(s: &Session, play: bool) -> Result<bool> {
    let c = s.GetPlaybackInfo()?.Controls()?;
    if play && c.IsPlayEnabled()? { return s.TryPlayAsync()?.join() }
    if !play && c.IsPauseEnabled()? { return s.TryPauseAsync()?.join() }
    if c.IsPlayPauseToggleEnabled()? { return s.TryTogglePlayPauseAsync()?.join() }
    Ok(false)
}

fn listen(s: &Session, tx: &Sender<Woke>) {
    let (a, b, c) = (tx.clone(), tx.clone(), tx.clone());
    let _ = s.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| { let _ = a.send(Woke::Changed); Ok(()) }));
    let _ = s.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| { let _ = b.send(Woke::Changed); Ok(()) }));
    let _ = s.TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| { let _ = c.send(Woke::Changed); Ok(()) }));
}

fn raw(m: &Manager) -> Result<()> {
    let mut follow = Follow::default();
    loop {
        println!("---- {:.3}", now());
        let all = sources(m);
        let used = followed(&mut follow, &all);
        for (i, Source { id, session: s, status, video }) in all.iter().enumerate() {
            println!("{} {id}  {}", if used == Some(i) { "USED " } else if shell::for_music(id) { "music" } else { "other" }, shell::name(id));
            if let Ok(p) = s.TryGetMediaPropertiesAsync().and_then(|p| p.join()) { println!("    title {:?}\n    artist {:?}\n    album {:?}\n    album artist {:?}\n    cover {}", p.Title()?.to_string(), p.Artist()?.to_string(), p.AlbumTitle()?.to_string(), p.AlbumArtist()?.to_string(), cover(s).map(|b| format!("{} bytes", b.len())).unwrap_or("none".into())) }
            if let Ok(t) = s.GetTimelineProperties() { println!("    position {:.3}  written {:.3} s ago  start {:.3}  end {:.3}  status {:?}  video {video}", t.Position()?.Duration as f64 / SECOND, now() - (t.LastUpdatedTime()?.UniversalTime - EPOCH) as f64 / SECOND, t.StartTime()?.Duration as f64 / SECOND, t.EndTime()?.Duration as f64 / SECOND, status) }
            if let Ok(c) = s.GetPlaybackInfo().and_then(|i| i.Controls()) { println!("    seek {}  next {}  back {}  toggle {}  play {}  pause {}", c.IsPlaybackPositionEnabled()?, c.IsNextEnabled()?, c.IsPreviousEnabled()?, c.IsPlayPauseToggleEnabled()?, c.IsPlayEnabled()?, c.IsPauseEnabled()?) }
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
    let (seeker, jobs) = channel();
    let (meter, switch) = channel();
    let (back, playing, loud) = (tx.clone(), Arc::new(AtomicBool::new(false)), Arc::new(AtomicUsize::new(usize::MAX)));
    let (same, who, every) = (playing.clone(), loud.clone(), m.clone());
    std::thread::spawn(move || seek::work(jobs, back));
    std::thread::spawn(move || meter::work(switch, same, who));
    std::thread::spawn(move || roster::work(every));
    let mut p = Player { follow: Follow::default(), on: String::new(), app: String::new(), idle: None,
        hand: Hand::default(), plain: Plain::default(), ear: meter::Ear::open(), named: Default::default(), length: 0, heard: None, line: String::new(), told: 0.0, art_for: String::new(), art_last: vec![], art_since: 0.0, last: String::new(), turn: 0, asked: None, seeker, meter, playing, loud };
    // the app to stay with has to be known first, or a song from another one would show for a moment
    let end = Instant::now() + HELLO;
    while let Ok(w) = rx.recv_timeout(end.saturating_duration_since(Instant::now())) {
        match w { Woke::Over => return Ok(()), Woke::Line(l) => { let _ = p.obey(&m, &l); if l.contains("\"follow\"") { break } } _ => {} }
    }
    loop {
        let wait = p.look(&m, &tx);
        match rx.recv_timeout(wait) {
            Ok(Woke::Over) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
            Ok(Woke::Line(l)) => { if let Err(e) = p.obey(&m, &l) { eprintln!("{l}: {e}") } }
            Ok(Woke::Sought { turn, at, when }) => p.sought(turn, at, when),
            Ok(Woke::Changed) => { std::thread::sleep(Duration::from_millis(15)); }
            Err(RecvTimeoutError::Timeout) => {}
        }
        // several changes come at once. one look is enough for all of them
        while let Ok(w) = rx.try_recv() { match w { Woke::Over => return Ok(()), Woke::Line(l) => { let _ = p.obey(&m, &l); } Woke::Sought { turn, at, when } => p.sought(turn, at, when), Woke::Changed => {} } }
    }
}
