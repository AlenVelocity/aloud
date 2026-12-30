import type { TestContext } from 'node:test'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { makeApple, blend, read, recheckBlend } from '../src/main/lyrics/apple.js'
import { choose } from '../src/main/lyrics/choose.js'
import { makeStore } from '../src/main/lyrics/index.js'
import { readLrc, readWords } from '../src/main/lyrics/parse.js'
import { voices } from '../src/shared/timing.js'
import { sustain } from '../src/stage/kinetic/score.js'

const head = `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" itunes:timing="Line" xml:lang="ja">
<head><metadata><ttm:agent type="person" xml:id="v1"/><ttm:agent type="group" xml:id="v1000"/>
<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal"><transliterations><transliteration xml:lang="ja-Latn">
<text for="L1"><span begin="1" end="2">hitotsu</span> me <span ttm:role="x-bg">(ooh)</span></text><text for="L2">futatsu me</text></transliteration></transliterations></iTunesMetadata></metadata></head>`
const sheet = (dur: number) => `${head}<body dur="${dur}"><div>
<p begin="1" end="4" itunes:key="L1" ttm:agent="v1">一つ目</p>
<p begin="5" end="8" itunes:key="L2" ttm:agent="v1000">二つ目</p>
<p begin="9" end="12" itunes:key="L3" ttm:agent="v1">one two three</p></div></body></tt>`
const lyric = (id: string, dur: number) => ({
  id,
  type: 'syllable-lyrics',
  attributes: { ttmlLocalizations: sheet(dur) },
})
const named = (id: string, name: string, dur: number, more?: Record<string, unknown>) => ({
  id,
  type: 'songs',
  attributes: { name, artistName: 'Someone', durationInMillis: dur * 1000 },
  ...more,
})

async function folder(t: TestContext) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-apple-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return {
    dir,
    put: (name: string, json: unknown) =>
      fs
        .mkdir(path.dirname(path.join(dir, name)), { recursive: true })
        .then(() =>
          fs.writeFile(path.join(dir, name), typeof json === 'string' ? json : JSON.stringify(json)),
        ),
  }
}

test('on a Mac the song and its words are in one file', async (t) => {
  const { dir, put } = await folder(t),
    apple = makeApple(dir, true),
    song = { name: 'Test Song', artist: 'Someone', dur: 20 }
  assert.equal(await apple.find(song), null)
  await put('junk', 'not json {')
  await put('one', {
    data: [named('1', 'Test Song', 20, { relationships: { 'syllable-lyrics': { data: [lyric('1', 20)] } } })],
  })
  const got = await apple.find(song)
  assert.ok(got)
  assert.equal(got.source, 'apple')
  assert.equal(got.sync, 'line')
  assert.equal(got.local, undefined)
  assert.deepEqual(
    got.lines.map((l) => l.romaji),
    ['hitotsu me', 'futatsu me', ''],
  )
  assert.deepEqual(
    got.lines.map((l) => l.agent),
    ['v1', 'all', 'v1'],
  )
  assert.equal(await apple.find({ ...song, dur: 24 }), null)
  assert.equal(await apple.find({ ...song, name: 'Something else' }), null)
  await fs.rm(path.join(dir, 'one'))
  assert.equal(await apple.find(song), null)
})

test('on Windows the words only have a number, and the name is somewhere else', async (t) => {
  const { dir, put } = await folder(t),
    apple = makeApple(dir, false),
    song = { name: 'Test Song', artist: 'Someone', dur: 20 }
  await put('AB/syllable-lyrics[1].json', { data: [lyric('7', 20)] })
  assert.equal(await apple.find(song), null)
  await put('CD/search.json', { results: { songs: { data: [named('7', 'Test Song', 20)] } } })
  assert.ok(await apple.find(song))
  // Named, so it can't be taken for whatever else happens to be playing.
  assert.equal(await apple.find({ ...song, name: 'Other' }, Date.now() - 1000), null)
  await put('AB/syllable-lyrics[2].json', { data: [lyric('8', 31)] })
  assert.ok(await apple.find({ ...song, name: 'New one', dur: 31 }, Date.now() - 1000))
  assert.equal(await apple.find({ ...song, name: 'New one', dur: 31 }, Date.now() + 60000), null)
  await put('AB/syllable-lyrics[3].json', { data: [lyric('9', 31)] })
  assert.equal(await apple.find({ ...song, name: 'New one', dur: 31 }, Date.now() - 1000), null)
  await put('AB/profile[1].json', {
    data: [named('10', 'Private', 12, { relationships: { 'syllable-lyrics': { data: [lyric('10', 12)] } } })],
  })
  assert.equal(await apple.find({ ...song, name: 'Private', dur: 12 }), null)
})

