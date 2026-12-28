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

/// After a seek the sound is at the new place about this much later, if that part of the song is there already.
const REST: f64 = 0.15;

/// How far Apple Music's regular reports run behind the sound: 1.00 to 1.08 s, over six songs. What `at` gives is where the
/// sound is, so this is made up for here and nowhere else. Reports sent the moment something changes are on time.
const BEHIND: f64 = 1.0;

/// So nothing written this soon after a start says anything about it.
const DEAF: f64 = 0.9;

/// A song that follows by itself is heard this much before its name is known.
const LEAD: f64 = 0.07;

/// What it takes for the song to go on.
#[derive(Clone, Copy)]
enum Wait {
    /// A new song. Apple Music names it first, then loads it in silence, up to a second or more, and only then plays it.
    /// The moment it was first seen to play, if it has been.
    Song(Option<f64>),
    /// A seek to `at`, set at the moment `set`. A part that isn't loaded yet is silent for 0.6 to 3.4 s first.
    Seek { at: f64, set: f64, silent: bool },
}

/// Where the song is. Windows gives a position and the moment it was written down, so the time since then is added.
///
/// Apple Music gives whole seconds, rounded down, about every 1.026 s. So one report only says that the song began
/// somewhere within a second. Each report moves the guess no further than it must to agree, and whenever Apple Music
/// skips a second (every 40 s or so) the guess is right to a few hundredths. At the start of a song and after a seek
/// the sound itself says when it began.
///
/// Early in a song it also sends single reports that are up to 0.8 s ahead. So the song is only moved forward
/// when a second report, about a second later, says so too. Reports that are behind have always been right.
#[derive(Default)]
pub struct Hand {
    song: String,
    left: f64,                // how much of the song there was to go
    old: Option<(i64, i64)>,  // what Windows last said about the song before
    wrote: (i64, i64),        // the last (position, moment) Windows gave
    seen: f64,                // when that pair first turned up here
    said: (f64, f64),         // the same pair in seconds
    start: Option<f64>,       // the moment at which this song would have been at zero
    from: f64,                // reports written before this are not about that start
    early: Option<(f64, f64)>, // a report that was ahead of the guess: its moment, and the start it gives
    whole: bool,              // positions have only ever come in whole seconds
    held: Option<f64>,        // where it was paused
    wait: Option<Wait>,
}
impl Hand {
    /// Apple Music was moved to `at`, at the moment `when`.
    pub fn sought(&mut self, at: f64, when: f64) {
        self.begin(when + REST, at);
        self.wait = Some(Wait::Seek { at, set: when, silent: false });
    }
    fn begin(&mut self, when: f64, at: f64) {
        self.start = Some(when - at); self.from = when + DEAF; self.early = None; self.held = None; self.wait = None;
    }
    /// It plays, but there is nothing to hear yet, so it stands still.
    pub fn waiting(&self) -> bool { matches!(self.wait, Some(Wait::Song(Some(_)) | Wait::Seek { silent: true, .. })) }
    /// It should be asked again very soon.
    pub fn listening(&self) -> bool { matches!(self.wait, Some(Wait::Song(Some(_)) | Wait::Seek { .. })) }

