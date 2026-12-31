# How Aloud follows a player

[Guide](README.md) / [Desktop](desktop.md) / Native players and lighting / [Words and timing](words.md)

Another app plays the recording. On a Mac that is Apple Music, on Windows it can be any player that Windows’ own media controls show. Aloud needs three different answers from it.

- **What is playing, and where?** Both helpers report the track and a timestamped position. This is enough for the lyric clock, including on a Mac with no audio capture.
- **Did the player move when I dragged the dial?** macOS exposes a writable position. Most Windows players accept a position through the media controls. Apple Music there can appear to accept one while the recording keeps playing at the old position, so Aloud moves a specific control in its window and checks the result.
- **How hard did the beat hit?** Six looks can ask Windows for live levels. Losing this input changes the texture of the movement. The words still keep time.

The [room lights](#how-signalrgb-follows-the-score) use a fourth path. They follow the score in Electron’s main process, so they work with the window hidden and the audio meter off.

[Protocol](#the-process-boundary) / [Mac](#two-ways-to-recognise-a-song-on-macos) / [Windows](#choosing-a-session-on-windows) / [Timing](#recovering-the-fraction-of-a-second) / [Seeking](#a-seek-from-419-to-49-seconds) / [Audio](#from-samples-to-motion) / [Lights](#how-signalrgb-follows-the-score) / [Build and diagnosis](#building-and-checking-the-helpers)

## The process boundary

[The Node bridge](../src/main/player/index.ts) starts one executable with three pipes. It chooses `players/bin/player-mac` on Darwin or `players/bin/player-windows.exe` on Windows and hides the Windows console. With no matching executable configured on another platform it returns without spawning. A trusted `ALOUD_PLAYER` environment override runs through a shell, which lets a developer substitute [the simulator](../tools/pretend.mts).

One JSON object occupies each line of the [player protocol](../players/README.md). This makes the protocol easy to inspect in a terminal and lets both native programs evolve independently of Electron’s native module ABI. A native add-on could pass buffers and callbacks directly. Here there is a second process to package, and artwork grows by roughly a third in base64, but the operating system can terminate a failing helper without taking down the window.

| Direction | Example or message | Meaning |
| --- | --- | --- |
| Helper → main | `{"type":"state","state":"playing","name":"Example","artist":"A","album":"B","dur":180,"pos":12.4,"at":1766650000123}` | Position and duration are seconds. `at` is the Unix millisecond instant at which the position applies. |
| Helper → main | `art` with `name`, `artist`, `data` | Base64 image, asynchronous to the state stream. |
| Windows → main | `from`, `app` and `can` in a `state` | The player’s id and name, and whether it can be moved, moved only to whole seconds, or skipped. |
| Windows → main | `players` with `list`, `icon` with `id`, `size`, `data` | Everything that is open, for the picker, and the picture of each. |
| Main → Windows | `{"cmd":"follow","stay":null,"last":null}` | Which player to stay with, if any. Sent to every helper that starts. |
| Main → Windows | `{"cmd":"turn","to":"id"}` | Go to this player, and move the music there. |
| Windows → main | `"waiting":true` in a `state` | The song says it plays but can’t be heard yet. `pos` stands still until it can. |
| Main → helper | `{"cmd":"toggle"}`, `next`, `back`, `open` | Playback commands and an explicit launch request. |
| Main → helper | `{"cmd":"seek","at":49,"id":7,"name":"Example","dur":180}` | Here `at` means **seconds into the song**. The Mac reads the target, Windows also uses the identity checks. |
| Windows → main | `{"type":"seek","id":7,"ok":true}` | Result of the matching request. |
| Main → Windows | `{"cmd":"meter","on":true}` | Start or stop sending levels. |
| Windows → main | `{"type":"level","value":0.4,"low":0.4,"mid":0.2,"high":0.1}` | A peak-only source omits all three band fields. |

A position without a timestamp would drift with the time spent reading metadata, scheduling threads and delivering messages. A playing report of 12.40 s that arrives 80 ms after measurement should already read about 12.48 s. A paused report should still read 12.40 s. [The page clock](../src/shared/clock.ts) handles that last leg.

Both helpers normally check every 250 ms during playback, 500 ms on pause and one second otherwise. Windows checks every 15 ms while it listens for a start. Notifications can wake them sooner. Playing states go out on each check. Other states are sent on a change to state, title, artist or position, plus a heartbeat after five seconds. Album and duration alone do not force a paused update. Closing stdin ends either helper.

The bridge parses stdout with Node’s `readline`, ignores JSON syntax errors and dispatches by `type` on an `EventEmitter`. It trusts the helper’s schema. Stderr becomes `trouble`. A shared guard handles the child’s error and exit events once. Restarts begin at 500 ms, double to 15 s and reset after a run longer than 20 s. Before any child has produced parseable output, a failure also emits the synthetic state `broken`. The `spoke` flag survives restarts, so a later crash can leave the last state visible during recovery. Commands sent during downtime are dropped. [Main](../src/main/main.ts) repeats which player to stay with and reissues an active meter request on restart. Shutdown sets `over`, ends stdin and kills the child, suppressing retries.

## Two ways to recognise a song on macOS

[The Swift helper](../players/mac/player.swift) uses AppKit and ScriptingBridge. A detached thread reads commands, the main run loop receives notifications, and a serial dispatch queue owns the reads, writes and replacement timers. This keeps two polls from racing one another. A slow Apple event can still hold up other work on that queue.

1. Check `SBApplication.isRunning` before asking Music for data. Only `open` explicitly launches it through `NSWorkspace`. A failed Apple event with code `-1743` while reading state produces `denied`. The app’s access action opens the Automation privacy pane.
2. Decode the four-byte state codes. `kPSS` and zero mean stopped, `kPSp` means paused, and other nonzero values follow the playing path.
3. Prefer `currentTrack` for title, artist, album and duration. For tracks outside the library the name can be missing. The latest `com.apple.Music.playerInfo` distributed notification supplies a fallback, with `Total Time` converted from milliseconds to seconds. A notification schedules another read after 20 ms. The stored fallback can briefly describe the previous song.
4. Read `playerPosition` between two wall-clock samples. The midpoint, `(beforeSeconds + afterSeconds) × 500`, estimates the measurement instant in milliseconds. A timestamp taken at the end would charge all the time spent waiting on Music to the song.
5. Try up to six times per title/artist change to read the first artwork, first as raw data and then as TIFF from an `NSImage`. Draw it to a 96 × 96 RGBA bitmap and send a PNG. This lightweight picture gives Aloud colours quickly. Main can separately obtain a larger matching image.

The transport calls are `playpause`, `nextTrack`, `backTrack` and a write to `playerPosition` for a fractional seek. The next read is scheduled after 30 ms. There is no Mac seek acknowledgement. The next position reports reconcile the page’s optimistic jump. Polling alone would miss the fallback metadata and delay a change of track. Notifications alone would leave the page without regular evidence of drift.

## Choosing a session on Windows

[The Rust entry point](../players/windows/src/main.rs) initialises multithreaded WinRT and requests the Global System Media Transport Controls session manager. Windows has its own idea of a current session, which can be a browser tab or a video call. Aloud lists every session and chooses for itself in [`apps.rs`](../players/windows/src/apps.rs).

A table names the apps that are only there for music, such as Apple Music, Spotify and TIDAL, and how their application IDs begin. **Whatever they play is a song, so they are followed without asking.** The one that started last wins. A stop shorter than 1.5 s counts as the space between two songs, so it neither gives the place away nor makes a new start. Music videos are passed over. Everything else, browsers above all, is offered in the list and followed only if somebody chooses it. A choice holds until a music app starts after it, so an app that simply went on playing doesn't take it back. With auto-switch off there is one player to stay with, which comes before all of this for as long as it is open.

Choosing a player moves the music. The new one is asked to play first, and only if it accepts is the old one paused, so a player that can't start doesn't leave silence. With nothing playing, only the view changes. An app that starts by itself never pauses another.

[`roster.rs`](../players/windows/src/roster.rs) keeps that list on a thread of its own, once a second. [`shell.rs`](../players/windows/src/shell.rs) asks the Start menu for names and icons. What the players in the list are playing goes to the window and nowhere else. Only the song that is followed is looked up.

A browser has one session for all its pages, and it disappears for a moment between two videos. One that somebody chose is waited for for `AWAY = 5.0` s before Aloud looks elsewhere. A music site that was installed as an app, such as YouTube Music, has an id of its own and counts as a music app if its name is on a short list.

### A song in the title of a video

A browser gives the title of the video and the name of the channel, such as `Patola Video Song | Blackmail | Irrfan Khan & Kirti Kulhari | Guru Randhawa` by `T-Series`. The album is never there. [`web.ts`](../src/main/web.ts) makes a song of that, and keeps what it was called in `said`, because covers, seeks and the next report still go by it.

- Brackets are put away first, then words about the video are taken off, then quotes and dashes decide which half is the title. Everybody named anywhere becomes a credit. If the halves could be the other way around, `other` has that reading. `guess` says that the artist may be a film.
- [The search](words.md#a-video-is-not-a-record) can accept a record under any of the credits. If the title left the artist open, the records decide what the page shows.
- Shorter than 61 s is an advert or a clip. A longer advert is shown by its own title, because nothing Windows reports tells it apart. The song before it is shown as paused where it was, and goes on when it is back.
- Over 15 minutes, without an artist, or called a trailer, an episode or the like, it is shown by its own title and nobody is asked about it.
- The picture is a still of about 150 pixels, so a cover from Apple’s catalogue is used as soon as there is one.

Titles have no rules. This was written against 204 videos of a song’s length from YouTube searches, then tried on 164 it hadn’t seen, songs or not. 120 of those got timed words and 5 got words without times. One was wrong, a trailer with the name of a song. What it had missed for a reason, such as 【】 around a title, was put right afterwards. [Its tests](../test/web.test.mts) have one title of each kind.

- Without a session to follow, one Tool Help process snapshot a second distinguishes a music app running with nothing selected (`stopped`) from none running (`closed`). If several are running, the one to stay with comes first, then the one that was followed last. A toggle with a music app already open but no session brings it forward. `open` uses Explorer’s AppsFolder route for the player to stay with, the last one a song came from, or the first music app that is installed.
- Media, playback and timeline events wake the main loop via a Rust channel. The loop waits 15 ms after a change and drains queued events so a burst can share one read. Commands, seek completions and stdin closure travel on the same channel. Slow slider operations and metering have their own threads.
- `Changing` and `Opened` reuse the last known playback state when available. A newly opened session defaults to paused. An empty title yields stopped. A failed session read retries in 200 ms.
- If artist is empty, use album artist. For Apple Music, [`part`](../players/windows/src/hand.rs) splits the first spaced em dash in `Artist — Album` when album is absent. With an explicit album it removes only a matching suffix. An artist name containing that separator is ambiguous.
- Duration is timeline end minus start. Position is also relative to start. A missing or nonpositive rate defaults to 1. The helper bounds its estimated position by the duration when known.
- The thumbnail arrives as bytes from a WinRT stream. Identical bytes during the first 2.5 s of waiting might be the previous cover, so Aloud waits before accepting them. This also delays legitimate same-album repeats. Read errors give up after six seconds of waiting. An empty successful read follows a separate retry path.

The helpers use title and artist for several local decisions. Main also compares duration within one second when identifying a track. Its artwork receiver checks title and whether a sharp cover already exists. None of these is a catalogue ID. Two recordings with the same name can challenge the handoff.

## Recovering the fraction of a second

This section is about Apple Music. The other players are in [`plain.rs`](../players/windows/src/plain.rs). They give a position and the moment it was written down, both to a fraction of a second, and Aloud adds the time that has passed since. The rest of that file is for players that leave something out: a new title that arrives before its position, a pause without a new position, a missing timestamp, or whole seconds.

[`Hand::at`](../players/windows/src/hand.rs) is the most consequential piece of Windows-specific timing. The source records Apple Music reporting a **floored whole second about every 1.026 s** on the measured system. Reading the same value four times a second gives four copies of the same observation. Treating each copy as new would keep pulling the display backwards.

Windows time is in 100 ns units. Subtract `116444736000000000` ticks from the absolute write timestamp to move the epoch from 1601 to 1970, then divide by ten million. The helper remembers when it first saw each distinct pair of position and write timestamp. If the timestamp is over a day old or more than a second in the future, it substitutes that first observation time.

For fractional reports the running estimate is simply `p + (now − written) × rate`. Once a fractional position appears, this path remains active for that song. For whole seconds, let `w` be write time, `p` the reported second, `r` playback rate and `s` the inferred time when playback was at zero.

```text
p ≤ (w − s) × r < p + 1
w − (p + 1)/r < s ≤ w − p/r
```

At normal speed, seeing 20 at time 100 puts the start in (79, 80]. The first estimate is the midpoint, 79.5. Seeing 21 at 101.026 still allows that estimate. Later, 28 at 108.97 followed by 30 at 110.01 confines the start to (79.97, 80.01]. **A skipped integer is useful information.** It locates the boundary much more precisely than either sample alone.

The implementation stores one estimate and a pending early report. It moves the estimate just far enough to satisfy a nearby observation. A report implying that playback is ahead can be spurious, so a second such report more than 800 ms later is needed to advance it. A report implying playback is behind can constrain it immediately. A large discontinuity starts a fresh estimate. The recorded traces in the same file exercise these asymmetries.

Three exceptions matter in normal use.

- **A new title with old numbers.** If the pair is still the previous song’s, or the write time predates the change by over 1.5 s, count from the change, allowing for the measured report lag. This keeps a new track from opening at the old track’s outro.
- **A pause between integers.** Keep a compatible previous fraction or project the estimated start to the pause timestamp and clamp inside the reported second. Resume from that held value while Windows is still returning the pause report.
- **A start and a confirmed seek.** The regular reports run 1.00 to 1.08 s behind the sound, measured over six songs. The helper subtracts that once, as `BEHIND = 1.0` s, so the position it sends is where the sound is. Reports written in the first `DEAF = 0.9` s after a start say nothing about it and are skipped. After a seek the new place is heard about `REST = 0.15` s later, if it is loaded.

### Listening for the start

Apple Music names a new song before it can be heard, and a seek into a part that isn’t loaded is silent for 0.6 to 3.4 s. Whole seconds can’t tell when that silence ends. `Ear` in [`meter.rs`](../players/windows/src/meter.rs) reads the peak level Windows keeps for Apple Music, on its own thread and only while `Hand` is waiting for a sound. The main loop then checks every 15 ms. The song stands still until the level rises, and starts counting from that moment. Meanwhile the state says `playing` with `waiting: true`, and [the page clock](../src/shared/clock.ts) and the room lights hold still.

A song that follows by itself is already playing when its name arrives, so it starts `LEAD = 0.07` s before that. A song that opens in real silence gives no sound to wait for. A report of one second or more, or a seek that has moved past its target second, ends the wait instead.

[Every song](../WINDOWS.md) defaults to zero and is there for speakers and headphones that are late. Moving it 0.2 s later saves `shift = 0.2`. The page subtracts that value while playing, so a position of 49 s is displayed at 48.8 s. A paused position is already the requested position. Before the helper made up for the late reports, people set that second by hand under the name `sync`. [Settings migration](../src/main/settings.ts) keeps only what goes beyond it. The separate **This song** offset adjusts timed words. The Rust estimate can use a rate from Windows, but the wire carries no rate and the page extrapolates at 1× between reports.

## A seek from 41.9 to 49 seconds

This too is about Apple Music. The other players are asked through the standard position call when they say they support it, with fractions of a second. Aloud then waits up to three seconds for the reported position to follow. If a player says it can’t be moved, the timeline shows the position and doesn’t take the pointer.

The comment in [`seek.rs`](../players/windows/src/seek.rs) records the reason for UI Automation. Apple Music reported `IsPlaybackPositionEnabled = false`, yet the standard call could report success without moving playback. The slider worked even with the window minimised.

The same automation call would also give Apple Music the keyboard, which brings the taskbar over an Aloud in full screen. `SetAutoSetFocus(false)` in the worker prevents that.

1. [The dial](../src/page/dial.ts) previews reachable whole seconds on Windows, capped at `floor(duration − 0.5)` for ordinary tracks. [The page](../src/page/app.ts) jumps immediately and issues a monotonically increasing request ID. Main checks the song key and target, then sends the title and duration with the request.
2. Rust supersedes the previous request with a negative answer, increments its own turn counter and queues a job. The worker drains queued jobs to the newest one. An already running OS call can finish, but a stale result cannot confirm a newer turn.
3. The worker checks for a playing or paused session, matching title, positive duration within 1.5 s of the request and a target inside the track. It rounds to a usable second. The first of them finds the slider and keeps its UI Automation range pattern for the next, because finding it takes a moment. Nothing in Apple Music’s window is looked at before that. Up to 0.2.2 the worker searched the whole window as soon as Aloud started.
4. It takes the first slider with automation ID `LCDScrubber` under the player processes’ own windows, and that has to be enabled. `EnumWindows` gives those windows. UI Automation could look for them too, but it asks every window on the desktop whose it is. The search also ends at the first list, without going into it. Apple Music’s lists appear to put all their rows together again for every row a search steps over. A frozen Apple Music was caught doing that for a search from outside, just after Aloud started. The bar with the slider comes before the page and its lists. Immediately before writing, it checks the song again, rejects a read-only range, requires a minimum of zero and checks the maximum against duration within 1.5 s. If the slider path fails, the standard playback-position call is tried only when the session advertises support.
5. Every 50 ms for up to 1.5 s it reads back the slider or timeline. A reading must lie between target − 1.1 s and target + elapsed + 1.1 s. Four consecutive matches and over 250 ms elapsed are required, followed by another track check. A [recorded trace](../players/windows/src/hand.rs) shows why a single read is unsafe. The slider can show 49, then 41, then 49 again.
6. While waiting, Rust suppresses normal state reads for up to six seconds. On success it uses the time of the write, sets `start = when + REST − target` and ignores reports written before the sound was there. If nothing is heard, the song stands at 49 until it is. A paused seek holds 49, and listens again when it plays.

Main’s timeout is **3.5 s**, earlier than the helper’s six-second limit. A failed matching request restores the page clock from the last state and shows a message. A late native success can still become visible via subsequent normal reports. An acknowledgement confirms the control’s observed position, with tolerance. It cannot establish the exact instant the speakers changed. Keeping the Apple Music window open is an operational dependency until a reliable media-session seek is available.

## From samples to motion

[The look registry](../src/stage/looks/index.ts) marks Inkwell, Dust, Melt, Sleeve, Iris, Slipstream and Silk with `hears`. The page asks for the meter only while one is showing, playing, visible to the document and outside reduced motion. Main forwards that request on Windows. The helper also gates on its own playing flag. On pause or disable it releases capture and emits a final zero if it had been sending sound.

### The Windows meter

[`meter.rs`](../players/windows/src/meter.rs) looks for the program that makes the sound every three seconds: `AMPLibraryAgent.exe` for Apple Music, the app’s own main process for the others. Players that aren’t in the table of music apps are never listened to. [`bands.rs`](../players/windows/src/bands.rs) opens WASAPI process loopback for the selected PID and its children. It requests shared, event-driven, 48 kHz stereo float samples with a 20 ms buffer. The raw samples pass through memory in the helper. The helper sends only numbers to Electron. This path needs neither a microphone nor a recording of the whole desktop.

1. Average left and right, replace non-finite values with zero and feed each sample into three pairs of second-order Butterworth high-pass and low-pass filters. Their ranges are 30–150 Hz, 150–2,000 Hz and 2,000–10,000 Hz. Opposite-phase stereo content can cancel in the mono average.
2. Compute each band’s root mean square amplitude over 800 frames, giving 60 updates per second. Smooth rises with a 15 ms time constant and falls with 180 ms. Silent packets and 50 ms waits without samples feed zeros through the same filters.
3. Publish the three floats as atomic bit patterns. A separate thread reads them about every 22 ms, limits them to 0–1, rounds to four decimals and sends the largest as `value`. The visual only needs the latest levels. There is no audio queue to drain across the process boundary.

If process capture fails, `IAudioMeterInformation` provides a peak per session of the followed app across active render devices. The maximum goes out roughly every 33 ms to three decimals. Two seconds of silent bands while a peak is present triggers a 30 s retry delay, as does failure to start capture. An ended capture thread gets a shorter retry. True silence alone is valid.

These three filter pairs give inexpensive amplitude envelopes. An FFT would support finer spectral effects at the cost of choosing a window, overlap and frequency bins. The peak fallback loses frequency separation but can still drive a pulse.

### Why a quiet recording can move as much as a loud one

[`makeEars`](../src/page/ears.ts) maps `low` to bass and fills missing bands from `value`. It rejects negative or non-finite inputs and resets on song change. Each band has a slowly decaying reference peak and two smoothed values.

```text
top    = max(sample, 0.012, oldTop × exp(−dt / 9))
target = clamp01(sample / top) ^ 1.25
level  = 0.45 × bass + 0.40 × mid + 0.15 × high
attack = clamp01((bass − slowBass − 0.12) × 2.4)
```

The fast value follows the target with 16 ms attack and 150 ms release, snapping after a gap of at least 200 ms. A 350 ms baseline separates a new bass accent from sustained loudness. The strongest recent attack decays over 160 ms. These are reactive accents, without a tempo or beat-grid estimate.

After 350 ms without valid input, `live` becomes false. [`frameFor`](../src/stage/looks/frame.ts) then offers pulses tied to line and word starts or a slow oscillation during title scenes. Individual looks can use `live` to choose their own fallback. Scrub previews and reduced motion receive quiet values. This also explains why a Mac can show all six effects without a native audio stream.

## How SignalRGB follows the score

[Setup instructions](../README.md#signalrgb-on-windows) cover installing the [LightScript](../src/signalrgb/Aloud.html) into SignalRGB. Lighting defaults off. The documented target is Windows, though the sender itself is platform-independent. The Prism lighting switch lives in the effect and works separately from the Prism typography look.

[The sender](../src/main/lighting.ts) maintains its own clock from player reports, resets it on a key change and applies global and track offsets. The page supplies three ground colours from the cover palette and a reduced-motion flag. Main validates the current key and 18 lowercase hex digits. It builds a [score](../src/stage/kinetic/score.ts) from [timed voices](../src/shared/timing.ts) or a title alone and refreshes it when the lyrics object changes. A hidden renderer can stop drawing while main continues sending updates.

Every 100 ms the sender can POST a snapshot to `http://127.0.0.1:16034/canvas/event?sender=Aloud&event=…`. There is one in-flight request at most, redirects are rejected, the timeout is 450 ms and failures pause attempts for three seconds. This drops stale frames instead of building a backlog. Idle is best effort on loss of playback, an invalid song or palette, or disable.

| Snapshot positions, zero-based | Payload |
| --- | --- |
| 0–17 | Three RGB colours, rotated so the current scene’s paper comes first |
| 18–19 | Phrase onset, rising over 200 ms and falling over 900 ms after the first 220 ms |
| 20–21 | Largest active word sustain, using measured release where available |
| 22–23 | Active backing voice, either 00 or ff |
| 24–25 | Sine phase with speed varied by the song seed |
| 26 | Direction digit `seed % 4` |

Reduced motion keeps the palette order fixed and sends `00000080` for movement. The event carries no lyric strings, title, identifier, artwork bytes or audio. The effect accepts sender `Aloud` and the specified shape or `idle`. This is local message filtering, without authentication.

[The effect](../src/signalrgb/effect.ts) computes a 64 × 40 tile on the CPU and scales it over the 320 × 200 layout. SignalRGB 2.5.86 renders effects with Ultralight, which has no WebGL. A frame took about 0.3 ms there. Cues are smoothed with a 150 ms time constant. On `idle` or after 1.6 s without contact it fades to black with a 480 ms time constant. Default brightness is 65%.

### Why coral used to look white

Two things washed the colours out, and each has its own fix.

**A screen value is not an LED value.** sRGB bends its numbers to suit the eye, while an LED’s light is proportional to the number it gets. Sent unchanged, a coral cover’s `#ff8f6a` shines like `#ffc5ad` on a screen. `solid` converts to linear light first, which gives 255, 70, 37. It then takes out part of the grey, set by **Colour depth**, and scales green and blue by FastLED’s 255, 176, 240 for a typical strip.

**Coral plus teal plus blue is white.** The old effect added the three papers together. `choose` now gives each point one paper at one brightness, with a dark seam where two meet. When the paper changes, a point blinks through dark for about 80 ms, so nothing crosses over grey. White paper stays white. Black paper borrows the song’s loudest colour at 30%.

### Where the light goes

- **Wash** is the default. One of four directions, a travelling highlight and an opposing reply.
- **Prism lighting** warps a travelling beam, adds a ring for sustained words and sends a counter-wave for backing vocals.
- **Matching fans** replaces both. Fans on a splitter all receive the same data, so no software can tell them apart. The effect uses what one fan has: a position round its ring and, with **Two rings**, a centre and an edge. The centre keeps to one colour because frosted plastic would blur two of them to white. Outside the fan the edge is unrolled, so what circles it runs on along the strips and keys.

| Cue | On matching fans |
| --- | --- |
| Line starts | A burst from the centre to the edge and out into the room. The direction flips |
| Current paper | Picks a pair of moves, and lines alternate between them. A chorus that returns to its paper gets its moves back |
| Held word | The edge closes into a full ring and slows down |
| Backing voice | A comet in the third colour runs the other way |
| No new line for 6 s | The next move starts by itself |

SignalRGB also offers `engine.audio.level`. On the PC this was measured on, its frequency bands were empty and the loudness followed the beat only slightly better than chance, so jumps in it give a small push and nothing depends on them. Pushes are at least 340 ms apart to stay under three flashes a second. Reduced motion shows a steady glow. The effect recognises it by four snapshots in a row with the movement `00000080`.

Sending cues lets the effect move at its own cadence and map one continuous field onto the configured devices. Streaming the app canvas would couple lighting to display frame rate, resolution and visibility.

## Building and checking the helpers

[Packaging](../tools/pack.mts) selects the checked-in executable for the target platform and leaves it unpacked. It does not compile the helpers or verify that a binary matches the current source. A source change needs a rebuild before the running app will exercise it.

| Task | Where and how |
| --- | --- |
| Rebuild the Mac helper | On macOS, `npm run player:mac` invokes [build.sh](../players/mac/build.sh). Optimised Swift 5 mode targets macOS 13 for arm64 and x86_64. `lipo` merges the slices and `codesign -s -` applies an ad hoc signature. The standard Mac release packages the arm64 Electron app. |
| Rebuild the Windows helper | On x64 Windows with Rust and Visual Studio C++ tools, `npm run player:windows` runs [the build wrapper](../tools/player-windows.mts). It statically links the C runtime, remaps local paths and copies the release binary. [Cargo.toml](../players/windows/Cargo.toml) selects Rust 2021, Windows bindings, JSON, size optimisation, LTO, stripped symbols and abort on panic. |
| Exercise platform-independent timing | From the project root on a Unix shell, run `scratch=$(mktemp -d)` then `rustc --edition=2021 --test players/windows/src/hand.rs -o "$scratch/hand" && "$scratch/hand"`. The 18 tests include recorded report sequences, paused and running seeks, metadata parsing and base64. `apps.rs` and `plain.rs` need no Windows either. |
| Exercise the native filters and message formatting | On Windows, `cargo test --manifest-path players/windows/Cargo.toml` also includes tests for tones at 70, 600 and 5,000 Hz, decay to silence and serialised levels. |
| Check the JavaScript side | Run `npm run build && node --test .compiled/test/clock.test.mjs .compiled/test/seeking.test.mjs .compiled/test/looks.test.mjs .compiled/test/lighting.test.mjs`. [Lighting tests](../test/lighting.test.mts) run the actual inline script in a Node VM with simulated canvas and time. They exercise fallback and fade without a real device. |

For a Windows report that a track is missing, start with [the raw diagnostic](../WINDOWS.md#if-something-is-off). `player-windows.exe --raw` prints **all** media sessions once per second, including ignored ones. Check the application ID, reported time and age, end time, title and artist before investigating lyric matching. The raw output can contain private media titles. In normal mode the executable prints only the protocol. A named track with no duration can eventually get main’s provisional 600 s duration, which makes matching by length unreliable.

To isolate UI behaviour, [`pretend.mts`](../tools/pretend.mts) accepts a JSON array of tracks and serves commands on `127.0.0.1:9444`. Tracks with an `app` are spread over several players to choose from. It models playback and seeking, but emits no real levels. The portable tests and simulator cannot verify a particular Music build’s Automation permission, slider ID, loopback support or the device layout in SignalRGB. Those require the corresponding host.

[Continue with words and timing](words.md) / [Guide](README.md)
