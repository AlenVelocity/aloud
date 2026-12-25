# The stage

`index.js` is the only place a stage is chosen. Replace `stageFor` and everything else keeps working.

    stageFor(song) -> { draw(ctx, width, height, seconds), dur, info, settle?(seconds), close?(), voice?, look? }

`song` is

- `name`, `artist`, `dur` in seconds
- `kind`: `waiting` (lyrics on their way), `timed`, `untimed`, `instrumental`, `none`
- `lines`: `[{ t, end, text, romaji?, words?: [{ t, end, text }] }]`. `words` is there only when real word times are known. Untimed lines have only `text`
- `colours`: `{ a, b, c, pale, soft, deep, hues }`, hex colours taken from the cover
- `romaji`: whether to show it

`draw` is called every frame with a 2D canvas of any size. The picture must depend only on the song and `seconds`, because people seek. It is made again when the lyrics or the cover arrive. `settle` says when the current movement ends, so a pause doesn't stop halfway through a fold. `look.order`, if there, gives the controls the parts of the song to colour the strip with.

## A finished film for one song

Put a folder in `films` inside the app's data folder (`~/Library/Application Support/Aloud/films` on a Mac, `%APPDATA%\Aloud\films` on Windows) with the film's files and a `film.json`:

    { "name": "^Great Days", "min": 241, "max": 246, "page": "index.html" }

`name` is a pattern for the title, `min` and `max` the length in seconds. The page must be self-contained, set `window.app = { seek(t), play(), stop(), t, dur }`, and size itself to its window. Aloud never calls `play`. It calls `seek` every frame with the song's time.
