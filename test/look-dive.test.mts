import test from 'node:test'
import assert from 'node:assert/strict'
import demo from '../tools/looks/demo.json' with { type: 'json' }
import { voices } from '../src/shared/timing.js'
import { score } from '../src/stage/kinetic/score.js'
import { plan, spiral, fall, unfall, noteLean } from '../src/stage/looks/dive.js'

const { song, r } = demo
const recordFor = (name: string) => score({ ...song, key: name, name, ...voices(r, song.dur) })
const light = (c: number) => [0, 1, 5].includes(c)

test('an outgoing note cannot pull the camera back after its fall has settled', () => {
  // The voice continues well into a new shot. At this speed the weight
  // reaches exactly zero while the previous singer is still audible.
  const departure = { go: 1, land: 1.1 }
  const weight = (t: number) => noteLean(t, 0.2, 1.56, departure)
  assert.ok(weight(1) > 0.5)
  let previous = weight(1)
  for (let ms = 1001; ms <= 1600; ms++) {
    const next = weight(ms / 1000)
    assert.ok(next >= 0 && next <= previous + 1e-12)
    previous = next
  }
  assert.equal(weight(1.5), 0)
  assert.equal(weight(1.57), 0)
  // Without a departure the voice still drives the normal close-up.
  assert.ok(noteLean(1.5, 0.2, 1.56) > 0.8)
  assert.ok(noteLean(1.57, 0.2, 1.56) > 0)
})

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
      if (way.pull) assert.equal(next.type, s.ground)
      else assert.equal(first?.ground ?? next.ground, way.region === 'ink' ? s.type : s.ground)
      if (way.kind === s.way?.kind)
        assert.ok(way.kind === 'echo' || way.kind === 'title' || !/[a-z]/i.test(s.line.text), way.kind)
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

test('Dive holds the title in breaks and goes through its letters to the next line', () => {
  const shots = cut(120, at([20, 23], [30, 33], [63, 66], [68, 71], [100, 103]))
  const titles = shots.filter((s) => s.title)
  assert.deepEqual([...new Set(titles.map((s) => s.scene.t))], [0, 23.55, 33.55, 71.55, 103.55])
  assert.ok(titles[0].line.romaji)
  assert.ok(titles.slice(1).every((s) => !s.line.romaji))
  for (const s of titles) {
    assert.equal(s.line.text, 'Soundcheck')
    const next = shots[s.i + 1]
    if (!next) continue
    assert.equal(next.ground, s.type)
    assert.ok(!next.way.pull && s.go > s.cue + 1)
    assert.equal(s.land, next.cue)
  }
  assert.equal(shots.at(-1)!.line.text, 'Soundcheck')
})

test('Dive leaves the title in time for a voice that comes in before the lead', () => {
  const shots = plan(
    score({
      name: 'Soundcheck',
      dur: 23,
      lines: at([1, 4], [20, 22]),
      vocals: [{ of: 1, kind: 'before', t: 17, end: 20, text: 'ready' }],
    }),
  )
  const early = shots.find((s) => s.reply)!
  const title = shots[early.i - 1]
  assert.ok(title.title && title.go > title.cue)
  assert.equal(title.land, 17)
  assert.equal(early.live, 'tone')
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
      if ((i > 1 && s.cue - shots[i - 1].end > 1.3) || shots[i - 1]?.title)
        assert.ok(['kick', 'tone'].includes(s.live))
      seen.add(s.live)
    })
  }
  assert.equal(seen.size, 4, 'the other lines keep every way of arriving')
})

test('a short intro is only the name, and a song without words keeps falling through it', () => {
  assert.deepEqual(
    cut(20, at([8, 11], [12, 19]))
      .filter((s) => s.title)
      .map((s) => s.line.text),
    ['Soundcheck'],
  )
  const silent = cut(60, [])
  assert.ok(silent.length > 8 && silent.slice(1).every((s) => s.title && s.line.text === 'Soundcheck'))
})

test('one fall gets faster and then slower, and unfall is the way back', () => {
  const speed = Array.from({ length: 100 }, (_, i) => fall((i + 1) / 100) - fall(i / 100)),
    top = speed.indexOf(Math.max(...speed))
  speed.forEach((v, i) => i && assert.ok(i <= top ? v >= speed[i - 1] : v <= speed[i - 1]))
  assert.equal(fall(0), 0)
  assert.ok(fall(1) > 0.97)
  for (const k of [0, 0.1, 0.5, 0.9, 0.97]) assert.ok(Math.abs(fall(unfall(k)) - k) < 1e-9)
})
