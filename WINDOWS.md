# Aloud on Windows

**Nothing here has run on Windows yet.** It was written and built on a Mac. The shared part is tested there. The part that reads Apple Music (`players/windows`) compiles, and its timing rules pass their tests, but it has never met a real Apple Music.

## Run it

1. On the Mac: `npm run pack:windows`. It makes `dist/Aloud-win32-x64` (about 400 MB). A copy is there already.
2. Copy that whole folder to the PC.
3. Open the Apple Music app from the Microsoft Store and play a song.
4. Run `Aloud.exe`. It isn't signed, so Windows may warn: More info, then Run anyway.

Nothing else has to be installed.

## Check these first, in this order

1. In a terminal in `Aloud-win32-x64\resources\app\players\bin`, run `.\player-windows.exe --raw`. Once a second it prints what Windows says about every player.
   - Apple Music should be marked `USED`, a browser `ignored`. If Apple Music is `ignored`, its id has changed: fix `is_apple` in `players/windows/src/hand.rs`.
   - `artist` probably reads `artist — album`. Aloud splits it.
   - `position` and `written ... s ago` together say where the song is. If position only moves in whole seconds, Aloud works out the rest, and gets there after a few updates. If `written` is always 0 or huge, timing will be rough: note what it says.
   - `end` should be the song's length. Without it no lyrics are found.
2. Run `.\player-windows.exe` alone. It prints the lines Aloud hears. Type `{"cmd":"toggle"}`, `{"cmd":"next"}` or `{"cmd":"seek","at":60}` and Enter. Seeking may be refused by Apple Music.
3. In Aloud: are words in time on a song you know? If every song is off by the same amount, that belongs in the player, not in the nudge.
4. Skip quickly through five songs. The last one should stay, with its own cover colours.
5. Ctrl+Alt+L from inside another app. If something else already uses it, change it in `src/main/main.js`.
6. Full screen at 2560x1440. Move the mouse: the close and minimise buttons are top right.
7. Romaji on a Japanese song.
8. Close Apple Music and open it again while Aloud runs.

## Build it there

Needed: [Node](https://nodejs.org) 24, and [Rust](https://rustup.rs) with the Visual Studio C++ build tools, only for changing the player.

    npm install
    npm start                  runs it
    npm run player:windows     builds the player again
    npm run pack               makes dist\Aloud-win32-x64

Copy the project without `node_modules` and run `npm install` on the PC: Electron is a different download there.
