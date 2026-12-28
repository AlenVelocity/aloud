import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preferences } from '../src/main/settings.js'
import { createPlaybackGeneration } from '../src/main/recording.js'
import { decodeReport } from '../src/main/player/protocol.js'
import { fitPixels, evictions } from '../src/stage/looks/budget.js'

test('late results from the first A and B cannot replace a second play of A', async () => {
  const playback = createPlaybackGeneration()
  const first = playback.begin(),
    second = playback.begin(),
    current = playback.begin()
  const shown: string[] = []
  async function receive(request: typeof first, result: string) {
    await Promise.resolve()
    if (request.isCurrentPlayback()) shown.push(result)
  }
  await Promise.all([receive(current, 'A2'), receive(second, 'B'), receive(first, 'A1')])
  assert.deepEqual(shown, ['A2'])
  assert.ok(first.signal.aborted && second.signal.aborted)
  assert.equal(current.signal.aborted, false)
  playback.cancel()
  assert.equal(current.isCurrentPlayback(), false)
})
test('legacy settings preserve valid offsets, shortcuts and window placement', () => {
  const bounds = { x: -700, y: 20, width: 650, height: 480 }
  const options = preferences({
    kinetic: false,
    romaji: true,
    shortcut: '',
    sync: -0.3,
    nudge: { a: 0.4, b: 'bad' },
    bounds,
  })
  assert.equal(options.look, 'lyrics')
  assert.equal(options.romaji, 'both')
  assert.equal(options.shortcut, '')
  assert.equal(options.shift, 0.7)
  assert.deepEqual(options.nudge, { a: 0.4 })
  assert.deepEqual(options.bounds, bounds)
  assert.deepEqual(
    preferences({ bounds: { x: 12 }, wild: '20', look: 'missing', romaji: 3 }),
    preferences(null),
  )
})
test('native helpers can report either a peak or four levels', () => {
  const peak = decodeReport('{"type":"level","value":0.9}')
  assert.ok(peak?.type === 'level')
  assert.equal(peak.value, 0.9)
  assert.equal(peak.low, undefined)
  const bands = decodeReport('{"type":"level","value":0.9,"low":0.3,"mid":0.7,"high":0.5}')
  assert.ok(bands?.type === 'level')
  assert.equal(bands.mid, 0.7)
  assert.equal(decodeReport('{"type":"seek","ok":true,"id":"7"}'), null)
  const silent = decodeReport('{"type":"state","state":"playing","pos":0,"waiting":true}')
  assert.ok(silent?.type === 'state' && silent.waiting)
  assert.equal(decodeReport('{"type":"state","state":"broken json'), null)
  assert.deepEqual(decodeReport('{"type":"seek","ok":false,"id":7}'), { type: 'seek', id: 7, ok: false })
})
test('desktop and site canvas sizing preserves aspect and never enlarges', () => {
  assert.equal(fitPixels(1280, 720), 1)
  assert.equal(fitPixels(5120, 2880), 0.5)
  assert.equal(fitPixels(2880, 5120), 0.5)
})
test('eviction protects both sides of a cut and the two most recently used spares', () => {
  const open = new Map(
    ['active', 'requested', 'first', 'second', 'third', 'fourth'].map((id, used) => [id, { used }]),
  )
  assert.deepEqual(evictions(open, 'active', 'requested'), ['second', 'first'])
  assert.deepEqual(evictions(open, null, 'requested'), ['second', 'first', 'active'])
})

import { isPageMessage } from '../src/main/messages.js'
import { transport } from '../src/main/player/transport.js'
import type { PlayerCommand } from '../src/shared/player.js'

test('malformed page messages stop before reaching settings or the player', () => {
  assert.equal(isPageMessage(['look', 'gone']), false)
  assert.equal(isPageMessage(['do', { cmd: 'seek', key: 'A', at: NaN, id: 4 }]), false)
  assert.equal(isPageMessage(['sync', 3.1]), false)
  assert.equal(isPageMessage(['sync', 3]), true)
  assert.equal(isPageMessage(['palette', { key: 'A', colors: 'not a palette', reduced: false }]), false)
  assert.equal(isPageMessage(['do', { cmd: 'seek', key: 'A', at: 6, id: 4 }]), true)
  assert.equal(isPageMessage(['version', { key: 'A' }]), false)
  assert.equal(isPageMessage(['version', { key: 'A', id: 'lrclib:1' }]), true)
  assert.equal(isPageMessage(['nudge', { key: 'A', by: 0.1, id: 4 }]), false)
  assert.equal(isPageMessage(['nudge', { key: 'A', by: 0.1, id: 'file' }]), true)
})
test('Windows seek acknowledgement belongs to a playback, even when its song key recurs', () => {
  const song = { name: 'A', artist: 'Aloud', dur: 20, album: '', key: 'A' }
  const playback = { song, last: { state: 'playing' as const } }
  const commands: PlayerCommand[] = [],
    jumps: number[] = [],
    failures: number[] = []
  const controls = transport({
    mac: false,
    playback,
    send: (command) => commands.push(command),
    lighting: { jump: (at) => jumps.push(at) },
    sync: () => 0.5,
    tell(...[kind, result]) {
      if (kind === 'seekFailed') failures.push(result.id)
    },
  })
  const seek = (id: number) => controls.control({ cmd: 'seek', id, key: 'A', at: 21 })
  seek(1)
  playback.song = { ...song, key: 'B' }
  playback.song = { ...song }
  controls.seekResult({ id: 1, ok: true })
  assert.equal(jumps.length, 0)
  seek(2)
  seek(3)
  controls.seekResult({ id: 2, ok: false })
  controls.seekResult({ id: 3, ok: true })
  seek(4)
  controls.seekResult({ id: 4, ok: false })
  assert.deepEqual(jumps, [20])
  assert.deepEqual(failures, [4])
  assert.deepEqual(commands.at(-1), { cmd: 'seek', at: 19.5, id: 4, name: 'A', dur: 20 })
})
