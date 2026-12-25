// The thinking that needs no Windows, so it can be tested anywhere: rustc --test src/hand.rs -o /tmp/hand && /tmp/hand

pub const SECOND: f64 = 1e7; // Windows counts time in tenths of a microsecond
pub const EPOCH: i64 = 116_444_736_000_000_000; // and from the year 1601

/// Apple Music, and nothing else: a browser playing a video has a session of its own in the same list.
pub fn is_apple(id: &str) -> bool { let i = id.to_lowercase(); i.contains("applemusic") || i.contains("itunes") }

/// Apple Music writes "artist — album" into the artist field and leaves the album empty.
pub fn part(artist: &str, album: &str) -> (String, String) {
    if !album.is_empty() {
        return (artist.strip_suffix(album).and_then(|a| a.strip_suffix(" — ")).unwrap_or(artist).to_string(), album.to_string());
    }
    match artist.split_once(" — ") { Some((a, b)) => (a.trim().into(), b.trim().into()), None => (artist.into(), String::new()) }
}

pub fn base64(b: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    b.chunks(3).flat_map(|c| {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        (0..4).map(move |i| if i > c.len() { '=' } else { A[(n >> (18 - 6 * i) & 63) as usize] as char })
    }).collect()
}

/// Where the song is. Windows gives a position and the moment it was written down, so the time since then is added.
#[derive(Default)]
pub struct Hand {
    song: String,
    since: Option<f64>,       // when this song took over from another one. None for the first song seen
    wrote: (i64, i64),        // the last (position, moment) Windows gave
    seen: f64,                // when that pair first turned up here
    start: Option<f64>,       // the moment at which this song would have been at zero
    whole: bool,              // positions have only ever come in whole seconds
}
impl Hand {
    pub fn at(&mut self, song: &str, pos: i64, written: i64, playing: bool, rate: f64, n: f64) -> f64 {
        if song != self.song {
            *self = Hand { song: song.into(), since: (!self.song.is_empty()).then_some(n), wrote: self.wrote, seen: self.seen, whole: true, start: None };
        }
        if (pos, written) != self.wrote { self.wrote = (pos, written); self.seen = n; self.whole &= pos % 10_000_000 == 0; }
        let mut when = (written - EPOCH) as f64 / SECOND;
        // a missing or impossible moment: use when it was first seen
        if when < n - 86_400.0 || when > n + 1.0 { when = self.seen }
        // the name can change before the position does. until it has, count from the change
        if let Some(t) = self.since { if when < t - 1.5 { return if playing { n - t } else { 0.0 } } }
        let p = pos as f64 / SECOND;
        if !playing { self.start = None; return p }
        if !self.whole { return p + (n - when) * rate }
        // whole seconds are rounded down, so the earliest start seen is the closest to the truth
        let start = when - p / rate;
        self.start = Some(match self.start { Some(s) if (start - s).abs() < 1.2 => s.min(start), _ => start });
        (n - self.start.unwrap()) * rate
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const T: f64 = 1_766_650_000.0;
    fn w(t: f64) -> i64 { (t * SECOND) as i64 + EPOCH }
    fn p(s: f64) -> i64 { (s * SECOND) as i64 }
    #[test] fn counts_on_from_the_moment_written() { let mut h = Hand::default(); assert!((h.at("a", p(10.5), w(T), true, 1.0, T + 2.0) - 12.5).abs() < 0.001) }
    #[test] fn whole_seconds_settle_on_the_truth() { let mut h = Hand::default(); let mut got = 0.0; for i in 0..20 { let t = T + i as f64 * 0.93; got = h.at("a", p((20.37 + i as f64 * 0.93).floor()), w(t), true, 1.0, t) - (20.37 + i as f64 * 0.93) } assert!(got.abs() < 0.08, "{got}") }
    #[test] fn a_seek_is_followed() { let mut h = Hand::default(); h.at("a", p(20.0), w(T), true, 1.0, T); assert!((h.at("a", p(90.0), w(T + 1.0), true, 1.0, T + 1.0) - 90.0).abs() < 0.001) }
    #[test] fn a_new_name_with_the_old_position_starts_at_zero() { let mut h = Hand::default(); h.at("a", p(200.5), w(T), true, 1.0, T); let g = h.at("b", p(200.5), w(T), true, 1.0, T + 30.0); assert!(g.abs() < 0.001); let g = h.at("b", p(0.2), w(T + 30.3), true, 1.0, T + 31.0); assert!((g - 0.9).abs() < 0.001) }
    #[test] fn no_moment_given() { let mut h = Hand::default(); h.at("a", p(5.5), 0, true, 1.0, T); assert!((h.at("a", p(5.5), 0, true, 1.0, T + 1.0) - 6.5).abs() < 0.001) }
    #[test] fn paused_stays() { let mut h = Hand::default(); assert_eq!(h.at("a", p(7.0), w(T), false, 1.0, T + 9.0), 7.0) }
    #[test] fn names() { assert_eq!(part("Lyn — Persona 5", ""), ("Lyn".into(), "Persona 5".into())); assert_eq!(part("Lyn — Persona 5", "Persona 5").0, "Lyn"); assert_eq!(part("Lyn", "").0, "Lyn"); assert!(is_apple("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App") && !is_apple("Chrome")) }
    #[test] fn b64() { assert_eq!(base64(b"hello"), "aGVsbG8="); assert_eq!(base64(b"hey"), "aGV5"); assert_eq!(base64(b"heyo"), "aGV5bw==") }
}
