The title of a song stays away in short pauses, and on Windows Aloud leaves Apple Music’s window alone until you seek.

## Titles only in a real break

0.2.2 stopped putting the title up after every line of a slow song. It could still flash up in a pause of five or six seconds after a verse, just before the next line. After a verse it now takes at least 8 seconds of silence. Anywhere else it’s still 12. In a shorter pause the line you just heard stays on the screen.

This is the same in every look with words, except Lyrics, which keeps its dots. The intro and the end of a song still have the title.

## Apple Music on Windows

To seek in Apple Music, Aloud has to find the slider in its window. It used to go looking as soon as it started, through the whole window and every list in it, even with no song loaded. Apple Music once froze at that moment, stuck in a long list, and this search is the likely reason. Aloud now looks when you seek for the first time, and it never goes into a list. That first seek can take a moment longer.

Other players on Windows and Apple Music on the Mac never needed this.

## Installing 0.2.3

**If you have 0.2.0 or later**, open Aloud and choose **Update and restart**.

**If you have 0.1.x**, install this release by hand once. Your settings, saved lyrics and timing adjustments stay in place.

**Windows x64**

Quit Aloud, unzip [the Windows download](https://github.com/AlenVelocity/aloud/releases/download/v0.2.3/Aloud-0.2.3-windows-x64.zip) into a fresh folder and open `Aloud.exe`. Keep the folder together and use it only for Aloud.

**Mac with Apple silicon and macOS 13 or later**

Run the installer in Terminal. It replaces the old copy in Applications and opens Aloud.

```sh
curl -fsSL https://aloud.alen.is/install.sh | sh
```

You can also [download the Mac ZIP](https://github.com/AlenVelocity/aloud/releases/download/v0.2.3/Aloud-0.2.3-mac-arm64.zip). Neither build has an OS publisher certificate. See the [first-run instructions](https://github.com/AlenVelocity/aloud/blob/v0.2.3/README.md#get-it) if your computer warns you. The ZIPs are the downloads. `SHA256SUMS` and `updates.json` are for verification.
