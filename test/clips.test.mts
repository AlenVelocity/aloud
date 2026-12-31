import test from 'node:test'
import assert from 'node:assert/strict'
import demo from '../tools/looks/demo.json' with { type: 'json' }
import type { TimedLyrics } from '../src/shared/lyrics.js'
import { voices } from '../src/shared/timing.js'
import { score } from '../src/stage/kinetic/score.js'
import { excerpt, framing, passages, reach, span } from '../src/stage/looks/excerpt.js'
import { clock, longestClipSeconds } from '../src/shared/clips.js'
import { fileName } from '../src/main/clip-name.js'
import { isPageMessage } from '../src/main/messages.js'
import { diveHolds } from '../src/stage/looks/dive-holds.js'
import { plan } from '../src/stage/looks/dive-plan.js'

const { song, r } = demo
const record = score({ ...song, key: 'clip', ...voices(r, song.dur) })
const list = passages(record)

test('only lines can be chosen, and each knows its place in the song', () => {
  assert.ok(list.length > 5)
  for (const p of list) {
    assert.equal(record.scenes[p.index].text, p.text)
    assert.ok(!record.scenes[p.index].title && p.end > p.t)
  }
})

test('a clip starts on a whole second of the recording, shortly before its first line', () => {
  // One that is sung at once too, where the words can be later than the recording.
  const early = [{ ...list[0], t: 0.1, end: 1.4 }, ...list]
  for (const nudge of [0, 0.3, 0.9, 40.4, -1.7])
    early.forEach((p, i) => {
      const { from, to } = span(early, i, i, nudge),
        at = from + nudge
      assert.ok(Math.abs(at - Math.round(at)) < 1e-9 && at > -1e-9)
      assert.ok(from < p.t || at < 1e-9)
      assert.ok(p.t - from < 1.2 + 1e-9)
      assert.ok(to > p.end)
    })
})

test('it reaches as far as fits, and holds on to the line it began with', () => {
  const last = list.length - 1
  for (let i = 0; i <= last; i++) {
    const [a, b] = reach(list, i, last, longestClipSeconds)
    assert.equal(a, i)
    const { from, to } = span(list, a, b)
    if (b > a) assert.ok(to - from <= longestClipSeconds)
    if (b < last) assert.ok(span(list, a, b + 1).to - from > longestClipSeconds)
    assert.equal(reach(list, i, 0, longestClipSeconds)[1], i)
  }
})

test('nothing of the lines around it is left, and it looks as it does in the whole song', () => {
  const first = list[2].index,
    end = list[4].index,
    { to } = span(list, 2, 4),
    part = excerpt(record, null, first, end, to)
  assert.deepEqual(
    part.scenes.map((s) => s.text),
    record.scenes.slice(first, end + 1).map((s) => s.text),
  )
  part.scenes.forEach((s, i) => {
    assert.equal(s.index, i)
    assert.equal(s.id, record.scenes[first + i].id)
  })
  assert.equal(part.scenes.at(-1)?.until, to)
  assert.equal(part.dur, to)
  for (const v of part.vocals) assert.ok(v.of !== null && part.scenes[v.of])
  // The song itself is as it was.
  assert.equal(record.scenes[first].index, first)
})

