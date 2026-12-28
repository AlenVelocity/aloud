# Players

The only part that knows which computer it is on. A player is a small program that Aloud starts and talks to in lines of JSON. There are two: `mac/` and `windows/`. Everything else in Aloud is shared.

## What it says (stdout, one object a line)

`{"type":"state","state":"playing","name":"","artist":"","album":"","dur":243.3,"pos":12.41,"at":1766650000123}`

- `state` is `playing`, `paused`, `stopped` (the app is open with nothing chosen), `closed`, or `denied` (the computer won't let us look).
- `pos` is where the song was, in seconds, at the moment `at` (milliseconds since 1970, this computer's clock). Aloud counts forward from there.
- `waiting`, on Windows, is `true` while a song says it plays but can’t be heard yet, because it is still loading. `pos` stands still until it is.
- Sent whenever something changes, and a few times a second while a song plays.

`{"type":"art","name":"","artist":"","data":"base64 of the cover, any image format"}` once per song, if there is one.

## What it hears (stdin)

`{"cmd":"toggle"}`, `{"cmd":"next"}`, `{"cmd":"back"}`, `{"cmd":"seek","at":61.5}`, `{"cmd":"open"}` (start the music app)

On Windows, `open` goes to the Microsoft Store page if Apple Music isn’t installed, and `toggle` brings Apple Music up if it is open with nothing chosen.

On Windows the seek message includes an integer `id`, track `name` and duration `dur`. A matching `{"type":"seek","id":1,"ok":true}` confirms that the position changed. A failed or superseded request returns `ok:false`.

On Windows, `{"cmd":"meter","on":true}` asks for `{"type":"level","value":0.4,"low":0.4,"mid":0.2,"high":0.1}` about 45 times a second while a song plays: how loud Apple Music is in three bands. `bands.rs` listens to Apple Music’s own processes and keeps nothing. Where Windows doesn’t allow that, only `value` is sent, from the level Windows keeps. Turning it off stops the listening and sends a final zero.

It ends by itself when stdin closes. It must never start the music app unless it is told to.
