<img src="build/icon.png" width="88" alt="Aloud’s icon">

# Aloud

Aloud shows the lyrics to the song you’re playing, in Apple Music on a Mac and in Apple Music, Spotify and other players on Windows. It plays nothing itself. The words light up as they’re sung, in colours from the album cover. [Try the looks in your browser](https://aloud.alen.is).

![Eight looks: Prism, Dive, Stretch, Liquid, Trails, Paper, Inkwell and Dust, in English, Korean, Japanese and Arabic](docs/looks.jpg)

## Get it

You need Apple Music on a Mac or a player that Windows knows about on a PC. Get Aloud from the [releases page](https://github.com/AlenVelocity/aloud/releases/latest).

**Updates.** Starting with 0.2.0, Aloud checks GitHub when it opens. If a newer version is available, choose **Update and restart** to download, verify and install it, or **Later** to wait until the next launch. Your settings and saved lyrics stay in place. Older copies need one last manual install. [What changed in 0.2.1](docs/0.2.1/notes.md)

**On a Mac** with Apple silicon and macOS 13 or later, run this in Terminal:

```sh
curl -fsSL https://aloud.alen.is/install.sh | sh
```

[The script](site/public/install.sh) downloads the latest release, checks it, puts it in Applications in place of any older Aloud, and opens it. macOS will ask if Aloud may control Music. Allow it, or Aloud can’t see what’s playing.

You can also download `Aloud-x.y.z-mac-arm64.zip` yourself, unzip it and move Aloud to Applications. macOS blocks it the first time, because it isn’t signed with an Apple developer account. Open it once, then go to System Settings, Privacy & Security, scroll down to Aloud and press **Open Anyway**.

**On Windows**, 64-bit, download `Aloud-x.y.z-windows-x64.zip`, unzip the whole folder somewhere it can stay and run `Aloud.exe`. It isn’t signed either, so Windows may warn you. Press **More info**, then **Run anyway**. [WINDOWS.md](WINDOWS.md) has the rest, including what to do if the words are late.

### Build it yourself

You need [Node](https://nodejs.org) 24. The small programs that read the players are in the repository already, so there is nothing to compile.

```sh
git clone https://github.com/AlenVelocity/aloud.git
cd aloud
npm install
npm run pack
```

That makes `dist/Aloud-darwin-arm64/Aloud.app` on a Mac and `dist\Aloud-win32-x64\Aloud.exe` on Windows. A copy you built on your own Mac opens without the warning. On an Intel Mac this is the only way to get one, and nobody has tried it there yet. `npm start` runs Aloud without packing it.

## Players

On Windows, the name beside the artist is the player the song comes from. Press it to see everything that is open.

- Choose another one and the music goes along: the one that was playing stops, and the new one goes on with the song it has. If nothing is playing, nothing starts.
- **Auto-switch** goes to a music app as soon as you start it. It knows Apple Music, Spotify, iTunes, TIDAL, Deezer, Amazon Music, Qobuz, YouTube Music, foobar2000, MusicBee, Media Player and a few more. Turn it off and Aloud stays with the player that is on until you choose another.
- Browsers and other apps are in the list too, but Aloud only goes to one if you choose it, because a browser plays all sorts of things.

### Songs in a browser

Choose your browser in the list and Aloud follows whatever plays there: YouTube, YouTube Music, or any other site that shows up in Windows’ media controls. It finds the song in the title of the video, waits while an advert plays, and goes on with the next one.

- While a browser is chosen, the titles of what plays there are looked up like any other song. Clips of a minute or less, anything over 15 minutes, and trailers and episodes are not.
- A music video is often longer than the record. If the words were timed for another cut, Aloud says so. Press / when the singing starts, and it remembers the place for that video.
- For a live version or a cover the words are there to read, but nobody has timed them.
- Aloud never listens to a browser, because that would be every page at once. The looks that move with the music follow the singing there.

Play, skip and the timeline work on the player you see. Buttons it has no use for are hidden. A player has to show up in Windows’ own media controls, next to the volume, or Aloud can’t see it either.

On a Mac Aloud follows Apple Music.

## Keys

| Key | Does |
| --- | --- |
| Ctrl+Alt+L, anywhere | show or hide, without taking the keyboard |
| space | play or pause |
| left, right | 5 seconds back or forward. With shift: previous or next song |
| , and . | words earlier or later by 0.1 s, remembered for that recording |
| / | the singing starts now: moves the first line here |
| r | romaji: off, below the original, or on its own |
| l | open the menu |
| p | choose a player, on Windows |
| s | every version of the lyrics, or back |
| c | save a clip, or back |
| m, shift+m | next or previous look |
| k | switch to the Lyrics page, or back |
| v | switch to one of the picture looks, or back |
| + and − | more or less energy, for the looks that use it |
| f, or a double click on the cover or background | full screen |

Hover over the timeline to see the time and the line there. Drag to look through the words. Hold Shift for finer control. Release to jump or press Escape to cancel.

Click a line to go there. Scroll to read ahead. Click Back to song or press Escape to follow along again. Three dots mark a break in the singing.

If something else needs Ctrl+Alt+L, quit Aloud and change `shortcut` in `settings.json`. Leave it empty to turn it off. On a Mac the file is in `~/Library/Application Support/Aloud`, on Windows in `%APPDATA%\Aloud`. On a Polish keyboard, for one, AltGr+L is a letter.

In full screen, or while a look is on, the controls hide. Move the pointer to bring them back.

## Looks

The three dots beside the title open the menu. Rest the pointer on a tile to try it, and click to keep it.

- **Auto** picks one look for the verses, another for the hook and a picture for the long breaks. A song gets the same ones every time, and they only change where a line starts.
- **Lyrics** is the whole song, line by line.
- **Prism**, **Paper**, **Dive**, **Stretch**, **Inkwell**, **Liquid**, **Dust** and **Trails** are made of the words, so they need timed lyrics.
- **Melt**, **Sleeve**, **Iris**, **Slipstream** and **Silk** are pictures. They play under any song, and don’t show the words.

The colours come from the cover. Directions, shapes and layouts come from the song itself, so two songs in the same look differ, and a song looks the same every time it plays.

**Energy** goes from 0 to 20 and starts at 10. The line under it says what it does to the look you have on: how far the plates slide in Prism, how hard the words land in Paper, how far the grains fly in Dust. Dive, Stretch, Liquid and the Lyrics page set their own.

**Held notes** is in its place while Dive is on, and starts off. When a note is held long enough, the camera follows it through the word. It needs lyrics from Apple Music, or your own file, that say when each word ends. Clips do the same.

Aloud keeps one look for songs with words and one for songs without. Both apply to every song.

## Languages

A song is shown in the language it is sung in. Many have been filed in two languages, or translated, or spelled out, so Aloud weighs up what the title says, what Apple’s copy says, where the song comes from and what most people filed. A song called “Japanese ver.” gets the Japanese words, and the original keeps its own. If the only words around are in the wrong language, Aloud shows none.

**Romaji** in the menu has three settings. **Off** is the original alone. **Below** puts the same line in Latin letters under it. **Only** puts those letters in its place, where they are set, timed and moved like any other line. The row takes the name of what it does for the song: Romaji for Japanese, Romaja for Korean, Pinyin for Chinese, Jyutping for Cantonese, Latin for the rest.

Aloud spells out Japanese, Korean, Chinese, Cantonese, Cyrillic, Greek and the scripts of India on this computer. Arabic and Hebrew are written without most of their vowels, and Thai doesn’t show where its words end, so those three need a reading from Apple. The row is dimmed when there isn’t one.

## Second voices

Words in brackets are a second singer, in lyrics and in titles. Aloud drops the brackets and draws that voice differently from the lead, in a way that fits the look: outlined in Paper, in loose grains in Dust, in another metal in Liquid. If it is sung over the lead they share the screen. If it answers once the lead is done, it rings out behind it.

## Timing

Aloud uses word times where available. If the source only marks a line or bunches words at the end, the line lights together. A measured end lets Aloud hold a syllable. With reduced motion on, every look shows the settled line and nothing travels.

**Every song**, on Windows, moves the words of every song, for speakers or headphones that lag. To the right is later. **This song** moves just the current recording, and each version of its lyrics has its own value. Apple Music on Windows can only be moved to whole seconds, so the timeline snaps to them.

Aloud shows cached lyrics immediately. It rechecks older timing formats and revisits timed entries after two weeks, keeping the cached copy if the new result loses word coverage or differs substantially in wording. Imported timings stay local and take priority.

If the words are wrong or late, choose **Versions** in the menu. Every version of the song’s lyrics that Aloud can find plays along side by side, in the look you have on. The row at the top changes the look. Under each one is how it differs from the one in use. Click one to see it in the whole window, step through the rest with the up and down arrows, and keep one with **Use this**. Aloud remembers it for that recording and doesn’t replace it with anything else. To go back, use the one called Aloud’s pick.

For a recording with better timings on disk, choose **Use a file…** in the menu. Aloud reads absolute line and span times, including [AMLL background vocals](https://github.com/amll-dev/amll-ttml-db/blob/main/instructions/ttml-specification-en.md) marked `ttm:role="x-bg"`. Simultaneous starts and explicitly overlapping lines also get their own space. Aloud saves the parsed lyrics locally for that recording. **Undo** goes back to the lyrics Aloud found and keeps the original file.

## Clips

**Save a clip…** in the menu turns a few lines into a video, up to 30 seconds long. It opens with about 15 seconds from the line that is on. Choose other lines, a look, and tall for a phone or wide. The preview is what you get. It is saved as an MP4 at 60 frames a second, 1080 by 1920 or 1920 by 1080, with those lines in it and nothing around them. If the song pauses for long in between, its title comes up there, as it does in Aloud.

The speaker, or the space bar, plays those lines in your player along with the preview. When you stop, the song goes back to where it was.

That sound isn’t in the video, because Aloud never has the song, only the place it is at. There are two ways to add it. Put the song on where you post it, and start it at the second Aloud tells you, which is also in the file name. Or choose **Use a file…** if you have the song as a file, and it goes into the video. The speaker then plays the file, and **Timing** shifts the words if it starts sooner or later than the song in the player. Downloads from Apple Music are locked and can’t be used.

It is saved in the background from a copy of the song, so you can go on listening, skip or minimise Aloud meanwhile. If you cancel or quit there is no file.

## Sound

Dust, Melt, Sleeve, Iris, Slipstream and Silk move with the music on Windows, and so does Inkwell where nobody sings. The other looks follow the singing alone. While one of the seven is on screen and a song is playing, Aloud’s helper listens to the sound the music app is making and works out how loud the low, middle and high parts are. The sound stays in memory for that moment. It is never saved or sent, and no other app and no microphone is listened to. Browsers and apps that aren’t for music are never listened to, even when you choose one. If Windows doesn’t allow it, Aloud uses the single level Windows keeps for the music app.

On a Mac every look follows the song’s clock and its words.

## SignalRGB on Windows

The optional [Aloud effect](src/signalrgb/Aloud.html) ships in `resources/app/src/signalrgb`. Copy `Aloud.html` to the SignalRGB custom effects folder (normally `Documents/WhirlwindFX/Effects`), restart SignalRGB and select Aloud. Turn on **SignalRGB** in Aloud’s menu. It works with every look, and with songs that have no words. Select your previous effect to switch back.

The effect has its own [controls in SignalRGB](https://docs.signalrgb.com/developer/lightscripts/meta-tags-/):

- **Colour depth** decides how strong the cover’s colours are. At 0 they are the exact shades. Higher takes the white out of them.
- **Prism lighting** sends waves through the whole room.
- **Matching fans** is for fans on a splitter, which can only copy each other. Each one becomes a small stage of its own. Choose **Two rings** if its centre and edge light up separately, with the centre on the left half of the fan in your layout. Choose **One ring** for any other fan. Then set **Fan centre** and **Fan size** to where that fan is in your SignalRGB layout, which is 320 across and 200 down.

Lighting starts off. When enabled, Aloud sends colours and motion values to the [SignalRGB canvas event API](https://docs.signalrgb.com/developer/lightscripts/creating-dev-integrations/) at `127.0.0.1:16034`. The effect uses your existing device layout. The room follows phrase changes, held notes and backing vocals even with Aloud hidden. It fades to black on pause or loss of contact. The messages contain no audio, lyrics or song identifiers.

## Work on it

[How Aloud works](docs/README.md) follows one line from the player to the screen, then goes through the timing, languages, every look, the website and the release tools.

Use Node 24. Run `npm ci`, then `npm start`. `npm run build` compiles TypeScript into `.compiled/` and stages the assets. Start, test and package commands run it automatically. `npm run typecheck` checks the app, browser, tools, tests and lighting effect. `npm run watch` rebuilds during development. `npm test` runs the tests. `npm run pack` makes the app in `dist/`. `npm run release` makes both apps, the two files to hand out and their checksums.

- `players/` reads the players, with one program for Mac and one for Windows. [players/README.md](players/README.md)
- `src/main/` finds lyrics, spells them out, keeps settings, owns the window.
- `src/shared/` owns the clock, messages, languages and timing. The app and the page both use it.
- `src/page/` keeps time and holds the controls.
- `src/stage/` draws. [src/stage/README.md](src/stage/README.md) [src/stage/looks/README.md](src/stage/looks/README.md)
- `site/` is [the page](https://aloud.alen.is). It runs the looks from `src/`. [site/README.md](site/README.md)
- `tools/icon.mts` makes the icons from `build/icon.svg`. `tools/pretend.mts` stands in for the music app, so you can test without playing anything. `tools/drive.mts` talks to a running Aloud.

## Where the words come from

Apple Music keeps the lyrics it has shown in a cache on this computer. Aloud looks there first and only reads. It doesn’t sign in to anything or ask Apple for lyrics. Apple’s lyrics often time a whole line at once. If [LRCLIB](https://lrclib.net) has word times for the same line, Aloud uses Apple’s words with those times.

It looks there for a song from any player, so one you have had on in Apple Music has Apple’s words in Spotify too. If the song isn’t in the cache, the words come from LRCLIB. The bottom of the menu says which one you are reading. The cache is not a public interface, so an Apple Music update can break this. Aloud then carries on with LRCLIB. On Windows, Apple Music may only save a song’s lyrics once its own lyrics panel has been open.

Lyrics are kept in the app’s own data folder and nowhere else. Aloud sends LRCLIB and Apple’s public search the song’s name and artist, and nothing about you. If a song from Korea, Japan, China or somewhere else is filed in English, it also asks Apple’s shop there what the song is called.

## Licence

[MIT](LICENSE). The typefaces, dictionaries and libraries that come with Aloud have their own, all listed in [CREDITS.md](CREDITS.md). Aloud isn’t made by Apple or connected to it.
