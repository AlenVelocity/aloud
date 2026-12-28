// What a browser says is playing is the title of a video. These are real ones, or the shape of them.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { channel, couldBeSong, fromWeb, meanwhile, tooShort } from '../src/main/web.js'
import { fetchLyrics } from '../src/main/lyrics/index.js'
import { sameSong, type CurrentSong } from '../src/main/recording.js'
import { transport } from '../src/main/player/transport.js'
import { reach } from '../src/shared/timing.js'
import { savedLyrics } from '../src/main/lyrics/values.js'
import type { PlayerCommand, PlayerState } from '../src/shared/player.js'

const read = (title: string, owner: string) => {
  const { name, artist } = fromWeb(title, owner)
  return `${name} / ${artist}`
}

test('the song is found in the title of a video', () => {
  for (const [title, owner, song] of [
    [
      'Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)',
      'Rick Astley',
      'Never Gonna Give You Up / Rick Astley',
    ],
    ['The Weeknd - Hong Kong (feat. 王菲) (Official Music Video)', 'The Weeknd', 'Hong Kong / The Weeknd'],
    ["BTS (방탄소년단) 'FAKE LOVE' Official MV", 'HYBE LABELS', 'FAKE LOVE / BTS'],
    ['YOASOBI「怪物」Official Music Video　(YOASOBI - Monster)', 'YOASOBI', '怪物 / YOASOBI'],
    ['Jay Chou 周杰倫【I Do】Official Music Video', '周杰倫 Jay Chou', 'I Do / Jay Chou 周杰倫'],
    ['《盲婚啞嫁》陳奕迅 Eason Chan [Official MV]', 'Eason Chan', '盲婚啞嫁 / Eason Chan'],
    ['Numb (Official Music Video) [4K UPGRADE] – Linkin Park', 'Linkin Park', 'Numb / Linkin Park'],
    [
      'Diljit Dosanjh: Born To Shine (Official Music Video) G.O.A.T',
      'Diljit Dosanjh',
      'Born To Shine / Diljit Dosanjh',
    ],
    ['Hardy Sandhu: HORNN BLOW Video Song | Jaani | B Praak', 'T-Series', 'HORNN BLOW / Hardy Sandhu'],
    ['TARKAN - ŞIMARIK (MUAH) - lyrics/sözleri', 'lyrics', 'ŞIMARIK (MUAH) / TARKAN'],
    ['Anitta - Envolver [Official Music Video]', 'AnittaVEVO', 'Envolver / Anitta'],
  ])
    assert.equal(read(title, owner), song)
})

test('a proper title, as a music site gives it, stays as it is', () => {
  for (const [name, artist] of [
    ['Re: Stacks', 'Bon Iver'],
    ['Hold On - Remastered 2009', 'Yard'],
    ['Stay - Radio Edit', 'A & B'],
    ["Killin' It", 'Somebody'],
    ['A B C D E', 'Somebody'],
    ['夜に駆ける', 'YOASOBI'],
    ['7 rings', 'Ariana Grande'],
  ])
    assert.equal(read(name, artist), `${name} / ${artist}`)
  assert.equal(channel('Rick Astley - Topic'), 'Rick Astley')
  assert.equal(channel('LuisFonsiVEVO'), 'Luis Fonsi')
})

test('everybody named in the title is kept, because the first of them may be the film', () => {
  const { name, web } = fromWeb(
    'Patola Video Song | Blackmail | Irrfan Khan & Kirti Kulhari | Guru Randhawa',
    'T-Series',
  )
  assert.equal(name, 'Patola')
  assert.equal(web.guess, true)
  for (const one of ['Irrfan Khan', 'Kirti Kulhari', 'Guru Randhawa', 'T-Series'])
    assert.ok(web.credits.includes(one), one)
  assert.deepEqual(fromWeb('PRADA - JASS MANAK (Official Video)', 'Geet MP3').web.other, {
    name: 'PRADA',
    artist: 'JASS MANAK',
  })
})

test('another performance is told apart from the record', () => {
  const another = (title: string) => !!fromWeb(title, 'Somebody').web.version
  for (const title of [
    'X - Song [Official Live Video]',
    'X - Song (Live at Wembley)',
    'X - Song ( s l o w e d + r e v e r b )',
    'X - Song (Acoustic Cover)',
    '【歌ってみた】Song',
  ])
    assert.equal(another(title), true, title)
  for (const title of [
    'X - Song (Official Video)',
    'X - Alive',
    'VERÃO',
    'X - Song (Remastered 2009)',
    'X - High Speed Metal',
  ])
    assert.equal(another(title), false, title)
})

test('what can’t be a song is not looked up', () => {
  const song = { name: 'A - B', artist: 'A', dur: 200 }
  assert.equal(couldBeSong(song), true)
  assert.equal(couldBeSong({ ...song, dur: 20 }), false)
  assert.equal(couldBeSong({ ...song, dur: 3600 }), false)
  assert.equal(couldBeSong({ ...song, artist: ' ' }), false)
  assert.equal(couldBeSong({ ...song, artist: 'www.example.com' }), false)
  for (const name of [
    'KING | Official Hindi Trailer | Somebody',
    'Mela Official Teaser',
    'The Show S2 E4',
    'Talking podcast #12',
  ])
    assert.equal(couldBeSong({ ...song, name }), false, name)
  for (const name of [
    'Trailer Trash',
    'Chain Reaction',
    'Diana Ross - Chain Reaction (Official Video)',
    'Teaser',
  ])
    assert.equal(couldBeSong({ ...song, name }), true, name)
})

const video = 'Somebody - Example (Official Video)'
const current: CurrentSong = {
  ...fromWeb(video, 'Somebody'),
  said: { name: video, artist: 'Somebody' },
  album: '',
  key: 'A',
  dur: 200,
}

