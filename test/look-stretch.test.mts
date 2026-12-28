import type { Box } from '../src/stage/looks/types.js'
import type { Branch, Shape } from '../src/stage/looks/stretch.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { lay, snap } from '../src/stage/looks/stretch.js'

const leaf = (n: number): Shape => ({ leaf: true, glyphs: Array.from({ length: n }, () => ({})) })
const root: Branch = { axis: 'y', kids: [leaf(3), { axis: 'x', kids: [leaf(1), leaf(4)] }, leaf(2)] }
const shares = (n: Branch) => (n.kids.length === 3 ? [0.2, 0.7, 0.1] : [0.35, 0.65])
const area = (list: Box[]) => list.reduce((s, q) => s + q.w * q.h, 0)

test('the cells always fill the sheet exactly, holes included', () => {
  for (const k of [0, 0.1, 0.5, 0.93, 1])
    for (const node of [root, root.kids[1], root.kids[0]]) {
      const out: Box[] = []
      lay(root, 0, 0, 1280, 604, shares, out, [
        { node, at: 1, k, put: (x, y, w, h) => out.push({ x, y, w, h }) },
      ])
      assert.ok(Math.abs(area(out) - 1280 * 604) < 0.01, `${k}: ${area(out)}`)
      for (const q of out)
        assert.ok(
          q.w >= 0 && q.h >= 0 && q.x >= -0.01 && q.y >= -0.01 && q.x + q.w < 1280.01 && q.y + q.h < 604.01,
        )
    }
})

test('the rubber starts at rest, is past the mark soon after the cue and settles', () => {
  assert.equal(snap(-1), 0)
  assert.ok(snap(0.01) < 0.05)
  assert.ok(snap(0.115 + 0.06) > 0.95)
  assert.ok(Math.abs(snap(2, 1) - 1) < 0.001)
})
