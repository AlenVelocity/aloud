import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { makeStore } from '../src/main/lyrics/index.js'
import { choose, TIMING_VERSION } from '../src/main/lyrics/choose.js'

const song = { name: 'Timing test', artist: 'Aloud', dur: 30 }
const lines = ['One', 'Two', 'Three', 'Four'].map((text, i) => ({t: 3 + i * 4, text}))
const version = (id, delay) => ({ id, dur: 30, lines: lines.map((l,i) => ({...l,t: l.t + (i === 1 ? delay : 0)})) })

test('an isolated late cue is corrected only with independent agreement', () => {
  const late = version(1, 1.1)
  late.lines[1].end = 9.1
  const duplicate = version(2, 1.1)
  const early = version(3, 0)
  assert.equal(choose([late, duplicate, early], 30).lines[1].t, 8.1)
  const got = choose([late, duplicate, early, version(4,.12)], 30)
  assert.equal(got.lines[1].t, 7.06)
  assert.equal(got.lines[1].end, 8.06)
  assert.equal(late.lines[1].t, 8.1)
  assert.deepEqual(got.lines.slice(2).map(l => l.t), [11,15])
})

test('old timing data stays readable and gets a background upgrade only once', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-cache-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  let calls = 0
  const old = {kind:'timed', lines}
  const store = makeStore(dir, async () => { calls++; return {...old, timingVersion: TIMING_VERSION} })
  await store.write(song, old)
  assert.deepEqual((await store.load(song)).lines, lines)
  await store.refresh(song, {...old, local:true})
  assert.equal(calls,0)
  await store.refresh(song, await store.read(song))
  const newScore = await store.read(song)
  assert.equal(newScore.timingVersion, TIMING_VERSION)
  await store.refresh(song, newScore)
  assert.equal(calls,1)
})

test('refresh cannot downgrade cached word timings or replace them after a skip', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-cache-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const old = {kind:'timed', lines:lines.map(l => ({...l, words:[{t:l.t},{t:l.t+.3}]}))}
  const store = makeStore(dir, async () => ({kind:'timed', lines}))
  await store.write(song, old)
  assert.equal(await store.refresh(song, old, AbortSignal.abort()), undefined)
  assert.equal((await store.read(song)).checked, undefined)
  assert.equal(await store.refresh(song, old), undefined)
  assert.deepEqual((await store.read(song)).lines, old.lines)
})

test('one late word alignment cannot pull a supported line back by a second', () => {
  const records = [1, 2, 3].map(id => ({
    id, dur: 30, lines: lines.map(l => ({ text: l.text + ' a b c', t: l.t + (id - 1) * .11 }))
  }))
  records[0].words = records[0].lines.map((l, i) => {
    const t = l.t + (i === 2 ? 1 : 0)
    const words = l.text.split(' ').map((text, j) => ({ text, t:t + [0,.25,1,1.15][j] }))
    return { text:l.text, t, words }
  })
  const got = choose(records, 30)
  assert.equal(got.sync, 'word')
  assert.equal(got.lines[1].words.length, 4)
  assert.equal(got.lines[2].t, 11)
  assert.equal(got.lines[2].words, undefined)
  assert.equal(got.lines[3].words.length, 4)
})
