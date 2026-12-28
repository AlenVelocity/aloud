import test from 'node:test'
import assert from 'node:assert/strict'
import demo from '../tools/looks/demo.json' with { type: 'json' }
import { voices } from '../src/shared/timing.js'
import { score } from '../src/stage/kinetic/score.js'
import { plan, spiral, fall, unfall } from '../src/stage/looks/dive.js'
import { SIGNS } from '../src/stage/looks/signs.js'

const { song, r } = demo
const recordFor = (name: string) => score({ ...song, key: name, name, ...voices(r, song.dur) })
const light = (c: number) => [0, 1, 5].includes(c)

test('the camera starts level on one shot and lands level on the next', () => {
  const nest = { a: [0, 0.08], b: [300, 200] },
    way = spiral(nest, Math.PI / 2)
  const start = way.at(0),
    end = way.at(1)
  for (const [got, want] of [
    [start.a[0], 1],
    [start.a[1], 0],
    [start.b[0], 0],
    [start.b[1], 0],
  ])
    assert.ok(Math.abs(got - want) < 1e-9)
  // The corner of the next shot, seen through this one, is the corner of the screen.
  const x = end.a[0] * nest.b[0] - end.a[1] * nest.b[1] + end.b[0],
    y = end.a[0] * nest.b[1] + end.a[1] * nest.b[0] + end.b[1]
  assert.ok(Math.hypot(x, y) < 1e-6)
})

test('every song is one readable chain that lands on its cues', () => {
  for (let n = 0; n < 60; n++) {
    const shots = plan(recordFor('Song ' + n))
    shots.forEach((s, i) => {
      assert.notEqual(light(s.ground), light(s.type), 'type and ground are always a light and a dark')
      const next = shots[i + 1]
      if (!next) return
      assert.ok(next.cue >= s.cue && s.go < s.land && s.land <= Math.max(next.cue, 0.75))
      const heard = s.line.words?.at(-1)?.t
      if (heard !== undefined && heard < next.cue - 0.15)
        assert.ok(s.go > heard, 'it stays until its last word')
      const { way } = next,
        first = way.copies[0]
      if (way.pull) assert.equal(next.hollow ? next.ground : next.type, s.ground)
      else assert.equal(first?.ground ?? next.ground, way.region === 'ink' ? s.type : s.ground)
      if (way.kind === s.way?.kind)
        assert.ok(way.kind === 'echo' || s.hollow || !/[a-z]/i.test(s.line.text), way.kind)
    })
  }
})

test('a song is planned the same way every time, and differently from another', () => {
  const kinds = (name: string) =>
    plan(recordFor(name))
      .map((s) => s.way?.kind + s.live)
      .join()
  assert.equal(kinds('One'), kinds('One'))
  assert.notEqual(kinds('One'), kinds('Two'))
})

const at = (...times: [number, number][]) =>
  times.map(([t, end], i) => ({ t, end, text: 'line number ' + i }))
const cut = (dur: number, lines: ReturnType<typeof at>) =>
  plan(score({ key: 'pause', name: 'Soundcheck', artist: 'Aloud', dur, vocals: [], lines }))

test('the name comes once, and a silence is set in the signs for one', () => {
  const shots = cut(120, at([20, 23], [30, 33], [63, 66], [68, 71], [100, 103]))
  assert.equal(shots.filter((s) => s.title).length, 1)
  assert.equal(
    shots.findIndex((s) => s.title),
    1,
    'at the start',
  )
  const between = (a: number, b: number) =>
    shots.filter((s) => s.sign != null && s.cue >= a && s.cue < b).map((s) => s.sign)
  // 0 is the hold and 4 the shortest rest, so a higher number is less time to wait.
  assert.deepEqual(between(0, 20), [0, 1, 2, 3, 4], 'an intro counts down to the first line')
  assert.deepEqual(between(23, 30), [1, 2], 'a short one needs no hold')
  assert.deepEqual(between(33, 63), [0, 0, 1, 1, 2, 3, 3, 4], 'a long one takes its time')
  assert.deepEqual(between(66, 68), [])
  assert.deepEqual(between(103, 120), [1, 0], 'a song ends on the hold')
  const hold = shots.at(-2)
  assert.ok(hold)
  assert.ok(shots.at(-1)!.blank && shots.at(-1)!.cue > 120 && hold.cue === 115 && hold.go > hold.cue)
  shots.forEach((s, i) => {
    if (s.sign == null) return
    assert.equal(shots[i + 1].ground, s.type)
    assert.ok(!s.way.pull && !shots[i + 1].way.pull)
  })
})

test('the widest spots of a sign are inside it', () => {
  for (const { w, h, spots } of SIGNS)
    for (const [x, y, r] of spots)
      assert.ok(x - r >= -1 && y - r >= -1 && x + r <= w + 1 && y + r <= h + 1 && r > 30, [x, y, r].join())
})

test('after a wait the next words are already in sight', () => {
  const word = (text: string, t: number, end: number) => ({ text, t, end, release: end }),
    seen = new Set<string>()
  const line = (t: number, a: string, b: string) => ({
    t,
    end: t + 2,
    text: `${a} ${b}`,
    words: [word(a, t, t + 1), word(b, t + 1, t + 2)],
  })
  for (let n = 0; n < 60; n++) {
    const shots = plan(
      score({
        key: 'wait' + n,
        name: 'Soundcheck',
        artist: 'Aloud',
        dur: 40,
        vocals: [],
        lines: [
          line(1, 'Check', 'one'),
          line(3.1, 'Check', 'two'),
          line(12, 'Leave', 'it'),
          line(17, 'on', 'tonight'),
          line(19.2, 'nearly', 'home'),
        ],
      }),
    )
    shots.forEach((s, i) => {
      if ((i > 1 && s.cue - shots[i - 1].end > 1.3) || shots[i - 1]?.sign != null)
        assert.ok(['kick', 'tone'].includes(s.live))
      seen.add(s.live)
    })
  }
  assert.equal(seen.size, 4, 'the other lines keep every way of arriving')
})

test('a short intro is only the name, and a song without words keeps falling through it', () => {
  assert.ok(!cut(20, at([8, 11], [12, 19])).some((s) => s.sign != null))
  const silent = cut(60, [])
  assert.ok(silent.length > 8 && silent.slice(1).every((s) => s.title))
})

test('one fall gets faster and then slower, and unfall is the way back', () => {
  const speed = Array.from({ length: 100 }, (_, i) => fall((i + 1) / 100) - fall(i / 100)),
    top = speed.indexOf(Math.max(...speed))
  speed.forEach((v, i) => i && assert.ok(i <= top ? v >= speed[i - 1] : v <= speed[i - 1]))
  assert.equal(fall(0), 0)
  assert.ok(fall(1) > 0.97)
  for (const k of [0, 0.1, 0.5, 0.9, 0.97]) assert.ok(Math.abs(fall(unfall(k)) - k) < 1e-9)
})
