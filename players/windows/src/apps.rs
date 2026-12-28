// Which programs are music apps, and which one to follow. Like hand.rs this needs no Windows, so it can be tested anywhere.
use std::collections::HashMap;

/// An app that is only there for music, so what it plays is a song. It is followed without asking.
/// Anything else, browsers above all, may be playing whatever, and is followed only when somebody chose it.
pub struct Music {
    pub name: &'static str,
    /// How a part of its id begins, in lower case, without spaces and dashes.
    words: &'static [&'static str],
    /// The program itself.
    pub exe: &'static str,
    /// The program that makes the sound.
    pub sound: &'static str,
    /// The id it can be opened with before it has ever been seen, where that is the same on every computer.
    pub home: &'static str,
}
const fn app(name: &'static str, words: &'static [&'static str], exe: &'static str) -> Music { Music { name, words, exe, sound: exe, home: "" } }

pub const MUSIC: &[Music] = &[
    Music { name: "Apple Music", words: &["applemusic"], exe: "applemusic.exe", sound: "amplibraryagent.exe", home: "AppleInc.AppleMusicWin_nzyj5cx40ttqa!App" },
    Music { name: "Spotify", words: &["spotify"], exe: "spotify.exe", sound: "spotify.exe", home: "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" },
    app("iTunes", &["itunes"], "itunes.exe"),
    app("TIDAL", &["tidal"], "tidal.exe"),
    app("Deezer", &["deezer"], "deezer.exe"),
    app("Amazon Music", &["amazonmusic"], "amazon music.exe"),
    app("Qobuz", &["qobuz"], "qobuz.exe"),
    app("YouTube Music", &["youtubemusic"], "youtube music.exe"),
    app("Pandora", &["pandora"], "pandora.exe"),
    app("Plexamp", &["plexamp"], "plexamp.exe"),
    app("Cider", &["cider"], "cider.exe"),
    app("foobar2000", &["foobar2000"], "foobar2000.exe"),
    app("MusicBee", &["musicbee"], "musicbee.exe"),
    app("AIMP", &["aimp"], "aimp.exe"),
    app("Winamp", &["winamp"], "winamp.exe"),
    app("Media Player", &["zunemusic"], "microsoft.media.player.exe"),
];

/// Its place in MUSIC. An id can be "Spotify.exe", "com.squirrel.TIDAL.TIDAL", "Publisher.App_hash!App" or a path.
pub fn music(id: &str) -> Option<usize> {
    let id: String = id.to_lowercase().chars().filter(|c| !" -".contains(*c)).collect();
    MUSIC.iter().position(|m| id.split(['.', '!', '_', '\\', '/']).any(|part| m.words.iter().any(|w| part.starts_with(w))))
}

/// Whether it is there for music: one of those, or its site as an app of its own, which a browser can install. The id of one of
/// those says nothing, so it goes by the `name` it has in the Start menu.
pub fn for_music(id: &str, name: &str) -> bool { music(id).or_else(|| music(name)).is_some() }

/// A name for a program that Windows has none for.
pub fn plain_name(id: &str) -> String {
    let file = id.rsplit(['\\', '/']).next().unwrap_or(id);
    // Firefox and its relatives go by a number
    if file.len() == 16 && file.chars().all(|c| c.is_ascii_hexdigit()) { return "Browser".into() }
    let file = if file.to_lowercase().ends_with(".exe") { &file[..file.len() - 4] } else { file };
    let file = file.split(['!', '_']).next().unwrap_or(file);
    file.rsplit('.').find(|p| !p.is_empty()).unwrap_or("Another app").to_string()
}

/// A program that has something to play, as Windows lists it.
pub struct Open<'a> { pub id: &'a str, pub playing: bool, pub video: bool, pub music: bool }

/// Between two songs an app may stop for a moment. That is no reason to go to another one, and coming back is not a new start.
const GAP: f64 = 1.5;

/// From one video to the next a browser has nothing to play for a second or two. It is waited for this long.
const AWAY: f64 = 5.0;

