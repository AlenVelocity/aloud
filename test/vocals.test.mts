import test from 'node:test'
import assert from 'node:assert/strict'
import { voices, titleParts } from '../src/shared/timing.js'
import { choose, fitWords } from '../src/main/lyrics/choose.js'
import { readLrc } from '../src/main/lyrics/parse.js'
import { readTTML, seconds } from '../src/main/lyrics/ttml.js'
import { heads, sustain } from '../src/stage/focus/lines.js'

const example = `<tt xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
<body><div>
  <p begin="1s" end="5s" ttm:agent="v1"><span begin="1s" end="2.6s">Lead </span><span begin="2.6s" end="5s">voice</span>
    <span ttm:role="x-bg" begin="1.4s" end="2.7s"><span begin="1.4s" end="2.7s">Response</span></span>
    <span ttm:role="x-translation">Translation</span>
  </p>
  <p begin="00:02.5" end="00:04.0" ttm:agent="v2">Second voice</p>
  <p begin="00:00:05" dur="2s">Next</p>
</div></body></tt>`

test('two singers and a backing vocal have three independent clocks', () => {
  const raw = readTTML(example, 10)
  const { lines, vocals } = voices(raw, 10)
  assert.deepEqual(
    lines.map((l) => l.text),
    ['Lead voice', 'Next'],
  )
  assert.deepEqual(
    vocals.map((v) => [v.t, v.end]),
    [
      [1.4, 2.7],
      [2.5, 4],
    ],
  )
  assert.equal(vocals[1].agent, 'v2')
  assert.ok(vocals[0].words)
  assert.ok(lines[0].words)
  assert.equal(vocals[0].words[0].release, 2.7)
  assert.equal(lines[0].words[0].release, 2.6)
  assert.ok(lines[0].words[0].end < 1.35)
  assert.equal(lines[1].end, 7)
})

test('TTML accepts clock times and rejects missing timing, mismatched songs and DTDs', () => {
  assert.equal(seconds('01:02:03.40'), 3723.4)
  assert.equal(seconds('500ms'), 0.5)
  assert.throws(() => readTTML(example, 3))
  assert.throws(() => readTTML('<tt><body><p>untimed</p></body></tt>', 10))
  assert.throws(() => readTTML('<!DOCTYPE tt>' + example, 10))
})

test('unreliable late clusters in old English and Japanese entries fall back to full lines', () => {
  for (const text of [
    ['One', 'two', 'three'],
    ['一', '二', '三'],
  ]) {
    const words = text.map((s, i) => ({ text: s, t: [0, 3, 3.8][i], end: [3, 3.8, 4][i] }))
    const { lines } = voices({ lines: [{ text: text.join(' '), t: 0, end: 4, words }] }, 5)
    assert.equal(lines[0].words, undefined)
    assert.equal(words.length, 3)
  }
})

test('equal starts keep simultaneous cues', () => {
  const { lines, vocals } = voices(
    {
      lines: [
        { text: 'Lead', t: 1, end: 1 },
        { text: 'Second', t: 1, end: 3 },
        { text: 'Next', t: 3, end: 5 },
      ],
    },
    10,
  )
  assert.equal(lines[0].text, 'Lead')
  assert.deepEqual(
    vocals.map((v) => [v.text, v.kind, v.of]),
    [['Second', 'under', 0]],
  )
})

test('a bracket after the lead answers on its own word time', () => {
  const { lines, vocals } = voices(
    {
      local: true,
      lines: [
        {
          text: 'One two (three four)',
          t: 1,
          end: 4,
          words: [
            { text: 'One', t: 1, end: 1.5, release: 1.5 },
            { text: 'two', t: 1.6, end: 2.4, release: 2.4 },
            { text: '(three', t: 2.6, end: 3, release: 3 },
            { text: 'four)', t: 3.1, end: 4, release: 4 },
          ],
        },
      ],
    },
    10,
  )
  assert.equal(lines[0].text, 'One two')
  assert.deepEqual(
    lines[0].words?.map((w) => w.text),
    ['One', 'two'],
  )
  assert.equal(lines[0].end, 2.6)
  assert.deepEqual(
    [vocals[0].text, vocals[0].kind, vocals[0].t, vocals[0].end],
    ['three four', 'answer', 2.6, 4],
  )
  assert.deepEqual(
    vocals[0].words?.map((w) => w.text),
    ['three', 'four'],
  )
})