test('another record can lend its word times, and nothing else', () => {
  const apple = read(sheet(20), 20)
  assert.ok(apple)
  const words = (at: number) =>
    ['one', 'two', 'three'].map((text, i) => ({
      text,
      t: at + i * 0.5,
      end: at + i * 0.5 + 0.4,
      release: at + i * 0.5 + 0.4,
    }))
  const near = blend(apple, {
    kind: 'timed',
    lines: [{ t: 9.2, end: 11, text: 'One, two, three', words: words(9.2) }],
  })
  assert.equal(near.sync, 'word')
  assert.equal(near.lines[2].text, 'one two three')
  assert.deepEqual(
    near.lines[2].words?.map((w) => w.t),
    [9.2, 9.7, 10.2],
  )
  assert.equal(near.lines[0].words, undefined)
  assert.equal(
    blend(apple, { kind: 'timed', lines: [{ t: 11, end: 13, text: 'one two three', words: words(11) }] }),
    apple,
  )
  assert.equal(blend(apple, { kind: 'none', lines: [] }), apple)
  assert.equal(blend(apple, null), apple)
})

test('blending inline starts keeps the same fills and no holds, even inside a word or at a line end', () => {
  const lines = readLrc(`[00:05]<00:05>Placeholder <00:06.2>item <00:06.4>zero<00:07.4>
[00:09]<00:09>Moon<00:09.5>light
[00:13]<00:13>星<00:14.2>空<00:15.4>`)
  const chosen = choose([{ id: 1, dur: 20, lines }], 20)
  assert.ok(chosen)
  const apple = read(
    `<tt><body>
    <p begin="5" end="7.4">Placeholder item zero</p>
    <p begin="9" end="11.4">Moonlight</p>
    <p begin="13" end="15.4">星空</p>
  </body></tt>`,
    20,
  )
  assert.ok(apple)
  const merged = blend(apple, { kind: 'timed', ...chosen })
  assert.equal(merged.sync, 'word')
  const direct = voices(chosen, 20).lines
  const blended = voices(merged, 20).lines
  assert.deepEqual(
    blended.map((l) => l.words?.length),
    [3, 2, 2],
  )
  for (const [i, line] of blended.entries()) {
    assert.ok(line.words)
    assert.deepEqual(line.words, direct[i].words)
    for (const word of line.words) {
      assert.equal(word.release, undefined)
      assert.equal(sustain(word, word.t + 0.6), 0)
    }
  }
})

test('a measured release survives a later fill boundary and can coincide with the next start', () => {
  const apple = read('<tt><body><p begin="5" end="9">Test each note</p></body></tt>', 10)
  assert.ok(apple)
  const lines = readWords(`lines:
  - text: Test each note
    start_ms: 5000
    words:
      - text: Test
        start_ms: 5000
        end_ms: 5140
      - text: each
        start_ms: 6200
        end_ms: 7400
      - text: note
        start_ms: 7400
        end_ms: 8600`)
  lines[0].words[0].end = 6.2
  const merged = blend(apple, { kind: 'timed', lines })
  const words = voices(merged, 10).lines[0].words
  assert.ok(words)
  assert.deepEqual(
    words.map((w) => w.release),
    [5.14, 7.4, 8.6],
  )
  assert.equal(sustain(words[0], 5.6), 0)
  assert.ok(sustain(words[1], 6.8) > 0)
  assert.ok(sustain(words[2], 8) > 0)
})

