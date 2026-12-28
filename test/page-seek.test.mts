import test from 'node:test'
import assert from 'node:assert/strict'
import { makeClock } from '../src/shared/clock.js'
import { seeking } from '../src/page/seeking.js'
import type { Song, Message, PageMessages } from '../src/shared/ipc.js'

const song: Song = {
  key: 'A',
  name: 'Example',
  artist: 'A',
  album: '',
  dur: 120,
  nudge: 0,
  romaji: 'off',
  lyrics: null,
  art: null,
  film: null,
}

test('Windows seeks in audible seconds and only recovers the latest request for this recording', () => {
  const clock = makeClock()
  const sent: Message<PageMessages>[] = []
  const events: string[] = []
  const playhead = seeking(
    clock,
    () => -1,
    (...message) => {
      events.push('sent')
      sent.push(message)
    },
  )
  const follow = () => events.push('follow')
  playhead.seek(song, 40.2, true, follow)
  playhead.seek(song, 50.8, true, follow)
  assert.deepEqual(events, ['follow', 'sent', 'follow', 'sent'])
  assert.deepEqual(sent, [
    ['do', { cmd: 'seek', key: 'A', at: 40, id: 1 }],
    ['do', { cmd: 'seek', key: 'A', at: 51, id: 2 }],
  ])
  assert.equal(clock.time(), 50)
  assert.equal(playhead.time(), 51)
  const report = { id: 2, key: 'A', state: 'paused' as const, pos: 12.5, at: Date.now() }
  assert.equal(playhead.recover(song, { ...report, key: 'B' }), false)
  assert.equal(playhead.recover(song, { ...report, id: 1 }), false)
  assert.equal(clock.time(), 50)
  assert.equal(playhead.recover(song, report), true)
  assert.equal(clock.time(), 12.5)
})

test('a Mac seek retains its fraction and invalid requests never take over the clock', () => {
  const clock = makeClock()
  const sent: Message<PageMessages>[] = []
  const playhead = seeking(
    clock,
    () => 0,
    (...message) => sent.push(message),
  )
  playhead.seek(null, 3, false, () => assert.fail())
  playhead.seek(song, NaN, false, () => assert.fail())
  playhead.seek(song, 31.25, false, () => {})
  assert.equal(playhead.time(), 31.25)
  assert.deepEqual(sent, [['do', { cmd: 'seek', key: 'A', at: 31.25, id: 1 }]])
})
