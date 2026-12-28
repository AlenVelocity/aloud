import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import type { Lyrics, TimedLyrics, Version } from '../src/shared/lyrics.js'
import type { Offer, Versions } from '../src/shared/ipc.js'
import type { CurrentSong } from '../src/main/recording.js'
import { makeStore, songKey } from '../src/main/lyrics/index.js'
import { findVersions, group, maximumVersions } from '../src/main/lyrics/versions.js'
import { difference } from '../src/main/lyrics/choose.js'
import { createVersions } from '../src/main/versions.js'
import { arrange } from '../src/page/arrange.js'
import { describe } from '../src/page/version-text.js'
import { nudgeOf, setNudge, versionOf } from '../src/shared/versions.js'

const song = { name: 'Timing test', artist: 'Aloud', dur: 40 }
const words = ['First of all', 'Then the second', 'Third in a row', 'Fourth and last']
const lines = (late = 0, texts = words) => texts.map((text, i) => ({ t: 3 + i * 6 + late, text }))
const stamp = (t: number) => `[00:${t.toFixed(2).padStart(5, '0')}]`
const file = (late = 0, texts = words) =>
  lines(late, texts)
    .map((l) => stamp(l.t) + l.text)
    .join('\n')
const upload = (id: number, syncedLyrics: string | null, more = {}) => ({
  id,
  trackName: song.name,
  artistName: song.artist,
  duration: song.dur,
  syncedLyrics,
  ...more,
})
/** LRCLIB with these uploads in it, and a catalogue with nothing. */
function online(t: test.TestContext, uploads: unknown[]) {
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(url.startsWith('https://itunes.apple.com/') ? { results: [] } : uploads),
  )
}

test('uploads that nobody could tell apart are one version, and the most filed one comes first', () => {
  const candidate = (id: number, late: number, texts = words) => ({ id, dur: 40, lines: lines(late, texts) })
  const got = group([
    candidate(1, 1.4),
    candidate(2, 0),
    candidate(3, 0.08),
    candidate(4, 0.1),
    candidate(5, 0, ['Something', 'else entirely', 'is sung', 'in this one']),
  ])
  assert.deepEqual(
    got.map((r) => r.id),
    [2, 1, 5],
  )
})

test('every version that differs is offered once, as it was filed', async (t) => {
  online(t, [
    upload(1, file()),
    upload(2, file(0.05)),
    upload(3, file(0.9)),
    upload(4, file(0, ['Erst einmal', 'dann das zweite', 'drittens noch', 'und zuletzt'])),
  ])
  const got = await findVersions(song, [])
  assert.deepEqual(
    got.map((v) => v.id),
    ['aloud', 'lrclib:3', 'lrclib:4'],
  )
  const late = got[1].lyrics
  assert.ok(late.kind === 'timed')
  assert.equal(late.lines[0].t, 3.9)
  assert.equal(late.sync, 'line')
})

test('the version in use keeps its place and is never cut off', async (t) => {
  // Each one a second later than the one before.
  online(
    t,
    Array.from({ length: 14 }, (_, i) => upload(i + 1, file(i))),
  )
  const all = await findVersions(song, [])
  assert.equal(all.length, maximumVersions)
  const third = { ...all[3], lyrics: { ...all[3].lyrics, picked: all[3].id } }
  const again = await findVersions(song, [all[0], third])
  assert.deepEqual(
    again.map((v) => v.id),
    all.map((v) => v.id),
  )
  const gone: Version = { id: 'lrclib:99', lyrics: { kind: 'timed', picked: 'lrclib:99', lines: lines(20) } }
  const kept = await findVersions(song, [all[0], gone])
  assert.equal(kept.length, maximumVersions)
  assert.equal(kept.at(-1)?.id, 'lrclib:99')
})

test('words without times are only offered when nobody timed the song', async (t) => {
  const plain = { plainLyrics: words.join('\n') }
  online(t, [upload(1, null, plain), upload(2, null, plain), upload(3, file())])
  assert.deepEqual(
    (await findVersions(song, [])).map((v) => v.lyrics.kind),
    ['timed'],
  )
  online(t, [upload(1, null, plain), upload(2, null, plain)])
  assert.deepEqual(
    (await findVersions(song, [])).map((v) => v.lyrics.kind),
    ['untimed'],
  )
})

