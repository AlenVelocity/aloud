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

/// After a seek the sound is at the new place about this much later. Its loudness dips there, and not again after.
const REST: f64 = 0.15;

/// How far Apple Music's regular reports run behind the sound. After a seek the loudness changes 0.15 s later, but the
/// reports say 1.18 s. At a change of song the first 0 comes 1.0 s before the start the later reports agree on, and
/// single reports are up to 0.8 s ahead of the others: those are the ones that are on time.
/// The position given here is NOT corrected for this. It keeps to the time of the regular reports, from the first moment
/// of a song and right after a seek too, so whoever draws can add one fixed amount.
const BEHIND: f64 = 1.0;

/// Where the song is. Windows gives a position and the moment it was written down, so the time since then is added.
///
/// Apple Music gives whole seconds, rounded down, about every 1.026 s. So one report only says that the song began
/// somewhere within a second. Each report moves the guess no further than it must to agree, and whenever Apple Music
/// skips a second (every 40 s or so) the guess is right to a few hundredths.
///
/// Early in a song it also sends single reports that are up to 0.8 s ahead. So the song is only moved forward
/// when a second report, about a second later, says so too. Reports that are behind have always been right.
#[derive(Default)]
pub struct Hand {
    song: String,
    since: Option<f64>,       // when this song took over from another one. None for the first song seen
    old: Option<(i64, i64)>,  // what Windows last said about the song before
    wrote: (i64, i64),        // the last (position, moment) Windows gave
    seen: f64,                // when that pair first turned up here
    start: Option<f64>,       // the moment at which this song would have been at zero
    early: Option<(f64, f64)>, // a report that was ahead of the guess: its moment, and the start it gives
    whole: bool,              // positions have only ever come in whole seconds
    held: Option<f64>,        // where it was paused
    still: (i64, i64),        // what Windows said while it was paused
    again: f64,               // when it went on
    moved: Option<(f64, f64)>, // a seek that worked: the place, and the moment it was set
}
impl Hand {
    /// Apple Music was moved to `at`, at the moment `when`.
    pub fn sought(&mut self, at: f64, when: f64) {
        self.moved = Some((at, when)); self.start = Some(when + REST - at + BEHIND); self.early = None; self.held = None; self.since = None;
    }
    /// Where the song is, by the regular reports.
    pub fn at(&mut self, song: &str, pos: i64, written: i64, playing: bool, rate: f64, n: f64) -> f64 {
        if song != self.song {
            let after = !self.song.is_empty();
            *self = Hand { song: song.into(), since: after.then_some(n), old: after.then_some(self.wrote), wrote: self.wrote, seen: self.seen, whole: true, ..Default::default() };
        }
        if (pos, written) != self.wrote { self.wrote = (pos, written); self.seen = n; self.whole &= pos % 10_000_000 == 0; }
        let mut when = (written - EPOCH) as f64 / SECOND;
        // a missing or impossible moment: use when it was first seen
        if when < n - 86_400.0 || when > n + 1.0 { when = self.seen }
        // the name can change before the position does. until it has, count from the change
        if let Some(t) = self.since { if when < t - 1.5 || self.old == Some(self.wrote) { return if playing { (n - t - BEHIND).max(0.0) } else { 0.0 } } }
        let p = pos as f64 / SECOND;
        if let Some((place, t)) = self.moved {
            // the slider shows the new place, then the old one, then the new one again, all in a tenth of a second
            let settling = when < t + 0.25 && n < t + 4.0;
            if !playing { if settling || (p - place).abs() < 1.1 { self.still = self.wrote; self.held = Some(place); return place } self.start = None }
            else if settling { return ((n - self.start.unwrap_or(t - place)) * rate).max(place - BEHIND) }
            self.moved = None;
        }
        if !playing {
            self.still = self.wrote;
            let mut at = p;
            if self.whole {
                // it stops between two seconds. keep the part Windows leaves out
                if let Some(h) = self.held.filter(|h| *h >= p && *h < p + 1.0) { at = h }
                if let Some(g) = self.start.map(|s| (when - s) * rate).filter(|g| *g > p - 0.2 && *g < p + 1.2) { at = g.clamp(p, p + 0.999) }
            }
            self.held = Some(at);
            return at
        }
        if let Some(h) = self.held.take() { self.again = n; self.start = Some(n - h / rate) }
        // it plays again, but the last report is still the one from the pause
        if self.wrote == self.still { when = self.again }
        if !self.whole { return p + (n - when) * rate }
        let (late, second) = (when - p / rate, 1.0 / rate);
        let start = match self.start {
            Some(s) if s > late - second - 1.0 && s < late + 1.0 => {
                if late >= s { self.early = None; s.max(late - second) }
                else {
                    match self.early { Some((t, l)) if when - t > 0.8 => s.min(l.max(late)), Some(_) => s, None => { self.early = Some((when, late)); s } }
                }
            }
            _ if p < 1.0 => late + BEHIND, // the first 0 is one that is on time
            _ => late - second / 2.0, // the first report, or a jump: the middle is never more than half a second off
        };
        self.start = Some(start);
        (n - start) * rate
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
    #[test] fn a_seek_is_followed() { let mut h = Hand::default(); h.at("a", p(20.0), w(T), true, 1.0, T); assert!((h.at("a", p(90.0), w(T + 1.0), true, 1.0, T + 1.0) - 90.5).abs() < 0.001) }
    #[test] fn a_new_name_with_the_old_position_starts_at_zero() { let mut h = Hand::default(); h.at("a", p(200.5), w(T), true, 1.0, T); let g = h.at("b", p(200.5), w(T), true, 1.0, T + 30.0); assert!(g.abs() < 0.001); let g = h.at("b", p(0.2), w(T + 30.3), true, 1.0, T + 31.0); assert!((g - 0.9).abs() < 0.001) }
    #[test] fn no_moment_given() { let mut h = Hand::default(); h.at("a", p(5.5), 0, true, 1.0, T); assert!((h.at("a", p(5.5), 0, true, 1.0, T + 1.0) - 6.5).abs() < 0.001) }
    #[test] fn paused_stays() { let mut h = Hand::default(); assert_eq!(h.at("a", p(7.0), w(T), false, 1.0, T + 9.0), 7.0) }
    // reports from a real Apple Music at a change of song. it was really at zero at 16.28
    #[test] fn a_real_change_of_song() {
        let mut h = Hand::default(); h.at("a", p(201.0), w(T + 13.985), true, 1.0, T + 14.0);
        let mut last = 0.0;
        for (t, s) in [(15.32, 0), (16.048, 0), (16.55, 1), (18.037, 2), (19.072, 2), (20.095, 3), (21.121, 4), (22.148, 5), (23.174, 6), (24.205, 7), (25.268, 8), (26.291, 10), (27.318, 11), (28.34, 12), (29.378, 13)] {
            let g = t - h.at("b", p(s as f64), w(T + t), true, 1.0, T + t);
            if t > 19.0 { assert!((g - 16.28).abs() < 0.22, "{t} {g}") }
            if t > 19.1 { assert!((g - last).abs() < 0.12, "jumped at {t}") }
            if t > 25.0 { assert!((g - 16.28).abs() < 0.03, "{t} {g}") }
            last = g;
        }
    }
    // two more, with the reports that run ahead. really at zero at 25.54 and 49.54
    #[test] fn reports_that_run_ahead() {
        let one = [(24.527, 0), (25.468, 0), (26.427, 0), (27.492, 2), (28.457, 2), (29.482, 3), (30.501, 4), (31.537, 6), (32.555, 7), (33.754, 9), (34.877, 9), (35.368, 10), (36.397, 10), (37.425, 11), (38.451, 12), (39.474, 13), (40.505, 14), (41.529, 15), (42.55, 17), (43.698, 18), (44.594, 19)];
        let two = [(46.628, 0), (47.871, 0), (48.978, 0), (50.085, 1), (51.111, 1), (51.556, 2), (52.587, 3), (53.6, 4), (54.642, 5), (55.679, 6), (57.41, 8), (58.42, 9), (59.405, 10), (60.438, 10), (61.455, 11), (62.487, 12), (63.512, 13), (64.538, 15), (65.577, 16), (66.596, 17)];
        for (list, zero, from) in [(&one[..], 25.54, 28.0), (&two[..], 49.54, 51.0)] {
            let mut h = Hand::default(); h.at("a", p(200.0), w(T + list[0].0 - 1.0), true, 1.0, T + list[0].0 - 0.9);
            for (t, s) in list { let g = t - h.at("b", p(*s as f64), w(T + t), true, 1.0, T + t); if *t > from { assert!((g - zero).abs() < 0.45, "{t} {g}") } if *t > from + 11.0 { assert!((g - zero).abs() < 0.16, "{t} {g}") } }
        }
    }
    #[test] fn never_more_than_half_a_second_off() { for k in 0..10 { let mut h = Hand::default(); let o = k as f64 / 10.0; for i in 0..60 { let t = 50.0 + o + i as f64 * 1.026; let g = h.at("a", p(t.floor()), w(T + t), true, 1.0, T + t) - t; assert!(g.abs() < 0.51 && (i < 42 || g.abs() < 0.06), "{o} {i} {g}") } } }
    #[test] fn the_old_position_can_be_fresh() { let mut h = Hand::default(); h.at("a", p(200.0), w(T), true, 1.0, T); assert!((h.at("b", p(200.0), w(T), true, 1.0, T + 0.5)).abs() < 0.001) }
    #[test] fn a_pause_keeps_its_place() {
        let mut h = Hand::default();
        for i in 0..45 { let t = 0.3 + i as f64 * 1.026; h.at("a", p(t.floor()), w(T + t), true, 1.0, T + t); }
        let g = h.at("a", p(46.0), w(T + 46.6), false, 1.0, T + 46.7); assert!((g - 46.6).abs() < 0.03, "{g}");
        assert_eq!(h.at("a", p(46.0), w(T + 46.6), false, 1.0, T + 90.0), g);
        // playing, with the old report, then with a new one
        assert!((h.at("a", p(46.0), w(T + 46.6), true, 1.0, T + 100.0) - g).abs() < 0.001);
        assert!((h.at("a", p(46.0), w(T + 46.6), true, 1.0, T + 100.3) - g - 0.3).abs() < 0.001);
        assert!((h.at("a", p(47.0), w(T + 101.0), true, 1.0, T + 101.0) - g - 1.0).abs() < 0.001);
        assert_eq!(h.at("a", p(9.0), w(T + 110.0), false, 1.0, T + 110.0), 9.0);
    }
    // reports from a real Apple Music that was moved to 49 at 0.005. the slider showed 49, 41 and 49 again
    #[test] fn a_real_seek() {
        let mut h = Hand::default(); for i in 0..8 { let t = i as f64 - 8.0; h.at("a", p((41.8 + t).floor()), w(T + t), true, 1.0, T + t); }
        h.sought(49.0, T + 0.005);
        assert_eq!(h.at("a", p(41.0), w(T + 0.05), true, 1.0, T + 0.06), 48.0);
        let mut last = 48.0;
        for i in 1..90 {
            let n = i as f64 * 0.1;
            let (t, s) = *[(0.05, 41), (0.104, 49), (2.157, 50), (3.177, 51), (4.21, 52), (5.231, 53), (6.267, 54), (7.294, 55), (8.325, 56)].iter().filter(|r| r.0 <= n.max(0.1)).last().unwrap();
            let g = h.at("a", p(s as f64), w(T + t), true, 1.0, T + n);
            assert!(g >= last && g >= 48.0, "went back at {n}: {last} {g}");
            let zero = n - (g - 49.0);
            if n > 0.3 { assert!(zero > 1.1 && zero < 1.2, "{n} {zero}") }
            last = g;
        }
    }
    // the same recordings, against where the sound was: 1.0 s before what the reports settle on
    #[test] fn the_sound_and_not_the_reports() {
        let one = [(15.32, 0), (16.048, 0), (16.55, 1), (18.037, 2), (19.072, 2), (20.095, 3), (21.121, 4), (22.148, 5), (23.174, 6), (24.205, 7), (25.268, 8), (26.291, 10), (27.318, 11), (28.34, 12), (29.378, 13)];
        let two = [(24.527, 0), (25.468, 0), (26.427, 0), (27.492, 2), (28.457, 2), (29.482, 3), (30.501, 4), (31.537, 6), (32.555, 7), (33.754, 9), (34.877, 9), (35.368, 10), (36.397, 10), (37.425, 11), (38.451, 12), (39.474, 13), (40.505, 14), (41.529, 15), (42.55, 17), (43.698, 18), (44.594, 19)];
        for (list, zero) in [(&one[..], 15.28), (&two[..], 24.54)] {
            let mut h = Hand::default(); h.at("a", p(200.0), w(T + list[0].0 - 1.0), true, 1.0, T + list[0].0 - 0.9);
            for (t, s) in list { let g = t - BEHIND - h.at("b", p(*s as f64), w(T + t), true, 1.0, T + t); assert!((g - zero).abs() < 0.5, "{t} {g}"); if *t > zero + 11.0 { assert!((g - zero).abs() < 0.16, "{t} {g}") } }
        }
    }
    // the seek above went on for 100 s. by then the reports were at zero 1.18 to 1.21 after it
    #[test] fn a_seek_does_not_drift() {
        let mut h = Hand::default(); h.at("a", p(41.0), w(T - 0.5), true, 1.0, T - 0.5); h.sought(49.0, T);
        assert_eq!(h.at("a", p(41.0), w(T + 0.05), true, 1.0, T + 0.06), 48.0);
        for i in 0..90 { let t = 2.157 + i as f64 * 1.026; let g = h.at("a", p((49.0 + t - 1.19).floor()), w(T + t), true, 1.0, T + t) + BEHIND - 49.0; assert!((t - g - 0.15).abs() < 0.06, "{t} {g}") }
        assert_eq!({ h.sought(90.0, T + 200.0); h.at("a", p(140.0), w(T + 199.0), false, 1.0, T + 200.1) }, 90.0);
        assert_eq!(h.at("a", p(90.0), w(T + 200.2), false, 1.0, T + 209.0), 90.0);
    }
    #[test] fn a_seek_while_paused_stays_there() {
        let mut h = Hand::default(); h.at("a", p(20.0), w(T), false, 1.0, T);
        h.sought(90.0, T + 1.0);
        assert_eq!(h.at("a", p(20.0), w(T), false, 1.0, T + 1.1), 90.0);
        assert_eq!(h.at("a", p(90.0), w(T + 1.2), false, 1.0, T + 9.0), 90.0);
        assert!((h.at("a", p(90.0), w(T + 1.2), true, 1.0, T + 20.0) - 90.0).abs() < 0.001);
        assert!((h.at("a", p(91.0), w(T + 21.2), true, 1.0, T + 21.2) - 91.2).abs() < 0.3);
    }
    #[test] fn a_new_song_forgets_the_seek() { let mut h = Hand::default(); h.at("a", p(20.0), w(T), true, 1.0, T); h.sought(90.0, T + 1.0); h.at("b", p(0.0), w(T + 1.3), true, 1.0, T + 1.3); assert!(h.at("b", p(1.0), w(T + 2.8), true, 1.0, T + 2.8) < 3.0) }
    #[test] fn names() { assert_eq!(part("Lyn — Persona 5", ""), ("Lyn".into(), "Persona 5".into())); assert_eq!(part("Lyn — Persona 5", "Persona 5").0, "Lyn"); assert_eq!(part("Lyn", "").0, "Lyn"); assert!(is_apple("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App") && !is_apple("Chrome")) }
    #[test] fn b64() { assert_eq!(base64(b"hello"), "aGVsbG8="); assert_eq!(base64(b"hey"), "aGV5"); assert_eq!(base64(b"heyo"), "aGV5bw==") }
}