    /// Where the song is at the moment `n`. `heard` tells since when Apple Music makes a sound, if it makes one right now.
    /// It is only asked when it matters.
    pub fn at(&mut self, song: &str, (pos, written): (i64, i64), playing: bool, rate: f64, dur: f64, n: f64, heard: impl FnMut() -> Option<f64>) -> f64 {
        let at = self.find(song, (pos, written), playing, rate, n, heard);
        // for a moment a new song has no length
        self.left = if dur > 0.0 { dur - at } else { f64::MAX };
        at
    }
    fn find(&mut self, song: &str, (pos, written): (i64, i64), playing: bool, rate: f64, n: f64, mut heard: impl FnMut() -> Option<f64>) -> f64 {
        if song != self.song {
            let after = !self.song.is_empty();
            let follows = after && playing && self.left < 1.5 && self.wait.is_none();
            *self = Hand { song: song.into(), old: after.then_some(self.wrote), wrote: self.wrote, seen: self.seen, said: self.said, whole: true, ..Default::default() };
            if follows { self.begin(n - LEAD, 0.0) } else if after { self.wait = Some(Wait::Song(None)) }
        }
        let new = (pos, written) != self.wrote;
        if new { self.wrote = (pos, written); self.seen = n; self.whole &= pos % 10_000_000 == 0; }
        let mut when = (written - EPOCH) as f64 / SECOND;
        // a missing or impossible moment: use when it was first seen
        if when < n - 86_400.0 || when > n + 1.0 { when = self.seen }
        let p = pos as f64 / SECOND;
        let before = std::mem::replace(&mut self.said, (p, when));
        let (late, second) = (when - p / rate - BEHIND, 1.0 / rate);
        match self.wait {
            // the name can change before the position does
            Some(Wait::Song(_)) if !playing && self.old == Some(self.wrote) => return 0.0,
            Some(Wait::Song(_)) if !playing => {}
            Some(Wait::Song(_)) if self.held.is_some_and(|h| h >= 1.0) => self.wait = None, // it was paused further on
            Some(Wait::Song(None)) => { self.wait = Some(Wait::Song(Some(n))); return 0.0 }
            Some(Wait::Song(Some(t))) => {
                // Sound that never stopped is the end of the song before, for up to 0.07 s. After that it is a song that was there at once.
                let loud = match heard() { Some(s) if s > t => Some(s), Some(_) if n - t > 0.12 => Some(t + 0.03), _ => None };
                // Apple Music says 0 several times while it loads, up to 1.6 s before the sound, so only a report of 1 or more says that it plays
                let on = self.old != Some(self.wrote) && when > t + 0.12 && p >= 1.0;
                match loud { Some(t) => self.begin(t, 0.0), None if on => { self.wait = None; self.start = Some(late) } None => return 0.0 }
            }
            Some(Wait::Seek { at, set, .. }) if !playing => {
                // The slider shows the new place, then the old one, then the new one again, all in a tenth of a second.
                // That part may not be loaded, so this waits for the sound when it plays again.
                if when < set + 0.25 && n < set + 4.0 || (p - at).abs() < 1.1 { self.held = Some(at); return at }
                self.wait = None; self.start = None; self.held = None;
            }
            Some(Wait::Seek { at, .. }) if self.held.is_some() => { self.sought(at, n); return at }
            Some(Wait::Seek { at, set, silent }) => {
                let moving = ((n - self.start.unwrap_or(set)) * rate).max(at);
                if n < set + 0.25 { return moving }
                if let Some(s) = heard() {
                    self.wait = None;
                    if !silent && s < set + REST + 0.1 { return moving }
                    self.begin(s, at / rate);
                    return ((n - s) * rate).max(0.0) + at
                }
                self.wait = Some(Wait::Seek { at, set, silent: true });
                // Once it has moved on, this part of the song is a silent one. It says the place itself again before that, also when it is stuck.
                if when < set + 0.3 || p < at.floor() + 1.0 { return at }
                self.start = self.start.map(|s| s.clamp(late - second, late)); self.from = when; self.wait = None;
            }
            None => {}
        }
        if !playing {
            let mut at = p;
            if self.whole {
                // It stops between two seconds. Keep the part Windows leaves out. The last report can be from long before it stopped,
                // and the one that says where it stopped comes 0.05 s after it did.
                let stopped = if new || self.held.is_some() { when } else { n };
                if let Some(h) = self.held.filter(|h| *h >= p && (*h < p + 1.0 || !new)) { at = h }
                else if let Some(g) = self.start.map(|s| (stopped - s) * rate).filter(|g| *g > p - 0.2 && *g < p + 3.3) { at = g.max(p) }
                // somebody moved it in Apple Music
                else if new && self.held.is_some() { self.wait = Some(Wait::Seek { at: p, set: when, silent: false }) }
            }
            self.held = Some(at);
            return at
        }
        if let Some(h) = self.held.take() { self.begin(n, h / rate) }
        if let Some(s) = self.start { if when < self.from { return (n - s) * rate } }
        if !self.whole { return p + (n - when) * rate }
        // How far the report is from what this expects, and whether it came between two regular ones: then somebody moved the song.
        let off = self.start.map(|s| p - (when - s) * rate);
        let moved = off.is_some_and(|o| o > 1.2 || o < -3.2) || new && p < before.0 - 1.0;
        let sudden = new && when - before.1 < 0.98;
        let start = match self.start {
            Some(s) if !moved => {
                let s = s.min(when - p / rate); // no report is ever ahead of the sound
                if late >= s { self.early = None; s.max(late - second) }
                else {
                    match self.early { Some((t, l)) if when - t > 0.8 => s.min(l.max(late)), Some(_) => s, None => { self.early = Some((when, late)); s } }
                }
            }
            _ if p < 1.0 => { self.begin(when, 0.0); when } // from the start again. a first 0 is on time
            Some(_) if sudden => { self.sought(p, when); return ((n - when - REST) * rate + p).max(p) }
            _ => late - second / 2.0, // the first report, or a stop on the way: the middle is never more than half a second off
        };
        self.start = Some(start);
        (n - start) * rate
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const T: f64 = 1_766_650_000.0;
    fn w(t: f64) -> i64 { ((T + t) * SECOND).round() as i64 + EPOCH }
    fn p(s: f64) -> i64 { (s * SECOND).round() as i64 }

    /// One Apple Music, seen the way main.rs sees it: when a report comes, four times a second, and more often while it listens.
    /// Everything is in seconds. `on` is when there is a sound.
    struct Desk { hand: Hand, n: f64, song: &'static str, said: (i64, f64), playing: bool, dur: f64, since: Option<f64> }
    impl Desk {
        /// Has been playing a song for a while. `sure` is where that song is at the moment 0.
        fn new(sure: f64, last: f64, dur: f64) -> Self {
            let mut d = Desk { hand: Hand::default(), n: last, song: "a", said: (0, 0.0), playing: true, dur, since: None };
            for i in (0..60).rev() { let t = last - i as f64 * 1.026; if sure + t > 1.1 { d.said = ((sure + t - 1.04).floor() as i64, t); d.look(t + 0.01, true); } }
            d
        }
        fn look(&mut self, n: f64, on: bool) -> f64 {
            self.n = n;
            self.since = if on { self.since.or(Some(T + n)) } else { None };
            let since = self.since;
            self.hand.at(self.song, (p(self.said.0 as f64), w(self.said.1)), self.playing, 1.0, self.dur, T + n, || since)
        }
        /// The next song is named at the moment 0.
        fn skip(&mut self) { self.song = "b"; self.said = (0, 0.0); self.n = 0.0 }
        /// Goes through reports until `end`, and gives every moment, place and whether it stood still.
        fn run(&mut self, reports: &[(f64, i64)], end: f64, on: impl Fn(f64) -> bool) -> Vec<(f64, f64, bool)> {
            let (mut out, mut i) = (vec![], 0);
            loop {
                let step = if self.hand.listening() { 0.015 } else { 0.25 };
                let event = reports.get(i).map_or(f64::MAX, |r| r.0 + 0.02);
                let n = event.min(self.n + step);
                if n > end { return out }
                while reports.get(i).is_some_and(|r| r.0 + 0.005 < n) { self.said = (reports[i].1, reports[i].0); i += 1 }
                let at = self.look(n, on(n));
                out.push((n, at, self.hand.waiting()));
            }
        }
    }
    /// The furthest it is from the truth, from one moment on.
    fn off(run: &[(f64, f64, bool)], from: f64, truth: impl Fn(f64) -> f64) -> f64 { run.iter().filter(|r| r.0 >= from).map(|r| (r.1 - truth(r.0)).abs()).fold(0.0, f64::max) }

    // Song changes of a real Apple Music. 0 is when the name changed. `zero` is when the song really began, found by comparing
    // its sound with the sound after a seek. The third number is when the sound could first be heard.
    const NEXT: [(&str, f64, f64, &[(f64, i64)]); 7] = [
        ("slow to load", 0.691, 0.729, &[(0.012, 0), (0.020, 0), (0.723, 0), (1.283, 0), (1.315, 0), (1.799, 0), (2.561, 1), (3.587, 1), (4.617, 2), (5.644, 3), (6.661, 4), (7.688, 5), (8.718, 7), (9.748, 8), (10.777, 9), (11.803, 10), (12.834, 11), (13.862, 12), (14.878, 13), (15.906, 14), (16.936, 15)]),
        ("slower", 0.913, 1.119, &[(0.009, 0), (0.024, 0), (1.179, 0), (1.370, 0), (1.493, 0), (2.521, 0), (2.659, 1), (2.677, 1), (3.706, 1), (4.738, 2), (5.762, 3), (6.791, 4), (7.818, 5), (8.845, 6), (9.909, 7), (10.923, 9), (11.952, 10), (12.982, 11), (14.007, 12), (15.033, 13), (16.064, 14), (17.093, 15)]),
        ("opens quietly", 1.327, 2.023, &[(0.005, 0), (0.017, 0), (0.075, 0), (1.367, 0), (1.615, 0), (1.976, 0), (3.004, 0), (3.160, 1), (4.189, 1), (5.219, 2), (6.249, 3), (7.277, 4), (8.305, 5), (9.330, 7), (10.360, 8), (11.387, 9), (12.416, 10), (13.447, 11), (14.467, 12), (15.490, 13), (16.519, 14)]),
        ("with gaps in the music", 0.512, 0.491, &[(0.008, 0), (0.021, 0), (0.616, 0), (1.164, 0), (1.194, 0), (1.256, 0), (2.284, 0), (2.520, 1), (3.551, 2), (4.581, 3), (5.599, 4), (6.625, 5), (7.655, 6), (8.685, 7), (9.748, 8), (10.776, 9), (11.806, 10), (12.831, 11), (13.856, 12), (14.886, 13), (15.914, 14)]),
        ("loaded", 0.046, 0.081, &[(0.012, 0), (0.024, 0), (0.063, 0), (0.220, 0), (0.720, 0), (0.891, 0), (0.968, 0), (1.015, 0), (1.541, 0), (1.602, 1), (2.197, 1), (2.720, 2), (3.748, 2), (4.776, 3), (5.803, 4), (6.832, 5), (7.862, 6), (8.889, 7), (9.946, 8), (10.973, 9), (12.003, 10), (13.021, 11), (14.049, 13)]),
        ("loaded too", 0.043, 0.331, &[(0.011, 0), (0.057, 0), (0.093, 0), (0.219, 0), (0.643, 0), (0.845, 0), (0.923, 0), (0.983, 0), (1.453, 0), (1.515, 1), (1.978, 1), (2.632, 1), (3.654, 2), (4.680, 3), (5.701, 4), (6.732, 5), (7.760, 6), (8.789, 7), (9.815, 8), (10.840, 9), (11.868, 10), (12.896, 11), (13.916, 12)]),
        ("and again", 0.041, 0.171, &[(0.011, 0), (0.016, 0), (0.482, 0), (0.652, 0), (0.728, 0), (1.755, 0), (2.488, 1), (3.518, 2), (4.547, 3), (5.565, 4), (6.590, 5), (7.619, 6), (8.638, 7), (9.688, 8), (10.705, 9), (11.722, 10), (12.744, 11), (13.777, 12), (14.802, 13), (15.830, 14)]),
    ];
    #[test] fn a_song_skipped_to_starts_with_its_sound() {
        for (name, zero, sound, reports) in NEXT {
            let mut d = Desk::new(100.0, -0.4, 300.0); d.skip();
            let run = d.run(reports, 17.0, |n| n < 0.069 || n > sound);
            assert!(run.iter().filter(|r| r.0 < zero).all(|r| r.1 < 0.05), "{name}: started too early");
            // one that opens quietly is late by that much at first, and the reports put it right
            let (first, later) = (off(&run, zero.max(sound) + 0.02, |n| n - zero), off(&run, 11.0, |n| n - zero));
            assert!(first < (sound - zero).max(0.0) + 0.11 && later < 0.3, "{name}: {first} {later}");
            assert!(run.windows(2).all(|r| r[1].1 > r[0].1 - 0.05), "{name}: went back");
        }
    }
    #[test] fn without_a_meter_the_reports_do() {
        for (name, zero, _, reports) in NEXT {
            let mut d = Desk::new(100.0, -0.4, 300.0); d.skip();
            // they only say that it plays once it is a second in, and that comes up to 2.5 s after the start
            let run = d.run(reports, 17.0, |_| false);
            let (first, later) = (off(&run, zero + 2.5, |n| n - zero), off(&run, 11.0, |n| n - zero));
            assert!(first < 0.6 && later < 0.46, "{name}: {first} {later}");
        }
    }
    #[test] fn a_song_that_opens_with_silence_is_late_by_less_than_that() {
        // half a second of it
        let mut d = Desk::new(100.0, -0.4, 300.0); d.skip();
        let run = d.run(&[(0.010, 0), (0.024, 0), (2.553, 0), (3.578, 0), (3.751, 1), (4.776, 1)], 6.0, |n| n < 0.066 || n > 2.657);
        assert!(run.iter().filter(|r| r.0 < 2.163).all(|r| r.1 == 0.0 && (r.2 || r.0 < 0.03)));
        assert!(off(&run, 2.68, |n| n - 2.163) < 0.52);
    }
    #[test] fn a_0_while_it_loads_is_not_the_start() {
        // after two quick skips the first of them came up to 1.6 s before the sound
        let mut d = Desk::new(100.0, -0.4, 300.0); d.skip();
        let reports: Vec<_> = [(0.01, 0), (0.02, 0), (0.3, 0), (0.9, 0), (1.4, 0)].into_iter().chain(regular(1.85, 2.9, 20.0)).collect();
        let run = d.run(&reports, 20.0, |n| n < 0.069 || n > 1.9);
        assert!(run.iter().filter(|r| r.0 > 0.03 && r.0 < 1.9).all(|r| r.1 == 0.0 && r.2));
        assert!(off(&run, 1.93, |n| n - 1.85) < 0.1);
    }
    #[test] fn skipped_to_while_paused() {
        // 0 is when it was asked to play. the sound is 0.07 s later, and the second song opens quietly
        for (sound, reports) in [(0.036, &[(0.018, 0), (0.047, 0), (1.073, 0), (1.753, 1), (2.221, 1), (2.407, 2), (2.639, 2), (3.104, 2), (3.135, 3), (4.020, 3), (4.392, 3), (5.119, 4)][..]),
            (0.206, &[(1.135, 1), (1.757, 1), (2.164, 1), (2.329, 2), (3.354, 2), (3.741, 3), (4.021, 3), (5.047, 3)][..])] {
            let mut d = Desk::new(100.0, -9.4, 300.0); d.playing = false; d.look(-9.1, false); d.skip(); d.said = (0, -8.0);
            assert_eq!(d.look(-7.9, false), 0.0);
            d.playing = true; d.look(0.02, false);
            let far = off(&d.run(reports, 8.0, |n| n > sound), 0.07, |n| n - 0.07);
            assert!(far < 0.17, "{sound}: {far}");
        }
    }
    #[test] fn a_song_that_follows_by_itself() {
        let reports = [(0.005, 0), (0.035, 0), (0.253, 0), (0.552, 0), (0.687, 0), (1.049, 0), (2.077, 1), (2.484, 2), (3.515, 2), (4.546, 3), (5.571, 4), (6.602, 5), (7.633, 6), (8.665, 7), (9.726, 8), (10.752, 9), (11.783, 10), (12.810, 11), (13.837, 12), (14.855, 13), (15.884, 14), (16.912, 15)];
        let mut d = Desk::new(196.0, -0.523, 196.0); d.skip();
        let run = d.run(&reports, 18.0, |n| n > 0.233);
        assert!(run.iter().all(|r| !r.2));
        let far = off(&run, 0.0, |n| n + 0.062);
        assert!(far < 0.05, "{far}");
    }
    #[test] fn the_same_song_again() {
        let next = [(0.000, 0), (0.206, 0), (0.831, 0), (0.861, 0), (1.157, 0), (1.296, 1), (2.324, 1), (2.764, 2), (3.794, 2), (4.821, 3), (5.851, 4), (6.873, 5), (7.898, 6), (8.925, 7), (9.953, 8), (10.973, 9), (12.003, 10), (13.032, 11), (14.051, 13), (15.079, 14), (16.099, 15), (17.126, 16), (18.156, 17), (19.183, 18), (20.201, 19), (21.223, 20)];
        let itself = [(0.000, 0), (0.049, 0), (0.235, 0), (0.254, 0), (0.267, 0), (0.686, 0), (1.404, 0), (1.964, 1), (2.617, 2), (3.645, 2), (4.673, 3), (5.702, 4), (6.732, 5), (7.758, 6), (8.788, 7), (9.804, 8), (10.862, 9), (11.891, 10), (12.914, 11), (13.943, 12), (14.971, 13), (15.997, 15), (17.028, 16), (18.050, 17), (19.068, 18)];
        for (sure, last, reports, zero) in [(83.4, -0.742, &next[..], 0.037), (330.9, -0.200, &itself[..], -0.082)] {
            let far = off(&Desk::new(sure, last, 331.0).run(reports, 22.0, |_| true), 0.02, |n| n - zero);
            assert!(far < 0.1, "{zero}: {far}");
        }
    }

    // Seeks of a real Apple Music. 0 is when the slider was set. Then: the place, when the sound was back, and the reports.
    const FAR: [(i64, f64, &[(f64, i64)]); 4] = [
        (358, 1.604, &[(0.002, 358), (0.081, 249), (0.094, 358), (3.402, 358), (4.427, 359)]),
        (60, 1.353, &[(0.002, 60), (0.090, 134), (0.104, 60), (2.680, 60), (3.705, 61), (4.733, 62)]),
        (177, 1.337, &[(0.002, 177), (0.082, 360), (0.110, 177), (2.723, 177), (3.752, 178), (4.769, 179)]),
        (290, 1.038, &[(0.003, 290), (0.098, 180), (0.110, 290), (2.826, 290), (3.839, 291), (4.861, 292)]),
    ];
    const NEAR: [(i64, &[(f64, i64)]); 3] = [
        (245, &[(0.001, 245), (0.102, 2), (0.112, 245), (2.146, 245), (3.173, 247), (4.199, 248)]),
        (97, &[(0.002, 97), (0.111, 82), (0.125, 97), (2.178, 98)]),
        (8, &[(0.001, 8), (0.095, 20), (0.108, 8), (2.170, 9), (3.199, 10), (4.222, 11), (5.248, 12), (6.278, 13), (7.303, 14), (8.335, 15)]),
    ];
    /// Where Apple Music was before each of them, by its own reports.
    fn before(reports: &[(f64, i64)]) -> Desk { Desk::new(reports[1].1 as f64 + 1.5, -0.4, 400.0) }
    #[test] fn a_seek_waits_for_a_part_that_is_not_loaded() {
        for (to, sound, reports) in FAR {
            // asked for by Aloud, and done in Apple Music itself
            for ours in [true, false] {
                let mut d = before(reports);
                if ours { d.hand.sought(to as f64, T); d.said = (to, 0.104); d.n = 0.26; }
                let run = d.run(if ours { &reports[3..] } else { reports }, 6.0, |n| n < 0.066 || n > sound);
                assert!(run.iter().filter(|r| r.0 > 0.3 && r.0 < sound).all(|r| r.1 == to as f64 && r.2), "{to}");
                let far = off(&run, sound + 0.02, |n| to as f64 + n - sound);
                assert!(far < 0.05, "{to} {ours}: {far}");
            }
        }
    }
    #[test] fn a_seek_to_a_part_that_is_loaded() {
        for (to, reports) in NEAR {
            for ours in [true, false] {
                let mut d = before(reports);
                if ours { d.hand.sought(to as f64, T); d.said = (to, 0.112); d.n = 0.26; }
                let run = d.run(if ours { &reports[3..] } else { reports }, 10.0, |n| !(0.07..0.16).contains(&n));
                assert!(run.iter().all(|r| !r.2));
                let far = off(&run, 0.16, |n| to as f64 + n - 0.15);
                assert!(far < 0.05, "{to} {ours}: {far}");
            }
        }
    }
    #[test] fn a_seek_to_a_silent_part_goes_on_by_the_reports() {
        let (to, reports) = NEAR[2];
        let mut d = before(reports); d.hand.sought(to as f64, T); d.said = (to, 0.108); d.n = 0.26;
        assert!(off(&d.run(&reports[3..], 10.0, |_| false), 2.2, |n| to as f64 + n - 0.15) < 0.05);
    }
    #[test] fn a_song_that_is_stuck_stands_still() {
        // seen once: moved before its first sound, it gave the place one more time and then nothing
        let mut d = Desk::new(50.0, -0.4, 300.0); d.hand.sought(90.0, T); d.said = (90, 0.1); d.n = 0.3;
        assert!(d.run(&[(1.06, 90)], 30.0, |_| false).iter().all(|r| r.1 == 90.0 && r.2));
        // and one that never starts
        let mut d = Desk::new(100.0, -0.4, 300.0); d.skip();
        assert!(d.run(&[(0.01, 0), (0.03, 0)], 30.0, |n| n < 0.066).iter().skip(1).all(|r| r.1 == 0.0 && r.2));
    }
    #[test] fn a_new_song_forgets_the_seek() {
        let mut d = Desk::new(50.0, -0.4, 300.0); d.hand.sought(200.0, T); d.n = 0.3; d.song = "b"; d.said = (0, 0.3);
        assert!(off(&d.run(&[(0.9, 0), (2.0, 0), (3.0, 1)], 4.0, |n| n > 0.9), 0.95, |n| n - 0.9) < 0.05);
    }
    #[test] fn a_seek_while_paused_stays_there() {
        let mut d = Desk::new(20.0, -0.4, 300.0); d.playing = false; d.look(0.1, false);
        d.hand.sought(90.0, T + 1.0);
        assert_eq!(d.look(1.1, false), 90.0);
        d.said = (90, 1.2);
        for i in 1..30 { assert_eq!(d.look(1.1 + i as f64 * 0.3, false), 90.0) }
        d.playing = true;
        assert_eq!(d.look(20.0, false), 90.0);
        assert!(off(&d.run(&[], 21.5, |n| n > 20.3), 20.33, |n| 90.0 + n - 20.3) < 0.05);
    }

    /// The regular reports of a song that began at `zero`: 1.04 s behind, and every 1.026 s.
    fn regular(zero: f64, from: f64, to: f64) -> Vec<(f64, i64)> { (0..).map(|i| from + i as f64 * 1.026).take_while(|t| *t < to).map(|t| (t, (t - zero - 1.04).floor() as i64)).collect() }
    #[test] fn joining_in_the_middle_is_never_more_than_half_a_second_off() {
        for k in 0..10 {
            let zero = -50.0 - k as f64 / 10.0;
            let mut d = Desk { hand: Hand::default(), n: 0.0, song: "a", said: (((-zero) - 1.04).floor() as i64, 0.0), playing: true, dur: 300.0, since: None };
            let run = d.run(&regular(zero, 1.026, 62.0), 62.0, |_| true);
            let (first, later) = (off(&run, 0.0, |n| n - zero), off(&run, 44.0, |n| n - zero));
            assert!(first < 0.56 && later < 0.1, "{zero}: {first} {later}");
        }
    }
    #[test] fn a_stop_on_the_way_is_caught_up_with() {
        // nothing comes for four seconds, and then the song goes on where it was
        let mut d = Desk::new(60.0, -0.4, 300.0);
        assert!(off(&d.run(&regular(-56.0, 4.7, 60.0), 60.0, |_| true), 5.8, |n| n + 56.0) < 0.6);
    }
    #[test] fn a_pause_keeps_its_place() {
        let mut d = Desk::new(47.6, -0.4, 300.0);
        d.playing = false; d.said = (47, 0.0);
        let at = d.look(0.02, false);
        assert!((at - 47.6).abs() < 0.08, "{at}");
        assert_eq!(d.look(40.0, false), at);
        // playing, with the old report, then with new ones
        d.playing = true;
        assert!((d.look(50.0, true) - at).abs() < 0.001);
        assert!(off(&d.run(&regular(50.0 - at, 51.8, 80.0), 80.0, |_| true), 50.0, |n| at + n - 50.0) < 0.1);
        d.playing = false; d.said = (9, 80.0);
        assert_eq!(d.look(80.1, false), 9.0);
    }
    #[test] fn stopped_and_started_again() {
        // A real Apple Music again. 0 is when it was asked to stop: the last reports before that, the one for the stop, then when it was
        // asked to play, the reports after that, and when and where the sound was back.
        const STOPS: [([(f64, i64); 2], (f64, i64), f64, f64, &[(f64, i64)], f64, f64); 4] = [
            ([(-1.101, 63), (-0.077, 64)], (0.045, 65), 65.227, 3.016, &[(3.050, 65), (4.071, 65), (5.095, 66), (6.126, 67), (7.039, 68)], 3.107, 65.276),
            ([(-1.634, 68), (-0.607, 69)], (0.052, 70), 70.913, 2.408, &[(2.423, 70), (2.454, 70), (3.482, 70), (4.504, 71), (5.530, 72), (6.436, 74)], 2.503, 70.962),
            ([(-1.055, 74), (-0.030, 75)], (0.051, 76), 77.049, 3.309, &[(3.343, 77), (4.365, 77), (5.395, 78), (6.418, 79), (7.339, 80)], 3.403, 77.098),
            ([(-1.779, 79), (-0.857, 80)], (0.044, 81), 81.955, 2.714, &[(2.748, 81), (3.767, 81), (4.790, 82), (5.817, 84), (6.736, 85)], 2.806, 82.004),
        ];
        for (last, stop, stopped, play, reports, back, place) in STOPS {
            // it knew where it was
            let mut d = Desk::new(stopped - 0.066, last[0].0 - 1.026, 300.0);
            for (t, s) in last { d.said = (s, t); d.look(t + 0.01, true); }
            d.playing = false;
            d.look(0.02, true); d.said = (stop.1, stop.0);
            let at = d.look(0.07, false);
            assert!((at - stopped).abs() < 0.15, "{stopped}: {at}");
            assert_eq!(d.look(play - 0.1, false), at);
            d.playing = true; d.look(play + 0.02, false);
            let far = off(&d.run(reports, 8.0, |n| n > back), back, |n| place + n - back);
            assert!(far < 0.15, "{stopped}: {far}");
        }
    }
    #[test] fn moved_in_apple_music_while_paused() {
        let mut d = Desk::new(20.0, -0.4, 300.0); d.playing = false; d.look(0.1, false);
        for (t, s) in [(5.0, 90), (5.09, 20), (5.11, 90)] { d.said = (s, t); d.look(t + 0.01, false); }
        assert_eq!(d.look(9.0, false), 90.0);
        d.playing = true; d.look(12.0, false);
        assert!(off(&d.run(&[], 14.0, |n| n > 13.0), 13.02, |n| 90.0 + n - 13.0) < 0.05);
    }
    #[test] fn a_song_changed_while_paused() {
        // the next one, from its start
        let mut d = Desk::new(100.0, -0.4, 300.0); d.playing = false; d.look(-0.1, false); d.skip();
        assert_eq!(d.look(0.02, false), 0.0);
        assert_eq!(d.look(5.0, false), 0.0);
        d.playing = true; d.n = 9.0;
        assert!(off(&d.run(&[(10.05, 0), (11.6, 0), (12.6, 1)], 14.0, |n| n > 10.0), 10.03, |n| n - 10.0) < 0.05);
        // one that was left somewhere in the middle
        let mut d = Desk::new(100.0, -0.4, 300.0); d.playing = false; d.look(-0.1, false); d.skip(); d.said = (45, 0.0);
        assert_eq!(d.look(0.02, false), 45.0);
        d.playing = true;
        let at = d.look(5.0, true);
        assert!(at >= 45.0 && at < 45.1, "{at}");
    }
    #[test] fn a_player_with_exact_positions_is_believed() {
        let mut h = Hand::default();
        assert!((h.at("a", (p(10.5), w(0.0)), true, 1.0, 200.0, T + 2.0, || None) - 12.5).abs() < 0.001);
        // no moment given: from when it was first seen
        let mut h = Hand::default(); h.at("a", (p(5.5), 0), true, 1.0, 200.0, T, || None);
        assert!((h.at("a", (p(5.5), 0), true, 1.0, 200.0, T + 1.0, || None) - 6.5).abs() < 0.001);
        assert_eq!(h.at("a", (p(7.5), w(3.0)), false, 1.0, 200.0, T + 9.0, || None), 7.5);
    }
    #[test] fn names() { assert_eq!(part("Lyn — Persona 5", ""), ("Lyn".into(), "Persona 5".into())); assert_eq!(part("Lyn — Persona 5", "Persona 5").0, "Lyn"); assert_eq!(part("Lyn", "").0, "Lyn"); assert!(is_apple("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App") && !is_apple("Chrome")) }
    #[test] fn b64() { assert_eq!(base64(b"hello"), "aGVsbG8="); assert_eq!(base64(b"hey"), "aGV5"); assert_eq!(base64(b"heyo"), "aGV5bw==") }
}