test('a song waits while an advert plays, and nothing is shown for one that comes first', () => {
  assert.deepEqual([tooShort(20), tooShort(60), tooShort(0), tooShort(200)], [true, true, false, false])
  const last: PlayerState = {
    state: 'playing',
    from: 'Chrome',
    name: video,
    artist: 'Somebody',
    dur: 200,
    pos: 60,
    at: 1000,
  }
  const advert: PlayerState = {
    state: 'playing',
    from: 'Chrome',
    app: 'Google Chrome',
    name: 'Buy this',
    dur: 20,
    pos: 1,
  }
  const waits = meanwhile(advert, last, current, 3000)
  assert.deepEqual([waits.state, waits.name, waits.pos], ['paused', video, 62])
  // the next report of the same advert changes nothing
  assert.equal(meanwhile(advert, waits, current, 9000).pos, 62)
  assert.equal(sameSong(waits, current), true)
  const nothing = { state: 'stopped', from: 'Chrome', app: 'Google Chrome' }
  assert.deepEqual(meanwhile(advert, null, null), nothing)
  assert.deepEqual(meanwhile(advert, { ...last, from: 'Spotify.exe' }, current), nothing)
})

test('a seek goes by what the browser calls the song', () => {
  const sent: PlayerCommand[] = []
  const { control } = transport({
    mac: true,
    playback: { song: current, last: null },
    send: (command) => sent.push(command),
    tell: () => {},
    lighting: { jump() {} },
    sync: () => 0,
  })
  control({ cmd: 'seek', key: 'A', at: 30, id: 1 })
  assert.deepEqual(sent, [{ cmd: 'seek', at: 30, id: 1, name: video, dur: 200 }])
})

// ---- finding the words
interface Row {
  trackName: string
  artistName: string
  duration: number
  id?: number
  syncedLyrics?: string | null
  plainLyrics?: string
}
const sung =
  '[00:03]One of the first\n[00:09]Two of the same\n[00:15]Three in a row\n[00:21]Four on the floor'
/** An LRCLIB with only these in it. It finds everything, so all the choosing is up to Aloud. */
function library(t: TestContext, rows: Row[]) {
  const asked: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.startsWith('https://itunes.apple.com/')) return Response.json({ results: [] })
    asked.push(new URL(url).searchParams.toString())
    return Response.json(
      rows.map((row, i) => ({
        id: i + 1,
        syncedLyrics: sung,
        plainLyrics: 'One of the first\nTwo of the same',
        ...row,
      })),
    )
  })
  return asked
}
const watch = (title: string, owner: string, dur: number) => fetchLyrics({ ...fromWeb(title, owner), dur })

test('a video as long as the record gets its words, and one that isn’t gets them with a warning', async (t) => {
  library(t, [
    { trackName: 'Example', artistName: 'Somebody', duration: 200 },
    { trackName: 'Example', artistName: 'Quite Another', duration: 240 },
  ])
  const exact = await watch(video, 'Somebody', 201)
  assert.deepEqual([exact.kind, exact.length], ['timed', undefined])
  const longer = await watch(video, 'Somebody', 240)
  assert.deepEqual([longer.kind, longer.length], ['timed', 200])
  // the last line may run on to the end of the longer one
  assert.equal(reach({ dur: 180, lyrics: longer }), 200)
  assert.equal(reach({ dur: 240, lyrics: longer }), 240)
  // so far apart that it must be something else
  assert.equal((await watch(video, 'Somebody', 400)).kind, 'untimed')
})

test('a live one gets the words without the times of the record', async (t) => {
  library(t, [{ trackName: 'Example', artistName: 'Somebody', duration: 200 }])
  const live = await watch('Somebody - Example (Live at Wembley)', 'Somebody', 230)
  assert.equal(live.kind, 'untimed')
  assert.deepEqual(live.lines[0], { text: 'One of the first' })
})

test('another song by the same people, or the same name by others, is not good enough', async (t) => {
  library(t, [
    { trackName: 'Something', artistName: 'Somebody', duration: 200 },
    { trackName: 'Example', artistName: 'Nobody', duration: 200 },
  ])
  assert.equal((await watch(video, 'Somebody', 200)).kind, 'none')
})

test('with the title first, or the film first, the record says who sings', async (t) => {
  library(t, [{ trackName: 'Prada', artistName: 'Jass Manak', duration: 192 }])
  const turned = await watch('PRADA - JASS MANAK (Official Video)', 'Geet MP3', 192)
  assert.deepEqual([turned.kind, turned.as], ['timed', { name: 'Prada', artist: 'Jass Manak' }])
  t.mock.restoreAll()
  library(t, [{ trackName: 'Patola (From "Blackmail")', artistName: 'Guru Randhawa', duration: 150 }])
  const film = await watch('Patola Video Song | Blackmail | Irrfan Khan | Guru Randhawa', 'T-Series', 150)
  assert.deepEqual([film.kind, film.as], ['timed', { name: 'Patola', artist: 'Guru Randhawa' }])
  const kept = { ...film, format: 4 }
  assert.ok(savedLyrics(JSON.parse(JSON.stringify(kept))))
  assert.equal(savedLyrics({ ...kept, as: { name: 3 } }), false)
})

test('a title in two languages is one song', async (t) => {
  const asked = library(t, [{ trackName: '青花瓷', artistName: '周杰倫', duration: 244 }])
  const got = await watch(
    '周杰倫 Jay Chou【青花瓷 Blue and White Porcelain】-Official Music Video',
    '周杰倫 Jay Chou',
    244,
  )
  assert.equal(got.kind, 'timed')
  assert.ok(asked.length > 0)
})
