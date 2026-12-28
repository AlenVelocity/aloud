# Aloud on Windows

You need 64-bit Windows and something that plays music, such as [Apple Music from the Microsoft Store](https://apps.microsoft.com/detail/9pfhdd62mxs1) or Spotify. Nothing else has to be installed.

1. Unzip the whole folder somewhere it can stay.
2. Open your music app and play a song.
3. Run `Aloud.exe`. It isn’t signed, so Windows may warn: More info, then Run anyway.

Keep Aloud in its own writable folder. From 0.2.0 onward, **Update and restart** replaces that folder when you approve an update. If Aloud finds extra files in it, it leaves the whole folder alone. In that case, unzip the [latest release](https://github.com/AlenVelocity/aloud/releases/latest) into a new folder. Settings and lyrics live separately.

## Which player

Aloud sees what Windows’ own media controls see, the ones next to the volume. If your player is there, it is in the list you get by pressing its name beside the artist, or `p`. **Auto-switch** goes to a music app as soon as you start it. Browsers and other apps are only followed if you choose them. The titles of what plays in a browser are then looked up like any other song.

A player that doesn’t show up there may need a setting or a plugin of its own to do so.

## If the words are late

Most players say exactly where the song is. Apple Music on Windows reports its position in whole seconds, about a second late. Aloud makes up for that, and listens for the moment a song starts, or comes back after a seek. Join in the middle of a song and the words can be up to half a second off for the first 40 seconds or so.

If they are always off, by the same bit in every song, your speakers or headphones may be slow: Bluetooth often is. Open the three-dot menu on a timed song and move **Every song** to the right. Use **This song** for a single recording.

A music video can start with a scene that isn’t on the record, and then its words come too early. Press `/` when the singing starts.

## Seeking

Spotify and most others are moved by asking Windows. If a player doesn’t allow it, the timeline only shows where the song is.

Apple Music doesn’t listen to Windows. Aloud moves the position slider in Apple Music’s own window, so keep that window open. Minimised is fine. The slider goes in whole seconds. If that part of the song hasn’t loaded, Apple Music is silent for a moment, and the words wait for it. Aloud checks that the song moved, and says so if it didn’t.

## If something is off

In a terminal in `resources\app\players\bin`, run `.\player-windows.exe --raw`. Once a second it prints what Windows says about every player.

- `USED` is the one Aloud would go to by itself. `music` is another music app, `other` is only followed if you choose it. If your music app is `other`, its id is missing from the list in `players/windows/src/apps.rs`.
- In Apple Music `artist` usually reads `artist — album`. Aloud splits it.
- `position` and `written ... s ago` together say where the song is. If `written` is always 0 or huge, timing will be rough.
- `end` should be the length of the song. Without it no lyrics are found.
- `seek`, `next` and `back` say what the player allows. Apple Music says `false` to `seek`, and is moved by its slider.

`.\player-windows.exe` alone prints the lines Aloud hears. [players/README.md](players/README.md) explains them.

## Build it there

You need [Node](https://nodejs.org) 24. To change the player you also need [Rust](https://rustup.rs) with the Visual Studio C++ build tools.

    npm install
    npm start                  runs it
    npm run player:windows     builds the player again
    npm run pack               makes dist\Aloud-win32-x64

Copy the project without `node_modules` and run `npm install` on the PC: Electron is a different download there.