test('a bracket before the lead comes first and the lead waits for its own word', () => {
  const { lines, vocals } = voices(
    {
      local: true,
      lines: [
        {
          text: '(Ah) one two',
          t: 1,
          end: 4,
          words: [
            { text: '(Ah)', t: 1, end: 1.9, release: 1.9 },
            { text: 'one', t: 2, end: 3, release: 3 },
            { text: 'two', t: 3, end: 4, release: 4 },
          ],
        },
      ],
    },
    10,
  )
  assert.deepEqual([lines[0].t, vocals[0].kind, vocals[0].t, vocals[0].end], [2, 'before', 1, 2])
})

test('a bracket with no word times keeps its order, and a whole bracketed line stays a line', () => {
  const { lines, vocals } = voices(
    {
      lines: [
        { text: 'ポケット (ポケット)', romaji: 'poketto (poketto)', t: 0, end: 4 },
        { text: '(Echo, echo)', t: 5, end: 7 },
      ],
    },
    10,
  )
  assert.deepEqual([lines[0].text, lines[0].romaji, vocals[0].romaji], ['ポケット', 'poketto', 'poketto'])
  assert.ok(vocals[0].t > 1 && vocals[0].t < 3)
  assert.deepEqual([lines[1].text, lines[1].aside], ['Echo, echo', true])
})

test('a reply in Latin letters is not spelled out again under itself', () => {
  const { lines, vocals } = voices(
    { lines: [{ text: 'ドキドキ (Heart Heart)', romaji: 'dokidoki (heart heart)', t: 0, end: 4 }] },
    10,
  )
  assert.deepEqual([lines[0].romaji, vocals[0].text, vocals[0].romaji], ['dokidoki', 'Heart Heart', ''])
})

test('readings, repeat marks and straddling words are not mistaken for a second voice', () => {
  for (const text of ['運命(さだめ)の人', 'Again (x2)', 'Plain line']) {
    const { lines, vocals } = voices({ lines: [{ text, t: 0, end: 4 }] }, 5)
    assert.deepEqual([lines[0].text, vocals.length], [text, 0])
  }
  const { lines } = voices(
    {
      local: true,
      lines: [{ text: 'One (two)', t: 0, end: 4, words: [{ text: 'One (two)', t: 0, end: 2, release: 4 }] }],
    },
    5,
  )
  assert.deepEqual([lines[0].text, lines[0].words], ['One', undefined])
})

test('a song keeps its name apart from the note after it', () => {
  assert.deepEqual(titleParts('Mass Destruction -Reload-'), { main: 'Mass Destruction', note: 'Reload' })
  assert.deepEqual(titleParts('前前前世 (movie ver.)'), { main: '前前前世', note: 'movie ver.' })
  assert.deepEqual(titleParts('Bohemian Rhapsody - Remastered 2011'), {
    main: 'Bohemian Rhapsody',
    note: 'Remastered 2011',
  })
  for (const name of ['A - B', '(Untitled)', 'Plain'])
    assert.deepEqual(titleParts(name), { main: name, note: '' })
})

test('the word is painted early and its measured sustain stays independent of the fill', () => {
  const { lines } = voices(readTTML(example, 10), 10)
  assert.ok(lines[0].words)
  const it = {
    rows: [{}],
    marks: lines[0].words.map((w, i) => ({ ...w, r: 0, x0: i * 50, x1: i * 50 + 48 })),
  }
  const out = new Float32Array(16)
  heads(it, 1.4, out)
  assert.equal(out[0], 48)
  assert.equal(sustain(it, 2)?.[3], 1)
  assert.equal(sustain(it, 6), null)
  assert.equal(sustain(it, 0.9), null)
})

test('an enhanced LRC keeps its inline boundaries, including the final empty marker', () => {
  const lines = readLrc('[offset:100]\n[00:01]<00:01>A <00:01.5>B<00:02>\n[00:03]C\n[00:04]D')
  const got = choose([{ id: 1, dur: 5, lines }], 5)
  assert.ok(got?.lines[0].words)
  assert.deepEqual(
    got.lines[0].words.map((w) => w.t),
    [0.9, 1.4],
  )
  assert.equal(got.lines[0].end, 1.9)
  assert.equal(got.lines[0].words[1].release, undefined)
})

test('aligned syllables survive even when the display uses a single word', () => {
  const times = [
    { text: 'a', t: 1, end: 2, release: 1.14 },
    { text: 'b', t: 2, end: 6 },
  ]
  const [line] = fitWords([{ k: 'ab', text: 'ab', t: 1 }], [{ words: times, end: 6 }])
  assert.ok(line)
  assert.equal(line.words[0].release, 1.14)
  assert.equal(line.words[1].release, 6)
})