test('a correction belongs to one version, and an old one still counts', () => {
  const all: Record<string, number> = { a: 0.4 }
  assert.equal(nudgeOf(all, 'a', 'aloud'), 0.4)
  assert.equal(nudgeOf(all, 'a', 'file'), 0.4)
  assert.equal(nudgeOf(all, 'a', 'lrclib:1'), 0)
  setNudge(all, 'a', 'lrclib:1', -0.2)
  setNudge(all, 'a', 'file', 0)
  assert.equal(nudgeOf(all, 'a', 'file'), 0)
  assert.equal(nudgeOf(all, 'a', 'aloud'), 0.4)
  setNudge(all, 'a', 'aloud', 0)
  setNudge(all, 'a', 'lrclib:1', 0)
  assert.deepEqual(all, { 'a:file': 0 })
})

const timed = (late: number, more: Partial<TimedLyrics> = {}): TimedLyrics => ({
  kind: 'timed',
  lines: lines(late),
  ...more,
})
async function setting(t: test.TestContext, search: typeof findVersions) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-versions-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const stores = {
    found: makeStore(path.join(dir, 'lyrics')),
    imported: makeStore(path.join(dir, 'imported')),
    picked: makeStore(path.join(dir, 'picked')),
  }
  const sent: Versions[] = []
  const now: { song: CurrentSong } = { song: { ...song, album: '', key: songKey(song) } }
  const versions = createVersions({
    stores,
    nudges: {},
    tell: (...[type, data]) => {
      if (type === 'versions') sent.push(data)
    },
    spell: async () => {},
    show(s, lyrics) {
      s.lyrics = lyrics
    },
    isCurrent: (s) => s === now.song,
    search,
  })
  const ids = () => sent.at(-1)?.list.map((v) => v.id)
  return { stores, sent, now, versions, ids }
}
const found: typeof findVersions = async (_, known) => [
  ...known,
  ...['lrclib:1', 'lrclib:2']
    .filter((id) => !known.some((v) => v.id === id))
    .map((id, i) => ({ id, lyrics: timed(i + 1) })),
]

test('what is known is sent at once, and a choice lasts until it is taken back', async (t) => {
  const { stores, sent, now, versions, ids } = await setting(t, found)
  const mine = timed(0)
  await stores.found.write(now.song, mine)
  now.song.lyrics = mine
  await versions.list(now.song)
  assert.deepEqual(
    sent.map((m) => [m.state, m.using, m.list.length]),
    [
      ['searching', 'aloud', 1],
      ['done', 'aloud', 3],
    ],
  )
  await versions.use(now.song, 'lrclib:2')
  assert.equal(versionOf(now.song.lyrics), 'lrclib:2')
  assert.equal(sent.at(-1)?.using, 'lrclib:2')
  // The next time it plays.
  now.song = { ...now.song, lyrics: undefined }
  versions.forget()
  const kept = await versions.kept(now.song)
  assert.equal(kept?.picked, 'lrclib:2')
  now.song.lyrics = kept ?? undefined
  await versions.list(now.song)
  assert.deepEqual(ids(), ['aloud', 'lrclib:2', 'lrclib:1'])
  await versions.use(now.song, 'aloud')
  assert.equal(await versions.kept(now.song), null)
  assert.equal(versionOf(now.song.lyrics), 'aloud')
  assert.deepEqual(now.song.lyrics?.lines, mine.lines)
})

test('turning down a file for another version keeps the file', async (t) => {
  const { stores, now, versions, ids } = await setting(t, found)
  await stores.found.write(now.song, timed(0))
  await stores.imported.write(now.song, timed(0.5, { local: true }))
  now.song.lyrics = (await versions.kept(now.song)) ?? undefined
  assert.equal(versionOf(now.song.lyrics), 'file')
  await versions.list(now.song)
  assert.deepEqual(ids(), ['aloud', 'file', 'lrclib:1', 'lrclib:2'])
  await versions.use(now.song, 'aloud')
  assert.equal(await versions.kept(now.song), null)
  await versions.use(now.song, 'file')
  assert.equal((await versions.kept(now.song))?.local, true)
})

test('a search that ends after the song has changed says nothing, and one that fails can be tried again', async (t) => {
  let fail = true
  const waiting = Promise.withResolvers<Version[]>()
  const { sent, now, versions } = await setting(t, async (s, known, signal) => {
    if (s.name === 'Slow') return waiting.promise
    if (fail) throw new Error('offline')
    return found(s, known, signal)
  })
  t.mock.method(console, 'error', () => {})
  now.song.lyrics = timed(0)
  await versions.list(now.song)
  assert.deepEqual([sent.at(-1)?.state, sent.at(-1)?.list.length], ['offline', 1])
  fail = false
  await versions.list(now.song)
  assert.deepEqual([sent.at(-1)?.state, sent.at(-1)?.list.length], ['done', 3])
  const before = sent.length
  const slow = { ...now.song, name: 'Slow', key: 'slow', lyrics: undefined as Lyrics | undefined }
  now.song = slow
  const search = versions.list(slow)
  now.song = { ...slow, name: 'Next', key: 'next' }
  versions.forget()
  waiting.resolve([{ id: 'aloud', lyrics: timed(0) }])
  await search
  assert.equal(sent.slice(before).filter((m) => m.state === 'done').length, 0)
})

