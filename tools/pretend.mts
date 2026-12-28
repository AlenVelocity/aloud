import { recording } from './recording.js'
import type { Recording } from '../src/shared/lyrics.js'
import { object } from '../src/main/lyrics/values.js'
// A music app that isn't there, for trying Aloud without playing anything: ALOUD_PLAYER="node .compiled/tools/pretend.mjs songs.json" npm start
// songs.json is a list of {name, artist, album, dur}. With an app in them, "app": "Spotify", they are in several players, which can be
// picked. "music": false makes one a browser, and "can": {} one that can't be moved. Orders come from Aloud, or from outside: curl "localhost:9444/?cmd=next" (toggle, next, back, seek&at=60, song&at=3, close, open, repeat)
import fs from 'node:fs'
import http from 'node:http'
import readline from 'node:readline'
const list: unknown = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
if (!Array.isArray(list) || !list.length || !list.every(recording))
  throw new Error('Expected a playlist of recordings')
let i = 0,
  on = true,
  base = 0,
  at = Date.now(),
  state = '',
  again = false
interface Extra {
  app?: string
  music?: boolean
  can?: Record<string, boolean>
}
const songs: Recording[] = list
const extra = (q: Recording): Recording & Extra => q
const apps = [...new Set(songs.map((q) => extra(q).app).filter((a) => a !== undefined))]
let shown = ''
function players() {
  if (!apps.length) return
  const here = extra(songs[i]).app
  const open = apps.map((app) => {
    const q = app === here ? songs[i] : songs.find((q) => extra(q).app === app)!
    const { name, artist } = q
    return {
      id: app,
      app,
      music: extra(q).music !== false,
      playing: !state && on && app === here,
      name,
      artist,
    }
  })
  const line = JSON.stringify({ type: 'players', list: open })
  if (line !== shown) console.log((shown = line))
}
const pos = () => base + (on ? (Date.now() - at) / 1000 : 0),
  put = (p: number) => {
    base = p
    at = Date.now()
  }
const say = () => {
  const s = list[i]
  if (!state && on && pos() >= s.dur) {
    if (!again) i = (i + 1) % list.length
    put(0)
  }
  const q = list[i]
  console.log(
    JSON.stringify(
      state
        ? { type: 'state', state }
        : {
            type: 'state',
            state: on ? 'playing' : 'paused',
            from: extra(q).app,
            app: extra(q).app,
            web: extra(q).music === false,
            can: extra(q).can ?? (extra(q).app && { seek: true, next: true, back: true }),
            name: q.name,
            artist: q.artist,
            album: q.album || '',
            dur: q.dur,
            pos: pos(),
            at: Date.now(),
          },
    ),
  )
  players()
}
const order = (m: unknown) => {
  if (!object(m)) return
  const c = m.cmd,
    n = Number(m.at) || 0
  if (c === 'toggle') {
    put(pos())
    on = !on
  } else if (c === 'next' || c === 'back') {
    i = (i + (c === 'next' ? 1 : list.length - 1)) % list.length
    put(0)
  } else if (c === 'song' && list[n]) {
    i = n
    put(0)
  } else if (c === 'turn' || (c === 'follow' && typeof m.stay === 'string')) {
    const to = c === 'turn' ? m.to : m.stay,
      first = songs.findIndex((q) => extra(q).app === to)
    if (first >= 0 && extra(songs[i]).app !== to) {
      i = first
      put(0)
    }
  } else if (c === 'seek') {
    put(n)
    if (typeof m.id === 'number') console.log(JSON.stringify({ type: 'seek', id: m.id, ok: true }))
  } else if (c === 'close') state = 'closed'
  else if (c === 'open') state = ''
  else if (c === 'repeat') again = !again
  say()
}
readline
  .createInterface({ input: process.stdin })
  .on('line', (l) => order(JSON.parse(l)))
  .on('close', () => process.exit(0))
http
  .createServer((q, r) => {
    order(Object.fromEntries(new URL(q.url ?? '/', 'http://x').searchParams))
    r.end('ok\n')
  })
  .listen(9444, '127.0.0.1')
setInterval(say, 250)
say()
