import test from 'node:test'
import assert from 'node:assert/strict'
import { makeEffort } from '../src/page/effort.js'

interface Screen {
  hz: number
  cost: (size: number, atMs: number) => number
}

// Plays a look on a screen of hz. cost says how long a frame takes at a size, in ms.
function play(effort: ReturnType<typeof makeEffort>, { hz, cost }: Screen) {
  const id = 'dive',
    secs = 60
  const tick = 1000 / hz
  let t = 0,
    painted = -Infinity,
    busy = 0
  while (t < secs * 1000) {
    t = Math.max(t + tick, Math.ceil(busy / tick - 1e-6) * tick)
    if (t - painted < 11) continue
    effort.judge(id, t - painted)
    painted = t
    busy = t + cost(effort.size(id), t)
  }
  return effort.size(id)
}

test('a look that keeps up is drawn at full size on any screen', () => {
  for (const hz of [30, 50, 60, 75, 90, 120, 144, 165, 180, 240, 360])
    for (const ms of [2, 8, 12, 16]) {
      // On 30 Hz every frame is late, so that one takes a moment to be sure.
      assert.equal(play(makeEffort(), { hz, cost: () => ms }), 1, `${hz} Hz, ${ms} ms`)
    }
})

test('uneven frames on a fast screen are not a reason to shrink', () => {
  // The screen's own frames come 4 ms apart, with every third one 12 ms late.
  const effort = makeEffort()
  let n = 0
  play(effort, { hz: 240, cost: () => (n++ % 3 ? 2 : 12.5) })
  assert.equal(effort.size('dive'), 1)
})

test('a look that is too heavy gets smaller until it keeps up, and others stay as they are', () => {
  const effort = makeEffort(),
    size = play(effort, { hz: 60, cost: (k) => 30 * k * k })
  assert.ok(size < 1 && 30 * size * size < 1000 / 60, String(size))
  assert.equal(effort.size('paper'), 1)
})

test('if a smaller picture is no faster, it goes back to full size and stays there', () => {
  const effort = makeEffort()
  assert.equal(play(effort, { hz: 240, cost: () => 40 }), 1)
  effort.song()
  assert.equal(play(effort, { hz: 240, cost: () => 40 }), 1)
})

test('it grows back once the computer is free again', () => {
  const effort = makeEffort(),
    busy = play(effort, { hz: 60, cost: (k) => 60 * k * k })
  assert.ok(busy < 0.7)
  for (let song = 0; song < 4; song++) {
    effort.song()
    play(effort, { hz: 60, cost: (k) => 6 * k * k })
  }
  assert.equal(effort.size('dive'), 1)
})

test('another window size starts over', () => {
  const effort = makeEffort()
  play(effort, { hz: 60, cost: (k) => 60 * k * k })
  effort.forget()
  assert.equal(effort.size('dive'), 1)
})
