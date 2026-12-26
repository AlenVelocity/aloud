# The page

The site for [Aloud](../README.md), at https://aloud.alen.is. The address is also written in `vite.config.js`, for link previews. It runs the app’s own looks from `../src`.

```sh
npm ci
npm run dev        # http://127.0.0.1:1423
npm run build      # into dist/
npm run preview    # serves dist/ on 1424
```

The build reaches into `../src` and `../fonts`. On Vercel the root directory is `site`, with **Include files outside the root directory in the Build Step** on. Every push to `main` goes live.

`public/install.sh` is what the Terminal command runs. It has to stay at `/install.sh`.

## How it is put together

- The stage plays a song record like the app’s, drawn by the app’s own looks. Until somebody types, that is five lines of the page’s own copy, each in a look that does what the line says.
- Type a line, or tap the words that are up, and it plays back in that timing, once in each of the eight looks made of words. The last few words come back hollow, as a second voice. On a phone the letters go on the stage itself, above the keyboard.
- There are four sections, and scrolling between them is the Dive look with the scrollbar as its clock. The panel in the dock belongs to the nearest section.
- The dock stays put, in colours from the cover. Its buttons are words in Anton. On a phone the words stretch to fill their boxes. On a desktop they keep their natural shape, because that much stretching flattens them, and the app’s seek dial shows which section you are in.
- The page has no sound, sets no cookies and counts nobody. A line or a picture stays in the browser. The only request to another server asks GitHub for the newest release, when somebody gets to the download.

## Copy

Say what the thing does, in plain words, and stop. Join facts with words, commas or space, never with middle dots, dashes or arrows. Don’t explain what somebody has just watched. `test/copy.test.mjs` checks the separators, the number of looks and the headings that are written in two places.

## Files

| File | What it does |
|---|---|
| `src/main.js` | the sections, scrolling, typing and tapping |
| `src/stage.js` | draws the look that is on, the line being typed, or the fall between sections |
| `src/songs.js` | makes a record like the app’s from the page’s copy, a visitor’s line or a language |
| `src/pull.js` | words drawn as shapes, so they can fill a box, for everything that can be pressed |
| `src/covers.js` | five covers for records that don’t exist, drawn in code |
| `src/get.js` | the install line, the newest release, phones |
| `src/languages.json`, `fonts/` | made by `npm run languages`: the same line in ten languages, spelled out by the app, and just the letters they need. It needs [uv](https://docs.astral.sh/uv/) and the app’s `npm ci`. |

The typefaces are the app’s, under the [Open Font License](../fonts/OFL.txt), and [CREDITS.md](../CREDITS.md) names who made them.

`public/og.png` is a frame of the page at 1200 by 630, with “Aloud shows the words” in Stretch.

`?nogl` on the address shows the page the way a browser without WebGL does. With reduced motion, lines appear without moving and sections change with a cut.
