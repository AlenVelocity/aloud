import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { voices } from '../src/shared/timing.js'
import { score } from '../src/stage/kinetic/score.js'
import { plan, spiral } from '../src/stage/looks/dive.js'

const { song, r } = JSON.parse(readFileSync(new URL('../tools/looks/demo.json', import.meta.url), 'utf8'))
const recordFor = name => score({ ...song, key: name, name, ...voices(r, song.dur) })
const light = c => [0, 1, 5].includes(c)

test('the camera starts level on one shot and lands level on the next', () => {
  const nest = { a: [0, .08], b: [300, 200] }, way = spiral(nest, Math.PI / 2)
  const start = way.at(0), end = way.at(1)
  for (const [got, want] of [[start.a[0], 1], [start.a[1], 0], [start.b[0], 0], [start.b[1], 0]]) assert.ok(Math.abs(got - want) < 1e-9)
  // The corner of the next shot, seen through this one, is the corner of the screen.
  const x = end.a[0] * nest.b[0] - end.a[1] * nest.b[1] + end.b[0], y = end.a[0] * nest.b[1] + end.a[1] * nest.b[0] + end.b[1]
  assert.ok(Math.hypot(x, y) < 1e-6)
})

test('every song is one readable chain that lands on its cues', () => {
  for (let n = 0; n < 60; n++) {
    const shots = plan(recordFor('Song ' + n))
    shots.forEach((s, i) => {
      assert.notEqual(light(s.ground), light(s.type), 'type and ground are always a light and a dark')
      const next = shots[i + 1]
      if (!next) return
      assert.ok(next.cue >= s.cue && s.go < s.land && s.land <= Math.max(next.cue, .75))
      const heard = s.line.words?.at(-1)?.t
      if (heard < next.cue - .15) assert.ok(s.go > heard, 'it stays until its last word')
      const { way } = next, first = way.copies[0]
      if (way.pull) assert.equal(next.hollow ? next.ground : next.type, s.ground)
      else assert.equal(first?.ground ?? next.ground, way.region === 'ink' ? s.type : s.ground)
      if (way.kind === s.way?.kind) assert.ok(way.kind === 'echo' || s.hollow || !/[a-z]/i.test(s.line.text), way.kind)
    })
  }
})

test('a song is planned the same way every time, and differently from another', () => {
  const kinds = name => plan(recordFor(name)).map(s => s.way?.kind + s.live).join()
  assert.equal(kinds('One'), kinds('One'))
  assert.notEqual(kinds('One'), kinds('Two'))
})
