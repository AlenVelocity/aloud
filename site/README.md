# The page

The site for [Aloud](../README.md), at https://aloud-taupe.vercel.app and soon at aloud.alen.is. The address is also written in `vite.config.js`, for link previews. It runs the app’s own looks from `../src`, so what is on the page is what is in the app.

```sh
npm ci
npm run dev        # http://127.0.0.1:1423
npm run build      # into dist/
npm run preview    # serves dist/ on 1424
```

The build reaches into `../src` and `../fonts`. On Vercel the root directory is `site`, with **Include files outside the root directory in the Build Step** on. Every push to `main` goes live.

`public/install.sh` is the line people paste into Terminal. It has to stay at `/install.sh`.

## How it is put together

- The page is a song. While nobody types it sings its own copy, and each line is in a look that does what the line says.
- Type a line, or tap the words that are up, and it is played back in that timing. On a phone the letters are typed on the stage itself, in whatever the keyboard leaves of it. The hollow voice answers with the end of it. Eight times over, once in each look made of words.
- Scrolling is Dive. Every heading is inside a letter of the one before, and the scrollbar moves the camera. There are four rooms, and the panel in the dock belongs to the room that is nearest.
- Under the stage is a dock that never moves, in colours from the cover. Everything to press in it is a word in Anton. On a phone the words fill the box they’re in, like Stretch, and the name of the room you are in takes space from the others. On a desk they keep their own shape, because a word pulled that wide goes flat, and the app’s own seek dial says where you are.
- No sound, no cookies, nothing counted. A line or a picture stays in the browser. The only request to another server asks GitHub for the newest release, and only once somebody gets to the download.

## Files

| | |
|---|---|
| `src/main.js` | the rooms, scrolling, typing and tapping |
| `src/stage.js` | draws the look that is on, the line being typed, or the fall between rooms |
| `src/songs.js` | makes a record like the app’s from the page’s copy, a visitor’s line or a language |
| `src/pull.js` | words drawn as shapes, so they can fill a box, for everything that can be pressed |
| `src/covers.js` | five covers for records that don’t exist, drawn in code |
| `src/get.js` | the install line, the newest release, phones |
| `src/languages.json`, `fonts/` | made by `npm run languages`: the same line in ten languages, spelled out by the app, and just the letters they need. It needs [uv](https://docs.astral.sh/uv/) and the app’s `npm ci`. |

The typefaces are the app’s, under the [Open Font License](../fonts/OFL.txt), and [CREDITS.md](../CREDITS.md) names who made them.

`public/og.png` is a frame of the page at 1200 by 630, with “Aloud shows the words” in Stretch.

`?nogl` on the address shows the page the way a browser without WebGL does. With reduced motion a line is simply there, and rooms change with a cut.