test('an old Apple blend can be repaired once without guessing from adjacent timestamps', async (t) => {
  const { dir } = await folder(t)
  const store = makeStore(dir)
  const song = { name: 'Timing test', artist: 'Aloud', dur: 10 }
  const apple = read('<tt><body><p begin="1" end="4">One two</p></body></tt>', 10)
  const native = read(
    `<tt><body><p begin="1" end="4">
    <span begin="1" end="2.2">One </span><span begin="2.2" end="4">two</span>
  </p></body></tt>`,
    10,
  )
  assert.ok(apple && native)
  // A v2 blend of start-only LRC looked identical to these real TTML notes.
  await store.write(song, { ...native, timingVersion: 2 })
  const old = await store.read(song)
  assert.ok(old)
  const donor = { kind: 'timed' as const, lines: readLrc('[00:01]<00:01>One <00:02.2>two<00:04>') }
  const unexpected = async () => assert.fail('unexpected lookup')
  const { signal } = new AbortController()
  const verified = await recheckBlend(old, async () => native, unexpected, signal)
  assert.ok(verified && !verified.changed)
  assert.deepEqual(verified.lyrics.lines, old.lines)
  const repaired = await recheckBlend(
    old,
    async () => apple,
    async () => donor,
    signal,
  )
  assert.ok(repaired?.changed)
  await store.write(song, repaired.lyrics)
  const saved = await store.read(song)
  assert.ok(saved?.kind === 'timed')
  assert.deepEqual(saved.lines[0].words, donor.lines[0].words)
  assert.equal(sustain(voices(saved, 10).lines[0].words?.[0], 1.6), 0)
  assert.equal(await recheckBlend(saved, unexpected, unexpected, signal), undefined)
})

test('missing, mismatched or cancelled sources leave old Apple timings alone', async () => {
  const apple = read('<tt><body><p begin="1" end="4">One two</p></body></tt>', 10)
  assert.ok(apple)
  const at = (start: number) => ({
    kind: 'timed' as const,
    lines: readLrc(`[00:01]<00:01>One <00:${start}>two<00:04>`),
  })
  const old = { ...blend(apple, at(2.2)), timingVersion: 2 }
  assert.ok(old.lines[0].words)
  for (const w of old.lines[0].words) w.release = w.end
  const before = structuredClone(old)
  const controller = new AbortController()
  const { signal } = controller
  const unexpected = async () => assert.fail('unexpected lookup')
  const sheet = async () => apple
  for (const skip of [{ ...old, local: true }, { ...old, picked: 'lrclib:1' }, apple])
    assert.equal(await recheckBlend(skip, unexpected, unexpected, signal), undefined)
  assert.equal(await recheckBlend(old, async () => null, unexpected, signal), undefined)
  assert.equal(await recheckBlend(old, sheet, async () => null, signal), undefined)
  assert.equal(await recheckBlend(old, sheet, async () => at(2.3), signal), undefined)
  const pending = Promise.withResolvers<ReturnType<typeof at>>()
  const checking = recheckBlend(old, sheet, () => pending.promise, signal)
  await Promise.resolve()
  controller.abort()
  pending.resolve(at(2.2))
  assert.equal(await checking, undefined)
  assert.deepEqual(old, before)
})

test('coming in over the end of a line is the next line, not a second voice', () => {
  const line = (t: number, end: number, text: string, agent: string) => ({
    t,
    end,
    text,
    agent,
    explicitEnd: true,
  })
  const { lines, vocals } = voices(
    {
      timingVersion: 2,
      lines: [line(1, 5, 'first', 'v1'), line(4.5, 8, 'second', 'v2'), line(5.5, 7, 'over it', 'v1')],
    },
    20,
  )
  assert.deepEqual(
    lines.map((l) => l.text),
    ['first', 'second'],
  )
  assert.deepEqual(
    vocals.map((l) => [l.text, l.kind]),
    [['over it', 'under']],
  )
})

test('Apple borrows word starts through 700 ms of drift and stops before the extension limit', () => {
  const apple = read('<tt><body><p begin="0" end="2">One two</p></body></tt>', 10)
  assert.ok(apple)
  const blendAt = (start: number, second: number) => {
    return blend(apple, {
      kind: 'timed',
      lines: [
        {
          t: start,
          text: 'One two',
          words: [
            { text: 'One', t: start },
            { text: 'two', t: second },
          ],
        },
      ],
    })
  }
  assert.equal(blendAt(0.7, 2.599).sync, 'word')
  assert.equal(blendAt(0.701, 2.599), apple)
  assert.equal(blendAt(0.7, 2.6), apple)
})
