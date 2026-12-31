# The desktop app, from a report to a frame

[Guide](README.md) / Desktop / [Native players and lighting](players.md)

![Aloud's Lyrics page with the Soundcheck demo at 7.55 seconds, the lead at left and a smaller reply at right](desktop.jpg)

This is the [same instant as the third Paper frame](README.md#start-with-one-moment), captured in an isolated Mac session using the simulator, local demo lyrics and the app icon as a stand-in cover. The time label rounds down to 0:07. In the renderer the clock reads 7.55 and the stage's accessible label reads “Hold this note / hold it”. The small voice has its own timing, position and size. The title and playback controls are DOM elements. The glowing cover light and lines behind them are WebGL.

[Startup](#starting-the-window) / [Messages](#the-messages) / [Song changes](#changing-songs-without-mixing-them-up) / [Artwork](#getting-a-cover-that-belongs-to-the-recording) / [Timing](#three-clocks-and-two-offsets) / [Drawing](#deciding-what-to-draw) / [Controls](#how-the-controls-are-drawn) / [Performance](#what-a-frame-costs)

## Starting the window

[main.ts](../src/main/main.ts) sets an optional `--data=folder` before taking Electron's single-instance lock. A second launch asks the existing process to show its window. `--quiet` opens without taking keyboard focus and skips restoring full screen. The global shortcut defaults to Ctrl+Alt+L. An empty shortcut disables it and a registration conflict is logged. The shortcut uses an inactive show and raises the window. In full screen the first toggle exits full screen.

The initial window is 80% of the primary work area width, capped at 1280, at 16:9 with a 480 × 300 minimum. Saved bounds must intersect a current work area with enough room to reach the controls. The code clamps position and size to that display. It remembers moves and resizes outside minimised, maximised and full-screen states. The Mac gets a hidden title bar with native traffic lights at (16,16). Windows gets a frameless window with custom buttons. The first 44 CSS pixels form a drag strip, with controls explicitly excluded.

Mac close hides the window, leaving full screen first when necessary. Windows close normally ends the process when the last window closes. A visible, playing, full-screen window requests a display sleep blocker. On quit, main stops the helper, turns off lighting, flushes settings and unregisters shortcuts. The View menu exposes reload and DevTools in development. A renderer crash causes a reload unless the app is quitting.

### Local resources and permissions

[scheme.ts](../src/main/scheme.ts) declares `aloud` before Electron is ready and serves it once ready. `aloud://app/page/index.html` has a standard, secure origin with fetch and streaming support. A root-relative import such as `/stage/index.js` resolves inside the same application. The handler maps page, stage, shared and tools into the compiled tree. Fonts and installed libraries resolve from the application root. Main adds the user-data films and covers roots. BudouX imports point into its module directory. Unmapped roots normally receive 404 and joined paths outside the selected directory receive 403. Files go through Electron's `net.fetch` on a local file URL.

This preserves browser module semantics and allows new artwork and user films to sit beside packaged resources without a listening HTTP server. The mapping exposes selected directory trees, including the packaged dependencies under lib. Its path check is lexical. It does not establish a trust boundary around symlinks or user-provided code.

The window uses sandboxing, context isolation, background throttling and no spellcheck. Main blocks new windows, navigation and ordinary permission requests. [The document](../src/page/index.html) defaults its content policy to no sources and allows its own scripts, fonts, connections, frames and images, plus local and inline styles. Provider requests run in main. macOS Automation permission concerns the native Music interaction and is distinct from a web permission.

[The preload](../src/main/preload.cts) exposes `window.aloud.on(callback)` and `window.aloud.say(type, data)` on one IPC channel. The listener strips Electron's event object. Main [validates each payload](../src/main/messages.ts), checks the sending web contents and dispatches recognised types. This is a small bridge, with validation per branch. For example, `sync` must be finite and bounded, while `nudge` checks the key and relies on the UI for its numeric limits. A typed schema per message would make those differences easier to detect.

**Films are trusted local code.** The [film loader](../src/stage/film.ts) uses an iframe with both scripts and same-origin access so the parent can call the film's JavaScript directly. A film can interact with the enclosing page. The TTML importer reads data through a parser and has a different trust model. A separate origin with a narrowly defined message protocol would make sense for distributing third-party films.

## The messages

[The renderer](../src/page/app.ts) waits for initial type and a working Lyrics stage, attaches its listener and sends `ready`. Main only sends to a ready, live window. It resets the meter request, sends `hello`, resends a current song and reprocesses the latest player state. This makes reload recovery possible. If the helper stays silent at startup, a 2.5 s timer displays “Waiting for Apple Music” on a Mac and “Looking for music” on Windows.

| Direction | Message | Effect |
| --- | --- | --- |
| To main | `ready`, `chrome`, `full`, `min`, `close`, `access` | Start the handshake, manage window controls or open the Mac Automation pane. |
| To main | `do` | Allow toggle, next, back and open, or a bounded seek with key, target and request ID. |
| To main | `look`, `visual`, `wild`, `heldNotes`, `romaji`, `nudge`, `sync`, `lighting` | Save preferences. A reading change can also produce new lyrics. |
| To main | `player`, `auto` | Turn to the player with this ID, which has to be open. Go to a music app when it starts, or stay. |
| To main | `versions`, `version` | Look for every version of the active key's lyrics, or keep one of them. |
| To main | `clip`, `clipCancel`, `clipShow`, `clipSound` | Save some lines as a video, stop doing so, show the file, or choose a file with the sound. |
| To main | `lyricFile`, `palette`, `meter` | Import or undo for the active key, relay three background colours and motion preference, request Windows levels. |
| To page | `hello`, `full`, `note` | Restore preferences and platform flags, mirror full screen, show transient feedback. |
| To page | `versions` | The versions known so far, which one is in use, how each differs from it, and whether the search is still running or offline. |
| To page | `clip`, `clipSound` | How far the clip is and where it starts, or the sound file that was chosen and what is wrong with it. |
| To page | `song`, `lyrics`, `art` | Establish a recording, refresh the song payload, or update just its image URL. |
| To page | `state`, `level`, `seekFailed` | Reconcile the clock, update the level envelopes, or roll back the latest matching seek. A Windows state also names the player and says what it allows. |
| To page | `players` | Everything that is open on Windows, with icons, and the one to stay with. |

The [native protocol](../players/README.md) on stdin and stdout is separate. A `do` message carries a renderer song key. The helper's seek command instead carries track name and duration. The helper has its own view of the current player.

### Settings across versions

[Settings migration](../src/main/settings.ts) maps the old kinetic switch to Auto or Lyrics, drops obsolete prism and preset fields, and maps the old boolean reading setting to Below or Off. It turns an old `sync` into `shift`, one second later, because the Windows helper now makes up for that second itself. An untouched zero stays zero. It validates the two look slots, energy and reading mode using the current registry and mode list. Other settings are merged over defaults. This is partial migration, so a malformed but parseable file can still cause trouble. Writes are debounced 300 ms, go to a sibling `.part` file and then rename. Write errors are suppressed. A preference changing in memory gives no guarantee it survived to disk.

| Field | Initial value | Scope |
| --- | --- | --- |
| `look`, `visual` | `auto`, `auto` | Global choices for recordings with words and without. The latter excludes the eight timed-word looks. |
| `wild` | 10 | Integer 0–20, divided by 20 for the drawing code. |
| `romaji` | `off` | Also `both` or `only`. The menu label depends on language. |
| `shift`, `nudge` | 0, empty object | Windows playback correction, which the page calls `sync`, and a dictionary of per-recording lyric corrections. The plain recording key belongs to Aloud's pick. Another version adds `:file` or `:lrclib:` and its number. Zero removes an entry, except for a file that would otherwise inherit an older plain one. |
| `stay`, `last` | null, empty string | The player to stay with on Windows while auto-switch is off, and the last one a song came from. |
| `heldNotes` | false | Whether the camera in Dive follows long notes. The row takes the place of Energy while Dive is chosen. |
| `lighting` | false | Optional SignalRGB sender. The sync row is hidden on Mac. The lighting row has no equivalent platform gate in the panel. |
| `bounds`, `full`, `shortcut` | null, false, Ctrl+Alt+L | Window geometry, full-screen preference and system shortcut. |

## Changing songs without mixing them up

A report can arrive before the title, a cover can arrive after the next song, and a dictionary can finish after better lyrics have already won. Main deals with those races at different levels.

1. **Filter unstable metadata.** For playing or paused reports lacking a title or positive duration, wait up to 2.5 s. A named stream then gets a provisional 600 seconds. A nameless one becomes stopped. Closed, stopped and denied invalidate an active song. The corresponding idle buttons open Music, request playback or open settings. A broken connection shows a disabled message.
2. **Recognise continuity.** `sameSong` compares exact title and artist with a duration difference below one second. Album is excluded. By contrast, [the persistent key](../src/main/lyrics/index.ts) uses normalised title and artist plus rounded seconds, reduced to 16 hex characters. The former tolerates small live variations. The latter allows a cache lookup across launches. They can disagree at rounding boundaries or collapse similarly named editions.
3. **Give the new playback a generation.** [`take`](../src/main/playback.ts) advances the [playback generation](../src/main/recording.ts), captures the new song object and aborts the old request controller. A closure named `isCurrentPlayback` checks the generation after asynchronous operations. This matters for A, B, A in quick succession. The first A and last A have the same persistent key. They are different work.
4. **Send what is ready.** Read imports before the ordinary cache. Locate an existing cover and matching film. Send `song` with a `soon` hint for a cached result, and repeat the latest matching state because the original report may have beaten the file read. The [lyrics pipeline](words.md) can still improve the result. The artwork request runs separately.
5. **Keep the newest result.** The reading step races a 60 ms budget, increased to 1.5 s for Latin-only display. If the dictionary is slow, the page can get another lyrics message later. Main checks both generation and lyrics object identity. The renderer checks the key on lyrics and art, and checks the requested image again after decoding. On a new key it clears the clock, level envelopes, pending audition, failed looks and old film.

These guards protect different things. Aborting a fetch saves work. Rejecting an old result protects the current view even when the work cannot be cancelled. Disk writes already in progress can still finish. The native artwork receiver checks title and existing sharpness, so same-title recordings remain an edge case.

## Getting a cover that belongs to the recording

The helpers supply a quick image when possible. [Artwork lookup](../src/main/artwork.ts) also look for a larger one. A square at least 500 pixels wide is considered sharp enough. Without one, the catalogue path waits 300 ms initially, with further waits of 4, 15 and 60 seconds on exceptions. An empty result or no matching picture can end the search early.

The US catalogue query filters by duration, sorts toward similar album names and takes up to eight distinct artwork URLs. Without an image it can take the first. With an image it compares 16 × 16 bitmaps, summing absolute channel differences and dividing by three channels per pixel. A score below 14 qualifies. This prevents a common mistake where a compilation and an original release have the same recording and radically different artwork. A strict byte comparison would also reject re-encoded copies. Crops and colour changes can still fool the thumbnail comparison.

Main requests the 1200 × 1200 variant, centre-crops to a square, limits the result to the smaller source dimension or 1200 and writes JPEG at quality 92. A new query suffix on the local URL makes the renderer reload replaced bytes. About 20 seconds after startup, cleanup keeps the 1,500 most recently modified matching JPEGs. Opening a cached image does not promote it in that order.

The page can hold a switch for up to 400 ms to avoid opening in the old colour. It crossfades cover elements over 520 ms, removing old nodes after 800 ms. Without a cover, `plain` draws an 800-square OKLCH gradient based on the title hash and a cropped vinyl disc with conic highlights and four-pixel groove spacing. Lyrics gets that placeholder. The other looks receive a null image and [seed-derived ink](../src/stage/kinetic/ink.ts), so the substitute record itself does not become a sampled album.

## Three clocks and two offsets

**Wall time** dates reports across processes. **Monotonic time** measures elapsed time inside the page. **Song time** is in seconds and can pause, repeat or jump backwards. [clock.ts](../src/shared/clock.ts) converts a report's wall time to the page's timeline with `performance.now() + at - Date.now()`. It recomputes the relationship on every report because the two clocks can behave differently during sleep.

When running, the raw estimate is `base + (now - at) / 1000`. Suppose the player reported 10.00 s, then the next sample 250 ms later says 10.30. The prediction was 10.25. Moving the base by 70% of 50 ms corrects 35 ms. The displayed time would jump by that amount, so the clock adds an opposing slip which decays exponentially with a 140 ms time constant. After 140 ms, about 13 ms of that slip remains.

- Errors through 20 ms get 20% correction. Larger errors through 250 ms get 70%.
- Beyond 250 ms, one anomalous report is held aside. A second error within 150 ms of the first confirms a discontinuity and resets the base.
- An unchanged playing position after more than 90 ms can mean buffering. The clock freezes until progress resumes. Paused reports stop extrapolation and ignore tiny stationary changes through 40 ms.
- A deliberate jump rejects reports measured before it. During the grace period, a report must be within one second of either the original target or the advancing estimate. That allows a player to buffer at the destination.

Blindly snapping on every sample makes network or scheduling jitter visible. Integrating frame deltas alone loses contact with playback after stalls, sleep or an external seek. The implementation interpolates while evidence agrees and returns control to the player when evidence changes. [Clock tests](../test/clock.test.mts) exercise these cases with a controllable clock.

### Which way does “earlier” move the words?

For ordinary playback call the clock estimate C, the Windows correction S and the recording correction N. The page uses the following calculation.

```text
running offset = playing on Windows ? S : 0
dial time      = max(0, C - running offset)
source time    = drag preview if present, otherwise dial time
draw time      = max(0, source time - (timed lyrics ? N : 0))
```

With C = 49.3, S = +0.3 and N = +0.2, the dial says 49.0 and the stage draws 48.8. A cue at 48.8 belongs at 49.0 on the dial. Clicking the cue adds N before seeking. The request to Music is 49.0, and the optimistic internal clock starts at 49.3. When paused, the running offset disappears. A custom film follows its own path, `max(0, clock.time() - nudge)`, bypassing the usual playhead and drag preview.

The timing sliders use tenths, with limits of ±3 s for Windows and ±120 s for one recording, because a music video can open with a scene. `/` puts the first line where the playhead is, minus 0.25 s for the hand that pressed it. Both rows become inert without timed lyrics. A stored global correction can still affect the running dial.

### One drag, one command

[The dial](../src/page/dial.ts) converts horizontal position to a fraction in [0,1]. Hover previews a time and cue. Pointer capture switches the **whole stage** to a settled preview. Shift uses relative movement at the smaller of the ordinary speed and 0.1 s per pixel. Keeping an offset when Shift changes avoids snapping the hand back to the pointer. A 10 px fine drag on a 360 px strip for a 600 s recording advances one second.

A press on the strip seeks at once, as Apple Music’s own slider does. Release seeks again only if the pointer moved to another place. Taking hold of the hand itself, or pressing with Shift, waits for the release. Escape, pointer cancellation, loss of capture, blur or a song refresh can cancel what is still to come. The last reachable target is half a second before the end, bounded below by zero. Apple Music on Windows is limited to whole seconds, so there the dial rounds and floors that upper bound. A 100 s recording therefore previews 99 s at its right edge there and 99.5 everywhere else.

The renderer jumps locally with 400 ms grace on Mac and 3.5 s on Windows, where the clock also stands still for the 160 ms before the new sound, returns to follow mode and sends an increasing ID. Main validates key and target. A Windows refusal or timeout restores the most recent report only if key and request ID still match. A success also aligns the independent lighting clock. [The native chapter](players.md) covers why a Windows slider write needs verification.

## Deciding what to draw

The three variables that matter in [app.ts](../src/page/app.ts) are `chosen()` for preference, `trying` for a temporary preview and `showing` for the view that has actually painted. Selecting a module can start an asynchronous import and shader compilation. The current canvas stays in place until a replacement has drawn. That is why the visible tile and checked tile can differ even outside Auto.

| Situation | Result of `wanted(t)` |
| --- | --- |
| No song, a film, explicit Lyrics or a failed choice | Lyrics is the base. A loaded film covers it and takes over the frame loop. |
| A picture was explicitly requested | Use it with or without words. |
| Lyrics or fonts are pending | Use the requested word look, keep the current word look or fall back to Prism. The title supplies content. |
| Timed lines exist | Use the requested word look or the shot selected by [Auto](../src/stage/looks/director.ts). |
| Text exists without timing | Use scrolling Lyrics unless a picture was explicitly selected. |
| Confirmed absence of usable text | Use the separate `visual` preference. Auto uses a seeded picture with Lyrics as a final fallback. |

The page calls `inMode` **before** measuring and splitting voices. Latin-only mode can change line length and word boundaries. [type-setup.ts](../src/page/type-setup.ts) registers the BudouX phrase callback and waits for Anton, DM Sans, both extended faces and Noto JP. It chooses the song's writing system from the displayed lines, falling back to the title and artist when empty. For Latin material it looks for repeated Vietnamese, Pinyin or Turkish clues. It adds script-specific fonts for individual lines and metadata, memoises each load and lets system fallback handle failures. When a load is pending, `put` runs again for the current song. Measuring first and swapping the font later would leave breakpoints, textures and hit regions out of agreement.

The phrase callback selects Thai, Japanese, simplified Chinese or traditional Chinese models lazily. A small character test distinguishes traditional Chinese when the overall tongue is Chinese. The same Han characters in a Japanese song can therefore take a different segmentation. [The language chapter](words.md) covers how this differs from generating a pronunciation.

### Three desktop layouts and one overlay

[page.css](../src/page/page.css) and `size()` share geometry through CSS variables and a stage room in backing pixels. DOM layout uses CSS pixels. At device pixel ratio 2, a click at (300,200) is tested at (600,400) on the Lyrics canvas. Forgetting this conversion breaks click-to-seek on high-density displays.

- **Wide.** The cover size is the rounded minimum of 31% of width, 55% of height and height minus 252 px, with a 140 px CSS minimum. It is centred in the left 47%. Lyrics occupy 48% to 94% of the window. Their em is the smaller of column width divided by 12.65 and height divided by 13.8. In the 1100 × 660 example, that gives a 341 px cover, a left edge at 88 px and a 506 px lyric column starting at 528 px.
- **Small.** Width below 840, aspect below 1.15 or height below 500 puts the lyrics between 7.5% and 92.5%. The player normally moves to a bottom deck 154 px high with a 52 px cover. With no score and Lyrics selected, `.solo` can centre a larger player. The floor reserved for lyrics eases away when full-screen controls hide.
- **Short.** Below 440 px height the deck drops to 100 px. A 46 px cover, metadata and playback keys share the upper row. The timeline spans the second row. `display: contents` promotes the children of the same playback group into the grid.
- **Staged.** A full-window look hides the Lyrics canvas. In a wide window the player becomes a bottom grid, at most 840 px wide or 88vw, with 48 and 44 px rows. A 190 px gradient darkens the area when controls appear. The [look box](../src/stage/looks/frame.ts) always reserves a bottom strip, so revealing the player cannot reflow the words mid-cue.

The cover radius scales at 3.6% of its width, clamped to 9–24 px in the wide layout. Two shadows give it a near edge and a larger falloff. The title uses DM Sans at weight 720 with −0.033 em tracking. A subtitle from `titleParts` drops to weight 480 and 66% opacity. A ResizeObserver retries the single-line measurement. On wide Lyrics, overflow switches to smaller, balanced text clamped to two lines. Other sizes use ellipsis. The outgoing title gets 180 ms before replacement unless motion is reduced.

## How the controls are drawn

![The Mac popover showing the five-column look grid, timing controls, reading switch and local lyric source](menu.jpg)

[The panel](../src/page/panel.ts) is a native HTML popover with a five-column radio grid. It is measured while transparent, placed by the three-dot button and constrained to the viewport. It relocates on resize. Song changes close it. Unavailable settings generally stay in place as dimmed, inert rows. This keeps a moving pointer aimed at the same control even as the available actions change.

- The [look registry](../src/stage/looks/index.ts) supplies names, descriptions, capabilities and energy explanations. Auto and Lyrics are drawn in HTML. The remaining 19:12 tiles use greyscale WebP stills. The selected image is inverted with contrast 1.15 on white. A thin inset ring identifies what Auto is currently playing.
- Mouse entry changes the explanation immediately and auditions after 130 ms. Leaving the grid schedules restoration after 160 ms. A click cancels the pending preview and saves the selection. Arrow keys move one or five slots and skip unusable entries. A chosen tile is the grid's Tab stop.
- The current description and energy note are polite live regions. The source line distinguishes a local file, Apple, LRCLIB, plain text, instrumental, retry or miss. Import and Undo share one button. Panel closure releases focus from the dots so Space can resume playback.
- [Controls](../src/page/controls.ts) wake on pointer movement, press, wheel, focus and relevant keys. A 2.5 s timer keeps them up while the panel is open, a control is held or a button, timeline or keyboard focus needs them. The main playback group stays visible in ordinary windowed Lyrics. Feedback lasts 1.1 s outside the panel. Play and pause swap inline SVG paths, and the previous icon mirrors the next icon.

### Which player it is

On Windows the line under the title ends with the name of the player. [players.ts](../src/page/players.ts) opens a popover above the title with one row per player, a radio group like the looks. White is the player that is on. Under the rows is the auto-switch. The list follows the title when a song without words moves it to the middle. In a wide window a long artist sends the player's name to a line of its own. Beside the keys in the smallest window only its arrow is left. In an empty window the same list opens from a button under the invitation.

A state says what its player allows. A key it has no use for is hidden after half a second, because some players take these away for a moment between two songs. A player that can't be moved leaves the dial as a display.

### Every version at once

[The versions view](../src/page/versions.ts) opens from the menu or with S. It holds up to nine tiles, and each one is a complete stage with its own song plan and its own instance of the current look. They all read the page's clock, so they play, pause and seek with the song. [One small function](../src/page/arrange.ts) picks the number of columns that makes the pictures largest, with a penalty for holes in the last row. If they would get narrower than 164 px, the sheet scrolls instead.

A tile lays out the same picture as the window and draws it with fewer pixels: its device pixel ratio is its own width over the window's. The page can therefore shrink its running canvas onto the tile and swap the two without a visible change. [The flight](../src/page/flight.ts) is one transform and one clip path, and it can turn around halfway.

- Trying a version hands the whole window to it. The `nudge` keys then move that version only. Nothing is stored until Use this, apart from such a correction.
- The typeface tables are global, so every tile sets its own language before it measures or draws, and the page sets its own back afterwards.
- Each tile keeps one look open and no spares. Chromium stops at 16 WebGL contexts, which is where the limit of nine comes from.
- [The captions](../src/page/version-text.ts) compare a version with the one in use: another script, different wording, longer or shorter lines, seconds earlier or later, word times. At most two facts are given, and one that doesn't fit is left out whole.

### Some lines as a video

[The clip view](../src/page/clips.ts) opens from the menu or with C. It takes a copy of the song, its cover and its correction, and from then on the player makes no difference to what is saved. The page underneath stops drawing.

- [An excerpt](../src/stage/looks/excerpt.ts) is a song record with only the chosen scenes in it. Cutting the time alone would leave the neighbours in, since Dive keeps the next line inside this one. The scenes keep their numbers from the whole song, so they look as they do there. Dive plans its camera again for the lines that are left, so [the held notes](../src/stage/looks/dive-holds.ts) are picked again too. A word the song has held twice before can be held in a clip of its own.
- A clip starts on a whole second of the recording, 0.2 to 1.2 seconds before its first line. Other apps can only place a song by the second. It ends up to 0.8 seconds after the last voice, or sooner if another line is near.
- The preview is the video with fewer pixels. Both use the same framing, which leaves room for what a phone lays over the top and the foot. In a tall one Dive sets a line in narrow letters if those stand at least 12% higher.
- [Listening without a file](../src/page/clip-along.ts) moves the player to the lines and back to their start when they are over, and the preview takes its time from the player's clock. A sweep over many lines is one seek. It turns round a second before the recording ends, or the player would go on to the next one. If the song changes, or somebody pauses or moves it in the player, Aloud lets go and leaves it there. Otherwise it goes back to where it was.
- [Main](../src/main/clips.ts) opens a hidden window for each video. [Its page](../src/page/clip-maker.ts) steps through the frames as fast as it can, encodes them with WebCodecs and hands over the whole file. [Mediabunny](https://github.com/Vanilagy/mediabunny) writes the MP4. The file is written under another name and renamed at the end. Cancelling closes the window, and one that says nothing for a minute is given up. That minute is counted in glances, so time asleep isn't in it.
- Sound comes from a file somebody chooses. Chromium decodes it, after `afconvert` on a Mac for the formats Chromium can't be relied on to read. [The same function](../src/page/clip-audio.ts) cuts it for the preview and for the video. The preview's clock allows for the delay of the speakers.

### The timeline is a ruler

The [dial paint loop](../src/page/dial.ts) chooses the first interval from 1, 2, 5, 10, 15, 30, 60 and 120 seconds that yields at least 4.4 CSS pixels between ticks, with a calculated fallback for very long tracks. At 360 px and 180 s it chooses 5 seconds. Every fifth mark is 18 px tall and the others are 10 px. The hand is 4 px wide. Marks within 4 px of it disappear. Elapsed marks start at .88 opacity, future ones at .31.

Hover lifts nearby marks by up to 13 px with a Gaussian profile, `exp(-((x - pointerX) / 26)²)`. The lift approaches its target by `1 - exp(-22 × dt)` each update. That keeps the response similar at different refresh rates. A CSS `:has(#track.over)` rule swaps the artist for the timestamp and cue in the same slot. Tabular digits stop the numbers changing width. The slider updates its accessible position and text on whole seconds.

[scale.ts](../src/page/scale.ts) reuses the visual language across three different interactions. Each canvas caches its last size, device scale and values to skip redundant paints.

| Control | Geometry and motion | Interaction |
| --- | --- | --- |
| Energy | The hand travels. Marks grow as the normalised value raised to 1.25. | Absolute position, wheel or keys. Double-click restores 10. Looks without an energy description manage their own motion. |
| Timing | The hand stays centred. Ticks slide beneath it, 7 px per tenth, fading over 46 px near an edge. | Relative drag, Shift at quarter speed, wheel accumulation, arrow tenths and page-key seconds. Home, End or double-click restore zero. |
| Reading and lighting | Two or three destinations with a damped spring. Acceleration is `420 × (target - position) - 27 × velocity`. Steps are at most 4 ms, with at most 50 ms simulated per tick. Passing marks rise with speed. | The two-stop control toggles anywhere. Three stops use nearest selection. Arrows, Home, End and Enter work through the slider role. Lighting borrows the palette for the lit marks. |

Plain range inputs would provide more behaviour by default. The fixed central needle and moving scale, hover lift and velocity-sensitive switch are the reasons to own the paint and input here. That choice also makes pointer cancellation, keyboard handling, value descriptions and focus treatment manual responsibilities.

### Reading ahead and reducing motion

Wheel deltas move the Lyrics viewport in device pixels. [Focus](../src/stage/focus/index.ts) pins the manual position until follow, scrubbing or five seconds of draw time. Back to song and Escape restore following. A single click on a timed hit region seeks. A double click on empty space, the cover or a staged look toggles full screen. Escape gives priority to cancelling a dial drag, the open popover and browsing before leaving full screen. [The key reference](../README.md#keys) lists the other shortcuts.

The stage updates its accessible name from the cue and active voices. It does not expose a selectable document of every drawn line. Reduced motion suppresses CSS transitions, snaps the switches and scrolling, sets the look's `still` flag, disables live metering and informs lighting. The song still advances. A change of words, fill or colour can still be visible.

## What a frame costs

[The animation loop](../src/page/app.ts) always schedules the next callback. It limits UI time steps to 100 ms, sizes the viewport, ticks the controls and updates brightness before deciding whether to draw. When playback stops, inactivity beyond 60 s dims the body toward 40% and beyond 600 s toward 10%. A settled inactive scene can skip drawing after two seconds. The callback itself continues.

The main Lyrics canvas keeps display resolution. Other looks get a pixel budget of 2560 × 1440. Multiply each dimension and the device ratio by `min(1, sqrt(3686400 / pixelArea))` and then by the current look's effort factor. A 3840 × 2160 backing image starts at 2560 × 1440. One reduction to .8 gives 2048 × 1152, or 64% as many pixels.

The loop skips fast repeat paints under 11 ms for moving looks outside scrub. This heuristic can produce different paint rates on different displays. [The effort rule](../src/page/effort.ts) measures the time between frames that were really drawn. Gaps beyond 300 ms are ignored. If over 30% of 150 frames of one look took longer than 24 ms, which is under about 42 a second, that look's factor is multiplied by .8, at most four times, down to .4096. After two steps it checks whether that helped. If the mean frame time is still above 85% of what it was at full size, the size was never the problem, so the look goes back to full size and stays there. A new song takes every reduced look one step up, and a new window size clears everything. This measures callback spacing. GPU work can finish later.

In Auto, main drawing requests the next module within four seconds of its cue, then paints it offscreen once within 2.5 seconds if ready. Context restoration rebuilds Lyrics resources. A lost individual canvas is dropped and can be reopened. A failed module or draw is marked unavailable until the next song. **Desktop startup requires WebGL 2** because it opens Lyrics first. The [website](site.md) can run a subset without it.

[Continue with the native players](players.md) / [Guide](README.md)
