// Everything on this PC that has something to play, for the list in Aloud. It has a thread of its own, so a slow answer about one app
// never holds up the song from another. What it finds only goes to Aloud's own window. Nothing is looked up with it.
use crate::apps::{music, MUSIC};
use crate::hand::{base64, is_apple, part};
use crate::programs::{file, pids};
use crate::{say, shell, sources, Manager, Status};
use serde_json::json;
use std::collections::HashSet;
use std::time::Duration;
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

pub fn work(m: Manager) {
    unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
    let (mut told, mut drawn) = (None, HashSet::new());
    loop {
        let mut list = vec![];
        for s in sources(&m) {
            let (known, songs) = (music(&s.id), shell::for_music(&s.id));
            let (mut name, mut artist) = (String::new(), String::new());
            if let Ok(p) = s.session.TryGetMediaPropertiesAsync().and_then(|p| p.join()) {
                name = p.Title().unwrap_or_default().to_string();
                artist = p.Artist().unwrap_or_default().to_string();
                if is_apple(&s.id) { artist = part(&artist, "").0 }
            }
            // some apps leave an empty entry behind
            if name.is_empty() && !songs { continue }
            if drawn.insert(s.id.clone()) {
                let exe = known.map(|i| MUSIC[i].exe.to_string()).or_else(|| s.id.rsplit('\\').next().map(str::to_lowercase).filter(|f| f.ends_with(".exe")));
                let at = exe.and_then(|e| pids(|n| n == e).first().copied()).and_then(file);
                if let Some(b) = shell::icon(&s.id, at) { say(json!({"type": "icon", "id": s.id, "size": shell::ICON, "data": base64(&b)})) }
            }
            let app = shell::name(&s.id);
            list.push((!songs, app.to_lowercase(), json!({"id": s.id, "app": app, "music": songs, "playing": s.status == Some(Status::Playing), "name": name, "artist": artist})));
        }
        // always in the same order, so nothing moves away from under the pointer
        list.sort_by(|a, b| (a.0, &a.1).cmp(&(b.0, &b.1)));
        let list: Vec<_> = list.into_iter().map(|l| l.2).collect();
        if told.as_ref() != Some(&list) { say(json!({"type": "players", "list": list})); told = Some(list) }
        std::thread::sleep(Duration::from_secs(1));
    }
}
