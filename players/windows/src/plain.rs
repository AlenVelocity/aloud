// Where the song is, in every player but Apple Music. Like hand.rs this needs no Windows, so it can be tested anywhere.
use crate::hand::{EPOCH, SECOND};

/// A place that is this close to where the song before would be now is about the song before.
const NEAR: f64 = 0.5;
/// For how long after a new name that can still come.
const LINGER: f64 = 2.0;
/// How many reports in whole seconds are compared.
const FEW: usize = 10;

/// Windows gives a position and the moment it was written down, and most players mean both exactly: Spotify to a thousandth of a
/// second, browsers too. So the time since then is added, and that is all there is to it as long as a player says so whenever
/// something changes. This is for when it doesn't:
///
/// - The name can be new before the place is. Then the song is counted from the moment its name was seen.
/// - It can stop or go on without a word about where. Then it goes on from where it was.
/// - The moment can be missing. Then it is the moment the report was first seen.
/// - It can give whole seconds, rounded down. Then a report is never ahead of the song, so the furthest of the last few is closest.
#[derive(Default)]
pub struct Plain {
    song: String,
    wrote: Option<(i64, i64)>, // the last (position, moment) Windows gave
    at: f64,                   // the song was here
    when: f64,                 // at this moment
    on: bool,                  // and moved on from there
    before: Option<(f64, f64, bool)>, // the same three for the song before
    since: f64,                // when the name was first seen
    from: f64,                 // reports written before this are from before a seek
    parts: bool,               // it has given a part of a second
    starts: Vec<f64>,          // when the song began, according to each of the last reports in whole seconds
}
impl Plain {
    /// The player was moved to `at`, at the moment `when`.
    pub fn sought(&mut self, at: f64, when: f64) { self.at = at; self.when = when; self.from = when; self.starts.clear(); self.before = None; }

    /// Where the song is at the moment `n`.
    pub fn at(&mut self, song: &str, wrote: (i64, i64), playing: bool, rate: f64, n: f64) -> f64 {
        if song != self.song {
            let before = (!self.song.is_empty()).then_some((self.at, self.when, self.on));
            *self = Plain { song: song.into(), when: n, since: n, on: playing, before, ..Default::default() };
        }
        let new = self.wrote != Some(wrote);
        if playing != self.on {
            if !new { self.at = place((self.at, self.when, self.on), rate, n); self.when = n }
            self.on = playing;
            self.starts.clear();
        }
        if new { self.wrote = Some(wrote); self.hear(wrote, rate, n) }
        place((self.at, self.when, self.on), rate, n).max(0.0)
    }

    fn hear(&mut self, (pos, written): (i64, i64), rate: f64, n: f64) {
        let p = pos as f64 / SECOND;
        let mut when = (written - EPOCH) as f64 / SECOND;
        if when < n - 86_400.0 || when > n + 1.0 { when = n }
        if when < self.from { return }
        if let Some(b) = self.before {
            if n - self.since < LINGER && (place((p, when, self.on), rate, n) - place(b, rate, n)).abs() < NEAR { return }
            self.before = None;
        }
        self.at = p;
        self.when = when;
        self.parts |= pos % SECOND as i64 != 0;
        if self.parts || !self.on { return }
        let start = when - p / rate;
        // further apart than rounding can explain: it was moved, or it got stuck
        if self.starts.iter().any(|s| (s - start).abs() > 1.1) { self.starts.clear() }
        if self.starts.len() == FEW { self.starts.remove(0); }
        self.starts.push(start);
        self.at = (when - self.starts.iter().fold(start, |a, b| a.min(*b))) * rate;
    }
}

fn place((at, when, on): (f64, f64, bool), rate: f64, n: f64) -> f64 { if on { at + (n - when) * rate } else { at } }

#[cfg(test)]
mod tests {
    use super::*;
    const T: f64 = 1_800_000_000.0;
    fn wrote(p: f64, t: f64) -> (i64, i64) { ((p * SECOND).round() as i64, EPOCH + ((T + t) * SECOND).round() as i64) }
    const NEVER: i64 = 0;
    /// The place at the moment t, for a player that plays at the usual speed.
    fn at(h: &mut Plain, song: &str, w: (i64, i64), playing: bool, t: f64) -> f64 { h.at(song, w, playing, 1.0, T + t) }
    #[track_caller] fn close(a: f64, b: f64) { assert!((a - b).abs() < 0.02, "{a} is not {b}") }

