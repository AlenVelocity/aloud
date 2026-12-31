import test from 'node:test'
import assert from 'node:assert/strict'
import { blend } from '../src/main/lyrics/apple.js'
import { preferences } from '../src/main/settings.js'
import { isPageMessage } from '../src/main/messages.js'
import type { TimedLyrics } from '../src/shared/lyrics.js'
import { voices } from '../src/shared/timing.js'
import { score } from '../src/stage/kinetic/score.js'
import { diveHolds } from '../src/stage/looks/dive-holds.js'
import { plan } from '../src/stage/looks/dive-plan.js'
import { frameFor } from '../src/stage/looks/frame.js'

function line(text: string, ...parts: [string, number, number][]) {
  return {
    text,
    t: parts[0][1],
    end: parts.at(-1)![2],
    explicitEnd: true,
    words: parts.map(([text, t, end]) => ({ text, t, end, release: end })),
  }
}
const example = (): TimedLyrics => ({
  kind: 'timed',
  source: 'apple',
  sync: 'word',
  timingVersion: 3,
  lines: [
    line('I remember', ['I', 0.05, 0.43], ['re', 0.43, 0.64], ['mem', 0.64, 1.03], ['ber', 1.03, 1.48]),
    line('my father', ['my', 1.55, 2], ['fa', 2, 4.4], ['ther', 4.4, 4.96]),
    line('in the garden', ['in', 5.26, 5.6], ['the', 5.6, 5.87], ['gar', 5.87, 6.25], ['den', 6.25, 6.86]),
    line('before dawn', ['be', 7.06, 7.32], ['fore', 7.32, 7.78], ['dawn', 7.78, 8.28]),
  ],
})
const prepare = (raw: TimedLyrics) =>
  score({ key: 'A held vowel', name: 'Father', dur: 9, ...voices(raw, 9) })
const holds = (raw: TimedLyrics) => diveHolds(prepare(raw), raw)

test('a direct syllable hold follows the existing shot without changing the lyrics or clock', () => {
  const raw = example()
  const original = structuredClone(raw)
  const record = prepare(raw)
  const before = plan(record)
  const found = [...diveHolds(record, raw).keys()]
  assert.equal(found.length, 1)
  const tail = before[found[0]].line.words!.slice(-2)
  assert.deepEqual(
    tail.map((w) => [w.text, w.t]),
    [
      ['fa', 2],
      ['ther', 4.4],
    ],
  )
  assert.deepEqual(plan(record), before)
  assert.deepEqual(raw, original)
  assert.equal(holds({ ...raw, timingVersion: 2 }).size, 1)
  assert.equal(holds({ kind: 'timed', local: true, lines: raw.lines }).size, 1)
})

test('the Apple label cannot turn a blended line into a direct hold', () => {
  const donor = example()
  const apple: TimedLyrics = {
    ...donor,
    sync: 'line',
    lines: donor.lines.map(({ words, ...line }) => line),
  }
  const mixed = blend(apple, donor)
  assert.equal(mixed.sync, 'word')
  assert.equal(mixed.lines[1].words?.[1].release, 4.4)
  assert.equal(holds(mixed).size, 0)
  assert.equal(holds({ ...mixed, timingVersion: 2 }).size, 0)
  assert.equal(holds({ ...donor, source: undefined }).size, 0)
  assert.equal(holds({ ...donor, timingVersion: undefined }).size, 0)
})

test('a whole word uses its measured duration and rejoins the camera before the next onset', () => {
  const raw = example()
  raw.lines[1] = line('my time', ['my', 1.55, 2], ['time', 2, 4.4])
  const record = prepare(raw)
  const found = diveHolds(record, raw)
  assert.equal(found.size, 1)
  const [[i, held]] = found
  assert.equal(held.joined, false)
  assert.equal(held.start, 2)
  assert.equal(held.release, 4.4)
  assert.ok(held.start < held.returnAt && held.returnAt < held.finish)
  assert.ok(held.finish <= Math.min(held.release, plan(record)[i].go))
  // Leave the filled end and the later line in place. Neither proves a release.
  delete raw.lines[1].words![1].release
  assert.equal(holds(raw).size, 0)
})

test('a whole-word sheet needs evidence of direct marks even with releases on every word', () => {
  const raw = example()
  raw.lines = [
    line('I sing', ['I', 0.05, 0.4], ['sing', 0.4, 0.9]),
    line('one time', ['one', 1.55, 2], ['time', 2, 4.4]),
    line('we go', ['we', 5.3, 5.6], ['go', 5.6, 6]),
  ]
  assert.equal(holds(raw).size, 0)
  assert.equal(holds({ ...raw, timingVersion: 2 }).size, 0)
  assert.equal(holds({ kind: 'timed', local: true, lines: raw.lines }).size, 1)
})

