import type { TimedLyrics } from '../src/shared/lyrics.js'
import type { Candidate } from '../src/main/lyrics/choose.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { makeStore, songKey, fetchLyrics } from '../src/main/lyrics/index.js'
import { choose, TIMING_VERSION } from '../src/main/lyrics/choose.js'

const song = { name: 'Timing test', artist: 'Aloud', dur: 30 }
const lines = ['One', 'Two', 'Three', 'Four'].map((text, i) => ({ t: 3 + i * 4, text }))
const version = (id: number, delay: number): Candidate => ({
  id,
  dur: 30,
  lines: lines.map((l, i) => ({ ...l, t: l.t + (i === 1 ? delay : 0) })),
})

test('an isolated late cue is corrected only with independent agreement', () => {
  const late = version(1, 1.1)
  late.lines[1].end = 9.1
  const duplicate = version(2, 1.1)
  const early = version(3, 0)
  assert.equal(choose([late, duplicate, early], 30)?.lines[1].t, 8.1)
  const got = choose([late, duplicate, early, version(4, 0.12)], 30)
  assert.ok(got)
  assert.equal(got.lines[1].t, 7.06)
  assert.equal(got.lines[1].end, 8.06)
  assert.equal(late.lines[1].t, 8.1)
  assert.deepEqual(
    got.lines.slice(2).map((l) => l.t),
    [11, 15],
  )
})

test('old timing data stays readable and gets a background upgrade only once', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-cache-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  let calls = 0
  const old: TimedLyrics = { kind: 'timed', lines }
  const store = makeStore(dir, async () => {
    calls++
    return { ...old, timingVersion: TIMING_VERSION }
  })
  await store.write(song, old)
  assert.deepEqual((await store.load(song)).lines, lines)
  await store.refresh(song, { ...old, local: true })
  assert.equal(calls, 0)
  const previous = await store.read(song)
  assert.ok(previous)
  await store.refresh(song, previous)
  const newScore = await store.read(song)
  assert.ok(newScore)
  assert.equal(newScore.timingVersion, TIMING_VERSION)
  await store.refresh(song, newScore)
  assert.equal(calls, 1)
})

test('refresh cannot downgrade cached word timings or replace them after a skip', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-cache-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const old: TimedLyrics = {
    kind: 'timed',
    lines: lines.map((l) => ({
      ...l,
      words: [
        { text: l.text.slice(0, 1), t: l.t },
        { text: l.text.slice(1), t: l.t + 0.3 },
      ],
    })),
  }
  const store = makeStore(dir, async () => ({ kind: 'timed', lines }))
  await store.write(song, old)
  assert.equal(await store.refresh(song, old, AbortSignal.abort()), undefined)
  const afterSkip = await store.read(song)
  assert.ok(afterSkip)
  assert.equal(afterSkip.checked, undefined)
  assert.equal(await store.refresh(song, old), undefined)
  assert.deepEqual((await store.read(song))?.lines, old.lines)
})

test('one late word alignment cannot pull a supported line back by a second', () => {
  const records: Candidate[] = [1, 2, 3].map((id) => ({
    id,
    dur: 30,
    lines: lines.map((l) => ({ text: l.text + ' a b c', t: l.t + (id - 1) * 0.11 })),
  }))
  records[0].words = records[0].lines.map((l, i) => {
    const t = l.t + (i === 2 ? 1 : 0)
    const words = l.text.split(' ').map((text, j) => ({ text, t: t + [0, 0.25, 1, 1.15][j] }))
    return { text: l.text, t, words }
  })
  const got = choose(records, 30)
  assert.ok(got)
  assert.equal(got.sync, 'word')
  assert.equal(got.lines[1].words?.length, 4)
  assert.equal(got.lines[2].t, 11)
  assert.equal(got.lines[2].words, undefined)
  assert.equal(got.lines[3].words?.length, 4)
})

test('the previous recording can finish a lookup after a skip without writing its result', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-late-cache-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const lookup = Promise.withResolvers<TimedLyrics>()
  const store = makeStore(dir, () => lookup.promise)
  const previous: TimedLyrics = { kind: 'timed', lines }
  await store.write(song, previous)
  const controller = new AbortController()
  const refreshing = store.refresh(song, previous, controller.signal)
  controller.abort()
  lookup.resolve({ ...previous, timingVersion: TIMING_VERSION })
  assert.equal(await refreshing, undefined)
  const result = await store.read(song)
  assert.ok(result)
  assert.equal(result.timingVersion, undefined)
  assert.deepEqual(result.lines, lines)
})

test('a malformed word or reading on disk cannot reach the stage', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-invalid-cache-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const store = makeStore(dir)
  const entry = { kind: 'timed', format: 4, saved: Date.now() }
  for (const line of [
    { text: 'one', t: 1, words: [{ text: 'one', t: 'late' }] },
    { text: 'one', t: 1, read: [['one', 0, '3']] },
    { text: 'one', t: 1, read: [{ text: 'one', t: 1 }] },
    { text: 'one', t: 1, end: [3] },
  ]) {
    await fs.writeFile(path.join(dir, songKey(song) + '.json'), JSON.stringify({ ...entry, lines: [line] }))
    assert.equal(await store.read(song), null)
  }
})

test('a partial search retains valid uploads when other rows and catalogue metadata are malformed', async (t) => {
  const sample = {
    id: 10,
    trackName: song.name,
    artistName: song.artist,
    duration: song.dur,
    syncedLyrics: '[00:03]One\n[00:07]Two\n[00:11]Three',
  }
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.startsWith('https://itunes.apple.com/'))
      return Response.json({ results: [null, { trackName: 42 }] })
    return Response.json([null, { ...sample, id: 'bad' }, sample, { ...sample, id: 11 }])
  })
  const result = await fetchLyrics(song)
  assert.equal(result.kind, 'timed')
  assert.equal(result.from, 10)
  assert.deepEqual(
    result.lines.map((line) => line.t),
    [3, 7, 11],
  )
})
