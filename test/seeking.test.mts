import test from 'node:test'
import assert from 'node:assert/strict'
import { clockText, finePosition, holds, seekTarget } from '../src/page/dial.js'
import { script, current, heads } from '../src/stage/focus/lines.js'

test('the dial can move in tenths on long songs and stops at the ends', () => {
  const t = finePosition(0.5, 10, 360, 600)
  assert.equal(Math.round(t * 600), 301)
  assert.equal(finePosition(t, -4000, 360, 600), 0)
  assert.equal(finePosition(t, 4000, 360, 600), 1)
  assert.equal(clockText(59.99), '0:59')
  assert.equal(clockText(3601.4), '60:01')
})

test('scrubbing selects the same line going forward and backward, including gaps', () => {
  const items = script({
    dur: 24,
    kind: 'timed',
    lines: [
      { t: 5, end: 7, text: 'first' },
      { t: 9, end: 11, text: 'second' },
      { t: 20, end: 21, text: 'third' },
    ],
  })
  const cue = (t: number) => items[current(items, t)].text ?? 'gap'
  assert.deepEqual([0, 5, 8.9, 9, 12, 20, 10, 2].map(cue), [
    'gap',
    'first',
    'first',
    'second',
    'gap',
    'third',
    'second',
    'gap',
  ])
})

test('the word fill rewinds across wrapped lines and leaves the reading visible', () => {
  const out = new Float32Array(16)
  const item = {
    rows: [{}, {}],
    marks: [
      { t: 1, end: 2, r: 0, x0: 0, x1: 80 },
      { t: 2, end: 3, r: 1, x0: 0, x1: 100 },
    ],
  }
  heads(item, 2.5, out)
  assert.ok(out[0] > 80)
  assert.equal(out[1], 50)
  heads(item, 1.5, out)
  assert.equal(out[0], 40)
  assert.ok(out[1] < 0)
  assert.ok(out[2] > 100)
})

test('Windows previews match the nearest reachable position without skipping past the track', () => {
  assert.equal(seekTarget(49.9, 100, true), 50)
  assert.equal(seekTarget(49.1, 100, true), 49)
  assert.equal(seekTarget(100, 100, true), 99)
  assert.equal(seekTarget(-5, 100, true), 0)
  assert.equal(seekTarget(49.9, 100, false), 49.9)
})

test('a press on the hand takes hold of it, and a press anywhere else goes there', () => {
  assert.equal(holds(0.5, 0.51, 400), true)
  assert.equal(holds(0.5, 0.53, 400), false)
})
