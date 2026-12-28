# Building, checking and releasing Aloud

[Guide](README.md) / [Website](site.md) / Build and release

There are two npm projects and two native executables. The desktop app runs ES modules emitted by [the TypeScript build](../tools/build.mts). The website bundles the shared subset with Vite. Both native players are present in [players/bin](../players/bin), so a first build can use them without installing Rust or compiling Swift.

## Which command runs which code

Run these from the repository root on a supported machine with Node 24. The site has its own dependency install. Use the lockfiles for repeatable dependency resolution. A clean npm install with `npm ci` replaces that project's existing dependency tree.

| Command | What it exercises or creates |
| --- | --- |
| `npm ci`, then `npm start` | Start Electron at [main.ts](../src/main/main.ts) using the host-specific Electron download and the checked-in native helper. |
| `npm run typecheck` and `npm --prefix site run typecheck` | Check each project independently. The page, site and classic lighting script have separate globals. |
| `npm run build` and `npm run watch` | Emit runtime modules and stage assets in `.compiled/`. Reload the window after renderer changes and restart Electron after main changes. |
| `npm run effect` | Refresh [the standalone file](../src/signalrgb/Aloud.html) from [the effect](../src/signalrgb/effect.ts) and its template. The ordinary build checks for drift. |
| `npm test` | Node's test runner over the compiled test modules in [test](../test). No separate test framework. |
| `npm --prefix site ci`, then `npm --prefix site run dev` | [Vite](../site/vite.config.ts) serves the site on 127.0.0.1 port 1423 and can import shared code from the parent tree. |
| `npm --prefix site run build`, then `npm --prefix site run preview` | Regenerate site/dist and serve the built output on port 1424. |
| `npm run player:mac` or `npm run player:windows` | Recompile and replace the corresponding tracked helper on its native platform. [Toolchain details](players.md#building-and-checking-the-helpers). |
| `npm run pack` | Package for the host. The Windows default is x64. Explicit targets are `pack:mac` for arm64 and `pack:windows` for x64. |
| `npm run release` | Run both packaging jobs with ZIP creation, Mac first, and generate checksums. It writes local outputs. There is no publish or upload in this script. |

If an integrated terminal has set `ELECTRON_RUN_AS_NODE`, Electron can interpret the app as a Node program and complain that the `electron` module lacks a named export such as `net`. On macOS, `env -u ELECTRON_RUN_AS_NODE npm start` clears it for just that launch. [The look runner](../tools/look.mts) already removes that variable for its child.

## Reproduce the desktop example in isolation

The following Mac recipe uses [the demo](../tools/looks/demo.json) and [the pretend player](../tools/pretend.mts). It creates a fresh profile, disables the global shortcut, puts the demo in the import store and supplies a sharp cover so the ordinary lyric and art searches have what they need locally. It points the Apple scanner at an unused path. A bare `--data` override alone would still allow provider requests and access to the normal Music cache.

```sh
export DEMO_HOME="$(mktemp -d /tmp/aloud-demo.XXXXXXXX)"
npm run build
node --input-type=module <<'JS'
import fs from 'node:fs'
import demo from './tools/looks/demo.json' with { type: 'json' }
import { makeStore, songKey } from './.compiled/src/main/lyrics/index.js'
const { song, r } = demo
const home = process.env.DEMO_HOME
await makeStore(home + '/imported').write(song, r)
fs.mkdirSync(home + '/covers')
fs.writeFileSync(home + '/key', songKey(song))
fs.writeFileSync(home + '/playlist.json', JSON.stringify([song]))
fs.writeFileSync(home + '/settings.json', JSON.stringify({
  shortcut: '', look: 'lyrics', bounds: { x: 40, y: 60, width: 1100, height: 660 }
}))
JS
sips -s format jpeg build/icon.png --out "$DEMO_HOME/covers/$(cat "$DEMO_HOME/key").jpg"
env -u ELECTRON_RUN_AS_NODE ALOUD_APPLE="$DEMO_HOME/empty" \
  ALOUD_PLAYER="node .compiled/tools/pretend.mjs $DEMO_HOME/playlist.json" \
  npm start -- --quiet --data="$DEMO_HOME"
```

The simulator begins playing. In a second terminal, toggle it once to pause, then seek. These commands address the simulator's own loopback listener.

```sh
curl -fsS 'http://127.0.0.1:9444/?cmd=toggle'
curl -fsS 'http://127.0.0.1:9444/?cmd=seek&at=7.55'
```

The expected view is [the desktop example](desktop.md). Try the same time in Paper or change the reading mode and seek to 22.6 for a Japanese line. The simulator wraps the playlist, supports next, back, repeat, explicit song index, close and open, and sends state every 250 ms. It has no live audio or Windows seek acknowledgement. On Mac, quit the test app when done. Closing the window alone hides it. The temporary profile is separate from the regular app.

### Inspecting a running build

For a local development session, appending `--remote-debugging-port=9333` to Electron's arguments enables [drive.mts](../tools/drive.mts). The tool discovers the first `aloud:` target from the loopback JSON list, opens its DevTools WebSocket and correlates replies by request ID. It can evaluate arbitrary JavaScript in that renderer. Use an isolated profile, keep that listener local and quit after the inspection.

```sh
node .compiled/tools/drive.mjs '[look.showing, look.clock.time(), look.state, look.stage.browsing]'
node .compiled/tools/drive.mjs 'look.record.scenes.map(s => [s.index, s.t, s.end, s.until])'
node .compiled/tools/drive.mjs shot /tmp/aloud-frame.png
```

[`window.look`](../src/page/app.ts) also exposes the current song, record, Auto shots, manager, preferences, frame statistics and per-look resolution factors. `stats.gap` is elapsed paint spacing and `stats.draw` measures wall time spent in the drawing call path. The app trims 10,000 old entries after 20,000. Neither measurement waits for all GPU work. Background throttling can suspend drawing when the window is hidden. A changing setting with a stale `showing` value can indicate a pending module or a hidden renderer.

## Rendering outside the app

[look-main.mts](../tools/look-main.mts) uses a hidden Electron window with a temporary profile and background throttling disabled. It loads [look.html](../tools/look.html) through the same local scheme. [look-page.ts](../tools/look-page.ts) opens the chosen module, calls shared timing and scoring and constructs frames. It runs initial type setup but does not repeat the app's entire per-song font-loading path. Use the desktop as well for script-specific layout regressions.

| Mode | Example and interpretation |
| --- | --- |
| Contact sheet | `npm run look -- sheet dive --at=3,4,5,6 --cols=2 --out=dive.jpg` uses FFmpeg to tile sampled JPEGs. The default 750 ms approach to each sample gives feedback effects history. |
| Silent film | `npm run look -- film inkwell --from=3 --to=8 --fps=30 --out=inkwell.mp4` pipes JPEG frames with stream backpressure to FFmpeg for H.264, CRF 17 and yuv420p. The endpoint is inclusive. No audio is added. |
| Timing | `npm run look -- bench liquid --size=2560x1440 --frames=600` steps song time by 1/60 and forces one-pixel readback. Median, p95 and worst include synchronous readback. Compare like hardware, sizes, entry points and cache state. |
| Menu image | `npm run look -- thumbs inkwell` rewrites the tracked Inkwell preview. Without the ID it regenerates the configured set. The runner builds a synthetic name-only score, assigns monochrome ink and draws 456 × 288 WebP at quality .86. |

Use a standalone renderer ID such as `prism`. Auto and Lyrics need a host. A song file has `song`, `r` and optional cover data. A 16-hex key instead reads from the hardcoded macOS Aloud cache path and substitutes title, artist and an estimated duration. This is useful for layout, but the final title and cut timing can differ from live playback. `--plain` skips spelling. In sheet and film modes `--quiet` removes pretend levels, `--silent` supplies zero live levels and `--still` requests settled frames. The bench loop calls the basic frame function directly. Check that the requested output actually exists, since the wrapper does not check every FFmpeg exit status.

[lyrics.mts](../tools/lyrics.mts) takes a different input, a JSON array of `[name, artist, album, duration]`. Its additional arguments are substring filters. It performs live provider lookups and prints title, artist and diagnostics such as script share, first cue and agreement. Avoid sharing its output as anonymous statistics.

## What the tests establish

Run the desktop suite with `npm test` and the website suite with `npm --prefix site test`. Its strongest coverage is the data and maths feeding a frame. A successful run cannot establish legibility on a particular display or whether an OS vendor changed a private cache layout.

| Risk | Tests and checks |
| --- | --- |
| Bad song, bad clock or a stale update | [Apple cache fixtures](../test/apple.test.mts), [cache refresh](../test/lyrics-cache.test.mts), [clock](../test/clock.test.mts), [seeking](../test/seeking.test.mts). Check late measurements, sleep, stale seeks, line corrections, coverage loss and whole-second limits. |
| Wrong script or lost voice | [Languages](../test/languages.test.mts) and [vocals](../test/vocals.test.mts). Exercise local dictionaries, right-to-left ordering, Latin ranges, malformed XML, explicit overlap, unreliable timings and bracketed parts. |
| A visual changes across a seek | [Kinetic](../test/kinetic.test.mts), [registry and general look tests](../test/looks.test.mts), [Inkwell](../test/look-inkwell.test.mts), [Dive](../test/look-dive.test.mts) and [Stretch](../test/look-stretch.test.mts). Check seeds, arrival and exit endpoints, repeated lines, camera geometry, filled areas and springs. |
| Lights or public copy drift | [Lighting](../test/lighting.test.mts) exercises the sender and inline LightScript with simulated time and graphics. [Copy tests](../test/copy.test.mts) compare public text, headings and counts. |
| Native playback or audio | [Rust timing tests](../players/windows/src/hand.rs) can run independently. The complete Cargo tests include Windows audio and formatting. A Swift type check catches compilation issues. End-to-end validation needs actual host applications. |

For a visual regression, check one moment in uninterrupted playback and after a backwards jump. Repeat with reduced motion, a narrow window and a missing cover. For a timing regression, compare native `pos` and `at`, page clock, dial position, corrected draw time, selected line and final word marks in that order. A provider defect is upstream of both views. A defect only in one look after a seek usually points to its cached geometry or history.

## Data and network boundaries

The default app data root is `~/Library/Application Support/Aloud` on Mac and `%APPDATA%\Aloud` on Windows. [Main](../src/main/main.ts) gets it from Electron. These are the app-managed files, separate from Chromium's own profile files.

| Location or destination | Data and lifetime |
| --- | --- |
| `settings.json` | Window state, look preferences and recording offsets. Survives replacing the app. |
| `lyrics/` | Parsed results keyed by recording. Three-day expiry for non-timed results and conditional refresh of timed entries. Expiry on read does not delete a file. |
| `picked/` | The version of the lyrics somebody chose for a recording. Goes away when they return to Aloud's pick or a file. |
| `imported/` | Preferred parsed TTML per recording. Undo removes this copy and starts ordinary resolution again. |
| `covers/` | Local artwork JPEGs. Startup cleanup by modification time. |
| `films/` | Optional user-supplied executable pages and manifests. Only use trusted contents. |
| Apple Music cache | Scanned locally for metadata, locale and sheets. [The scanner](../src/main/lyrics/apple.ts) only reads it. |
| LRCLIB and Apple | Search text derived from track and artist, locale/storefront queries, specific provider record IDs and artwork fetches. The art path runs independently of local lyric availability. |
| Windows sound and SignalRGB | Application audio is processed in memory for levels. Optional loopback messages carry palette and motion data. [Protocol details](players.md#how-signalrgb-follows-the-score). |
| Website | Typed lines and chosen images stay in the page. Assets come from the site. Release discovery contacts GitHub at the download section. Following external links or running the installer is a separate action. |

A recording key makes a convenient filename. Anyone with access to the data directory can still read the stored lyrics or view the JPEG. No remote sync or app-level encryption is implemented for these files.

## Fonts, icons and notices

[fonts.py](../tools/fonts.py) uses FontTools to subset downloaded source TTFs. Its header supplies the `uv` invocation. Korean retains modern Hangul and selected ranges. Chinese uses GB2312, a Big5 subset and extra Cantonese characters. Noto Sans retains coverage for marks and additional Cyrillic letters. The Vietnamese Anton supplement fills gaps in the main display face. Arabic, Devanagari, Thai and Hebrew retain all layout features. The other jobs retain a smaller feature list including kerning, ligatures, composition, marks and tabular figures. The script drops hinting and private-use characters, instantiates selected weights or ranges and writes WOFF2. The Latin base files come from Fontsource. The [site subsets](../site/tools/languages.mts) are a second pass and should be regenerated when example text or readings change.

[The master icon](../build/icon.svg) is a 1024-square orange tile with a 232-unit radius and an even-odd dark path forming the open mouth. [icon.mts](../tools/icon.mts) renders it with a hidden Chromium canvas. It emits a 1024 PNG, Mac iconset sizes with 100 units of breathing room before iconutil and a Windows ICO containing seven PNG sizes from 16 through 256. The icon tool does not update the [idle mark](../src/page/mark.svg), [website icon](../site/public/icon.svg), [drawn cover](../site/src/covers.ts) or [social preview](../site/public/og.png). A logo change should check those independently.

[Aloud's MIT licence](../LICENSE) travels with [credits](../CREDITS.md), [font notices](../fonts/OFL.txt), [Anton's notice](../fonts/Anton-OFL.txt), [Apache terms](../licenses/Apache-2.0.txt) and [Windows dependency notices](../licenses/player-windows.txt). The credits identify dictionary and character-table sources and the Noto Music outlines used for Dive. Packaging preserves Electron and Chromium notices too.

## From checkout to archive

[pack.mts](../tools/pack.mts) gives Electron Packager the Aloud name, numeric version, `local.aloud` bundle ID, Music category, Mac Automation usage explanation, dark mode and Windows file metadata. It sets overwrite, pruning and `asar: false`. The ordinary directory layout lets main spawn a helper and lets users find the SignalRGB HTML. ASAR could consolidate small files but would require handling native executables and externally copied assets separately.

The packaging filter includes the compiled application, generated SignalRGB HTML, fonts, icon PNG, notices, manifest, a list of required modules and exactly the target helper. It excludes the website, test and development tools and many unused dependency files. Empty module folders are removed. A new dependency can work under `npm start` and disappear in a package unless the filter admits it and its transitive files. Packaged checks should exercise lazy paths such as Japanese readings and the BudouX models.

The script removes non-English Electron locale resources. Those are Chromium UI resources and do not determine what scripts can be sung. It renames the adjacent Electron licence and puts Aloud's own licence beside it, a change recorded in [6224647](https://github.com/AlenVelocity/aloud/commit/6224647). The Mac app gets the notices inside Resources and an ad hoc signature on a Mac host. The distributed builds lack a developer account signature on Mac and a Windows publisher signature. The universal Swift helper does not make the arm64 Electron release universal.

The standard release script uses Mac `ditto` for the app ZIP, and Windows `tar` or a host `zip` tool for the entire Windows folder. The Mac archive step depends on `ditto`, so the supplied two-target release is naturally run on a Mac with the necessary tools. ZIP filenames use the manifest version. The script computes SHA-256 for each archive, retains other entries for that version and sorts them into `dist/SHA256SUMS`. A release of this snapshot expects these three assets.

```text
Aloud-0.1.2-mac-arm64.zip
Aloud-0.1.2-windows-x64.zip
SHA256SUMS
```

The [Mac installer](../site/public/install.sh) checks Darwin, the physical CPU's arm64 capability and macOS major version 13 or later. It follows the GitHub latest-release redirect, derives a filename from the tag and downloads the archive and sums into temporary storage. It verifies the matching digest, extracts with ditto and checks for the app before touching the installation. It selects writable Applications or the user's Applications, requests termination of a running copy, waits up to five seconds, removes the previous bundle, copies the new one and opens it. The profile lives elsewhere.

The installer checks the digest from the same release. The first installation on Windows is a manual extraction. [The site's loader](../site/src/get.ts) requires both ZIPs before changing links.

## Updates from 0.2.0 onward

On a Mac with the signing key, `npm run release:signed` builds both ZIPs, writes `SHA256SUMS`, checks both archives again and signs the exact checksum file with Ed25519. It writes the sums and signature together in a fourth asset, `dist/updates.json`. Publish all four together on the stable GitHub release tagged `vX.Y.Z`. Keep the release version in the root manifest and lockfile. The local command does not upload anything.

[Signing](../tools/sign.mts) uses a restricted local PKCS8 PEM at `~/.config/aloud-release/update-key.pem` or the same key in `ALOUD_UPDATE_KEY`. Back it up privately. Only [the public key](../build/update.pub) ships. A new private key would break the chain for installed copies. The optional [Release Aloud workflow](../.github/workflows/release.yml) needs the same key in an Actions secret named `ALOUD_UPDATE_KEY`. Run it from main with the stable version. It builds each player on its own OS and packages both apps on macOS. This signing step is independent of OS publisher certificates.

[The updater](../src/main/updates/index.ts) checks GitHub’s latest release once on launch. Only stable ZIP builds for Apple silicon and Windows x64 include the public key. The check sends no song or profile information. A failed check stays quiet. The app validates the signature, both filenames and the version before offering an update. Only approval starts a ZIP download. It verifies the digest before extraction and checks the staged app beside the current installation. A writable parent directory is required. The Windows inventory prevents swapping a directory with unrelated files in it.

The helper waits for Aloud to quit, moves the old copy aside, launches the new one and restores the old one if replacement fails or the process exits with an error in the first four seconds. The profile stays outside the swap. On the target OS, `npm run test:update` exercises this with a temporary key, profile and packaged app. Add `-- --rollback` to make startup fail and check recovery.

### Changes that cross directories

| If changing | Follow the change through |
| --- | --- |
| A look | [Registry](../src/stage/looks/index.ts), [Auto](../src/stage/looks/director.ts), preview generation, desktop grid, shared lazy import table and capability test, authored casts, headings, counts and look tests. |
| A language | Script detection, reading rules, tuple offsets, phrase breaking, glyph coverage, uppercase rules, site generation and mixed-direction tests. |
| Timing | Distinguish the JSON format from the timing version. Check cached entries, the importer, lead and vocal separation, both stages, timeline preview, active lighting and seek behaviour. |
| A native command | Wire format, both helper implementations as applicable, simulator, bridge, IPC validation, timeout and rollback, checked-in binary and packed resources. |
| A release | Root manifest and lockfile, helper freshness, ZIP names, sums, tag, [fallback version](../site/src/get.ts), [static footer](../site/index.html) and [installer path](../site/public/install.sh). The site package's version is independent. |

[Return to the guide](README.md) / [Installation and keyboard reference](../README.md)
