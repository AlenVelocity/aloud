# How Aloud works

Aloud takes a report from a music player, such as “this recording was at 7.55 seconds when I checked”, and turns it into a picture. The interesting part is how much it can decide **before** it knows which frame to draw. It can choose the right recording, match a syllable to a word, recognise a repeated line, decide where a backing singer belongs and plan how to move through a letter. Then a seek, a replay or even a scroll on the website can ask for a particular moment.

This is a guide to the code on [main at dbc578e](https://github.com/AlenVelocity/aloud/tree/dbc578e6b686ea474c13aa33cf1eb37e3bdb73a9), with desktop version 0.1.2. It covers the checked-in app, native helpers, website and production tools. Examples use the repository's own test material and small synthetic inputs. Where a commit or comment explains a decision, the guide points to it. Discussions of alternatives are engineering judgments about the existing constraints.

## Start with one moment

![Paper showing a held word, the end of the lead and the hollow reply in four frames](answer.jpg)

Read across the first row, then the second. These are real frames from [Paper](looks.md#paper) at **5.50, 6.95, 7.55 and 7.88 seconds**. The source is a single entry in [Soundcheck](../tools/looks/demo.json), “Hold this note (hold it)”. Two details are easy to miss. The word “Hold” has finished filling while the singer is still holding the vowel. And in the third picture the lead has stopped singing, yet the lead stays on screen.

| Song time | What Aloud knows | Where that decision happens |
| --- | --- | --- |
| 5.400 s | The lead begins. “Hold” has a measured release at 6.550. | [Demo input](../tools/looks/demo.json) |
| 5.648 s | The fill has completed. Four letters get 120 + 4 × 32 ms, bounded by the next onset and release. The release remains available to sustain effects. | [`timedLine`](../src/shared/timing.ts) |
| 6.900 s | “note” begins. It has its own attack and release. | [Word timing](words.md) |
| 7.420 s | The parenthesis opens a separate answer. The lead's `end` is now 7.42. | [`split` and `voices`](../src/shared/timing.ts) |
| 7.550 s | Scene 2 is still current. Its answer is active, so Paper paints the lead solid and the answer in outline. | [Frame selection](../src/stage/looks/frame.ts), [Paper's pens](../src/stage/looks/paper.ts) |
| 8.020 s | The answer leaves the active list. Its 600 ms minimum display interval extended it slightly beyond the 8.000 s release. | [Voice timing](../src/shared/timing.ts) |
| 8.200 s | The scene reaches `until`. The next line takes over. | [`score` and `sceneAt`](../src/stage/kinetic/score.ts) |

A single duration for the whole line would force at least one mistake here. The fill could crawl for the length of the vowel, the lead could disappear under the answer, or the next line could arrive too early. This separation of times is the most useful thing to understand before reading a shader.

## Read by subject

| Chapter | Questions it answers |
| --- | --- |
| [1. The desktop app](desktop.md) | How does the window start? What crosses IPC? How can a seek feel immediate? How do the cover, controls, motion and adaptive resolution work? |
| [2. The players and the room](players.md) | What do Swift and Rust actually ask the OS? Which player does Aloud follow? Why is Apple Music’s timing difficult on Windows? What can the meter hear? How does SignalRGB keep running? |
| [3. The words](words.md) | Which copy wins? What happens to bad word marks, translations, duets, imports and readings in different scripts? |
| [4. The stage and every look](looks.md) | How do type, palette, composition and the camera work? Where do Canvas 2D, textures, particles and shaders each earn their place? |
| [5. The website](site.md) | How does a keystroke become a performance? How does the scrollbar drive Dive? Why do the dock letters keep different proportions on a phone and a desk? |
| [6. Building and checking Aloud](operations.md) | What runs locally? How are previews, dictionaries, fonts, installers and archives produced? Which changes have to ship together? |

For one effect, jump straight to [Lyrics](looks.md#lyrics), [Auto](looks.md#auto), [Prism](looks.md#prism), [Paper](looks.md#paper), [Dive](looks.md#dive), [Stretch](looks.md#stretch), [Inkwell](looks.md#inkwell), [Liquid](looks.md#liquid), [Dust](looks.md#dust), [Trails](looks.md#trails), [Melt](looks.md#melt), [Sleeve](looks.md#sleeve), [Iris](looks.md#iris), [Slipstream](looks.md#slipstream) or [Silk](looks.md#silk).

## Who owns what

```text
Apple Music, and on Windows any other player
    │  playback reports and control requests
    ▼
Swift on macOS or Rust on Windows
    │  newline-delimited JSON over pipes, both directions
    ▼
Electron main ─── settings, artwork, local TTML, Aloud's JSON caches
    │       │     Apple Music's cache, LRCLIB, iTunes catalogue
    │       ├──── reading worker (local dictionaries and rules)
    │       └──── optional lighting clock and loopback events
    │
    │  aloud IPC through the preload
    ▼
Desktop renderer                               Static website
    │  player clock, dial, menu                    │  typing, taps, scroll
    │  reading mode, fonts, cover                  │  demo scores and covers
    └───────────────────┬──────────────────────────┘
                        ▼
        shared timing, voices, type and scene planning
                        │
              ┌─────────┴─────────┐
              ▼                   ▼
       scrolling Lyrics     individual looks
       WebGL 2              Canvas 2D or WebGL 2
```

The desktop player remains responsible for sound and playback. Aloud can request changes, then reconcile its display with what the player reports. The website supplies its own times and stays silent. The common part is TypeScript that can take a song and a time. The site imports that code directly. No Aloud application server, account, streamed video of a look or hosted inference service is involved in this tree.

### The stack in this checkout

| Layer | Technology | What this buys and costs |
| --- | --- | --- |
| Desktop | [Electron 45.8.2](../package-lock.json), Node APIs in main, browser ES modules, a CommonJS preload | A shared Chromium renderer across the two builds and access to desktop APIs. Shipping Chromium adds size. Platform-specific control still needs helpers. |
| Native | [Swift in language mode 5](../players/mac/build.sh) and [Rust 2021](../players/windows/Cargo.toml) with Windows bindings and serde_json | Small, replaceable executables with a text protocol. A native Node add-on would remove parsing and process launch but couple crashes and binary compatibility to the host. |
| Data | [xmldom 0.9.12](../package.json), native fetch, filesystem JSON and JPEG, a Node worker | Enough structure to parse XML and open individual recordings without a database service. No central query index or transaction spanning files. |
| Language | BudouX 0.11.0, kuromoji 0.1.2, pinyin-pro 3.29.5, to-jyutping 3.1.2, built-in Unicode tools, local rules | Phrase breaks, readings and glyph selection can be handled independently. Rule coverage and dictionary size vary by language. |
| Presentation | Plain DOM, CSS, SVG, FontFace, Canvas 2D, WebGL 2 and GLSL | The operating controls keep DOM semantics. The stage can measure letters and paint pixels directly. Canvas requires explicit interaction, accessibility and resource management. |
| Web | [Separate Vite 8.4.6 lockfile](../site/package-lock.json), ES2022 output, [Vercel config](../site/vercel.json) | Static deployment and lazy look modules. Two hosts must keep their loaders, fallbacks and assets aligned. |
| Development | Node 24, node:test, Electron Packager 20.3.1, platform toolchains, Python FontTools and FFmpeg for specific asset jobs | An ordinary start can use the checked-in helpers and fonts. Regenerating all artefacts takes more than npm. |

Versions here are the resolved versions in the two lockfiles. The [root manifest](../package.json) specifies ranges. The website package's own 0.1.0 label is separate from the desktop release advertised on the page.

### Four objects worth recognising in a debugger

1. **Player state** is a measurement. `pos` is in song seconds and `at` is a wall-clock timestamp in milliseconds. A report may be older than the moment it arrives.
2. **Song** is the current identity plus data that can arrive later. The renderer can have a title and no lyrics yet. An explicit result of `kind: 'none'` is different from pending work.
3. **Score and record** are two related objects in [the page](../src/page/app.ts). The variable `score` holds the lines for scrolling Lyrics. [Song preparation](../src/page/prepare-song.ts) calls `score` in [kinetic/score.js](../src/stage/kinetic/score.ts). It builds the `record` of scenes and vocals for the other looks. Auto's `shots` select renderers over that record. Dive has its own more granular shot plan inside one renderer.
4. **Frame** is what a look needs now. It has the scene and neighbours, active voices, drawing box, palette, time, discontinuity flag, motion preference, energy and levels. Absolute song time controls the content. Some effects also retain a short history or respond to live sound, so identical time alone cannot guarantee identical pixels.

### Reproduce the example without opening a music app

From the repository root with dependencies installed, this exercises the real modules in Node.

```sh
npm run build
node --input-type=module <<'JS'
import demo from './tools/looks/demo.json' with { type: 'json' }
import { voices } from './.compiled/src/shared/timing.js'
import { score } from './.compiled/src/stage/kinetic/score.js'
import { frameFor } from './.compiled/src/stage/looks/frame.js'
import { inks } from './.compiled/src/stage/kinetic/ink.js'
import { cast } from './.compiled/src/stage/looks/director.js'

const { song, r } = demo
const record = score({ key: song.name, ...song, ...voices(r, song.dur) })
const canvas = { width: 960, height: 540 }
const f = frameFor(record, inks(record.seed, null), canvas, 7.55, 7.53)
console.log(record.seed, record.scenes.length, record.vocals.length, cast(record))
console.log(f.line.index, f.line.text, f.line.end, f.line.until)
console.log(f.voices.map(v => [v.kind, v.text, v.t, v.end]))
JS
```

Expect seed **2375618292**, **18 scenes**, **4 vocals**, and an Auto plan containing only Dive. The line is scene **2**, ending at **7.42** and staying until **8.2**. The answer is active from **7.42** to **8.02**. The sheet above explicitly selects Paper. The tool uses the fixture name as the default key, while a real desktop session derives its key from recording metadata. That difference can change Auto's choice even for identical lines.

```sh
npm run look -- sheet paper --plain --quiet --at=5.5,6.95,7.55,7.88 --cols=2 --size=960x540 --out=answer.jpg
```

## What a different architecture would change

The deciding question is which part of Aloud should stay identical when the host changes. The current split keeps the score and look implementations portable and accepts some duplication around them. These alternatives address different costs. The history does not say they were all prototyped.

| Alternative | What gets easier | What has to move or be rechecked |
| --- | --- | --- |
| Native Mac and Windows interfaces around the same web stage | Standard window behaviour, platform menus and accessible native transport controls | Two control implementations and a bridge between native layout, hit testing and the web canvas. Keeping the dial, browse state and menu auditions consistent becomes cross-platform work. |
| A system WebView shell with Rust commands | Could avoid shipping a private Chromium runtime and reuse some Windows code | The two platforms can provide different engines. Validate WebGL extensions, text metrics, SVG sizing, custom origins and context loss on both. A Swift Music integration or equivalent is still needed. |
| A component framework for the renderer | Easier to represent the relationship between chosen, previewed and visible looks as the control surface grows | The tight drawing loop still needs imperative canvas access. Publishing every animation frame into component state would add avoidable invalidations. A useful boundary would be song, setting and status changes. |
| A single GPU scene engine for every effect | Shared resource lifetime, batching, profiling and restoration | Paper, Dive and Inkwell currently inspect and draw text with Canvas 2D. Liquid needs distance fields, Dust needs loose points and Trails needs history. The common engine would have to support all three and preserve a web fallback. |
| Hosted matching and precomputed scores | Multiple installations could share corrections and expensive processing | A server would need recording identities, storage, access controls, availability and a way to handle local imports. It would change the current data boundary and offline behaviour. |
| Pre-rendered demonstrations on the site | Predictable pixels and no shader compilation on a visitor's machine | Every language, size and cover would need variants. A visitor's own timing and a reversible trip through the currently visible letters still require a live renderer. |

For a concrete example of the current compromise, compare [the desktop look manager](../src/stage/looks/index.ts) with [the site's stage](../site/src/stage.ts). Both open modules early, retain spare canvases and wait for a successful draw before switching. The browser must also support typing, scroll-controlled Dive, a WebGL-free path and Vite's static import list. Both hosts share [the canvas budget and eviction rules](../src/stage/looks/budget.ts). Sharing the entire host would mix the music player's clock with browser interaction rules.

## How the implementation got here

The commits record a few particularly useful decisions. The [original folded-paper stage](https://github.com/AlenVelocity/aloud/commit/439bcdb) gave way to [cover light and a scrollable, clickable song](https://github.com/AlenVelocity/aloud/commit/fdedeb8). The current Paper look is one renderer within the later [multi-look app](https://github.com/AlenVelocity/aloud/commit/079d1a4). The [interactive website](https://github.com/AlenVelocity/aloud/commit/aa8b70e) then gave the same drawing code a second host.

Dive is a useful case study in why the implementation looks so specific. [One long fall and counting dots](https://github.com/AlenVelocity/aloud/commit/97a1c8f) addressed a gap in the singing. [The next line was then brought into view sooner](https://github.com/AlenVelocity/aloud/commit/1df5c5c). [Musical rests and a hold](https://github.com/AlenVelocity/aloud/commit/c0a0c21) gave the camera something meaningful to travel through during that gap. The [tests](../test/look-dive.test.mts) now check both what a silence contains and how the camera lands. A generic zoom between consecutive lyric lines would lose both behaviours.

[Continue with the desktop app](desktop.md) or [return to installation and controls](../README.md).
