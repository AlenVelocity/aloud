// One part of the song in the player itself, over and over. Aloud has no sound of its own, but it can move the player.
// Afterwards the song is where it was, and paused if it was paused.

export interface ClipPlayer {
  /** What is on, or null. */
  key(): string | null
  playing(): boolean
  paused(): boolean
  /** Whether Aloud may move it. */
  movable(): boolean
  /** Where it is, in seconds of the recording. */
  time(): number
  toggle(): void
  seek(to: number): void
}
interface Part {
  from: number
  to: number
}

// Every line that is swept over changes the part. The player only hears of the last one.
const restMs = 160
// It says that it has started or stopped a moment after it was told to. Until then Aloud goes by what it told it.
const wordMs = 1500
// A player can take this long to get somewhere. On Windows the clock waits for it for 3.5 s.
const settleMs = 4000
const pausedMs = 700
const againMs = 1000
// Farther out than this, somebody has moved it in the player.
const strayedSeconds = 1.5
// It would go on to the next song by itself.
const beforeTheEndSeconds = 1
const leastSeconds = 0.5

export function makeAlong(player: ClipPlayer, now = () => performance.now()) {
  let on = false,
    key = '',
    from = 0,
    long = 1,
    fits = true,
    before = { at: 0, playing: false },
    // Where it should go next, and when to say so.
    aim: number | null = null,
    aimAt = 0,
    sentAt = 0,
    heard = false,
    arrived = false,
    quietAt = 0,
    told = false,
    toldAt = -Infinity,
    hushed = false

  const goes = () => (now() - toldAt < wordMs ? told : player.playing())
  function turn(to: boolean) {
    if (goes() === to || !(player.playing() || player.paused())) return
    told = to
    toldAt = now()
    player.toggle()
  }
  function send() {
    if (aim === null) return
    player.seek(from + aim)
    aim = null
    sentAt = quietAt = now()
  }
  const room = (part: Part, end: number) => Math.min(part.to, end - beforeTheEndSeconds) - part.from
  function measure(part: Part, end: number) {
    from = part.from
    fits = room(part, end) >= leastSeconds
    long = Math.max(leastSeconds, room(part, end))
  }
  function drop() {
    on = false
    aim = null
    return false
  }
  /** It wouldn't go there. The place it is at is its own, but it only plays because Aloud said so. */
  function undo() {
    if (on && !before.playing && player.key() === key) turn(false)
    return drop()
  }
  /** The way it was before. */
  function stop() {
    if (on && player.key() === key) {
      if (!before.playing) turn(false)
      player.seek(before.at)
    }
    return drop()
  }
  return {
    get on() {
      return on
    },
    /** Whether this part can be heard. Parts are in seconds of the recording, and so is its end. */
    can: (song: string, part: Part, end: number) =>
      player.key() === song &&
      player.movable() &&
      (player.playing() || player.paused()) &&
      room(part, end) >= leastSeconds,
    start(song: string, part: Part, end: number, at: number) {
      on = true
      key = song
      before = { at: player.time(), playing: goes() }
      heard = before.playing
      arrived = false
      measure(part, end)
      aim = at
      send()
      turn(true)
    },
    /** Another part, or another place in it. Without a place it only ends somewhere else. */
    move(part: Part, end: number, at: number | null) {
      const place = (aim ?? player.time() - from) + from - part.from
      measure(part, end)
      if (at === null && aim === null) return
      aim = at ?? place
      aimAt = now() + restMs
    },
    position: () => Math.max(0, Math.min(long, aim ?? player.time() - from)),
    /** False once it is over, because somebody else has taken the player or it never came along. */
    tick() {
      if (!on) return true
      if (player.key() !== key) return drop()
      if (!fits) return stop()
      if (aim !== null) {
        if (now() >= aimAt) send()
        return true
      }
      const waited = now() - sentAt,
        at = player.time() - from,
        outside = at < -strayedSeconds || at >= long + strayedSeconds
      if (player.playing()) {
        heard = true
        quietAt = now()
      } else if (now() - quietAt > (heard ? pausedMs : settleMs)) return heard ? drop() : undo()
      if (waited > settleMs) {
        if (outside) return arrived ? drop() : undo()
        arrived = true
      }
      if (at >= long && !outside && waited > againMs) {
        aim = 0
        send()
      }
      return true
    },
    stop,
    undo,
    /** Pauses it, so that something else can be heard. */
    hush() {
      hushed = goes()
      turn(false)
    },
    unhush() {
      if (hushed) turn(true)
      hushed = false
    },
  }
}