    #[test] fn exact_reports_every_few_seconds() {
        let mut h = Plain::default();
        close(at(&mut h, "a", wrote(61.337, 0.0), true, 0.2), 61.537);
        close(at(&mut h, "a", wrote(61.337, 0.0), true, 4.0), 65.337);
        close(at(&mut h, "a", wrote(65.9, 4.5), true, 4.6), 66.0);
    }
    #[test] fn the_name_is_there_before_the_place() {
        let mut h = Plain::default();
        at(&mut h, "a", wrote(198.2, 0.0), true, 0.0);
        close(at(&mut h, "b", wrote(198.2, 0.0), true, 2.0), 0.0);
        close(at(&mut h, "b", wrote(198.2, 0.0), true, 2.3), 0.3);
        // one more about the old song, then the real one
        close(at(&mut h, "b", wrote(200.4, 2.2), true, 2.4), 0.4);
        close(at(&mut h, "b", wrote(0.1, 2.5), true, 2.6), 0.2);
    }
    #[test] fn a_new_song_that_starts_further_on() {
        let mut h = Plain::default();
        at(&mut h, "a", wrote(20.0, 0.0), true, 0.0);
        close(at(&mut h, "b", wrote(300.5, 3.0), true, 3.1), 300.6);
    }
    #[test] fn a_new_song_while_it_is_paused() {
        let mut h = Plain::default();
        close(at(&mut h, "a", wrote(50.0, 0.0), false, 9.0), 50.0);
        close(at(&mut h, "b", wrote(50.0, 0.0), false, 10.0), 0.0);
        close(at(&mut h, "b", wrote(50.0, 0.0), true, 12.0), 0.0);
        close(at(&mut h, "b", wrote(50.0, 0.0), true, 13.0), 1.0);
    }
    #[test] fn paused_and_on_again_without_a_word() {
        let mut h = Plain::default();
        at(&mut h, "a", wrote(10.5, 0.0), true, 0.0);
        close(at(&mut h, "a", wrote(10.5, 0.0), false, 3.0), 13.5);
        close(at(&mut h, "a", wrote(10.5, 0.0), false, 60.0), 13.5);
        close(at(&mut h, "a", wrote(10.5, 0.0), true, 70.0), 13.5);
        close(at(&mut h, "a", wrote(10.5, 0.0), true, 72.0), 15.5);
        // and with one
        close(at(&mut h, "a", wrote(15.7, 72.2), false, 72.3), 15.7);
        close(at(&mut h, "a", wrote(15.7, 90.0), true, 90.5), 16.2);
    }
    #[test] fn no_moment_and_no_place() {
        let mut h = Plain::default();
        close(at(&mut h, "a", ((30.25 * SECOND) as i64, NEVER), true, 1.0), 30.25);
        close(at(&mut h, "a", ((30.25 * SECOND) as i64, NEVER), true, 1.5), 30.75);
        // some give nothing but a name
        let mut h = Plain::default();
        at(&mut h, "a", (0, NEVER), true, 0.0);
        close(at(&mut h, "a", (0, NEVER), true, 180.0), 180.0);
        close(at(&mut h, "b", (0, NEVER), true, 181.0), 0.0);
        close(at(&mut h, "b", (0, NEVER), true, 185.0), 4.0);
    }
    #[test] fn whole_seconds_get_closer() {
        // it really began at 0, and is asked at odd moments
        let mut h = Plain::default();
        let mut last = 0.0;
        for t in [5.9, 11.55, 17.3, 23.05, 28.7] { last = at(&mut h, "a", wrote(f64::floor(t), t), true, t) - t }
        assert!(last <= 0.0 && last > -0.06, "{last}");
        // moved back by 9 s
        close(at(&mut h, "a", wrote(20.0, 29.0), true, 29.0), 20.0);
    }
    #[test] fn whole_seconds_given_as_each_begins() {
        let mut h = Plain::default();
        for t in 3..20 { close(at(&mut h, "a", wrote(t as f64, t as f64 + 0.01), true, t as f64 + 0.5), t as f64 + 0.49) }
    }
    #[test] fn a_seek_leaves_older_reports_behind() {
        let mut h = Plain::default();
        at(&mut h, "a", wrote(10.4, 0.0), true, 0.0);
        h.sought(95.5, T + 3.0);
        close(at(&mut h, "a", wrote(12.4, 2.0), true, 3.2), 95.7);
        close(at(&mut h, "a", wrote(95.6, 3.3), true, 3.4), 95.7);
    }
    #[test] fn a_faster_video() {
        let mut h = Plain::default();
        close(h.at("a", wrote(10.5, 0.0), true, 1.5, T + 2.0), 13.5);
    }
}
