# Aloud’s TypeScript and readability migration

**Plan for review** / 28 December 2026 / [Baseline dbc578e](https://github.com/AlenVelocity/aloud/tree/dbc578e6b686ea474c13aa33cf1eb37e3bdb73a9)

Migrate the Electron app, website, shared graphics and language code, tests and JavaScript tooling to strict TypeScript. Make the next change easier to understand. Someone adjusting seek tolerance should be able to find the rule, see its units, understand why it exists and run the test that protects it.

**Start with the playback clock and its tests.** Launch a compiled desktop build and prove that the same clock still works in the renderer and the lighting sender. Review the resulting code before applying the pattern to the other modules.

[Scope](#scope) / [Readability](#what-the-code-should-read-like) / [Build](#how-the-build-will-work) / [Sequence](#implementation-sequence) / [Verification](#verification-and-completion)

## Scope

The baseline has 92 tracked JavaScript modules and 12,875 lines, including tests and shader strings. Inline scripts in HTML are additional work. The final file count will depend on which responsibilities belong together.

| Area | Files | Lines | Main concern |
| --- | ---: | ---: | --- |
| Shared text, scripts, readings and timing | 4 | 309 | Distinguish raw timing, usable timing and display timing |
| Electron main, preload, providers and workers | 19 | 1,452 | Keep playback, persistence, external data and IPC compatible |
| Desktop page | 8 | 1,148 | Make state ownership, units and user actions clear |
| Stage and looks | 28 | 7,314 | Preserve appearance, seeded decisions, resource lifetimes and speed |
| Website, Vite config and language generator | 11 | 1,057 | Keep independent builds, mobile input and shared rendering working |
| Tools | 9 | 326 | Preserve packaging, diagnostics, render harness and asset generation |
| Tests | 13 | 1,269 | Retain every assertion and add missing behaviour checks |

Keep Swift, Rust, native binaries, Python, shell, CSS, markup, font data and GLSL in their current forms. Move authored script logic out of HTML and executable template strings into TypeScript. Generated JavaScript remains a runtime output. Keep the standalone SignalRGB effect, film interface, release filenames, keyboard shortcuts, menu text and visual design.

No framework change, native rewrite, new backend, re-tuning of animation or release is part of this work. There is no need to migrate users’ data. Preserve uncommitted guide work in this checkout and keep it separate from migration changes.

## What the code should read like

### A concrete example from the clock

[The current clock](../src/shared/clock.ts) treats a report far from its prediction as suspicious until a second report confirms the discrepancy. The condition is compressed into one line.

```js
if (Math.abs(e) > 0.25) { if (odd != null && Math.abs(e - odd) < 0.15) { this.jumps++; set(s.pos, n) } else odd = e; return }
```

The proposed implementation keeps the same comparisons, units and order of effects. This excerpt illustrates the naming and structure inside the clock.

```ts
const jumpThresholdSeconds = 0.25
const confirmationToleranceSeconds = 0.15

function confirmsJump(errorSeconds: number, previousErrorSeconds: number | null) {
  return previousErrorSeconds !== null &&
    Math.abs(errorSeconds - previousErrorSeconds) < confirmationToleranceSeconds
}

// A single late report can look like a seek. Wait for a second matching error.
if (Math.abs(errorSeconds) > jumpThresholdSeconds) {
  if (confirmsJump(errorSeconds, pendingJumpErrorSeconds)) {
    this.jumps++
    resetEstimate(report.pos, report.at)
  } else {
    pendingJumpErrorSeconds = errorSeconds
  }
  return
}
```

Keep the reset responsible for clearing the pending error and smoothing state. Test exactly 250 ms, just beyond 250 ms, and differences on either side of 150 ms. Preserve the existing distinction between a strict greater-than and a strict less-than. Capture the two samples against a controllable clock.

### Rules for the rest of the conversion

| Problem | Decision for Aloud |
| --- | --- |
| Unexplained thresholds | Name values that express a decision or tuning parameter. Keep them beside their owner. Explain the failure they prevent. Keep obvious arithmetic such as a midpoint or a loop increment inline. |
| Magic strings | Derive look IDs and reading modes from the existing registry and mode list. Use typed message maps and discriminated unions for protocol variants. Keep public wire spellings, CSS selectors and saved keys stable. Avoid a global string dictionary. |
| Unclear time and coordinates | Use names such as `reportedAtUnixMs`, `measuredAtMs`, `positionSeconds`, `cssWidth` and `canvasWidth`. Use distinct types at APIs that accept confusable values. Convert once at the boundary. Branded numbers alone cannot prevent every mixed-unit calculation. |
| Compressed orchestration | Replace chains of mutations and nested ternaries with named steps and early returns. Keep the sequence of effects visible. Name a function after its result or action. Split by responsibility, with no file-length quota. |
| Abbreviations | Rename `seat` to `playbackGeneration`, `here` to `isCurrentPlayback` and the two different `dress` functions to `addMissingReadings` and `updateCover`. Keep conventional local maths such as `x`, `y`, `t` and `dt` in short equations where their meaning is established. |
| Repetition | Extract a shared implementation when the callers enforce the same rule. Keep platform or artistic differences explicit. Prefer a small pure function over a configurable base class. |
| Geometry and shaders | Name the artistic controls, coordinate spaces, texture channels, units and limits. Keep the equations readable and preserve operation order, shader source, seed indices and loop bounds during conversion. Avoid allocations and validation inside per-pixel, per-particle and per-frame loops. |
| Formatting | Use the existing two-space indentation, single quotes and semicolon-free style. Expand dense one-line branches and tests. Format only the code being migrated. Keep generated data and embedded shader source out of automatic reformatting. |

### What to share and what to keep separate

- **One clock.** Move the browser-independent clock out of the page directory so neither [lighting](../src/main/lighting.ts) nor the renderer owns the other's dependency. Two independent clock instances must remain.
- **One registry.** Drive validation, available choices and typed module IDs from [the look list](../src/stage/looks/index.ts). Keep Auto and Lyrics outside the 13 standalone renderer IDs. Iris, Slipstream and Silk must still resolve to one module.
- **One sizing calculation.** Extract the 2560 × 1440 pixel-budget calculation from the [desktop](../src/page/app.ts) and [website](../site/src/stage.ts). Keep the web device-ratio cap, desktop cadence estimate and separate slow-frame thresholds in their hosts.
- **One eviction rule if tests confirm the match.** Both hosts retain the active canvas, requested canvas and up to two recent spares. Share the selection of eviction candidates. Keep DOM ownership, loading, context loss and failure recovery in their host until equivalent behaviour is proven.
- **Separate policies.** A live song comparison, a cache key and an Apple cache match use different definitions of identity. The app's Auto director and the website tour have different purposes. A 250 ms clock discrepancy and a 250 ms rendering cut happen to share a value. None of those pairs should be merged by name or number alone.

## How the build will work

Keep the two existing npm projects. Use the TypeScript compiler to emit desktop modules and Vite for the site. The app can keep its local origin, lazy loading and readable file layout without adding another desktop bundler.

1. **Strict checking.** Use shared compiler settings with separate checks for Node/Electron, browser code, the site and the classic SignalRGB script. Scope globals to their host. The site's `window.aloud` inspection object and the desktop preload's `window.aloud` API are unrelated. Keep Node globals out of browser code. Enable strict checking for every converted file immediately. Temporarily allow unconverted JavaScript inputs. Track remaining files and remove that allowance at the end.
2. **Desktop output.** Emit into an ignored directory such as `.compiled/`, preserving the relative module tree. Keep `dist/` for packaging. Use Node-compatible ESM imports with runtime extensions and a `.cts` preload emitting `.cjs`. Keep the sandboxed preload self-contained except for Electron and erased type imports. Use development source maps. Clean stale output before tests and packaging.
3. **Paths and resources.** Separate the application root containing helpers, fonts and dependencies from the compiled module root. Update [the custom scheme](../src/main/scheme.ts), main entry, preload, reading worker and render harness together. Stage HTML, CSS, SVG, WebP and needed fixture files at their expected paths. Keep `aloud://app/`, local covers, films, BudouX mapping and path checks intact. Verify emitted URLs in a real window. TypeScript path aliases alone cannot change runtime URLs.
4. **Website.** Keep Vite consuming TypeScript source directly, including shared files outside the site folder. Replace the [extension-dependent glob](../site/src/looks.ts) with a typed, finite set of lazy imports or an equivalent checked module map. During mixed JS/TS builds, prove that every renderer resolves in both hosts. Keep the initial `.js` class applied before first paint through generated bootstrap code. Preserve the no-script fallback. A site-only install must still build without the desktop dependencies. The language generator can continue to require both installs.
5. **Tools and tests.** Compile Node tests and tools with their relative paths intact. Separate source-tree inspections from checks of emitted code. Replace the [copy test's regex over a JavaScript declaration](../test/copy.test.mts) with an import of the authoritative headings and retain its HTML comparison and copy checks. Keep the actual look registry, previews and generated lighting output under test. Move executable browser snippets in the icon and look tools to typed browser entry points. Continue to accept user-supplied diagnostic expressions as data.
6. **Distribution.** Update [the package filter](../tools/pack.mts) to ship executable output, required dependencies, assets, licences and exactly the target helper. Exclude TypeScript source, stale JavaScript, test fixtures and development tools. Compile the SignalRGB script as a classic script and insert it into the standalone HTML, preserving the global callback, host variables, metadata and published resource path. Keep a directly usable effect for people who copy it from the repository, with a reproducibility check if the generated HTML remains tracked.

Preserve `npm start`, `npm test`, the pack and release commands, native rebuilds, icon generation and site commands. Add `npm run typecheck` in both projects and a watch path for desktop development. Give direct tools such as the look renderer a stable npm entry that builds before running. Update every documented command and check flag forwarding, especially `--data`, `--quiet` and the render harness's flags.

## Implementation sequence

For each slice, establish the behaviour first, convert and type it, then make the readability changes in a separately reviewable diff. Keep the app runnable between slices. Convert the related tests alongside the code they cover. Leave changes to visible behaviour in separate fixes with their own failing examples.

### 0. Record a reproducible baseline

- [ ] Record the starting commit, lockfiles, platform, Electron version, device scale and graphics environment. Rerun all 87 existing tests and a clean production site build.
- [ ] Use [Soundcheck](../tools/looks/demo.json) and [the simulator](../tools/pretend.mts) with an isolated profile. Save expected clock traces, selected lyric lines, voices, seeds, Auto cuts and frame references outside production assets.
- [ ] Add missing tests for rapid A/B/A track changes, stale asynchronous results, old settings and caches, the site's tap timing and loader failures. Capture baseline performance before editing rendering code.

**Exit when** the same fixture can be replayed without real music or a personal cache, and a regression can be attributed to a particular change.

### 1. Prove the build and the clock

- [ ] Introduce the build layout above with a temporary mix of source languages. Convert [the clock](../src/shared/clock.ts) and [its tests](../test/clock.test.mts). Check that existing JavaScript callers resolve the compiled module.
- [ ] Apply the clock naming example. Separate report acceptance, buffering, discontinuity confirmation and gradual correction while keeping state transitions in order.
- [ ] Exercise preload IPC, one dictionary request, one Canvas look, one WebGL look, the shared lighting clock, the render tool and an unpacked Mac app. Verify a site-only build still works.

**Exit when** a clean checkout can start, test and pack without a manual compile, the clock traces match, and the first converted module provides a good model for the rest.

### 2. Define the shared data model

- [ ] Convert [shared code](../src/shared) and introduce types next to the functions that create them. Distinguish provider input, parsed lyrics, display lines, independent vocals, scenes and draw frames.
- [ ] Model pending, timed, untimed, instrumental and missing results accurately. Keep the difference between a word's fill end, measured release, line end and scene handoff. Use named tuples for generated reading ranges and a separate type for supplied timed readings.
- [ ] Type the native command and event protocol, IPC in each direction and worker requests and replies. Keep runtime values from files, JSON, helpers and providers unknown until checked. Reuse existing parsers and preserve accepted legacy forms.

**Exit when** both hosts consume the same contracts and tests catch swapped reply payloads, invalid look IDs and timed-word access on an untimed line.

### 3. Convert lyrics, reading and Electron main

- [ ] Break [lyric selection](../src/main/lyrics/choose.ts) into candidate filtering, deduplication, agreement scoring, cue correction and donor alignment. Give thresholds names at the stage where they matter. Preserve sort tie-breaking, Unicode handling and the order of votes.
- [ ] Type the Apple reader, TTML and LRC parsers, online results, stores, rules and dictionary adapters. Keep worker loading lazy and test worker errors and shutdown.
- [ ] Reduce [main.ts](../src/main/main.ts) to lifecycle and wiring. Give window state, recording resolution, artwork, import, seek acknowledgement and IPC handlers clear owners. Keep cancellation and generation checks together. Preserve the external helper protocol without rebuilding native binaries.

**Exit when** old settings and cache fixtures still load, imports win and undo correctly, stale work cannot overwrite a new song, and the application starts with the same permission and isolation settings.

### 4. Convert the stage in small groups

| Order | Work | Proof before proceeding |
| --- | --- | --- |
| A | Faces, score, colour, typography, movement, frame construction, registry and loader | Same breaks, scene IDs, palettes, energy range, cut flags and active voices |
| B | Lyrics, Auto, blank example, Paper and Prism | Same scrolling, hit regions, cuts, two-voice layout and printing plates |
| C | Dive and Stretch, individually | Same camera stops, inverse scroll travel, rests, cell coverage and spring motion |
| D | Coil on its own | Same seeded forms, choreography, tilt limits, surface meshes and lead visibility |
| E | Liquid, Dust, Trails, Melt, Sleeve and the shared light shader, one module at a time | Same masks, history resets, live and fallback levels, dropped resources and visual references |

Coil, which Inkwell has since replaced, was 1,674 lines including shader source. Separate the song planner and morph calculations, strip and lead rasterisation, shaders, then GPU setup and drawing. Keep a small public entry. In [Dive](../src/stage/looks/dive.ts), isolate the stop plan, mask search and camera maths. In [Stretch](../src/stage/looks/stretch.ts), isolate tree layout, cue shares and painting. Keep the look-specific rules close to their owners.

**Exit when** every renderer passes its own comparison, including cold seeks and reduced motion. A successful type check cannot establish that a shader compiles or a word fits.

### 5. Convert the desktop interface and lighting effect

- [ ] Split [the page coordinator](../src/page/app.ts) into look selection, song preparation, cover presentation, seeking and drawing. Keep chosen, auditioned and actually visible looks distinct.
- [ ] Type the dial, panel, scales, buttons, fonts, audio envelopes, film API and accessibility state. Make CSS and canvas pixel conversion explicit. Retain keyboard, pointer capture, blur and cancellation paths.
- [ ] Convert [the effect](../src/signalrgb/Aloud.html) and run the existing VM tests against its generated HTML. Verify sender filtering, idle fade, field fallback and privacy of the 27-character snapshot.

**Exit when** all 15 picker entries work in an isolated desktop session and keyboard, failed-seek recovery, full screen, resizing, browsing, readings and effect fallbacks match the baseline.

### 6. Convert the site and consolidate verified reuse

- [ ] Split [site main](../site/src/main.ts) around room navigation, line capture, covers, language selection and controls. Keep the stage responsible for drawing. Make elapsed time and scroll-derived time distinct.
- [ ] Type the website loader, song builder, typing canvas, SVG text, font setup, generated language data, release lookup and Vite config. Extract the shared sizing and eviction rules only after both callers have tests.
- [ ] Check desktop and touch layouts, keyboard appearance, partial taps, pasted input, hover previews, switching languages, local covers, reverse scrolling, reduced motion, `?nogl`, disabled JavaScript and download fallback.

**Known issue to isolate.** The current `perform()` compares `last + 420` in milliseconds with a final onset stored in seconds. Record existing results for complete and partially extrapolated taps before conversion. Keep any change to the final hold in a separate tested fix. The migration should make this mistake conspicuous without silently changing the rhythm.

**Exit when** a clean site-only build resolves every available look, the interaction tests reproduce the baseline and a change to the shared stage can be checked from both hosts.

### 7. Close the migration and verify the distribution

- [ ] Finish outstanding test and tool conversions. Remove mixed-language allowances, transitional module paths and obsolete outputs. Check for authored JavaScript in modules, HTML, templates and tooling. Keep the compiler strict. No blanket `any`, suppression comments or untyped catch-all declarations.
- [ ] Run both installs and builds from clean outputs. Check site-only installation separately. Verify all guide links and examples affected by moves, including root, stage, look and website documentation.
- [ ] Build both platform packages into a fresh output location, inspect their contents and exercise them on their target systems where available. Verify archive layout, names and checksums locally. Do not publish, deploy or replace an installed copy.

## Verification and completion

| Evidence | Passing condition |
| --- | --- |
| Type safety | Both projects type-check independently. Every authored JS entry has a TS source. Every test and tool is included. No renderer requires Node globals. |
| Behaviour | All 87 original cases and added regression tests pass without weakened assertions. The same settings, recording keys, caches, imported lyrics and native messages remain usable. |
| Known moment | With the render-tool key and Soundcheck at 7.55 s, expect 18 scenes, four vocals in the record, scene 2 and the active answer from 7.42 to 8.02 s. Verify the desktop separately with its recording-derived key. |
| Rendering | Compare all 13 standalone looks, Lyrics and Auto. Sample before, on and after cues, including held notes, overlapping voices, long gaps, backward seeks, narrow and wide screens, Arabic, Japanese and joined writing. Check both warmed and cold history. |
| Performance | On the same hardware and inputs, compare repeated 600-frame runs at 2560 × 1440. Track median, p95, startup cost, GL errors and resolution reductions. Investigate regressions outside baseline variation. Compare exact deterministic plans and inspect pixel differences with fixed fonts and scale. |
| Packaging | Both unpacked apps contain their intended helper, runtime modules, dictionaries, fonts, effect and notices. Exercise lazy paths from the packaged app. Record actual Mac and Windows results separately. A cross-build does not verify Windows playback or audio capture. |
| Reviewability | The clock, lyric matching, look planning and site input paths can each be followed from entry to output without decoding ambiguous names or hidden unit changes. Each extracted shared rule has tests for its callers. |

**Rollback.** Keep each passing slice independently reversible. If a renderer changes output, revert its extraction first and compare the typed version against the baseline. If the build layout fails, resolve that in the pilot before converting more files. Keep persistent formats unchanged so a previous build can still open the same profile.

**Review decision.** Start with the baseline and compiled clock pilot. Use that result to judge readability, build complexity and parity before expanding the conversion. This document proposes the work. It does not change the app.
