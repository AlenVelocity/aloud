# How Aloud draws a song

[Guide](README.md) / [Words and timing](words.md) / The stage / [Website](site.md)

A single word can fill from left to right in Lyrics, become a doorway in Dive, borrow width from its neighbours in Stretch or shed grains of pigment in Dust. The source data for all four can be identical. What changes is where the renderer puts that data. Lyrics stores a horizontal position in each row. Dive searches the strokes of the word. Stretch changes the proportions of a layout tree. Dust stores points the GPU can move.

![Eight Aloud word looks across several scripts](looks.jpg)

The [picker](../src/stage/looks/index.ts) has **15 entries**. Auto chooses a sequence. Lyrics owns a scrolling page. The remaining 13 own canvases. The small images below are the app's actual menu previews, rendered in a fixed grey palette so you can compare the shapes. During playback the cover supplies the colours.

| What to read | Where to start |
|---|---|
| How one song becomes pictures | [A worked example](#one-line-on-two-timelines) / [Scene planning](#how-the-score-works) / [Type and colour](#how-the-type-fits) |
| The two special entries | [Lyrics](#lyrics) / [Auto](#auto) |
| Flat type and printing plates | [Paper](#paper) / [Prism](#prism) |
| Type as geometry | [Dive](#dive) / [Stretch](#stretch) / [Inkwell](#inkwell) |
| Type as a material | [Liquid](#liquid) / [Dust](#dust) / [Trails](#trails) |
| Pictures that work without lyrics | [Melt](#melt) / [Sleeve](#sleeve) / [Iris](#iris) / [Slipstream](#slipstream) / [Silk](#silk) |
| Special cases and development | [Films](#films) / [How to inspect a look](#how-to-inspect-a-look) |

## One line on two timelines

Follow [`put()` in the page](../src/page/app.ts) first. It applies the selected reading mode, waits for any missing typefaces, then separates timed leads and backing voices with [`voices()`](../src/shared/timing.ts). The page's variable **`score`** is the input to the scrolling stage. The function **`score()`** imported as `compose` makes a different object, **`record`**, for the other looks. This naming distinction explains why the same silence can produce three dots in one place and a sequence of musical rests in another.

Consider this synthetic 20-second song after voice separation. The line at 12 seconds has only a line time.

```js
const song = {
  kind: 'timed', name: 'Studio', artist: 'Test', key: 'demo', dur: 20,
  lines: [
    { t: 3, end: 5, text: 'North, east!', words: [
      { t: 3, end: 4, text: 'North' },
      { t: 4, end: 4.6, release: 5, text: 'east' }
    ] },
    { t: 12, end: 15, text: 'North, east!' }
  ],
  vocals: [{ kind: 'answer', text: 'West', t: 5, end: 6, of: 0 }]
}
```

| Song time | Scrolling Lyrics | Input to the word looks |
|---|---|---|
| 0–3 s | The first line is already in the column. A three-second intro is too short for dots. | A title scene shows Studio and credits Test. |
| 4.30 s | The fill has crossed half of the measured width of “east”. Its note can still lift the letters until 5 s. | Scene 1 is already a hook because the same text recurs later. The second word is 300 ms old. |
| 5–6 s | “West” gets a right-aligned band. A gap marker starts at 5.5 s but the active answer suppresses its dots. | “West” points to scene 1. Adding the title shifted its original index of 0. |
| 6–12 s | Three dots fill in turn until the next cue. | The first scene's singing ended at 5 s. Its screen time lasts until 6.55 s, then a title scene covers the break. Dive substitutes rests. |
| 12–20 s | The returning line lights as one unit. The script adds no trailing gap marker. | The same line ID returns with both `hook` and `repeat`. A final title scene begins at 15.55 s. |

Here **`word.end`** controls a fill, **`word.release`** can describe a measured note ending, **`line.end`** describes the end of the line and **`scene.until`** hands the screen to the next scene. Changing one to fix a bug in another can move transitions or stretch a note incorrectly.

## How the score works

[`kinetic/score.ts`](../src/stage/kinetic/score.ts) removes empty lines and handles short runs of asides. One or two consecutive asides can become answers to the preceding lead if they start less than 1.5 seconds after its end and span less than five seconds. A longer passage can carry the scene in its own right. Explicit vocals join these answers in time order. The code remaps their owners after inserting any title scenes.

- **Identity.** [`hash()`](../src/shared/text.ts) applies a 32-bit FNV-1a style loop to the song key, falling back to name and artist. Hashing the seed plus display text gives a scene ID. A first pass marks exact text repeats as hooks, even at their first appearance. This is a useful chorus heuristic. A repeated ad-lib also qualifies, and a punctuation change can prevent a match.
- **Pace and sections.** Pace is the median nonempty line duration, with a three-second fallback. A new section starts after a gap over two seconds or every sixth lead. These are visual divisions. The player supplies no bar grid here.
- **Silence.** A named song gets opening credits if the first lead starts after two seconds or there are no leads. If the next cue or the song end is more than 4.5 seconds beyond the last associated voice, the current scene keeps 550 ms and credits occupy the remainder. The title note and up to two slash-separated artist credits occupy the smaller reading line. A binary search finds the latest scene at or before the playhead, clamping to the first scene before its cue.
- **Colour.** Titles request palette 0, hooks request 1, and other lines alternate between 0 and 2 by section. A 1.25-second minimum between actual palette changes prevents fast alternation. Each renderer still controls its own motion and effects.
- **Words.** `pieces()` searches forward through the display text for each timed fragment, keeping punctuation and unmatched text. The example produces “North,” and “east!” even though neither timing token carries punctuation. The common `sustain()` uses `release ?? end`, rejects durations below 580 ms and eases in after 120 ms, then out over the last 180 ms. Individual looks use stricter rules for some effects.

### What one frame contains

[`frameFor()`](../src/stage/looks/frame.ts) takes the current and previous **song times** for this canvas. A first draw, explicit cut, backwards step or jump over 250 ms sets `cut = true` and `dt = 0`. Each frame carries the previous, current and next scenes, voices whose interval contains `t`, the three colour pairs, canvas size, effective pixel ratio, Energy as `wild` from 0 to 1, and `still` for scrubbing or reduced motion.

At 1280 × 720 and pixel ratio 1, the type box is `{ x: 89.6, y: 50.4, w: 1100.8, h: 553.6 }`. It keeps 7% on either side and reserves 116 px below the type. Short windows use 96 px, capped at 34% of the height. The controls can fade in without moving the words. Some looks deliberately extend the picture outside this box.

Only **Inkwell, Dust, Melt, Sleeve, Iris, Slipstream and Silk** have `hears: true`. When the desktop host has live levels it forwards them only to those seven. Otherwise the frame estimates a pulse from the latest onset, decaying as `exp(−5 × age)` with a multiplier of 1 at line start and 0.6 on later words. A title gets slow sine waves. At 4.30 s in the example the pulse is about 0.134. Melt and Sleeve also have their own fallback rhythms. Still frames receive zero levels.

The distinction matters when debugging. A word landing in Paper may coincide with a drum hit because both fall on the cue. It has no live drum input. Also, `still` asks a look for a settled composition at a given time. A song can keep advancing and change that composition.

## How the type fits

[Desktop font setup](../src/page/type-setup.ts) registers local WOFF2 files via `FontFace`. It starts with DM Sans, Anton, their extended sets and Noto JP. It loads additional faces for the song, mixed-script lines and title, and tolerates a failed load by allowing system fallback. [`faces.ts`](../src/stage/faces.ts) exposes live bindings for the broad `FACE` and condensed `TALL`. Read them after setting the song's language. Measuring a fallback font first can invalidate every cached position.

- Greek and Cyrillic use Sofia Sans and Sofia Tall with Noto fallback. The `marks` set moves the entire broad face to Noto Sans, keeping accented letters consistent. Chinese pinyin with tone marks can use Noto SC throughout. Uppercasing uses locale hints for Greek and Turkish.
- BudouX handles phrase boundaries for Japanese, Chinese and Thai on desktop. A character heuristic selects the traditional Chinese model. The fallback [segmenter](../src/stage/faces.ts) attaches punctuation to the preceding segment. Phrase boundaries and word timings can differ.
- [Script predicates](../src/shared/script.ts) answer separate questions about unspaced writing, joining and direction. `upright()` adds right-to-left marks around isolated Arabic or Hebrew pieces. The kinetic layout reverses the row while keeping consecutive Latin words in order. This is a targeted ordering algorithm. Complex mixed punctuation and numbers warrant visual tests.

[`compose()`](../src/stage/kinetic/type.ts) shapes each piece with Canvas 2D at **128 px** and measures the actual ink bounds, including bearings, ascenders and descenders. Tracking is zero for scripts the code calls `solid`, +1 px for condensed letters, −4 px for the heaviest broad face and −2 px for lighter broad text. Oversized non-joining runs can split recursively at grapheme boundaries. Ties protect syllables of one word and discourage cuts inside a phrase.

The row count starts with a square-root estimate from total width and available aspect ratio. A greedy search balances ink widths, discounting breaks after punctuation. A word held for over 720 ms by measured release, or sometimes a substantial last word, can get its own row. This featured row can grow up to 3.25×, versus 2× for other lead rows. A condensed composition may remeasure it in the broad face for contrast.

| Internal style | Starting treatment before look-specific overrides |
|---|---|
| `orbit` | Broad, centred rows |
| `press` | Condensed where available, with a 0.87 horizontal factor on the featured row |
| `rush` | Alternating row alignment outside hooks |
| `fold` | End alignment with direction taken into account |

A second voice is a caption: the same styles and the same capitals, at one even size and with 6 px more tracking, because every look draws something round its letters. It takes the condensed face when it is longer than 18 characters, and a second row once that makes it a good deal larger.

[`place()` in the kit](../src/stage/looks/kit.ts) fits the rows to the box, reserves room for a reading, then returns pixel positions, baselines, scales, onsets and font data. `letters()` uses grapheme segmentation, keeping joined or right-to-left pieces whole. `ink()` can draw an outline by stroking onto a separate canvas and erasing the face with `destination-out`. That leaves a clean outside edge even where the font's strokes overlap. A bounded sprite cache saves repeating that work.

Rendering each word as a DOM span is another option. That gives native selection and layout. Here the same measured position also has to become a texture, a particle target or an opening through a letter. Canvas makes those operations share coordinates. The cost is explicit work for text direction, hit testing and accessibility. The [page](../src/page/app.ts) sets the visible canvas or host's accessible label from the current cue and active vocals.

### Colour from the cover

[`ink.ts`](../src/stage/kinetic/ink.ts) samples a **48 × 48** cover, skips transparent pixels, linearises sRGB and converts it to OKLCH. Hue separates which colour a pixel has from how bright and saturated it is. Chroma below 0.035 contributes no hue vote. The rest vote in 36 ten-degree bins, with chroma capped at 0.2 and dark pixels downweighted. Neighbour smoothing reduces the effect of a bin boundary. Up to three peaks must be more than 45° apart and each clear 1.8% of total smoothed votes.

The output is three **ground and type pairs**. The seed fills in missing hues. Near-monochrome art gets near-black, near-white and an accent. A missing cover instead gets a seeded colour scheme. Yellow tends to open bright, deep yellows shift toward orange or green, and violet can go darker. The code reduces chroma in steps of 0.004 until the result fits the target RGB range within tolerance. Cream `#fff9e9` and coal `#17151c` anchor the type. Looks can reorder tones by linear-light luminance or derive accents. These heuristics aim for readability. They do not certify a contrast ratio for every animated pixel.

A simple average would merge opposing colours into grey. A full clustering pass could identify more nuanced palettes, but would still need rules for choosing readable text and handling a black-and-white cover.

## Lyrics

The [stage entry point](../src/stage/index.ts) exports the [scrolling renderer](../src/stage/focus/index.ts) and language helpers. This stage replaced the original folded-paper screen in [`fdedeb8`](https://github.com/AlenVelocity/aloud/commit/fdedeb8). The selectable Paper look arrived later with the 15-choice release in [`079d1a4`](https://github.com/AlenVelocity/aloud/commit/079d1a4).

**Layout.** [`focus/lines.ts`](../src/stage/focus/lines.ts) measures at 100 px, weight 710, with −0.036 em tracking except on solid scripts. It greedily finds the minimum row count at the available width, then makes nine binary-search passes for a tighter width that preserves that count. This reduces lonely last words. Lead rows occupy 1.21 em, reading rows 0.76 em with type at 0.59 em, and the gap between items is 0.71 em. An opening pause of at least 3.5 seconds or an internal gap of at least 5.5 seconds creates a three-dot item.

**Scrolling.** A line begins pulling the column 320 ms before its cue. Each movement contributes the distance between line centres multiplied by `1 − (1 + x) exp(−x)`, where `x` is elapsed time times a speed between 8.5 and 24 based on neighbouring cues. Contributions add, so a quick run can continue a previous move. The stage then eases toward this target using `1 − exp(−16 dt)`. A scrub or reduced motion snaps to the destination. Untimed lyrics instead drift according to song progress, with no word tracking. Manual browsing pins a position for five seconds or until follow or scrub takes over.

**The fill.** `marks()` matches timed words in order, measures row prefixes and divides a word crossing a wrap proportionally by string offsets. A failed match drops the marks for the line. `heads()` supplies a moving horizontal coordinate for each row. The [WORDS shader](../src/stage/focus/gl.ts) mirrors that coordinate for right-to-left text and softens the fill around it from −0.16 to +0.25 em. A measured release over 580 ms can lift and slightly thicken the sounding word by shifting the texture sample and taking a nearby maximum. Scrubbing suppresses the sweep and lift. Reduced motion preserves the sweep while suppressing the lift.

**Drawing cost.** Each visible line including its reading becomes a cached RGBA texture used as an alpha mask. The shader adjusts brightness, fill and edge fades without rerasterising glyphs every frame. The mask is capped at 4096 px per dimension and the shader has 16 row heads. Extremely long lines are an edge case. Far-off masks are released. Active replies open a right-aligned band at 73% of lead size with 180 ms fades, hidden during manual browsing. The renderer records hit rectangles as it draws and excludes the player strip.

**Light.** The background follows a different colour path from the three inks. Canvas blurs and saturates a 96 × 96 cover. The LIGHT shader samples two rotated, folded and warped views of it, boosts colour, controls brightness under the type and transport, and adds fine noise. It crossfades old and new covers over 800 ms. The drift clock advances with playback, so a seek need not recreate the exact previous background. The song time still locates the line.

## Auto

[`director.ts`](../src/stage/looks/director.ts) ranks the usable word looks by `rand(seed, index) ^ (1 / weight)`. A larger weight pushes the result toward 1. Stretch gets a higher weight below a three-second median line, Dust above three seconds and Liquid above 2.6. Dive, Inkwell, Prism and Trails have fixed boosts. The first three candidates supply the verse, hook and an occasional late variation after 62% of the song when the section number is divisible by three.

Consecutive scenes with the same hook status form a group. A normal change needs a group lasting at least nine seconds and at least nine seconds since the previous cut. A title scene inside the song longer than 12 seconds can insert a picture and then return to the verse look. The picture pool is **Melt twice, Iris, Slipstream, Silk**. Sleeve remains manually selectable. This weighting is a code fact. The repository gives no rationale for excluding Sleeve.

The [desktop selector](../src/page/app.ts) can show a title while lyrics load, uses Lyrics for untimed words under Auto and picks a picture for a wordless track. An explicit sound selection can run over a song with lyrics. Picking by measured line duration gives repeatable cuts without analysing genre or detecting beats. It can misread a sparse transcription as a slow song.

### How a switch avoids a blank frame

The [look manager](../src/stage/looks/index.ts) dynamically imports the chosen module into its own hidden canvas. Each module exposes `open(canvas, id)`, then `song(record)`, `draw(frame)`, `close()` and sometimes `cover(image)`. The host can deliver the cover before or after the song. The manager reveals a canvas only after drawing succeeds. Auto requests the next look within four seconds of a cut and tries a hidden warm-up frame inside 2.5 seconds. The cache keeps the current and requested canvases plus up to two recent spares. Eviction calls `close()`, removes the canvas and shrinks its backing store.

A thrown error marks a look unavailable until `forgive()`, called on a new song. WebGL context loss instead drops the affected look for reopening. Lyrics has its own restoration path. Even Canvas 2D looks depend on successful WebGL 2 startup in the desktop app because it opens Lyrics first.

The [WebGL helper](../src/stage/looks/kit.ts) compiles GLSL ES 3 shaders, reflects active uniforms, binds textures and creates framebuffer targets. A full-screen pass uses one oversized triangle generated from `gl_VertexID`. Uploading a canvas flips its vertical axis to match bottom-left texture coordinates. A **ping-pong pair** means reading the previous frame from one texture, writing the next state to the other and swapping them. This feedback matters after a seek because the previous image may belong to a different part of the song.

## Paper

![Paper menu preview](../src/page/looks/paper.webp)

[Paper](../src/stage/looks/paper.ts) is only 41 lines because [`openCast()`](../src/stage/kinetic/cast.ts) handles almost everything except paint. Paper clears an opaque Canvas 2D with the scene ground, sets the foreground once and supplies four callbacks. Lead and reading use solid ink. A backing voice uses an outline at `max(2 px, 0.75% of canvas height)`, filled with the paper so that its own echoes pass behind it. Echoes use 60% of that width. The ground flips halfway through the handover.

The interesting part is shared with Prism. [`direct()`](../src/stage/kinetic/moves.ts) plans each scene using seeded choices. It gives hooks a stable key, discourages adjacent repeats, excludes costly scatter or drain effects on long lines and restricts the set for scenes shorter than 1.1 seconds. A repeated hook can still differ because the previous action and layout influence the result.

| Phase | Choices in the code | Example of the maths |
|---|---|---|
| Entry | stretch, track, hinge, drop, slam, swing, whip, scatter, swell, plates, roll | Hinge uses cosine for vertical compression and sine for skew about the top edge. |
| During the line | still, creep, lean, shelves, wave, beat, slant | Wave offsets each piece by a sine of elapsed time and horizontal position, scaled to 3.5% of its height at unit strength. |
| Exit | fall, crush, through, split, plates, drain, blow, lift, shut | Through grows the whole composition by up to 12× around a seeded point and fades near the end. |
| Prism lighting | orbit, sun, pulse, swing, deep, long | Deep adds a vanishing-point term to the directional offset. |

The cast computes when the last voice finishes and clamps a handover to 70–460 ms subject to available time. The next scene starts 28% into this interval. A typical later timed word starts moving 50–130 ms before onset and finishes the main arrival 25 ms after it. The landing oscillation follows `exp(−9s) sin(27s)`. Energy maps to amplitude 0.15, 1.075 and 2.3 at the low, middle and high settings. Zero Energy still permits motion.

Overlapping voices get separate lanes. A simultaneous voice reserves space from the start. For a later answer the lead shrinks near the reply, which can send out three expanding outlines 90 ms apart. Some timed non-hook scenes begin zoomed into the rows sung so far and pull back as the next row arrives. Computing each transform from time avoids advancing an animation queue after a seek.

## Prism

![Prism menu preview](../src/page/looks/prism.webp)

[Prism](../src/stage/looks/prism.ts) uses the same cast with a different pen. On a black offscreen canvas, additive blending puts the lead in red, plain text in green and the second voice in blue. These channels are masks. They let one WebGL pass treat the singers differently.

The shader chooses rings, rays, halftone, bent stripes or bulging checks for the paper. Derivatives of the pattern soften a boundary by roughly a pixel. It samples the red mask along a depth vector 14 times to build a connected shadow, samples four more offsets for separate plates and uses the difference between two distant copies for a dotted echo. Finally it prints the sharp green and red faces on top.

The second voice is one flat colour from the cover, laid over a dark plate. The colour has to reach a contrast of 4 with the paper and is mixed towards the lightest or the darkest ink until it does. Each word knocks the two plates apart and breaks the colour up into dots, and both come back together within half a second.

For moving type, depth contains the factor `min(1, 1.9 / rows) × (0.004 + 0.018w + 0.04w²)`, where `w` is Energy. Held notes and onsets amplify it. More rows reduce it so a shadow has less opportunity to cross nearby words. This is cheaper to author for arbitrary scripts than extruding glyph outlines into meshes. The tradeoff is uploading a full-size mask each draw and sampling it repeatedly across the screen.

## Dive

![Dive menu preview](../src/page/looks/dive.webp)

[Dive](../src/stage/looks/dive.ts) uses Canvas 2D. Its apparent depth comes from nesting successive planes of text. The next ground can literally be the current ink. That relationship must survive a turn, a seek, a reply and the last line of the song.

1. **Plan stops.** `plan()` turns scenes into shots. Some timed lines break into words or phrase groups, with at least 360 ms between ordinary stops or 620 ms on long lines. A reading or unspaced writing keeps the whole line together. An early voice or answer with enough room can have its own shot. Other voices move at another depth.
2. **Choose a passage.** A dive goes into a stroke, a roll adds a quarter-turn, a hole passes through a counter such as the middle of an O, and a pull reverses the nesting. A returning hook can pass through up to three copies of itself. A light/dark palette alternates while respecting the colour of the region the camera enters.
3. **Find a real opening.** `chart()` draws a mask with its long edge at 640 px. A flood fill from the edges separates enclosed holes from exterior space. Summed-area tables let four array reads check whether a candidate rectangle lies entirely inside a region. The search tests the bounding box of the rotated footprint, uses seven binary-search steps for size and favours larger candidates. For fine notches it redraws a close-up of the chosen region and can shrink or replace the candidate. The centre of a letter's bounding box would often land on empty space.
4. **Move about a fixed point.** A transform is `p ↦ a p + b` in complex coordinates. Multiplication by `a` rotates and scales. For the inverse of the nesting transform, the shared fixed point is `b / (1 − a)`. At progress `u`, the camera scales about this point by `exp(u log |a|)` and rotates by the corresponding fraction of the inverse turn. A 100× dive is 10× at halfway. Interpolating scale linearly would already be at 50.5× and spend most of the journey barely changing relative size.
5. **Keep the word visible.** `kick` briefly enlarges a word, `tone` strengthens its ink, `seeds` grows it out of a small stroke and `stroke` pulls back from a magnified, clipped fragment. After a wait over 1.3 seconds or a musical rest, only kick and tone are eligible. The approaching words are already visible. The renderer draws nearby planes outside-in and prepares a future shot during quieter frames.

### Why the rests move continuously

The [commit history](README.md) records several distinct fixes. [`fcb621e`](https://github.com/AlenVelocity/aloud/commit/fcb621e) kept the final letters in view. [`97a1c8f`](https://github.com/AlenVelocity/aloud/commit/97a1c8f) introduced a continuous fall through a long pause, [`1df5c5c`](https://github.com/AlenVelocity/aloud/commit/1df5c5c) made the next words visible after a wait, and [`c0a0c21`](https://github.com/AlenVelocity/aloud/commit/c0a0c21) replaced the earlier dots in this look with [Noto Music paths and measured stroke centres](../src/stage/looks/signs.ts). See the [font credits](../CREDITS.md). Lyrics retains its own three-dot treatment.

The signs cover a fermata and quarter, eighth, sixteenth and thirty-second rests. They count toward shorter rests before singing resumes and reverse toward a hold at the end. A title-only record instead cycles title and artist. The signs indicate a wait, with no claim to transcribe the song's musical metre.

A narrow stroke takes a deeper zoom than a wide stroke. Giving each sign equal time would change perceived speed. `pace()` accumulates the actual logarithmic depths for this window, then inverts one eased distance curve by binary search to assign each sign its time. `steady()` blends 17 nearby camera samples in a common coordinate system, averaging log scale and unwrapped angle to round turns. Song or size changes invalidate geometry. Direct seeking stays possible because the path can be evaluated at any instant.

A second voice has solid letters inside three rings of their own ink, each fainter than the one before. The rings leave one after another, go a little too far and come back. As the camera goes on into a letter they close again. Stroking type that large costs more than the rest of the frame, so every word prints its rings once, ahead of its cue, and a frame only scales the prints. Prints that are not on screen are dropped once there are 24 million pixels of them, or twelve times as many as in the picture itself.

## Stretch

![Stretch menu preview](../src/page/looks/stretch.webp)

[Stretch](../src/stage/looks/stretch.ts) divides a rectangle recursively. An internal node cuts horizontally or vertically. Leaves contain words, sometimes individual letters. A horizontal row's natural width-to-height ratio is the sum of its children's ratios. A vertical stack's ratio is the reciprocal of the sum of their reciprocals. These follow directly from sharing a common height or width.

The planner tries rows, columns, stairs, steps, bands, stacks, spirals and layouts dominated by one word. For suitable East Asian text it can stack glyphs vertically in columns read from the right. It scores distortion, minimum readable size, earlier layouts and seeded preferences. For a timed word, `swell()` searches a 9 × 9 grid of possible width and height fractions, then distributes the chosen share down the path from root to word. Remaining siblings split the leftover space.

A spring computes `1 − exp(−as) × (cos(20s) + a/20 × sin(20s))`. Differences between successive spring values weight the cue layouts. The differences telescope to a total of one before tiny terms are removed. The code floors each share and normalises the siblings again after applying hold, drift and transition effects. If a reply inserts a 20% opening into a row split 60/40, the final widths are 48%, 20% and 32%. An independent scale animation on each word would overlap or leave holes.

A reply wears the pair of colours the lead isn't wearing, in three tones so that neighbouring words stay apart. One of fewer than three words and 13 characters bounces: it is set again in two lower rows that open one after the other.

Syllables can share a cell. A vowel heuristic avoids widening an isolated I into a block or assuming a final E carries a note. Joined words stay whole. Small kana and marks retain their relative height. Cells overpaint far edges by a pixel to close seams. A colour penalty discourages a light/dark inversion when adjacent cues are within 420 ms. A reading gets a strip, and compressed previous lines fill the area beneath. The planner recomputes the song when size changes. That shifts work away from steady frames and makes resizing a useful stress test.

## Inkwell

![Inkwell menu preview](../src/page/looks/inkwell.webp)

[Inkwell](../src/stage/looks/inkwell.ts) comes from Dive and Paper. The camera falls into letters as in Dive, and the words land on flat ink as in Paper. Every line has a page of its own inside a letter of the line before, and the ink of that letter is the paper of the new page. No word is on the screen before it is sung.

1. **Put the song on pages.** [`plan()`](../src/stage/looks/inkwell-plan.ts) makes the previous line the parent of each line. The first line after a break is inside the name of the song instead. Several replies to one line are joined and set on that line's page. A reply that starts early opens the page itself, above the place where the lead will be.
2. **Find the letter.** `seat()` asks Dive's `chart()` for a clear stroke, preferably in the last word sung. Verses take turns on the words of the name. The search takes place up to six seconds ahead, for one page per frame. Lines sharing a parent are always seated in the same order, so a seek finds the same letters as playing from the start.
3. **Follow the voice.** A fall takes up to 550 ms and lands 20 ms before the cue. It waits for the last word of the line, as long as 140 ms are left to fall in. On the page, the camera frames what has been sung so far and steps back in 180 ms for the next word. Words less than 200 ms apart share a step. Any word sung in the last 300 ms before the next line comes up early, at the start of that window, since the camera would be gone before it could be read. A line with a reading, or without word times, is framed as a whole.
4. **Climb back out.** When a break comes, the camera goes back through the lines it fell into, each different text once, up to the name. One line gets about a second and three quarters. If there are too many for the break, it skips some.

Each stop of the camera is a pose in the plane of one page. `move()` works out the transform from one pose to the next, and `part()` takes a share of it along a spiral, with turn, zoom and shift together. The picture is the product of all moves that have started. A move that is cut short by the next one therefore still ends exactly where it should, and any instant can be drawn without the frames before it.

During a break the letters show the sound. A rise in the bass, the middle or the treble drops a ring into the ink, which spreads from the middle of the last line sung. Low notes make wide, slow rings and high ones thin, quick ones. They are flat bands of another ink that reads on the same paper, and they stay inside the letters. They stop before the next voice comes in. Without a live signal the camera only climbs.

The other singers write in the opposite way: ink spreads under a word of theirs, and the letters are the paper showing through. The ink runs a little too far, comes back and keeps spreading while a note is held. Its margin is about a third of the height of the letters, wide enough for neighbouring words to run together into one blot. As with Dive's rings, each blot is stroked once and then only scaled, except from very close by.

Colours come in three light and three dark inks, adjusted until each light one has a contrast of at least 5 with each dark one. Pages alternate between them, because paper and type swap at every fall. When two lines in a row have the same text, the first word stays on the screen and travels to its new place while the page falls away behind it.

## Liquid

![Liquid menu preview](../src/page/looks/liquid.webp)

[Liquid](../src/stage/looks/liquid.ts) shades a **signed distance field**. A pixel's distance to the nearest text edge is negative inside and positive outside. That gives the shader a continuous surface it can bend, blend with the next word and light like polished metal.

1. Canvas draws the full-size text mask, encoding relative onset in red and type height in green. For a measured hold it scans the lower 26% of a piece for an actual ink pixel to hang a drop from.
2. The edge shader seeds relative offsets. A jump-flood pass checks neighbouring candidates at strides 128, 64, 32 down to 1. Storing local offsets preserves precision in half floats. A sign pass combines distance and mask coverage. Two blur passes filter only the height for lighting. A final pass estimates normals from neighbouring heights.
3. Two slots hold current and upcoming lines. The working texture dimensions divide by `ceil(sqrt(width × height / 1,100,000))`, with a minimum divisor of one. A generator yields between preparation passes for the next line. A cut or an imminent transition may force the rest to run at once.
4. The final pass warps both fields, bounds distant contributions so thin strokes survive, and moves normals through the coordinate change using screen derivatives. A procedural horizon, bright strip and return light create reflections. Beads and threads join the silhouette. A reserved region keeps the beads out of the replies.

Replies get a field of their own, cast in a second metal from the third pair on the cover. They rise as a bead, swell past their shape and settle. Every word also sends three rings over the ground, which are thin bands of equal distance to the type. They need to know when the nearest word was sung, and that changes abruptly halfway between two words, so a small blurred copy of the onsets lets the rings of one word run into those of the next. A line that only the backing voices sing is cast in the second metal as a whole.

Pouring, entering from both sides, rising and stretching come from the coordinate functions. No liquid volume or pressure is simulated. A fluid solver could produce richer splashes, but would also need a way to converge back to the precise next glyph shape on cue. Here the destination is already a field. The price is many GPU passes at a cold start and a dependency on renderable half-float targets.

## Dust

![Dust menu preview](../src/page/looks/dust.webp)

[Dust](../src/stage/looks/dust.ts) combines a high-resolution print and loose points. Red stores a quantised onset and alpha stores coverage. A second scan at up to 630 × 420 finds occupied pixels, giving about 18% of the target population to extra edge samples. A 512-texel-wide RGBA32F table stores position, a signed onset identifying top edges, and a packed letter order and hold duration.

A point's rank comes from its vertex ID. That same rank selects a source and destination in different text masks, even when they contain different numbers of pixels. Seeded variation, age and transition progress determine its flight. Wind, pile, comb, throw, standing wave and condensation describe arrivals. Peel, drop, burst and convergence on the next initial describe exits. In the standing-wave pattern, four gradient corrections move points toward the nodes of two coupled waves.

Live hits lift a fraction of the grains and treble shakes upper edges. Energy increases rapidly above the midpoint. The main draw uses up to **327,680 points**, with an additional 15% of the main count per active reply. Stationary grains are suppressed where the crisp print already supplies coverage. The four-entry cache bounds stored masks. Compared with integrating velocities on every frame, fixed ranks allow a seek directly into a flight. They also mean grains can cross without collision or conservation of mass.

The second voice is never pressed solid. Its print is drawn by a shader as three layers of cells that don't line up. Each cell holds one grain, asks the mask what is written where that grain came from and takes the answer. A word throws its grains apart and they fall back into place. Most stay close, because the word has to be readable at once. They are blown off again as the voice stops.

## Trails

![Trails menu preview](../src/page/looks/trails.webp)

[Trails](../src/stage/looks/trails.ts) stamps a full-resolution page into a lower-resolution history. Red and green separate singers, blue marks the newest lead word and alpha reserves a margin around the ink. It uploads the page when the visible pieces change. A pair of mirrored targets capped at 1280 px on the long edge stores coverage and remaining life for each voice, using RGBA16F where available and RGBA8 otherwise.

A shader pulls the previous impression through spin, stretch, shear, waves and folds. The other voice can turn in the opposite direction. Eight samples sweep the space between impressions to reduce stair-stepping. A held word pulls the vanishing point toward itself. The final pass quantises age into bands of colour, clears the text margin and prints the current sharp face. Storing age lets a palette change recolour the entire trail without mixing old RGB values into mud.

A normal frame subdivides elapsed time into steps no longer than 21 ms. A reset builds 14 impressions at 74 ms each, about 1.04 seconds of synthetic history from the current layout. This gives a useful immediate picture after a seek. The echoes need not be identical to those from uninterrupted playback.

The second voice drags a short trail of its own: seven copies of the face behind it in the bands of the palette. It shoots out on every word and swings a little afterwards.

## Melt

![Melt menu preview](../src/page/looks/melt.webp)

[Melt](../src/stage/looks/melt.ts) stores two pigments and a two-component flow in a pair of mirrored RGBA16F textures. Each seeded movement lasts 12–20 seconds. Four of eight forces contribute, including zoom, spin, vortices, folding waves, eddies, spiral, shear and standing waves. Two main choices persist through the song. During the second half of a movement, the next set blends in.

The first shader follows the current backwards to sample the previous field, then adds dye, a narrow ribbon and a moving brush imprint. Pigments decay at different rates. Bass adds thrust, mids twist the field, treble adds small perturbations and a hit strengthens the imprint. A 32-value history sampled at 30 Hz carries peaks along the ribbon. Without live data the look synthesises a slow rhythm from time.

The relief pass can mirror or fold the coordinates, takes local gradients to estimate normals and paints fine veins, bevels, highlights and short shadows. The simulation includes paint beyond the screen edges and limits working resolution separately from the final draw. On reset it primes 36 steps at 1/30 second and applies any current live beat on the final step. It preserves the drawing buffer so a frozen frame survives. A normal full fluid simulation would also solve for pressure. This prescribed flow offers controllable patterns at the cost of physical accuracy.

## Sleeve

![Sleeve menu preview](../src/page/looks/sleeve.webp)

[Sleeve](../src/stage/looks/sleeve.ts) uses the cover image itself as a texture. When it is absent, Canvas draws a seeded 1536 px substitute from circles and rotated rectangles. A 24 × 24 scan scores local RGB differences with a centre bias. This steers the mirror axis toward visual detail instead of a flat patch of sky.

Each minute includes a short rest and `4 + floor(2w + 8w²)` slots at Energy `w`. A shuffled sequence covers concertina folds, a spindle, strips, a flip board, block relief, a corridor and mirrors. Neighbouring poses share a camera keyframe and the pieces meet on a flat sheet. Beat recoil derives from the instantaneous hit envelope. A pace-based pulse stands in for missing sound.

Instanced geometry draws the pieces twice, first from the light into a 1536² depth texture, then from the viewer with hardware shadow comparisons. Mipmaps and optional anisotropic filtering protect oblique detail. Cut edges and backs use separate colours. A screen-space image warp would be simpler, but would need extra work to show thickness, reveal a lower print or cast a shadow from one piece onto another.

## Iris

![Iris menu preview](../src/page/looks/iris.webp)

[Iris, Slipstream and Silk share one shader](../src/stage/looks/neon.ts). The selected ID sets one of three weights to one. A 64-byte, one-row texture holds recent level samples, advanced per drawing step. Its time span therefore varies with frame rate. Ground colours are normalised for emissive lines, with a separate branch for near-grey covers. The brightness profile `1 / (1 + (distance / width)²)` gives each filament a bright core and a broader halo.

Iris works in polar coordinates. The seed chooses five to ten repeats around a ring. Angle, radius and time drive the petal phase. The history sampled by angle pushes the radius outward, and harmonics add veins, a white core and a smaller inner ring. Energy opens and bends the ring.

## Slipstream

![Slipstream menu preview](../src/page/looks/slipstream.webp)

[Slipstream](../src/stage/looks/neon.ts) moves the polar origin and maps radius to depth with `−1.95 log(max(0.008, radius)) + 0.83t`. Equal changes in depth turn into proportional changes in radius, making regularly spaced bands appear to recede. A sixfold angular term creates facets and rails. The small-radius clamp and central fade hide the singularity. Energy bends the walls. There is no tunnel mesh to move through.

## Silk

![Silk menu preview](../src/page/looks/silk.webp)

[Silk](../src/stage/looks/neon.ts) rotates a plane and evaluates eleven curves across it. Two sine waves and the level history set a common centre. A signed width lets the bundle cross and reverse order. Per-ribbon phase offsets separate the strands. Energy and amplitude change the swing and spread.

All three lights sample the previous frame through a slight rotation, zoom, vertical wave and colour-channel offset. They attenuate it by `exp(−2.65 dt)` with the step capped at 60 ms, then combine it with new radiance. A cut clears the level history and suppresses the old image. This is a compact way to draw light trails, with frame-rate-dependent detail and no promise of pixel-identical playback following a seek.

## Films

The [main process](../src/main/main.ts) also supports a hand-authored web page for a particular song. It scans subdirectories of the app data folder's `films` directory for `film.json`. The first case-insensitive title regex matching within inclusive duration bounds wins. The page defaults to `index.html` and loads through the [local scheme](../src/main/scheme.ts). One malformed manifest can end the search because the whole loop shares a single error handler.

[`openFilm()`](../src/stage/film.ts) adds an iframe with `allow-scripts allow-same-origin`, waits up to eight seconds for load, then checks up to 200 times at 25 ms intervals for `window.app.seek`. It calls the optional `stop()` and seeks only when time changes. The host drives the page from the adjusted player clock. It never starts an independent film clock. A changed song key discards a late arrival. These are executable same-origin pages, so treat a film folder as trusted code. The [stage README](../src/stage/README.md) includes a sample manifest.

## How to inspect a look

The [look contract](../src/stage/looks/README.md) calls for legibility within 60 ms of a word cue, at most three full-screen flashes per second, visually useful recovery within half a second for feedback effects, and 60 fps at 2560 × 1440 on a laptop. Those are authoring targets. Unit tests alone cannot establish them.

From the repository root, with the project's dependencies installed, these examples run the planning tests, make a contact sheet and benchmark one renderer. The sheet command uses FFmpeg. The render harness launches a hidden Electron window.

```sh
npm run build && node --test .compiled/test/kinetic.test.mjs .compiled/test/looks.test.mjs .compiled/test/look-dive.test.mjs .compiled/test/look-inkwell.test.mjs .compiled/test/look-stretch.test.mjs
npm run look -- sheet dive --at=1,2.5,4,8 --out=dive-sheet.jpg
npm run look -- bench liquid --size=2560x1440 --frames=600
```

- [Kinetic tests](../test/kinetic.test.mts) cover movement endpoints, typography and word boundaries. [General tests](../test/looks.test.mts) check the registry, Auto, colours, frame behaviour, several Dive paths and what Inkwell shows when. [Dive](../test/look-dive.test.mts), [Stretch](../test/look-stretch.test.mts) and [Inkwell](../test/look-inkwell.test.mts) also test their planning and geometry separately.
- [The CLI](../tools/look.mts), [Electron runner](../tools/look-main.mts) and [render page](../tools/look-page.ts) use the real modules with a fixture. Pass one of the 13 canvas IDs. Auto and Lyrics need their own hosts. For sheets, `--quiet` removes the pretend signal, letting fallback logic run. `--silent` supplies an explicitly live signal of zero. `--still` exercises the settled branch. The sheet normally warms up 750 ms before each sample. Use `--warm=0` and widely separated samples to expose cold seeks.
- The benchmark forces a one-pixel readback each frame, then reports median, p95, worst and a GL error value. A 2D canvas is copied into a texture first and read from there. Reading it directly makes Chromium move it to the CPU, and the numbers then say little about the app. It measures synchronous drawing and readback under that harness. The desktop also has composition, controls and IPC costs. A 60 Hz frame budget is about 16.7 ms. Inspect the worst results around a resize, scene change or fresh shader compilation.
- For a new renderer, [`blank.ts`](../src/stage/looks/blank.ts) is the smallest example and has no picker entry. Register the ID and capabilities, provide a preview, and decide separately whether it belongs in Auto or the [website list](../site/src/looks.ts). The registry test currently expects exactly 15 entries. Check a long joined word, mixed direction, two overlapping answers, a line without word times, a sustained release, a cold seek, reduced motion and a resize. A correct timeline can still produce a clipped glyph.

[Continue with the website](site.md) / [Guide](README.md)
