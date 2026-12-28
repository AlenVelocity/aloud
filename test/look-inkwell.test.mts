import type { Page } from '../src/stage/looks/inkwell-plan.js'
import type { ScoreInput } from '../src/stage/kinetic/score.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import demo from '../tools/looks/demo.json' with { type: 'json' }
import { voices } from '../src/shared/timing.js'
import { score } from '../src/stage/kinetic/score.js'
import { plan, upAt } from '../src/stage/looks/inkwell-plan.js'

const { song, r } = demo
const word = (text: string, t: number, end: number) => ({ text, t, end, release: end })
const say = (t: number, end: number, text: string) => {
  const parts = text.split(' '),
    each = (end - t) / parts.length
  return { t, end, text, words: parts.map((s, i) => word(s, t + i * each, t + (i + 1) * each)) }
}
const cut = (dur: number, lines: ScoreInput['lines'], vocals: ScoreInput['vocals'] = []) =>
  plan(score({ key: 'ink', name: 'Soundcheck', artist: 'Aloud', dur, vocals, lines }))
const sung = (pages: Page[]) => pages.filter((p) => !p.line.title)

test('every line is inside the one before it, and a verse after a break is inside the name', () => {
  const record = score({ ...song, ...voices(r, song.dur) }),
    { pages, spells } = plan(record)
  assert.deepEqual(
    sung(pages).map((p) => p.line.text),
    record.scenes.filter((s) => !s.title).map((s) => s.text),
  )
  assert.equal(pages.filter((p) => !p.parent).length, 1)
  assert.ok(pages[0].line.title)
  for (const p of sung(pages)) {
    const before = record.scenes[record.scenes.findIndex((s) => s === p.line) - 1]
    assert.equal(!!p.parent!.line.title, before.title, p.line.text)
    if (!before.title) assert.equal(p.parent!.line, before)
    assert.equal(p.depth, p.parent!.depth + 1)
  }
  // The sound only has the ink to itself while nobody is singing.
  for (const s of spells)
    for (const p of sung(pages)) assert.ok(s.to <= p.cue || s.from >= p.line.t, `${s.from} to ${s.to}`)
})

test('the camera is there on the cue, and does not leave before the last word', () => {
  const lines = [
    say(6, 8, 'I left the lights on'),
    say(8.1, 10, 'for nobody'),
    say(10, 11, 'and every street that I know'),
    say(14, 16, 'so I run'),
  ]
  const { pages, stops } = cut(20, lines)
  assert.deepEqual(
    stops,
    stops.toSorted((a, b) => a.t - b.t),
  )
  for (const p of sung(pages)) {
    const first = stops.find((s) => s.page === p)!
    assert.equal(first.ease, 'fall')
    assert.ok(first.t + first.long <= p.cue && first.t + first.long > p.cue - 0.05)
    if (!p.parent!.line.title) assert.ok(p.go > p.parent!.line.words!.at(-1)!.t, p.line.text)
    // From word to word it only takes in what has been sung, and at the end all of it.
    const steps = stops.filter((s) => s.page === p && s.ease === 'step')
    let seen = first.sung ?? Infinity
    for (const s of steps) {
      assert.ok(s.t + s.long <= seen, 'it steps back before the word, not after')
      assert.ok((s.sung ?? Infinity) > seen)
      seen = s.sung ?? Infinity
    }
    assert.equal(seen, Infinity)
  }
})

