// Which player is followed, what the list says about the others, and what one that isn't Apple Music may be asked to do.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlayers } from '../src/main/players.js'
import { decodeReport } from '../src/main/player/protocol.js'
import { isPageMessage } from '../src/main/messages.js'
import { preferences } from '../src/main/settings.js'
import { playerRows, switchSays } from '../src/page/player-rows.js'
import { seeking } from '../src/page/seeking.js'
import { makeClock } from '../src/shared/clock.js'
import { isAppleMusic, type OpenPlayer, type PlayerCommand } from '../src/shared/player.js'
import type { MainMessages, Message, PageMessages, Song } from '../src/shared/ipc.js'

const spotify: OpenPlayer = {
  id: 'Spotify.exe',
  app: 'Spotify',
  music: true,
  playing: true,
  name: 'Example',
  artist: 'A',
}
const chrome: OpenPlayer = { ...spotify, id: 'Chrome', app: 'Google Chrome', music: false, artist: '' }

function desk(stay: { id: string; app: string } | null = null, last = '') {
  const settings = { stay, last }
  const sent: PlayerCommand[] = []
  let shown: MainMessages['players'] = { stay: null, list: [] },
    saves = 0
  const players = createPlayers(
    settings,
    () => saves++,
    (type, payload) => {
      if (type === 'players') shown = payload as MainMessages['players']
    },
    (command) => sent.push(command),
    ({ id }) => (id === 'broken' ? null : `data:${id}`),
  )
  return {
    settings,
    sent,
    players,
    get shown() {
      return shown
    },
    get saves() {
      return saves
    },
  }
}

test('choosing a player turns to it and leaves it free to go to the next one that starts', () => {
  const d = desk(null, 'AppleMusic')
  d.players.follow()
  d.players.hear([spotify, chrome])
  d.players.pick('Chrome')
  assert.deepEqual(d.sent, [
    { cmd: 'follow', stay: null, last: 'AppleMusic' },
    { cmd: 'turn', to: 'Chrome' },
  ])
  assert.deepEqual([d.settings.stay, d.shown.stay, d.saves], [null, null, 0])
})

test('without auto-switch it stays with the one that is on, and with the next one that is chosen', () => {
  const d = desk()
  d.players.hear([spotify, chrome])
  // nothing has been on yet, so there is nothing to stay with
  d.players.auto(false)
  assert.deepEqual([d.settings.stay, d.sent.length, d.saves], [null, 0, 0])
  d.players.heard({ from: 'Spotify.exe', app: 'Spotify' }, false)
  d.players.auto(false)
  assert.deepEqual(d.settings.stay, { id: 'Spotify.exe', app: 'Spotify' })
  d.players.pick('Chrome')
  assert.deepEqual(d.settings.stay, { id: 'Chrome', app: 'Google Chrome' })
  assert.deepEqual(d.shown.stay, { ...d.settings.stay, icon: null })
  d.players.auto(true)
  assert.equal(d.settings.stay, null)
  assert.deepEqual(d.sent, [
    { cmd: 'follow', stay: 'Spotify.exe', last: null },
    { cmd: 'turn', to: 'Chrome' },
    { cmd: 'follow', stay: null, last: null },
  ])
  assert.equal(d.saves, 3)
})

test('a player that closed before it was pressed changes nothing', () => {
  const stay = { id: spotify.id, app: spotify.app }
  const d = desk(stay)
  d.players.hear([spotify])
  d.players.pick('Chrome')
  assert.deepEqual(d.settings.stay, stay)
  assert.deepEqual([d.sent.length, d.saves], [0, 0])
})

test('the last player with a song is written down once, not with every report', () => {
  const d = desk()
  d.players.heard({ from: 'Chrome', app: 'Google Chrome' }, false)
  for (const from of [undefined, 'Spotify.exe', 'Spotify.exe', undefined, 'Spotify.exe'])
    d.players.heard({ from, app: from }, true)
  // a browser is never the one to open
  d.players.heard({ from: 'Chrome', app: 'Google Chrome', web: true }, true)
  assert.equal(d.settings.last, 'Spotify.exe')
  assert.equal(d.saves, 1)
})

test('an icon can come before or after its player, and one that can’t be drawn is left out', () => {
  const d = desk()
  d.players.icon({ id: 'Chrome', size: 1, data: '' })
  assert.equal(d.shown.list.length, 0)
  d.players.hear([spotify, chrome, { ...chrome, id: 'broken' }])
  assert.deepEqual(
    d.shown.list.map((player) => player.icon),
    [null, 'data:Chrome', null],
  )
  d.players.icon({ id: 'Spotify.exe', size: 1, data: '' })
  d.players.icon({ id: 'broken', size: 1, data: '' })
  assert.deepEqual(
    d.shown.list.map((player) => player.icon),
    ['data:Spotify.exe', 'data:Chrome', null],
  )
  // the one to stay with keeps its icon when it closes
  d.players.heard({ from: 'Chrome', app: 'Google Chrome' }, true)
  d.players.auto(false)
  d.players.hear([spotify])
  assert.equal(d.shown.stay?.icon, 'data:Chrome')
})

