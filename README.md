# Aloud

Shows the words of whatever Apple Music is playing. A song is a sheet of paper folded small, and every line sung opens another part of it.

## Open it

On this Mac: `dist/Aloud-darwin-arm64/Aloud.app`. The first time, macOS asks if Aloud may control Music. Allow it: that is how it sees the song. On Windows: see [WINDOWS.md](WINDOWS.md).

| Key | Does |
| --- | --- |
| Ctrl+Alt+L, anywhere | show or hide, without taking the keyboard |
| space | play or pause |
| left, right | 5 seconds back or on. With shift: last or next song |
| , and . | words earlier or later by 0.1 s, remembered for that recording |
| r | romaji, for songs in Japanese |
| f, or a double click | full screen |

Move the mouse for the same things as buttons.

## Work on it

`npm install`, then `npm start`. `npm run pack` makes the app in `dist/`.

- `players/` reads the music app. The only part that differs between Mac and Windows. [players/README.md](players/README.md)
- `src/main/` finds lyrics, writes romaji, keeps settings, owns the window.
- `src/page/` keeps time and holds the controls.
- `src/stage/` draws. It can be swapped, and a finished film can stand in for it. [src/stage/README.md](src/stage/README.md)
- `tools/look.mjs` draws any moment of a song to a file. `tools/pretend.mjs` is a music app that isn't there, for testing without playing anything. `tools/drive.mjs` talks to a running Aloud.

Lyrics come from [LRCLIB](https://lrclib.net). They are kept in the app's own data folder and nowhere else. Aloud sends LRCLIB and Apple's public search the song's name and artist, and nothing about you.
