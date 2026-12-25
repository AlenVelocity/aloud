# The stage

`index.js` is the only place a stage is chosen. Replace `openStage` and everything else keeps working. The cover on the left, the song's name and the controls are the page's (`src/page`), not the stage's.

    openStage(canvas) -> { song, cover, room, draw, browse, hit, resting, reopen }

- `song({ kind, dur, lines })` puts a song on, or takes it off with `null`. `kind` is `timed` or `untimed`. `lines` is `[{ t, end, text, romaji?, words?: [{ t, end, text }] }]`. `words` is there only when real word times are known. It comes again when romaji is switched on.
- `cover(image)` gives the picture that colours the light.
- `room({ x, width, middle, em })` says where the words go, in canvas pixels, whenever the window changes.
- `draw(t, dt, { moving, idle, floor })` is called every frame with the song's time. People seek, so what is shown must follow from `t` alone, apart from how it travels there.
- `browse(pixels)` scrolls by hand, `hit(x, y)` gives the time of the line at a point, `resting` says nothing moves any more, `reopen()` follows a lost graphics context.

In `focus/`, `lines.js` holds the numbers (where a line sits, how sharp it is, how far the light has come) and `gl.js` the drawing. Every line is one texture with four copies of itself, each softer than the last, so any amount of blur costs the same. New effects for the words belong in the `WORDS` shader in `gl.js`.

## A finished film for one song

Put a folder in `films` inside the app's data folder (`~/Library/Application Support/Aloud/films` on a Mac, `%APPDATA%\Aloud\films` on Windows) with the film's files and a `film.json`:

    { "name": "^Great Days", "min": 241, "max": 246, "page": "index.html" }

`name` is a pattern for the title, `min` and `max` the length in seconds. The page must be self-contained, set `window.app = { seek(t), play(), stop(), t, dur }`, and size itself to its window. Aloud never calls `play`. It calls `seek` every frame with the song's time.