test('a final syllable keeps the complete spelling, including at the end of the song', () => {
  const raw = example()
  raw.lines[1] = line('my father', ['my', 1.55, 2], ['fa', 2, 2.2], ['ther', 2.2, 4.3])
  raw.lines[3] = line('let go', ['let', 7.06, 7.32], ['go', 7.32, 8.9])
  const found = [...holds(raw).values()]
  assert.deepEqual(
    found.map((h) => [h.start, h.release, h.joined]),
    [
      [2.2, 4.3, false],
      [7.32, 8.9, false],
    ],
  )
  assert.ok(found.every((h) => h.motion === 'focus' && h.returnAt < h.finish && h.finish <= h.release))
})

test('a fast phrase can follow a timed pair and return before a later backing voice', () => {
  const raw = example()
  raw.lines[0] = line(
    'is it time to go',
    ['is', 0, 0.2],
    ['it', 0.2, 0.4],
    ['time', 0.4, 0.64],
    ['to', 0.64, 0.91],
    ['go', 0.91, 1.18],
  )
  raw.lines[1] = line('the deepest', ['the', 1.55, 2], ['deep', 2, 2.55], ['est', 2.55, 3.15])
  raw.lines.splice(2, 0, { text: 'oh', t: 3.05, end: 3.9, background: true })
  const found = [...holds(raw).values()]
  assert.equal(found.length, 1)
  assert.equal(found[0].motion, 'trace')
  assert.equal(found[0].returnAt, 2.55)
  assert.ok(found[0].finish <= 3.05 - 0.16)
  raw.lines[2].t = 2.6
  assert.equal(holds(raw).size, 0)
})

test('a routine last syllable gets no accent, even with a long silence after it', () => {
  const raw = example()
  raw.lines[1] = line('a sunset', ['a', 1.55, 2], ['sun', 2, 2.25], ['set', 2.25, 3.15])
  assert.equal(holds(raw).size, 0)
})

test('the same timing stands out only when longer than the usual endings on that sheet', () => {
  function accents(ending: number) {
    const raw = example()
    raw.local = true
    raw.lines = Array.from({ length: 8 }, (_, i) => {
      const t = i * 3
      const word = i === 1 ? 'dawn' : 'day'
      return line(
        'at the ' + word,
        ['at', t, t + 0.22],
        ['the', t + 0.22, t + 0.44],
        [word, t + 0.44, t + 0.44 + (i === 1 ? 1.3 : ending)],
      )
    })
    const r = score({ key: 'endings', name: 'Example', dur: 24, ...voices(raw, 24) })
    return [...diveHolds(r, raw).values()].map((h) => h.start)
  }
  assert.deepEqual(accents(0.45), [3.44])
  assert.deepEqual(accents(1.2), [])
})

test('a recurring word gets a single quieter reprise and then ordinary Dive', () => {
  const raw = example()
  raw.lines = Array.from({ length: 4 }, (_, i) => {
    const t = i * 4
    return line('we follow', ['we', t, t + 0.2], ['fol', t + 0.2, t + 2], ['low', t + 2, t + 2.5])
  })
  const r = score({ key: 'repeats', name: 'Example', dur: 16, ...voices(raw, 16) })
  assert.deepEqual(
    [...diveHolds(r, raw).values()].map((h) => h.motion),
    ['travel', 'trace'],
  )
})

test('two held syllables in a single word share one move landing on the supplied second cue', () => {
  const raw = example()
  raw.lines[1] = line('my father', ['my', 1.55, 2], ['fa', 2, 3], ['ther', 3, 5.12])
  const found = [...holds(raw).values()]
  assert.equal(found.length, 1)
  assert.equal(found[0].joined, true)
  assert.equal(found[0].returnAt, 3)
  assert.ok(found[0].finish < 5.12)
})

test('a following start, an uncertain vowel or a second voice cannot supply the hold', () => {
  for (const release of [undefined, 2.4, 4.39, 4.42]) {
    const raw = example()
    const part = raw.lines[1].words![1]
    part.release = release
    if (release != null) part.end = release
    assert.equal(holds(raw).size, 0)
  }
  const raw = example()
  delete raw.lines[1].words![2].release
  assert.equal(holds(raw).size, 0)
  raw.lines[1] = line('my father', ['my', 1.55, 2], ['father', 2, 5.14])
  assert.equal(holds(raw).size, 0)
  raw.lines[1] = line('my feather', ['my', 1.55, 2], ['fea', 2, 4.4], ['ther', 4.4, 4.96])
  assert.equal(holds(raw).size, 0)
  const duet = example()
  duet.lines.splice(2, 0, { text: 'oh', t: 2.5, end: 3.1, background: true })
  assert.equal(holds(duet).size, 0)
})

test('held notes are opt-in, accept only a boolean and respect still frames', () => {
  assert.equal(preferences({}).heldNotes, false)
  assert.equal(preferences({ heldNotes: 'true' }).heldNotes, false)
  assert.equal(preferences({ heldNotes: true }).heldNotes, true)
  assert.equal(isPageMessage(['heldNotes', true]), true)
  assert.equal(isPageMessage(['heldNotes', 1]), false)
  const frame = (still: boolean) =>
    frameFor(null, [], { width: 1280, height: 720 }, 2, 1.95, { heldNotes: true, still })
  assert.equal(frame(false).heldNotes, true)
  assert.equal(frame(true).heldNotes, false)
})
