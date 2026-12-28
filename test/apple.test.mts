import type { TestContext } from 'node:test'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { makeApple, blend, read } from '../src/main/lyrics/apple.js'
import { voices } from '../src/shared/timing.js'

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
