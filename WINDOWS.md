# Aloud on Windows

You need 64-bit Windows and [Apple Music from the Microsoft Store](https://apps.microsoft.com/detail/9pfhdd62mxs1). Nothing else has to be installed.

1. Unzip the whole folder somewhere it can stay.
2. Open Apple Music and play a song.
3. Run `Aloud.exe`. It isn’t signed, so Windows may warn: More info, then Run anyway.

## If the words are late

Apple Music on Windows reports its position in whole seconds, about a second late. Aloud makes up for that, and listens for the moment a song starts, or comes back after a seek. Join in the middle of a song and the words can be up to half a second off for the first 40 seconds or so.

If they are always off, by the same bit in every song, your speakers or headphones may be slow: Bluetooth often is. Open the three-dot menu on a timed song and move **Every song** to the right. Use **This song** for a single recording.

## Seeking

Aloud moves the position slider in Apple Music’s own window, so keep that window open. Minimised is fine. The slider goes in whole seconds. If that part of the song hasn’t loaded, Apple Music is silent for a moment, and the words wait for it. Aloud checks that the song moved, and says so if it didn’t.

## If something is off

In a terminal in `resources\app\players\bin`, run `.\player-windows.exe --raw`. Once a second it prints what Windows says about every player.

- Apple Music should be marked `USED`. If it is `ignored`, its id has changed: see `is_apple` in `players/windows/src/hand.rs`.
- `artist` usually reads `artist — album`. Aloud splits it.
- `position` and `written ... s ago` together say where the song is. If `written` is always 0 or huge, timing will be rough.
- `end` should be the length of the song. Without it no lyrics are found.

`.\player-windows.exe` alone prints the lines Aloud hears. [players/README.md](players/README.md) explains them.

## Build it there

You need [Node](https://nodejs.org) 24. To change the player you also need [Rust](https://rustup.rs) with the Visual Studio C++ build tools.

    npm install
    npm start                  runs it
    npm run player:windows     builds the player again
    npm run pack               makes dist\Aloud-win32-x64

Copy the project without `node_modules` and run `npm install` on the PC: Electron is a different download there.
