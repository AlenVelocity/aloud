# Looks

A look is one way of putting a song on the whole screen. Each renderer owns its canvas and implements the contract in [types.ts](types.ts). The page picks which look is on, tells it the song and asks for frames.

    export const context = '2d' | 'webgl2'
    export function open(canvas, id) -> { song(record), draw(frame), close(), cover?(image) }

`index.ts` lists them, and `director.ts` is Auto. `id` is only of use to a file that holds more than one look, like `neon.ts`. In the list, `energy` is the sentence under the Energy slider: what it does to this look. Leave it out if the look has no use for the slider. `hears: true` is for a look that moves with the music.

`song(record)` arrives when a song or its lyrics change, or `null` when nothing plays. Drop everything kept for the song before it.

    record = {
      seed,                 a whole number, the same every time this song plays
      name, note, artist,   "Mass Destruction", "Reload", "Lotus Juice / Azumi Takahashi"
      dur, pace,            seconds; pace is how long a typical line lasts
      scenes: [{ index, t, until, end, text, romaji, words, title, hook, repeat, aside, singer, section, colour, id }],
      vocals: [{ t, end, text, romaji, words, kind, of, singer }],
    }

`scenes` cover the whole song, in order, with no gaps: one is on screen from `t` to `until`. The voice stops at `end`. `title` is the song's own name, shown in the intro, in the break after a verse and at the end. In a pause under eight seconds, and between the lines of a slow passage for as long as 12 seconds, the last line stays up instead. Dive nests the title inside its own letters during longer breaks. `hook` is a line that comes back later in the song, `repeat` is one that has been sung before, and both have the same `id` each time. `words` is `[{ text, t, end, release }]` and is only there when real word times are known. `release` is only there when the end of the note was measured. `singer` is `0`, `1`… or `'all'`.

`cover(image)` is optional. It gives the album cover as a square image, or `null`, before or after `song`. Copy what you need from it.

`vocals` are second voices with their own clock, visible only from `t` to `end`. `kind` is `under` (sung over the lead), `answer` (comes back after it) or `before` (starts ahead of it). `of` is the index of its scene. A scene with `aside: true` is a passage where only the backing voices sing.

    frame = {
      t, dt, cut,           song time; seconds since the last frame; cut is true after a seek or a change of song
      w, h, dpr,            canvas size in pixels
      box: { x, y, w, h },  type stays inside this. it never moves when the controls come up
      line, next, last,     scenes: now, after, before (undefined at the ends)
      voices,               the vocals sounding now
      ink: [{ ground, type } x 3],   CSS colours from the cover. line.colour says which pair is on
      levels: { live, level, bass, mid, high, hit },   0..1. live is false unless the look has hears
      wild,                 0..1, the Energy slider. .5 is normal
      still,                true for reduced motion or while scrubbing: draw the settled line, no travel
    }

`text` can be in any language. `place()` and `letters()` in `kit.ts` take care of it: Arabic and Hebrew rows run from the right, and joined writing such as Arabic or Hindi comes back from `letters()` whole, because its letters can’t be pulled apart. If you measure type yourself, use `FACE` or `TALL`, wrap a word in `upright()` and ask `isJoined()` before you cut it. `romaji` is a quiet line under the original. It appears with the line and never moves on its own.

## Rules

1. The picture follows from `t`. People seek, and the same second has to look the same. Use `kit.rand(seed, n)`, never `Math.random()`. A look that needs its own last frame has to clear on `cut` and look right within half a second.
2. A line can be read the moment it is sung. Bring things in before the cue, in the gap, never after it. A word must be legible 60 ms after its `t`. The last line must not stay in the way.
3. Only real word times drive a word. A line without `words` arrives together.
4. The second voice is made of something else than the lead, and each look has its own something: an outline in Paper, loose grains in Dust, another metal in Liquid. It has the capitals and the typeface of the lead (`place()` with `voice: 2` and the `style` of its line) and each look follows the word times in its own way. Dive gives replies a faint echo and Inkwell uses a lighter wash of ink. That is how Aloud shows brackets, so the brackets themselves are gone. `under` shares the screen with the lead, `answer` rings out from behind it once it is done, `before` leads into it.
5. Always legible: strong contrast between the letters and what is behind them, nothing drawn across the words being sung, no letters clipped or overlapping.
6. No more than three full-screen flashes a second.
7. 60 frames a second at 2560 x 1440 on a laptop.
8. Every song is different: take shapes, directions, rhythm and layout from `seed`, and colours from `ink`.
9. Sound moves only what would really shake: grains, paint, light. Type, a camera or a background that jumps with the beat looks broken.

`kit.ts` has the type setting, the shared maths and `sorted(ink)`, which says which colours are the light and the dark ones. Any of the three can be either. [gpu.ts](gpu.ts) wraps WebGL. `npm run look --` renders frames, films and timings without starting the app.