test('better words that come in while the versions are open take the place of the old ones', async (t) => {
  const { sent, now, versions } = await setting(t, found)
  now.song.lyrics = timed(0)
  await versions.list(now.song)
  now.song.lyrics = timed(0, { source: 'apple' })
  await versions.changed(now.song)
  assert.equal(sent.at(-1)?.list.length, 3)
  assert.equal(sent.at(-1)?.list[0].lyrics.source, 'apple')
})

test('an upload for another cut of the song is measured however far away it is', () => {
  const near = difference(lines(), lines(0.4))
  assert.equal(near.shared, 1)
  assert.ok(Math.abs(near.late - 0.4) < 1e-6)
  const far = difference(lines(), lines(21))
  assert.equal(far.shared, 0)
  assert.equal(far.wording, 1)
  assert.ok(Math.abs(far.late - 21) < 1e-6)
  assert.equal(far.lines, words.length)
  // A line that is sung twice can't say which of the two it is.
  const twice = [...lines(), { t: 30, text: words[0] }]
  assert.equal(difference(twice, lines(100)).lines, words.length - 1)
})

const long = [
  'One line here',
  'and one after',
  'a third of them',
  'then the fourth',
  'five by now',
  'six at last',
]
const offer = (id: string, late = 0, texts = long, more: Partial<TimedLyrics> = {}, nudge = 0): Offer => {
  const lyrics: TimedLyrics = { kind: 'timed', lines: lines(late, texts), ...more }
  return { id, nudge, lyrics, compared: difference(lines(0, long), lyrics.lines) }
}
test('what is written under a version is how it differs from the one in use', () => {
  const using = offer('aloud')
  const what = (o: Offer, next: Offer | undefined = using) => describe(o, next).what
  assert.equal(what(using), 'In use')
  assert.equal(describe(using, using).from, 'Aloud’s pick')
  assert.equal(what(offer('lrclib:1', 0.4)), '0.4 s later')
  assert.equal(describe(offer('lrclib:1', 0.4), using).from, 'LRCLIB')
  assert.equal(what(offer('lrclib:1', -21)), '21 s earlier')
  assert.equal(what(offer('lrclib:1')), 'Almost the same')
  assert.equal(what(offer('lrclib:1', 0, long, { sync: 'word' })), 'Word by word')
  assert.equal(what(offer('lrclib:1', 0.4, long, { sync: 'word' })), '0.4 s later, word by word')
  assert.equal(
    what(offer('lrclib:1', 0, ['Ganz', 'andere', 'Worte', 'als', 'da', 'oben'])),
    'Different words',
  )
  assert.equal(what(offer('lrclib:1', 0, ['君の名は', '夜が明ける'])), 'In Japanese')
  // A correction moves what is seen, so it moves what is said about it.
  assert.equal(what(offer('lrclib:1', 0.4, long, {}, -0.4)), 'Almost the same')
  assert.equal(describe(offer('file', 0.4, long, { local: true }), using).from, 'Your file')
  assert.equal(describe(offer('lrclib:1'), undefined).what, 'Line by line')
})

test('the pictures are as large as they can be, and inside the window', () => {
  const window = { width: 1100, height: 510, aspect: 16 / 9, caption: 30, gap: { across: 14, down: 10 } }
  const at = (count: number, more = {}) => arrange(count, { ...window, least: 164, roomy: 196, ...more })
  assert.equal(at(1).columns, 1)
  assert.equal(at(3).columns, 3)
  assert.equal(at(4).columns, 2)
  assert.equal(at(9).columns, 3)
  for (let count = 1; count <= maximumVersions; count++) {
    const { columns, width, scrolls } = at(count)
    const rows = Math.ceil(count / columns)
    assert.equal(scrolls, false)
    assert.ok(columns * width + (columns - 1) * 14 <= window.width, `${count} across`)
    assert.ok(rows * (width / window.aspect + 30) + (rows - 1) * 10 <= window.height, `${count} down`)
  }
  const small = at(9, { width: 450, height: 150 })
  assert.equal(small.scrolls, true)
  assert.equal(small.columns, 2)
  assert.ok(small.width >= 164)
})