test('the list says what each one plays, and keeps the one to stay with when it is closed', () => {
  const listed = (player: OpenPlayer) => ({ ...player, icon: null })
  const says = (all: MainMessages['players']) => playerRows(all).map((row) => [row.app, row.says])
  const list = [listed(spotify), listed(chrome), listed({ ...chrome, name: '' })]
  assert.deepEqual(says({ stay: null, list }), [
    ['Spotify', 'Example by A'],
    ['Google Chrome', 'Example'],
    ['Google Chrome', 'Nothing chosen yet'],
  ])
  const gone = { stay: { id: 'tidal', app: 'TIDAL', icon: 'data:tidal' }, list: [list[0]] }
  assert.deepEqual(says(gone)[1], ['TIDAL', 'Not open right now'])
  assert.deepEqual(
    playerRows(gone).map((row) => [row.open, row.icon]),
    [
      [true, null],
      [false, 'data:tidal'],
    ],
  )
  assert.equal(says({ stay: { id: spotify.id, app: 'Spotify', icon: null }, list: [list[0]] }).length, 1)
  assert.equal(switchSays(gone), 'Stays on TIDAL')
  assert.equal(switchSays({ stay: null, list: [list[0]] }), 'Goes to whichever music app you start')
  assert.match(switchSays({ stay: null, list }), /Browsers only if you pick them$/)
})

test('reports name their player, and an older helper that doesn’t is still understood', () => {
  const state = decodeReport(
    '{"type":"state","state":"playing","from":"Chrome","app":"Google Chrome","can":{"seek":true,"next":1}}',
  )
  assert.ok(state?.type === 'state')
  assert.deepEqual([state.from, state.app], ['Chrome', 'Google Chrome'])
  assert.deepEqual(state.can, { seek: true, whole: false, next: false, back: false })
  assert.equal(state.web, false)
  const site = decodeReport('{"type":"state","state":"playing","from":"Chrome","web":true}')
  assert.equal(site?.type === 'state' && site.web, true)
  const old = decodeReport('{"type":"state","state":"playing"}')
  assert.ok(old?.type === 'state')
  assert.deepEqual([old.from, old.app, old.can], [undefined, undefined, undefined])
  assert.deepEqual(['', undefined, 'AppleInc.AppleMusicWin_x!App', 'Spotify.exe'].map(isAppleMusic), [
    true,
    true,
    true,
    false,
  ])

  const open = decodeReport(
    JSON.stringify({ type: 'players', list: [spotify, null, { id: 'x' }, { id: 'y', app: 'Y' }] }),
  )
  assert.ok(open?.type === 'players')
  assert.deepEqual(open.list, [
    spotify,
    { id: 'y', app: 'Y', music: false, playing: false, name: '', artist: '' },
  ])
  assert.equal(decodeReport('{"type":"players","list":{}}'), null)
  assert.deepEqual(decodeReport('{"type":"icon","id":"Chrome","size":64,"data":"AA=="}'), {
    type: 'icon',
    id: 'Chrome',
    size: 64,
    data: 'AA==',
  })
  assert.equal(decodeReport('{"type":"icon","id":"Chrome","data":"AA=="}'), null)
})

test('the one to stay with survives a restart, and one that makes no sense is dropped', () => {
  const stay = { id: 'Chrome', app: 'Google Chrome' }
  const kept = preferences(JSON.parse(JSON.stringify({ stay, last: 'Spotify.exe' })))
  assert.deepEqual([kept.stay, kept.last], [stay, 'Spotify.exe'])
  for (const bad of [
    undefined,
    null,
    'Chrome',
    {},
    { id: 'Chrome' },
    { id: '', app: 'x' },
    { id: 1, app: 'x' },
  ])
    assert.equal(preferences({ stay: bad }).stay, null)
  assert.equal(preferences({ last: 4 }).last, '')
})

test('the page can only ask for a player by an id', () => {
  assert.equal(isPageMessage(['player', 'Chrome']), true)
  assert.equal(isPageMessage(['auto', false]), true)
  assert.equal(isPageMessage(['auto', 'yes']), false)
  for (const bad of [undefined, null, '', 3, { id: 'Chrome' }, 'x'.repeat(401)])
    assert.equal(isPageMessage(['player', bad]), false)
})

test('on Windows only Apple Music is held to whole seconds', () => {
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
  const sent: Message<PageMessages>[] = []
  const playhead = seeking(
    makeClock(),
    () => 0,
    (...message) => sent.push(message),
  )
  playhead.seek(song, 40.2, true, () => {}, false)
  playhead.seek(song, 40.2, true, () => {}, true)
  assert.deepEqual(sent, [
    ['do', { cmd: 'seek', key: 'A', at: 40.2, id: 1 }],
    ['do', { cmd: 'seek', key: 'A', at: 40, id: 2 }],
  ])
})
