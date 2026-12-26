import test from 'node:test'
import assert from 'node:assert/strict'
import { lay, snap } from '../src/stage/looks/stretch.js'

const leaf = n => ({ leaf: true, glyphs: Array(n).fill({}) })
const root = { axis: 'y', kids: [leaf(3), { axis: 'x', kids: [leaf(1), leaf(4)] }, leaf(2)] }
const shares = n => n.kids.length === 3 ? [.2, .7, .1] : [.35, .65]
const area = list => list.reduce((s, q) => s + q.w * q.h, 0)

test('the cells always fill the sheet exactly, holes included', () => {
  for (const k of [0, .1, .5, .93, 1]) for (const node of [root, root.kids[1], root.kids[0]]) {
    const out = []
    lay(root, 0, 0, 1280, 604, shares, out, [{ node, at: 1, k, put: (x, y, w, h) => out.push({ x, y, w, h }) }])
    assert.ok(Math.abs(area(out) - 1280 * 604) < .01, `${k}: ${area(out)}`)
    for (const q of out) assert.ok(q.w >= 0 && q.h >= 0 && q.x >= -.01 && q.y >= -.01 && q.x + q.w < 1280.01 && q.y + q.h < 604.01)
  }
})

test('the rubber starts at rest, is past the mark soon after the cue and settles', () => {
  assert.equal(snap(-1), 0)
  assert.ok(snap(.01) < .05)
  assert.ok(snap(.115 + .06) > .95)
  assert.ok(Math.abs(snap(2, 1) - 1) < .001)
})
