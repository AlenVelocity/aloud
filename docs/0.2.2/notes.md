Slow songs no longer get their title back after every line.

## Titles in slow songs

Some songs leave eight or ten seconds of silence after each line. Aloud took every one of those for a break and put the title up, so you got a line, the title, a line, the title. Now the title comes up when a verse is over, and in any silence of 12 seconds or more. In between, the line you just heard stays on the screen until the next one. The intro and the end of a song still have the title.

This is the same in every look with words, except Lyrics, which keeps its dots.

![The same three moments of a slow song in Dive. In 0.2.1, above, the title is up each time. In 0.2.2, below, the line that was just sung is](https://raw.githubusercontent.com/AlenVelocity/aloud/v0.2.2/docs/0.2.2/slow-songs.png)

The pictures use a made-up song.

## Dive keeps the next line to itself

Dive hides the next line inside the letters of the one you’re reading. With ten seconds to look at it, you could read what was coming. While a line waits in a long silence the next one now stays out of sight, and it fades in when the camera starts to fall. At a normal pace nothing changes.

## Installing 0.2.2

**If you have 0.2.0 or 0.2.1**, open Aloud and choose **Update and restart**.

**If you have 0.1.x**, install this release by hand once. Your settings, saved lyrics and timing adjustments stay in place.

**Windows x64**

Quit Aloud, unzip [the Windows download](https://github.com/AlenVelocity/aloud/releases/download/v0.2.2/Aloud-0.2.2-windows-x64.zip) into a fresh folder and open `Aloud.exe`. Keep the folder together and use it only for Aloud.

**Mac with Apple silicon and macOS 13 or later**

Run the installer in Terminal. It replaces the old copy in Applications and opens Aloud.

```sh
curl -fsSL https://aloud.alen.is/install.sh | sh
```

You can also [download the Mac ZIP](https://github.com/AlenVelocity/aloud/releases/download/v0.2.2/Aloud-0.2.2-mac-arm64.zip). Neither build has an OS publisher certificate. See the [first-run instructions](https://github.com/AlenVelocity/aloud/blob/v0.2.2/README.md#get-it) if your computer warns you. The ZIPs are the downloads. `SHA256SUMS` and `updates.json` are for verification.