test('in a break it climbs out through what was sung, each line once, and then rests on the name', () => {
  const texts = ['one more window', 'fall with me', 'fall with me', 'until the ground', 'and out']
  const { pages, stops, spells } = cut(60, [
    ...texts.map((text, i) => say(5 + i * 2, 6.6 + i * 2, text)),
    say(40, 42, 'back inside'),
  ])
  const way = (from: number, to: number) =>
    stops.filter((s) => s.t > from && s.t < to && ['climb', 'hurry'].includes(s.ease)).map((s) => s.page)
  const out = way(14, 40)
  assert.deepEqual(
    out.map((p) => p.line.text),
    [...new Set(texts)].reverse().slice(1).concat('Soundcheck'),
  )
  assert.ok(sung(pages).at(-1)!.parent!.line.title, 'the next verse starts from the name again')
  assert.ok(spells.some((s) => s.from > 14 && s.from < 17 && s.to > 20))
  // With little time it skips lines, but it always gets there.
  const { stops: quick } = cut(60, [
    ...Array.from({ length: 30 }, (_, i) => say(5 + i, 5.9 + i, 'line number ' + i)),
    say(44, 46, 'back inside'),
  ])
  const hop = quick.filter((s) => s.t > 34 && s.t < 44 && ['climb', 'hurry'].includes(s.ease))
  assert.ok(hop.length >= 2 && hop.length < 12, String(hop.length))
  assert.ok(hop.at(-1)!.page.line.title)
  for (const s of hop) assert.ok(s.long > 0.5, 'no line goes by too fast to read')
})

test('the other singers are on the page of the line they answer', () => {
  const lines = [say(4, 6, 'wait for the light'), say(8, 10, 'new space made'), say(12, 14, 'hold me')]
  const voice = (of: number, t: number, end: number, text: string) => ({
    ...say(t, end, text),
    of,
    kind: 'answer' as const,
  })
  const { pages, stops } = cut(20, lines, [
    voice(1, 7.2, 7.8, 'wake up'),
    voice(2, 12.8, 13.2, 'hold'),
    voice(2, 13.4, 13.8, 'me now'),
  ] as unknown as ScoreInput['vocals'])
  const [none, early, late] = sung(pages)
  assert.equal(none.reply, null)
  assert.equal(early.reply?.text, 'wake up')
  assert.ok(early.above)
  assert.equal(early.cue, 7.2, 'the page is there for whoever comes in first')
  assert.equal(late.reply?.text, 'hold me now')
  assert.deepEqual(
    late.reply?.words?.map((w) => w.text),
    ['hold', 'me', 'now'],
  )
  assert.ok(!late.above)
  // It steps back for a word of theirs as well.
  assert.ok(stops.some((s) => s.page === late && s.ease === 'step' && Math.abs(s.t + 0.19 - 13.4) < 1e-6))
})

test('words crammed in right before the next line are up before the camera leaves', () => {
  const crammed = {
    ...say(4, 6, 'you are enough'),
    words: [word('you', 4, 4.4), word('are', 5, 5.9), word('enough', 5.94, 6)],
  }
  // The other singer is not done when the next line starts.
  const late = { ...say(5.2, 6.8, 'enough for me'), of: 0, kind: 'under' as const }
  for (const vocals of [[], [late]]) {
    const { pages, stops } = cut(20, [crammed, say(6, 8, 'and then some')], vocals)
    const [p, after] = sung(pages)
    assert.ok(p.by < 5.94 && after.go - p.by > 0.1)
    assert.equal(upAt(p, 5), 5)
    assert.equal(upAt(p, 5.94), p.by)
    // Once it has left for the next line it does not turn back for a word.
    const left = stops.findIndex((s) => s.page === after)
    assert.ok(stops.slice(left).every((s) => s.page !== p || s.ease === 'climb'))
  }
})

test('a line without word times, or with a reading, is shown whole', () => {
  const { pages, stops } = cut(30, [
    { t: 5, end: 8, text: 'no times on this one' },
    { ...say(9, 12, '夜の 中へ 落ちて'), romaji: 'yoru no naka e ochite' },
  ])
  for (const p of sung(pages)) {
    const own = stops.filter((s) => s.page === p && s.ease !== 'climb' && s.ease !== 'hurry')
    assert.deepEqual([...new Set(own.map((s) => s.ease))], ['fall', 'drift'])
    assert.equal(own[0].sung, undefined)
  }
})

test('a song with no words is only its name, and nothing breaks without a song', () => {
  const { pages, stops } = cut(40, [])
  assert.ok(pages.length > 2 && pages.every((p) => p.line.text === 'Soundcheck'))
  assert.ok(stops.every((s) => Number.isFinite(s.t) && s.long > 0))
  assert.deepEqual(plan({ ...score({ ...song, lines: [], vocals: [] }), scenes: [] }), {
    pages: [],
    stops: [],
    spells: [],
  })
})
