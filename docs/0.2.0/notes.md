Aloud now follows Spotify and other players on Windows, gives you a way to compare lyrics while the song plays, and draws the second voice alongside the lead. This is also the first version that can install its own updates.

## Choose a player on Windows

Click the player’s name beside the artist or press **P**. Pick another app and Aloud pauses the first one and resumes the one you chose. If nothing is playing, it stays quiet.

![Aloud’s player menu with Spotify selected, Apple Music, Chrome and the Auto-switch control](https://raw.githubusercontent.com/AlenVelocity/aloud/v0.2.0/docs/0.2.0/players.png)

**Auto-switch** follows a music app when you start playing something there. Browsers stay out of the way until you choose one. Aloud reads the video title, waits through short clips and ads, and lets you press **/** when the singing starts if the video has a longer intro. On Mac, Aloud continues to follow Apple Music.

## Find the words that fit

Press **S** to play the available versions side by side. The captions point out different words, earlier or later timing and line-by-line lyrics. Open one to try it full size, then choose **Use this**. Aloud remembers the choice and the timing adjustment for that recording.

![Four versions of the same demo song at the same moment, with their timing differences shown below](https://raw.githubusercontent.com/AlenVelocity/aloud/v0.2.0/docs/0.2.0/versions.png)

## Inkwell and second voices

**Inkwell** takes Coil’s place. The lead fills the screen in heavy type and a quieter voice can answer underneath. Each look has its own way of showing a second singer. Dive brings back the song title during pauses, and backing vocals in Dive and Inkwell give the lead more room.

![Inkwell shows the lead singing Hold this note with Hold it underneath](https://raw.githubusercontent.com/AlenVelocity/aloud/v0.2.0/docs/0.2.0/inkwell.png)

The screenshots use Aloud’s demo song with simulated players and lyric timings.

## Also in this release

- On Windows, seeking runs in the background and the words wait for the sound to catch up.
- Letters stay put once they land in Paper, Prism and Dive.
- SignalRGB keeps the cover colours more vivid and animates the centres and rings of matching fans.
- The desktop app, shared renderers, tools and website now use TypeScript. The [developer guide](https://github.com/AlenVelocity/aloud/blob/v0.2.0/docs/README.md) follows a song from the player to the screen.

## Installing 0.2.0

If you have 0.1.x, install this release manually once. Your settings, saved lyrics and timing adjustments stay in place.

**Windows x64**

Quit Aloud, unzip [the Windows download](https://github.com/AlenVelocity/aloud/releases/download/v0.2.0/Aloud-0.2.0-windows-x64.zip) into a fresh folder and open `Aloud.exe`. Keep the folder together and use it only for Aloud.

**Mac with Apple silicon and macOS 13 or later**

Run the installer in Terminal. It replaces the old copy in Applications and opens Aloud.

```sh
curl -fsSL https://aloud.alen.is/install.sh | sh
```

You can also [download the Mac ZIP](https://github.com/AlenVelocity/aloud/releases/download/v0.2.0/Aloud-0.2.0-mac-arm64.zip). Neither build has an OS publisher certificate. See the [first-run instructions](https://github.com/AlenVelocity/aloud/blob/v0.2.0/README.md#get-it) if your computer warns you.

**Next time** Aloud will check for a new version when it opens. Choose **Update and restart** to download it, check its signature and contents, install it and reopen Aloud. Choose **Later** to keep listening and see the offer next time you launch. The ZIPs above are the downloads. `SHA256SUMS` and `updates.json` are for verification.
