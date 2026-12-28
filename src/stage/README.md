# The stage

Two things can draw a song. The page (`src/page`) picks one, keeps time and owns the cover, the name and the controls.

- `focus/` is the Lyrics page: the whole song, scrolling. `index.ts` here exports it.
- `looks/` has everything else, one file each. [looks/README.md](looks/README.md)

Both get the same lines and second voices from `src/shared/timing.ts`. A word’s `end` marks the end of the fill. Its optional `release` marks the end of the actual note.

`faces.ts` has the typefaces. A song has one language, and `setTongue` sets it before anything is measured: which faces it gets, how it is cut into phrases, how it takes capitals. `FACE` and `TALL` change with it, so read them when you draw. `isSolid` is true for writing that has no tall face and no capitals. `upright` keeps a question mark on the correct side of an Arabic or Hebrew word.

`kinetic/` is shared by the looks that set type. `score.ts` turns a song into scenes and finds its hooks, `ink.ts` takes the colours from the cover, `cast.ts`, `type.ts` and `moves.ts` choose, measure and move the words. The main process uses the same score for the optional lighting effect.

## The Lyrics page

    openStage(canvas) -> { song, cover, room, draw, browse, browsing, follow, hit, hover, cueAt, floor, resting, reopen }

- `song({ kind, dur, lines })` puts a song on, or takes it off with `null`. `kind` is `timed` or `untimed`. `lines` is `[{ t, end, text, romaji?, words?: [{ t, end, text }] }]`. `words` is there only when real word times are known. It comes again when the romaji setting changes. With romaji on its own, `text` and `words` are already the Latin letters.
- `cover(image)` gives the picture that colours the light.
- `room({ x, width, em })` says where the words go, in canvas pixels, whenever the window changes.
- `draw(t, dt, { moving, scrubbing, reduced, floor })` is called every frame with the song's time. People seek, so what is shown must follow from `t` alone, apart from how it travels there.
- `floor` is the current height reserved for the player below the lyrics. `scrubbing` and `reduced` skip animated travel.
- `browse(pixels)` scrolls by hand. `browsing` stays true until `follow()` or the timeout returns to the current line.
- `hit(x, y)` gives the time of the line at a point, `hover(t)` highlights it and `cueAt(t)` gives the text for the timeline preview.
- `resting` says nothing moves any more. `reopen()` follows a lost graphics context.

In `focus/`, `lines.ts` handles line breaks, positioning and word timing. `gl.ts` draws one texture per visible line at the display resolution. The `WORDS` shader fills the text up to the current word position and fades the edges of the column.

## A finished film for one song

Put a folder in `films` inside the app's data folder (`~/Library/Application Support/Aloud/films` on a Mac, `%APPDATA%\Aloud\films` on Windows) with the film's files and a `film.json`:

    { "name": "^Great Days", "min": 241, "max": 246, "page": "index.html" }

`name` is a pattern for the title, `min` and `max` the length in seconds. The page must be self-contained, set `window.app = { seek(t), play(), stop(), t, dur }`, and size itself to its window. Aloud never calls `play`. It calls `seek` every frame with the song's time.
