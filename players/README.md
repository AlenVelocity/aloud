# Players

The only part that knows which computer it is on. A player is a small program that Aloud starts and talks to in lines of JSON. There are two: `mac/` and `windows/`. Everything else in Aloud is shared.

## What it says (stdout, one object a line)

`{"type":"state","state":"playing","name":"","artist":"","album":"","dur":243.3,"pos":12.41,"at":1766650000123}`

- `state` is `playing`, `paused`, `stopped` (the app is open with nothing chosen), `closed`, or `denied` (the computer won't let us look).
- `pos` is where the song was, in seconds, at the moment `at` (milliseconds since 1970, this computer's clock). Aloud counts forward from there.
- `from` and `app`, on Windows, are the id and the name of the player it comes from. When nothing is open they are what `open` would open, and left out if there is nothing. The Mac’s helper never sends them: there it is always Apple Music.
- `web`, on Windows, is `true` for a browser, or anything else that isn’t only there for music. The name may be the title of a video then, and it may not be a song at all. Aloud makes sense of it in `src/main/web.ts`.
- `can`, on Windows, is `{"seek":true,"whole":false,"next":true,"back":true}`: what this player allows, and whether it can only be moved to whole seconds.
- `waiting`, on Windows, is `true` while a song says it plays but can’t be heard yet, because it is still loading. `pos` stands still until it is.
- Sent whenever something changes, and a few times a second while a song plays.

`{"type":"art","name":"","artist":"","data":"base64 of the cover, any image format"}` once per song, if there is one.

Two more on Windows, for the list of players:

- `{"type":"players","list":[{"id":"","app":"Spotify","music":true,"playing":false,"name":"","artist":""}]}` is everything that is open and has something to play, sent when any of it changes. `music` is `true` for an app that is only there for music, or a music site that was installed as an app. Those are followed as soon as they start.
- `{"type":"icon","id":"","size":64,"data":"base64 of the pixels, blue green red alpha"}` once for each of them.

## What it hears (stdin)

`{"cmd":"toggle"}`, `{"cmd":"next"}`, `{"cmd":"back"}`, `{"cmd":"seek","at":61.5}`, `{"cmd":"open"}` (start the music app)

On Windows, `{"cmd":"follow","stay":null,"last":null}` says which player to follow. `stay` is the id of the one to stay with, or `null` to go to whichever music app starts. `last` is the id a song came from last time, for when nothing is playing. Send it first: the helper waits up to 400 ms for it before it looks.

`{"cmd":"turn","to":"id"}` goes to another player. If the one before was playing, it stops and the new one plays. It holds until another music app starts, or for good if there is one to stay with. All other commands go to the player that is followed.

On Windows, `open` opens the player named in the last `closed` or `stopped` report. If that report names none, there is no music app it knows how to open. `toggle` brings a music app up if it is open with nothing chosen.

On Windows the seek message includes an integer `id`, track `name` and duration `dur`. A matching `{"type":"seek","id":1,"ok":true}` confirms that the position changed. A failed or superseded request returns `ok:false`.

On Windows, `{"cmd":"meter","on":true}` asks for `{"type":"level","value":0.4,"low":0.4,"mid":0.2,"high":0.1}` about 45 times a second while a song plays: how loud the music app is in three bands. `bands.rs` listens to that app’s own processes and keeps nothing. For a player that isn’t a music app it stays silent. Where Windows doesn’t allow that, only `value` is sent, from the level Windows keeps. Turning it off stops the listening and sends a final zero.

It ends by itself when stdin closes. It must never start the music app unless it is told to.