test('a long note is held at its own word in a clip, wherever in the song the clip is from', () => {
  const lyrics: TimedLyrics = {
    kind: 'timed',
    local: true,
    lines: Array.from({ length: 6 }, (_, i) => {
      const t = 2 + i * 4,
        long = i % 2 === 1
      const marks: [string, number, number][] = long
        ? [
            ['we', t, t + 0.2],
            ['fol', t + 0.2, t + 2],
            ['low', t + 2, t + 2.5],
          ]
        : [
            ['on', t, t + 0.3],
            ['we', t + 0.3, t + 0.6],
            ['go', t + 0.6, t + 1],
          ]
      return {
        text: long ? 'we follow' : 'on we go',
        t,
        end: marks[2][2],
        explicitEnd: true,
        words: marks.map(([text, t, end]) => ({ text, t, end, release: end })),
      }
    }),
  }
  const whole = score({ key: 'long', name: 'Follow', artist: '', dur: 30, ...voices(lyrics, 30) })
  whole.diveHolds = diveHolds(whole, lyrics)
  const lines = passages(whole)
  assert.equal(whole.diveHolds.size, 2)
  for (const [a, b, starts] of [
    [0, 0, []],
    [1, 1, [6.2]],
    [2, 3, [14.2]],
    // The whole song leaves this one alone, since it has held that word twice by then.
    [5, 5, [22.2]],
  ] as const) {
    const part = excerpt(whole, lyrics, lines[a].index, lines[b].index, span(lines, a, b).to),
      shots = plan(part),
      held = [...part.diveHolds!]
    assert.deepEqual(
      held.map(([, h]) => h.start),
      starts,
    )
    for (const [i, h] of held) {
      assert.equal(shots[i].line.words?.[h.index].t, h.start)
      assert.ok(h.finish <= part.dur!)
    }
  }
  assert.equal(excerpt(whole, null, lines[1].index, lines[1].index, 9).diveHolds, undefined)
})

test('the type stays inside the picture, and only a tall one asks for larger letters', () => {
  for (const [w, h] of [
    [1080, 1920],
    [1920, 1080],
  ]) {
    const { box, fill } = framing(w, h)
    assert.ok(box.x > 0 && box.y > 0 && box.x + box.w < w && box.y + box.h < h)
    assert.equal(fill, h > w)
  }
})

test('the file says which song it is and where it starts, in a name both systems allow', () => {
  const name = (name: string, artist: string, at: number) => fileName({ name, artist }, at)
  assert.equal(name('One / Two: "Three"?', 'Some*body', 64), 'Some body - One Two Three at 1.04.mp4')
  assert.equal(name('歌', '', 0), '歌 at 0.00.mp4')
  assert.equal(name('???', '', 5), 'Clip at 0.05.mp4')
  assert.equal(name('..', '', 5), 'Clip at 0.05.mp4')
  assert.ok(name('a'.repeat(400), 'b', 1).length < 160)
  assert.ok(Buffer.byteLength(name('歌'.repeat(400), '', 1)) < 255)
  assert.equal(clock(3599.6), '60:00')
})

test('a clip that makes no sense stops before it reaches a window', () => {
  const good = {
    song: {
      key: 'a',
      name: 'A',
      artist: 'B',
      dur: 200,
      art: 'aloud://app/covers/0123456789abcdef.jpg?2',
      romaji: 'off',
      lyrics: { kind: 'timed', lines: [{ text: 'One', t: 1, end: 2 }] },
    },
    look: 'dive',
    shape: 'tall',
    wild: 0.5,
    heldNotes: false,
    still: false,
    first: 1,
    last: 1,
    span: { from: 0, to: 3 },
    at: 0,
    sound: null,
  }
  assert.ok(isPageMessage(['clip', good]))
  assert.ok(isPageMessage(['clip', { ...good, sound: { id: 1, shift: -0.4 } }]))
  const bad = [
    { look: 'melt' },
    { look: 'gone' },
    { shape: 'toString' },
    { first: 2 },
    { first: 0.5 },
    { span: { from: 0, to: 900 } },
    { span: { from: 5, to: 2 } },
    { wild: NaN },
    { still: 'yes' },
    { heldNotes: undefined },
    { span: { from: -5, to: 2 } },
    { sound: { id: '../../x', shift: 0 } },
    { song: { ...good.song, art: 'https://example.com/a.jpg' } },
    { song: { ...good.song, lyrics: { kind: 'timed', lines: 'x' } } },
  ]
  for (const change of bad)
    assert.equal(isPageMessage(['clip', { ...good, ...change }]), false, JSON.stringify(change))
  assert.ok(isPageMessage(['clip', { ...good, span: { from: -0.4, to: 3 } }]))
  assert.ok(isPageMessage(['clipCancel']))
  assert.ok(isPageMessage(['clipSound', { key: 'a' }]))
  assert.equal(isPageMessage(['clipSound']), false)
  assert.equal(isPageMessage(['clipShow', '/etc']), false)
})
