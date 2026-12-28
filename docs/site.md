# How the website performs a song without playing one

[Guide](README.md) / [The stage](looks.md) / Website / [Build and release](operations.md)

The site is a second client of Aloud's graphics code. The desktop asks Apple Music where it is in a recording. The page can use elapsed time, the rhythm of typing or the position of the scrollbar. Each supplies numbers to the same scene and drawing functions. That is why its demo can respond to a new sentence, a different language and a visitor's picture without rendering a video on a server.

[Input and timing](#from-three-taps-to-eight-looks) / [Scrolling](#how-scroll-position-becomes-a-dive) / [Typography](#how-the-dock-letters-fit) / [Colours](#one-cover-colours-the-entire-page) / [Language assets](#ten-language-examples-without-shipping-the-dictionaries) / [Deployment](#building-and-serving-the-page)

## What is shared

[The static HTML](../site/index.html) contains a stage, four anchor stops, a dock and a separate download section. [main.ts](../site/src/main.ts) connects [navigation](../site/src/navigation.ts), [line capture](../site/src/capture.ts), [covers](../site/src/cover-picker.ts) and [language selection](../site/src/language-picker.ts). [stage.ts](../site/src/stage.ts) owns canvas lifetimes and time. [songs.ts](../site/src/songs.ts) makes timed lines and an explicit list of look changes. The site's `window.aloud` exposes stage, current room and visitor song for inspection. The desktop uses that same global name for the IPC bridge in its own page.

| Part | On the desktop | On the site |
| --- | --- | --- |
| Source | Player reports, lyrics and cover files | Demo copy, typed or tapped words, precomputed language examples and local images |
| Clock | Reconciled to external reports | Local elapsed time capped at 50 ms per draw, or a scroll-derived position |
| Common path | [Reading modes](../src/shared/reading.ts), [voices](../src/shared/timing.ts), [scene score](../src/stage/kinetic/score.ts), [ink](../src/stage/kinetic/ink.ts), [frames](../src/stage/looks/frame.ts) | Imports those same modules from outside the site directory |
| Look selection | Seeded verse, hook and break plan | Authored cast, eight repetitions of one performance, or a tour cycling at lead changes |
| Lyrics | Permanent scrolling stage with its own controls | [Adapter](../site/src/looks.ts) exposes the stage as a look, passes the separate `sung` data and gives it the width above the dock |
| Audio | Optional Windows levels for seven looks | No audio playback or capture. The looks use clock and cue fallbacks. |
| Persistence | Settings and per-recording files | The current line, artwork and choices live in page memory |

The website's Auto tour is deliberate demo behaviour. It excludes Auto itself, keeps available looks and moves Lyrics to the end. The desktop [director](../src/stage/looks/director.ts) has a different job, choosing cuts that suit a recording. **Fourteen looks** counts the 13 canvas looks plus Lyrics. The fifteenth button is Auto. A [copy test](../test/copy.test.mts) derives the count from the registry and compares the HTML headings with the words used during the scroll animation.

### Four stops

- **Your line.** The first five demo lines use Dive, Prism, Stretch, Liquid and Inkwell. The final invitation changes with pointer capability. The artificial speaking duration is 170 ms plus 50 ms per character up to eight, with 400 ms extra on a last word or one before a parenthesis, divided by the line's rate. An answer gets a 340 ms gap. Each mark ends at 90% of its allotted duration. Dive's opening rate is .7 versus .85 for the others, slowing whole-screen changes.
- **Looks.** A moving mouse can try a name after 130 ms. A stationary pointer with content scrolling beneath it cannot accidentally select a look. A click fixes the choice, leaving cancels the preview and tapping the stage advances the tour. Bright text shows what is playing. A filled block shows what was chosen.
- **Languages.** Malayalam opens the room because it demonstrates a reading even though Spanish comes first in the list. Looping advances through the examples until the visitor picks one or changes reading mode. The page can continue to change the look on subsequent turns.
- **Cover.** Selecting an image changes both the performance and the surrounding controls. This room chooses Trails where available and Stretch otherwise.

## From three taps to eight looks

Suppose a visitor taps “one two three” at 10.00, 10.30 and 10.70 seconds on the browser's performance clock. Give [`yourSong`](../site/src/songs.ts) an end estimate of 11.25. The absolute starting time disappears. The useful information is the **intervals** and the hold on the final word.

| Step | Calculation | Result |
| --- | --- | --- |
| Normalise | Take differences and clamp each noninitial gap to 0.2–1.5 s | 0, 0.30, 0.40 |
| Fit the line | Scale the gaps together only when their sum exceeds 6.5 s. Add them cumulatively. | Starts at 0, 0.30 and 0.70 |
| End the phrase | Clamp the last hold to 0.45–1.1 s. Cap each word's raw duration at 1.2 s. | Last release at 1.25 |
| Make the reply | Echo up to the final three words after 0.42 s, preserving their intervals | Answer from 1.67 to 2.92 |
| Place it in the song | Add a 0.30 s lead-in and run through the shared voice splitter | Lead starts at 0.30, 0.60 and 1.00. Reply starts at 1.97, 2.27 and 2.67 and ends at 3.22. |
| Repeat | Add 1.05 s of space to the 2.92 s performance | Period 3.97 s. Stretch opens, Prism takes over at 4.27, Dive at 8.24. |

Dust, Inkwell, Paper, Liquid and Trails follow. The first cast entry starts at zero to cover the lead-in. Each repetition gets the same timings. The page overrides scene colours cyclically so a repeated line does not stay one hook colour throughout. An opening ordinary or full-width parenthesis disables the automatic reply. The visitor can supply their own aside. Trailing punctuation is stripped from autogenerated answer words.

The shared wrapper adds an extra “Aloud” line three seconds beyond the audible-length equivalent and scores through six extra seconds. The loop returns to zero before that line. Dive still has a future destination when it computes the final approach.

### Capturing the rhythm

The input has a 60-character HTML limit. [`wordsOf`](../site/src/songs.ts) splits on whitespace, then tries phrase segmentation for unspaced material. New word slots receive the current timestamp. Deleting words truncates the array. This is a count-based model, so correcting a word in the middle cannot reconstruct the exact rhythm of the edit. Pasting a whole sentence assigns equal starts which the 200 ms minimum subsequently separates.

On desktop, Enter or 1.3 s without input performs the line. Typing can resume before a later blur. On touch, the idle interval is four seconds. A form submission or keyboard dismissal can finish sooner. Taps record the current visible lead. A complete sequence plays after 520 ms. If the user stops partway for 2.2 s, the remaining gaps take the mean interval so far or 400 ms after a single tap. A 900 ms guard keeps stray taps after replay from starting another performance.

There is a unit mismatch in [`finishSeconds`](../site/src/taps.ts). `lastInputMs` is in milliseconds and the onset array is in seconds. The current conditional compares `last + 420` directly with the final onset before converting the true branch to seconds. That makes the branch almost always true. For extrapolated taps the final hold clamp in `yourSong` bounds the result.

[The live typing canvas](../site/src/typing.ts) uses the stage's `place` with the press style and synthetic indices. It recomputes layout when text or geometry changes. Each new piece starts at .88 scale. Existing positions and scales approach their targets by `1 − exp(−26 dt)`. Illumination uses a faster coefficient of 40. A tap adds a 6% swell decaying with coefficient 9. A caret after the last piece is visible for 560 ms per second, or steadily with reduced motion. This feedback uses its own canvas while the song time is suspended.

On phones the script moves the real input into the stage, keeping the form association through `form="say"`. The input is transparent, positioned near the top and focused with `preventScroll`. A `visualViewport` listener supplies `--seen` and `--off` as the keyboard changes the visible height and offset. The canvas paints the letters above the keyboard. On a desktop the field stays over the invitation and shrinks to a 32 px minimum for overflow. The choice of input path uses `(hover: none)`, independent of the CSS width breakpoints.

## How scroll position becomes a Dive

[Layout](../site/src/style.css) makes the interactive area 400 small viewport heights. The stage is fixed and its height subtracts the measured sticky dock. A ResizeObserver updates `--under`. Four empty anchor targets occupy 0, 100, 200 and 300 svh. The last section, Get Aloud, is regular content with its own minimum height.

1. [`where`](../site/src/main.ts) divides scroll position by one quarter of page height and clamps it to 0–3. Rounding selects the nearest panel, even while the drawing is still between two headings. Navigation has an extra position for the download beyond room three.
2. The first and last 7% of an interval belong to the settled room. Within the remaining 86%, progress is `(fraction - .07) / .86`. Halfway through a scroll, progress is exactly .5. Scrolling down can begin inside the word currently on screen. Moving back up rebuilds a chain from the initial line through the headings.
3. [`aim`](../site/src/stage.ts) builds synthetic lines at `.5 + i × 2.71` seconds, ending at `1.9 + i × 2.71`. It scores them and asks [Dive](../src/stage/looks/dive.ts) for the actual shot plan. The first shot is the initial colour, so movement between lines uses the next shot's index.
4. Dive already has an acceleration curve. Applying scroll progress directly as time would run that easing on top of the scroll gesture. The site mixes 65% linear travel with 35% smoothstep, bounds it by the end of Dive's curve and calls `unfall` to recover camera time between `go` and `land`. The camera can retrace its path in reverse without playing an animation backwards.
5. A downward arrival can hold a heading for 900 ms. Interacting with the room can end the hold. With reduced motion the nearest room is entered immediately and this fall is skipped.

On release, the code waits 140 ms after scroll end or a debounced scroll fallback. Outside a small tolerance it chooses the next stop **in the direction of travel**. A cubic ease-in-out takes 350 ms plus up to 650 ms proportional to the remaining distance. Wheel or touch interrupts it. Keyboard room steps take one second. Native scroll snap would simplify settling, but the current code coordinates residual movement, heading time, active panel and cancellation with one numerical position.

## How the dock letters fit

[The `pull` helper](../site/src/pull.ts) measures uppercase words using a 100 px Anton canvas font. It uses actual left and right ink bounds, ascent and descent. The resulting SVG viewBox starts at the negative left bearing and negative ascent. A text node sits on the baseline. With `preserveAspectRatio="none"`, each word can exactly occupy the rectangle CSS gives it. These are still SVG text elements using the font. A visually clipped span retains the original wording and the SVGs are hidden from assistive technology.

The measured width divided by height becomes `--wide`. For example, a ratio of 2.5 at a specified 22 px height produces a 55 px word on desktop. With flexible width that same ratio becomes a flex weight. The invitation uses a transparent face and non-scaling 2.5 px stroke until hover. Buttons can grow vertically on hover and compress on press. The desktop Get Aloud block stacks the two words and uses inverse ratios, so the shorter word gets more height at equal width.

| Viewport in CSS pixels | What [the stylesheet](../site/src/style.css) changes |
| --- | --- |
| At least 900 wide and 541 high | A 60 px dial row and a 130 px content row. Natural letter proportions except the poster-like download block. At full width the columns are 104 px, 236 px, flexible space and 156 px. |
| 900–1407 wide, desktop height | Remove the sleeve, give the text column 208 px and keep the interactive area flexible. Through 1199 the second row grows to 170 px and the look names can wrap further. |
| Through 899 wide | Stack cover and header, a 123 px panel and a 28 px hint. The look names occupy three rows of five. The current navigation name borrows room from neighbours. Get Aloud occupies its own row above the safe-area inset. |
| 600–899 wide and at least 541 high | Taller navigation and download lettering. The six cover choices fit one row. |
| Through 540 high | A 72 px content row and 44 px navigation strip. Look and language lists can scroll horizontally. Header and hints stay available as clipped text. |
| Download area | One column through 1100 px. At 1101 and up, the two articles share five subgrid rows. Paragraphs are limited to 52ch. The first column uses 1.4 shares of available width. |

Two changes have unusually explicit evidence. [90f4112](https://github.com/AlenVelocity/aloud/commit/90f4112) brought back the desktop dial and natural letter shapes because full-width words flattened on a desk. [dbc578e](https://github.com/AlenVelocity/aloud/commit/dbc578e) uses 61 discrete 2 px boxes in a flex row so the ticks render consistently. A repeating gradient with fractional intervals can distribute coverage unevenly. A 4 px hand moves by 25% per stop, including the final trip to download. It resembles the app's canvas ruler but uses DOM boxes here.

## One cover colours the entire page

[Five covers](../site/src/covers.ts) use a 600-unit drawing grid at double resolution. The first uses the open-mouthed lowercase a. Tide has four sine boundaries and an orange sun. Court uses a rectangle, circle and spot. Plum places concentric discs at one corner. Mono fills alternating cells of a 5 × 5 checkerboard and replaces its centre with red. Each generated canvas is cached. A visitor image goes through `createImageBitmap`, a square centre crop and a 1200 px cap. A 160 px preview and 240 px sleeve can be drawn from that image. No upload is involved.

[`dye`](../site/src/main.ts) calls the shared [palette code](../src/stage/kinetic/ink.ts) with a fixed seed of 13. The first pair supplies the room and its text. The third supplies the dock. With light type, the code scales down its background channels in steps of .04 while calculated contrast is below 8.5 and the multiplier remains above .4. It prefers the second, then first, ground with at least 4.5 contrast against the resulting dock, falling back to the dock's own type colour. These checks cover selected colour pairs only.

Registered CSS colour properties animate room, dock and accent over 350 ms. The smaller tones mix in OKLab. The initial red and plum values match the first theme before JavaScript takes over. The browser theme-colour meta value tracks the dock. Download articles use colours by position because Windows can move ahead of Mac.

## Ten language examples without shipping the dictionaries

[`npm run languages`](../site/tools/languages.mts) in the site folder runs the desktop reading worker at build preparation time. It splits a marked sentence about a sleeping cat into a lead and reply in Spanish, Ukrainian, Japanese, Korean, Mandarin, Cantonese, Greek, Malayalam, Hindi and Arabic. Vertical bars supply explicit phrase boundaries where needed. Ukrainian and Cantonese have overrides because one line can be too short for automatic detection. The generator writes [JSON](../site/src/languages.json) with original text, reading ranges, Latin spelling, token arrays and known phrases.

The script also runs `uvx` with FontTools and Brotli on eight desktop WOFF2s. Its character set includes the names, original strings, capitals, Greek locale capitals, readings and punctuation. [type.ts](../site/src/type.ts) loads faces on demand and installs the example phrase map. The desktop's Japanese face is preloaded in its setup. The site declares a Japanese subset, but [`filesFor('ja')`](../src/stage/faces.ts) falls back to the Latin set's empty file list. Japanese display can therefore use system fallback even though the build emits that asset. Malayalam likewise relies on system coverage. Custom text outside the subsets can look different on different devices.

The original, Below and Only modes still use the shared range alignment. Without a reading the controls are disabled. The site has no general-purpose dictionary worker for visitor text. Running the full dictionaries in-browser would broaden coverage at the expense of the initial or first-use download.

## Building and serving the page

[The Vite configuration](../site/vite.config.ts) allows the parent tree in development, binds to loopback on strict port 1423 and previews on 1424. It inserts `SITE` or the default public origin into canonical, social and fallback markup, targets ES2022 and emits separate assets. [The loader](../site/src/looks.ts) uses the [shared map of lazy imports](../src/stage/looks/index.ts). The compiler checks that every standalone look has a loader. The three light effects share one file. Lyrics loads separately. A new registry entry alone cannot add a new module to this build.

- **Graphics.** A disposable WebGL 2 probe, or `?nogl`, limits the menu to Auto, Dive, Paper and Stretch when needed. Unavailable scheduled choices fall back to Dive. There are separate canvases for typing and the scroll fall. The site caps device ratio at 2.5, then total area at 2560 × 1440. More than 30% slow frames in 90 samples can shrink a look by .8. Slow means over 26 ms, with gaps above 250 ms ignored. This differs from the desktop cadence estimator.
- **Idle and accessibility.** Hidden documents skip frames. Paused views have a short redraw allowance and pending modules can still finish. The download area can idle the stage. A skip link, labelled controls, original text equivalents, radio groups with one Tab stop and arrow movement, focus-driven room changes and motion preferences supplement the canvas. Without scripts, CSS hides the interactive parts and the HTML still carries the description, languages and download paths. Failure after the early `.js` class is set is a different case.
- **Release discovery.** [get.ts](../site/src/get.ts) immediately sets links from fallback 0.1.2. Once the download section intersects, it asks GitHub for the latest release once. A strict `vX.Y.Z` tag and both expected archive names must be present to switch links. This check does not look for the checksum file the installer needs. Windows visitors see their article first. The phone path offers sharing or clipboard copy, with text selection if clipboard access fails. An HTTPS page generates its install command from the current origin.
- **Hosting.** [vercel.json](../site/vercel.json) runs npm ci and the build, publishes dist, marks hashed assets immutable for a year and serves the installer as revalidated plain text. The [site README](../site/README.md) describes a Vercel project rooted at site with access to files above it and production on main. That describes the intended deployment setup. It does not prove which commit is currently live.

[Continue to building and checking Aloud](operations.md) / [Guide](README.md)
