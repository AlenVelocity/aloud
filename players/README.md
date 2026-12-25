# Players

The only part that knows which computer it is on. A player is a small program that Aloud starts and talks to in lines of JSON. There are two: `mac/` and `windows/`. Everything else in Aloud is shared.

## What it says (stdout, one object a line)

`{"type":"state","state":"playing","name":"","artist":"","album":"","dur":243.3,"pos":12.41,"at":1766650000123}`

- `state` is `playing`, `paused`, `stopped` (the app is open with nothing chosen), `closed`, or `denied` (the computer won't let us look).
- `pos` is where the song was, in seconds, at the moment `at` (milliseconds since 1970, this computer's clock). Aloud counts forward from there.
- Sent whenever something changes, and a few times a second while a song plays.

`{"type":"art","name":"","artist":"","data":"base64 of the cover, any image format"}` once per song, if there is one.

## What it hears (stdin)

`{"cmd":"toggle"}`, `{"cmd":"next"}`, `{"cmd":"back"}`, `{"cmd":"seek","at":61.5}`, `{"cmd":"open"}` (start the music app)

It ends by itself when stdin closes. It must never start the music app unless it is told to.
