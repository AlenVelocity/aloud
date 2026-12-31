import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAlong } from '../src/page/clip-along.js'

// A player that takes a moment to do what it is told, and time that only passes when it is asked to.
function pretend({ at = 100, playing = true, slowMs = 0 } = {}) {
  const asked: string[] = []
  let now = 0,
    key: string | null = 'song',
    pos = at,
    on = playing,
    movable = true,
    refuses = false
  const due: { at: number; what: () => void }[] = []
  const later = (what: () => void) => due.push({ at: now + slowMs, what })
  const along = makeAlong(
    {
      key: () => key,
      playing: () => on,
      paused: () => !on,
      movable: () => movable,
      time: () => pos,
      toggle() {
        asked.push('toggle')
        later(() => (on = !on))
      },
      // Aloud's clock is there at once, whenever the sound follows.
      seek(to) {
        asked.push('seek ' + to.toFixed(2))
        if (!refuses) pos = to
      },
    },
    () => now,
  )
  return {
    along,
    asked,
    get now() {
      return now
    },
    get pos() {
      return pos
    },
    get playing() {
      return on
    },
    song: (next: string | null) => (key = next),
    drag: (to: number) => (pos = to),
    press: () => (on = !on),
    lock: () => (movable = false),
    refuse: () => (refuses = true),
    /** False as soon as it has been given up. */
    pass(seconds: number) {
      for (let i = 0; i < seconds * 60; i++) {
        now += 1000 / 60
        if (on) pos += 1 / 60
        for (const d of due.splice(0)) d.at <= now ? d.what() : due.push(d)
        if (!along.tick()) return false
      }
      return true
    },
  }
}
const part = { from: 60, to: 70 }

test('it plays the part over and over, and puts a song that played back where it was', () => {
  const p = pretend()
  p.along.start('song', part, 200, 0)
  assert.equal(p.pass(24), true)
  assert.deepEqual(p.asked, ['seek 60.00', 'seek 60.00', 'seek 60.00'])
  assert.ok(Math.abs(p.along.position() - 4) < 0.1)
  p.along.stop()
  assert.equal(p.asked.at(-1), 'seek 100.00')
  assert.equal(p.playing, true)
})
test('a song that was paused is paused again, even if it never got as far as playing', () => {
  for (const seconds of [2, 0.1]) {
    const p = pretend({ playing: false, slowMs: 300 })
    p.along.start('song', part, 200, 0)
    assert.equal(p.pass(seconds), true)
    p.along.stop()
    p.pass(1)
    assert.equal(p.playing, false)
    assert.deepEqual(p.asked, ['seek 60.00', 'toggle', 'toggle', 'seek 100.00'])
  }
})
test('a sweep over many lines is one seek, and more of the same part is none', () => {
  const p = pretend()
  p.along.start('song', part, 200, 0)
  p.pass(2)
  for (let i = 1; i <= 10; i++) {
    p.along.move({ from: 60 - i, to: 70 }, 200, 0)
    p.pass(0.05)
    assert.equal(p.along.position(), 0)
  }
  p.pass(0.5)
  assert.deepEqual(p.asked, ['seek 60.00', 'seek 50.00'])
  p.along.move({ from: 48, to: 75 }, 200, null)
  p.pass(0.5)
  assert.equal(p.asked.length, 2)
  assert.ok(Math.abs(p.along.position() - (p.pos - 48)) < 1e-9)
})
test('it lets go once somebody else has the player', () => {
  const start = () => {
    const p = pretend()
    p.along.start('song', part, 200, 0)
    p.pass(5)
    return p
  }
  const next = start()
  next.song('another')
  assert.equal(next.pass(1), false)
  const dragged = start()
  dragged.drag(150)
  assert.equal(dragged.pass(1), false)
  const paused = start()
  paused.press()
  assert.equal(paused.pass(1), false)
  // None of them is moved after that.
  for (const p of [next, dragged, paused]) {
    p.along.stop()
    assert.equal(p.asked.length, 1)
  }
})
test('a player that never starts is given up', () => {
  const p = pretend({ playing: false, slowMs: 1e9 })
  p.along.start('song', part, 200, 0)
  assert.equal(p.pass(5), false)
})
test('it turns round before the song is over, or the player would go on to the next one', () => {
  const p = pretend()
  p.along.start('song', { from: 190, to: 200.5 }, 200, 0)
  p.pass(9.5)
  assert.deepEqual(p.asked, ['seek 190.00', 'seek 190.00'])
})
test('a line at the very end is not played at all, or the next song would come on', () => {
  const p = pretend()
  assert.equal(p.along.can('song', { from: 199, to: 203 }, 200), false)
  assert.equal(p.along.can('song', { from: 201, to: 203 }, 200), false)
  // Going there while it plays ends it, and the song is where it was.
  p.along.start('song', part, 200, 0)
  p.pass(1)
  p.along.move({ from: 199, to: 203 }, 200, 0)
  assert.equal(p.pass(0.1), false)
  assert.deepEqual(p.asked, ['seek 60.00', 'seek 100.00'])
})
test('listening again at once still knows that the song was paused, and where', () => {
  const p = pretend({ playing: false, slowMs: 250 })
  p.along.start('song', part, 200, 0)
  p.pass(3)
  p.along.stop()
  p.pass(0.1)
  p.along.start('song', part, 200, 0)
  assert.equal(p.pass(3), true)
  assert.equal(p.playing, true)
  p.along.stop()
  p.pass(1)
  assert.equal(p.playing, false)
  // It goes on for a moment until it hears that it should stop.
  assert.ok(p.pos - 100 < 0.5)
})
test('a player that won’t go there is paused again if it was, and not moved', () => {
  for (const playing of [false, true]) {
    const p = pretend({ playing, slowMs: 100 })
    p.refuse()
    p.along.start('song', part, 200, 0)
    p.pass(3)
    p.along.undo()
    p.pass(1)
    assert.equal(p.playing, playing)
    assert.equal(p.asked.filter((a) => a.startsWith('seek')).length, 1)
  }
  // The same if nobody says that it didn't work.
  const p = pretend({ playing: false, slowMs: 100 })
  p.refuse()
  p.along.start('song', part, 200, 0)
  assert.equal(p.pass(6), false)
  p.pass(1)
  assert.equal(p.playing, false)
})
test('a song that makes way for a file comes back, however quickly', () => {
  for (const seconds of [0.05, 3]) {
    const p = pretend({ slowMs: 250 })
    p.along.hush()
    p.pass(seconds)
    p.along.unhush()
    p.pass(1)
    assert.equal(p.playing, true)
  }
  const paused = pretend({ playing: false })
  paused.along.hush()
  paused.along.unhush()
  assert.deepEqual(paused.asked, [])
})
test('only the song that is on can be heard', () => {
  const p = pretend()
  assert.equal(p.along.can('song', part, 200), true)
  assert.equal(p.along.can('another', part, 200), false)
  p.lock()
  assert.equal(p.along.can('song', part, 200), false)
})