/// Follows the music app that started last. One that is chosen in Aloud comes first until another music app starts, and one to stay
/// with comes first for as long as it is open.
#[derive(Default)]
pub struct Follow {
    pub stay: Option<String>,
    /// The one that was chosen, and when.
    chosen: Option<(String, f64)>,
    /// The one that was followed last. It is kept while nothing is open.
    pub last: Option<String>,
    /// When each one started, and when it was last seen to play.
    heard: HashMap<String, (f64, f64)>,
    /// The browser that was followed, and when it was last there.
    site: Option<(String, f64)>,
    /// It is gone, but may come back in a moment. Until then nothing has changed.
    pub away: bool,
}
impl Follow {
    /// Somebody chose this one, at the moment `n`.
    pub fn turn(&mut self, id: &str, n: f64) {
        if self.stay.is_some() { self.stay = Some(id.into()) }
        self.chosen = Some((id.into(), n));
    }
    pub fn pick(&mut self, open: &[Open], n: f64) -> Option<usize> {
        for o in open.iter().filter(|o| o.playing) {
            let t = self.heard.entry(o.id.into()).or_insert((n, n));
            if n - t.1 > GAP { t.0 = n }
            t.1 = n;
        }
        let i = self.choose(open, n);
        self.away = self.site.as_ref().is_some_and(|(id, at)| {
            let wanted = self.stay.as_ref() == Some(id) || self.stay.is_none() && self.chosen.as_ref().is_some_and(|c| c.0 == *id);
            wanted && n - at < AWAY && !open.iter().any(|o| o.id == id)
        });
        if self.away { return None }
        self.site = i.filter(|i| !open[*i].music).map(|i| (open[i].id.into(), n));
        if let Some(i) = i { if self.last.as_deref() != Some(open[i].id) { self.last = Some(open[i].id.into()) } }
        i
    }
    /// With nothing to play anywhere: the id and name of the music app that is running, by its place in MUSIC. If there are several,
    /// the one to stay with, or else the one that was followed last.
    pub fn idle(&self, running: &[bool]) -> Option<(&str, &'static str)> {
        let known = self.stay.iter().chain(&self.last).filter_map(|id| Some((id.as_str(), music(id)?)));
        known.chain(MUSIC.iter().enumerate().map(|(i, m)| (m.home, i))).find(|(_, i)| running[*i]).map(|(id, i)| (id, MUSIC[i].name))
    }
    fn choose(&mut self, open: &[Open], n: f64) -> Option<usize> {
        let find = |id: &Option<String>| open.iter().position(|o| Some(o.id) == id.as_deref());
        if let Some(i) = find(&self.stay) { return Some(i) }
        // the one it was on comes first, so nothing changes when there is nothing to choose between
        let fit: Vec<usize> = find(&self.last).into_iter().chain(0..open.len()).filter(|i| open[*i].music && !open[*i].video).collect();
        let mut best: Option<(usize, f64)> = None;
        for &i in &fit {
            let Some((began, last)) = self.heard.get(open[i].id) else { continue };
            if n - last <= GAP && best.is_none_or(|(_, b)| *began > b) { best = Some((i, *began)) }
        }
        if let Some((id, at)) = &self.chosen {
            if best.is_some_and(|(i, began)| began > *at && open[i].id != id) { self.chosen = None }
            else if let Some(i) = open.iter().position(|o| o.id == id) { return Some(i) }
        }
        best.map(|b| b.0).or(fit.first().copied())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const APPLE: &str = "AppleInc.AppleMusicWin_nzyj5cx40ttqa!App";
    const SPOTIFY: &str = "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify";
    fn on(id: &str) -> Open<'_> { Open { id, playing: true, video: false, music: music(id).is_some() } }
    fn off(id: &str) -> Open<'_> { Open { playing: false, ..on(id) } }
    fn pick<'a>(f: &mut Follow, open: &[Open<'a>], n: f64) -> Option<&'a str> { f.pick(open, n).map(|i| open[i].id) }

    #[test] fn music_apps_are_known_by_their_ids() {
        let name = |id| music(id).map(|i| MUSIC[i].name);
        for (id, is) in [(APPLE, "Apple Music"), (SPOTIFY, "Spotify"), ("Spotify.exe", "Spotify"), ("com.squirrel.TIDAL.TIDAL", "TIDAL"),
            ("AmazonMobileLLC.AmazonMusic_kc6t79cpj4tp0!AmazonMobileLLC.AmazonMusic", "Amazon Music"), ("Amazon Music.exe", "Amazon Music"),
            ("{6D809377-6AF0-444B-8957-A3773F02200E}\\foobar2000\\foobar2000.exe", "foobar2000"), ("com.github.th-ch.youtube-music", "YouTube Music"),
            ("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic", "Media Player"), ("AppleInc.iTunes_nzyj5cx40ttqa!iTunes", "iTunes")] { assert_eq!(name(id), Some(is), "{id}") }
        for id in ["Chrome", "MSEdge", "Chrome.UserData.Default", "308046B0AF4A39CB", "VideoLAN.VLC_paz6r1rewnh0a!App", "com.decider.app", ""] { assert_eq!(name(id), None, "{id}") }
    }
    #[test] fn a_music_site_can_be_an_app() {
        for (id, name, is) in [("Chrome._crx_cinhimbnkkaeohfgghhklpknlkffjgod", "YouTube Music", true), ("music.youtube.com-2D9ED3D2_pd8mbgmqs65xy!App", "YouTube Music", true),
            ("Chrome._crx_pjibgclleladliembfgfagdaldikeohf", "Spotify", true), ("Chrome._crx_agimnkijcaahngcdmfeangaknmldooml", "YouTube", false),
            ("Chrome", "Google Chrome", false), (SPOTIFY, "Spotify", true)] { assert_eq!(for_music(id, name), is, "{id}") }
        let site = Open { id: "Chrome._crx_cinhimbnkkaeohfgghhklpknlkffjgod", playing: true, video: false, music: true };
        assert_eq!(pick(&mut Follow::default(), &[off(APPLE), on("Chrome"), site], 0.0), Some("Chrome._crx_cinhimbnkkaeohfgghhklpknlkffjgod"));
    }
    #[test] fn names_for_the_rest() {
        for (id, is) in [("vlc.exe", "vlc"), ("C:\\Apps\\Odd One\\odd.EXE", "odd"), ("com.example.Player", "Player"), ("308046B0AF4A39CB", "Browser"), ("Maker.Thing_abc!App", "Thing"), ("", "Another app")] { assert_eq!(plain_name(id), is) }
    }
    #[test] fn the_one_that_started_last() {
        let mut f = Follow::default();
        assert_eq!(pick(&mut f, &[on(APPLE), off(SPOTIFY)], 0.0), Some(APPLE));
        assert_eq!(pick(&mut f, &[on(APPLE), on(SPOTIFY)], 1.0), Some(SPOTIFY));
        assert_eq!(pick(&mut f, &[on(APPLE), on(SPOTIFY)], 2.0), Some(SPOTIFY));
        // when it stops, the other one is still playing. when that stops too, nothing changes
        assert_eq!(pick(&mut f, &[on(APPLE), off(SPOTIFY)], 3.0), Some(SPOTIFY));
        assert_eq!(pick(&mut f, &[on(APPLE), off(SPOTIFY)], 4.0), Some(APPLE));
        assert_eq!(pick(&mut f, &[off(APPLE), off(SPOTIFY)], 9.0), Some(APPLE));
        assert_eq!(pick(&mut f, &[off(SPOTIFY)], 10.0), Some(SPOTIFY));
        assert_eq!(pick(&mut f, &[], 11.0), None);
        assert_eq!(f.last.as_deref(), Some(SPOTIFY));
    }
    #[test] fn a_moment_between_two_songs_is_not_a_start() {
        let mut f = Follow::default();
        pick(&mut f, &[on(APPLE), off(SPOTIFY)], 0.0);
        pick(&mut f, &[on(APPLE), on(SPOTIFY)], 1.0);
        for (n, a) in [(1.5, off(APPLE)), (2.2, on(APPLE)), (3.0, on(APPLE))] { assert_eq!(pick(&mut f, &[a, on(SPOTIFY)], n), Some(SPOTIFY)) }
    }
    #[test] fn a_choice_holds_until_another_app_starts() {
        let mut f = Follow::default();
        assert_eq!(pick(&mut f, &[on(APPLE), off(SPOTIFY)], 0.0), Some(APPLE));
        f.turn(SPOTIFY, 1.0);
        // the music goes along: one stops, the other starts
        for (n, a, s) in [(1.1, on(APPLE), off(SPOTIFY)), (1.6, off(APPLE), off(SPOTIFY)), (2.0, off(APPLE), on(SPOTIFY)), (9.0, off(APPLE), off(SPOTIFY))] { assert_eq!(pick(&mut f, &[a, s], n), Some(SPOTIFY), "{n}") }
        assert_eq!(pick(&mut f, &[on(APPLE), off(SPOTIFY)], 20.0), Some(APPLE));
        assert_eq!(pick(&mut f, &[off(APPLE), off(SPOTIFY)], 30.0), Some(APPLE));
        // one that went on playing did not start
        f = Follow::default();
        assert_eq!(pick(&mut f, &[on(APPLE), off("Chrome")], 0.0), Some(APPLE));
        f.turn("Chrome", 1.0);
        for n in 1..5 { assert_eq!(pick(&mut f, &[on(APPLE), off("Chrome")], n as f64 + 0.5), Some("Chrome")) }
        assert_eq!(pick(&mut f, &[on(APPLE), on("Chrome"), on(SPOTIFY)], 5.0), Some(SPOTIFY));
        assert_eq!(pick(&mut f, &[on(APPLE), on("Chrome"), off(SPOTIFY)], 9.0), Some(APPLE));
    }
    #[test] fn choosing_another_changes_the_one_to_stay_with() {
        let mut f = Follow { stay: Some(APPLE.into()), ..Default::default() };
        assert_eq!(pick(&mut f, &[off(APPLE), on(SPOTIFY)], 0.0), Some(APPLE));
        f.turn(SPOTIFY, 1.0);
        assert_eq!(pick(&mut f, &[on(APPLE), off(SPOTIFY)], 9.0), Some(SPOTIFY));
        assert_eq!(f.stay.as_deref(), Some(SPOTIFY));
    }
    #[test] fn a_browser_only_when_it_is_chosen() {
        let mut f = Follow::default();
        assert_eq!(pick(&mut f, &[on("Chrome")], 0.0), None);
        assert_eq!(pick(&mut f, &[on("Chrome"), off(SPOTIFY)], 1.0), Some(SPOTIFY));
        f.stay = Some("Chrome".into());
        assert_eq!(pick(&mut f, &[off("Chrome"), on(SPOTIFY)], 2.0), Some("Chrome"));
        // closed, and open again
        assert_eq!(pick(&mut f, &[on(SPOTIFY)], 8.0), Some(SPOTIFY));
        assert_eq!(pick(&mut f, &[on(SPOTIFY), off("Chrome")], 9.0), Some("Chrome"));
        f.stay = None;
        assert_eq!(pick(&mut f, &[on("Chrome"), off(SPOTIFY)], 14.0), Some(SPOTIFY));
    }
    #[test] fn a_browser_is_gone_for_a_moment_between_two_videos() {
        for stay in [true, false] {
            let mut f = Follow::default();
            if stay { f.stay = Some("Chrome".into()) } else { f.turn("Chrome", 0.0) }
            assert_eq!(pick(&mut f, &[on("Chrome"), off(APPLE)], 1.0), Some("Chrome"));
            for n in [2.0, 3.0, 5.5] { assert_eq!((pick(&mut f, &[off(APPLE)], n), f.away), (None, true), "{n}") }
            assert_eq!((pick(&mut f, &[on("Chrome"), off(APPLE)], 5.8), f.away), (Some("Chrome"), false));
            // and then it is closed
            assert_eq!((pick(&mut f, &[off(APPLE)], 7.0), f.away), (None, true));
            assert_eq!((pick(&mut f, &[off(APPLE)], 11.0), f.away), (Some(APPLE), false));
        }
        // another choice is not held up
        let mut f = Follow::default();
        f.turn("Chrome", 0.0);
        assert_eq!(pick(&mut f, &[on("Chrome"), off(APPLE)], 1.0), Some("Chrome"));
        f.turn(APPLE, 1.5);
        assert_eq!(pick(&mut f, &[off(APPLE)], 2.0), Some(APPLE));
    }
    #[test] fn a_film_is_not_a_song() {
        let player = "Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic";
        let film = || Open { video: true, ..on(player) };
        let mut f = Follow::default();
        assert_eq!(pick(&mut f, &[film()], 0.0), None);
        assert_eq!(pick(&mut f, &[on(player)], 1.0), Some(player));
        f.stay = Some(player.into());
        assert_eq!(pick(&mut f, &[film()], 2.0), Some(player));
    }
    #[test] fn with_nothing_to_play_it_is_the_one_that_was_on() {
        let running = |names: &[&str]| MUSIC.iter().map(|m| names.contains(&m.name)).collect::<Vec<_>>();
        let mut f = Follow::default();
        assert_eq!(f.idle(&running(&[])), None);
        assert_eq!(f.idle(&running(&["Spotify", "Apple Music"])), Some((APPLE, "Apple Music")));
        f.last = Some("Spotify.exe".into());
        assert_eq!(f.idle(&running(&["Spotify", "Apple Music"])), Some(("Spotify.exe", "Spotify")));
        assert_eq!(f.idle(&running(&["Apple Music"])), Some((APPLE, "Apple Music")));
        f.stay = Some(APPLE.into());
        assert_eq!(f.idle(&running(&["Spotify", "Apple Music"])), Some((APPLE, "Apple Music")));
        // a browser that was on says nothing about music apps
        f = Follow { last: Some("Chrome".into()), ..Default::default() };
        assert_eq!(f.idle(&running(&["Spotify"])), Some((SPOTIFY, "Spotify")));
    }
    #[test] fn at_first_it_goes_back_to_the_last_one() {
        let mut f = Follow { last: Some(SPOTIFY.into()), ..Default::default() };
        assert_eq!(pick(&mut f, &[off(APPLE), off(SPOTIFY)], 0.0), Some(SPOTIFY));
        let mut f = Follow { last: Some(SPOTIFY.into()), ..Default::default() };
        assert_eq!(pick(&mut f, &[on(APPLE), off(SPOTIFY)], 0.0), Some(APPLE));
        let mut f = Follow { last: Some(SPOTIFY.into()), ..Default::default() };
        assert_eq!(pick(&mut f, &[on(APPLE), on(SPOTIFY)], 0.0), Some(SPOTIFY));
    }
}
