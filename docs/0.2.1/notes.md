Aloud can now save a few lines of a song as a video, and Dive can follow a note while it is held.

## Save a clip

Press **C**, or choose **Save a clip…** in the menu. Pick up to 30 seconds of lines, one of the eight word looks, and tall for a phone or wide. The preview is what you get. Aloud saves it as an MP4 at 1080p and 60 frames a second, and you can go on listening while it does.

![A clip of the demo song. The chosen lines are on the left, a tall preview in Dive is on the right, and the length and Save are below](https://raw.githubusercontent.com/AlenVelocity/aloud/v0.2.1/docs/0.2.1/clip.png)

Aloud never has the song itself, so the video is silent. There are two ways to add the music:

- Put the song on where you post the video. The file name says where to start it.
- If you have the song as a file, choose **Use a file…** and it goes into the video. Downloads from Apple Music are locked and can’t be used.

The speaker plays those lines in your player along with the preview. When you stop, the song goes back to where it was.

## Held notes in Dive

Turn on **Held notes** in the menu while Dive is showing. When a note is long enough, the camera follows it through the word. It starts off, and it needs lyrics that say when each word ends, from Apple Music or your own file. Clips do the same.

![The menu over Dive with Held notes on, and Save a clip at the bottom](https://raw.githubusercontent.com/AlenVelocity/aloud/v0.2.1/docs/0.2.1/held-notes.png)

The screenshots use Aloud’s demo song.

## Also in this release

- Dive no longer pulls back when a voice carries on into the next line.
- When Aloud combines two versions of the lyrics, the gap after a short word no longer counts as a long note.

## Installing 0.2.1

**If you have 0.2.0**, open Aloud and choose **Update and restart**.

**If you have 0.1.x**, install this release by hand once. Your settings, saved lyrics and timing adjustments stay in place.

**Windows x64**

Quit Aloud, unzip [the Windows download](https://github.com/AlenVelocity/aloud/releases/download/v0.2.1/Aloud-0.2.1-windows-x64.zip) into a fresh folder and open `Aloud.exe`. Keep the folder together and use it only for Aloud.

**Mac with Apple silicon and macOS 13 or later**

Run the installer in Terminal. It replaces the old copy in Applications and opens Aloud.

```sh
curl -fsSL https://aloud.alen.is/install.sh | sh
```

You can also [download the Mac ZIP](https://github.com/AlenVelocity/aloud/releases/download/v0.2.1/Aloud-0.2.1-mac-arm64.zip). Neither build has an OS publisher certificate. See the [first-run instructions](https://github.com/AlenVelocity/aloud/blob/v0.2.1/README.md#get-it) if your computer warns you. The ZIPs are the downloads. `SHA256SUMS` and `updates.json` are for verification.
