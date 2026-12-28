import { recording } from './recording.js'
import { object } from '../src/main/lyrics/values.js'
// A music app that isn't there, for trying Aloud without playing anything: ALOUD_PLAYER="node .compiled/tools/pretend.mjs songs.json" npm start
// songs.json is a list of {name, artist, album, dur}. Orders come from Aloud, or from outside: curl "localhost:9444/?cmd=next" (toggle, next, back, seek&at=60, song&at=3, close, open, repeat)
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
            name: q.name,
            artist: q.artist,
            album: q.album || '',
            dur: q.dur,
            pos: pos(),
            at: Date.now(),
          },
    ),
  )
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
  } else if (c === 'seek') put(n)
  else if (c === 'close') state = 'closed'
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
