// Only the lighting state crosses the loopback connection. The LightScript
// interpolates between snapshots independently of the display's refresh rate.
import { makeClock, onThisClock } from '../page/clock.js'
import { voices } from '../shared/timing.js'
import { score, sceneAt, sustain, clamp, smooth } from '../stage/kinetic/score.js'

const endpoint = 'http://127.0.0.1:16034/canvas/event?sender=Aloud&event='
const byte = x => Math.round(255 * clamp(x)).toString(16).padStart(2, '0')
export const validPalette = s => typeof s === 'string' && /^[a-f0-9]{18}$/.test(s)

export function lightingFrame(record, palette, t, reduced) {
  const line = sceneAt(record.scenes, t)
  if (!line) return 'idle'
  // The first swatch follows the typography's current paper colour.
  const split = reduced ? 0 : line.colour * 6
  palette = palette.slice(split) + palette.slice(0, split)
  const age = t - line.t
  const pulse = !line.title && age >= 0 ? smooth(age / .2) * (1 - smooth((age - .22) / .9)) : 0
  const hold = Math.max(0, ...(line.words || []).map(w => sustain(w, t)))
  const echo = record.vocals.some(v => t >= v.t && t < v.end)
  const phase = t * (.24 + (record.seed % 19) * .014)
  const movement = reduced ? [0, 0, 0, .5] : [pulse, hold, Number(echo), .5 + .5 * Math.sin(phase)]
  return palette + movement.map(byte).join('') + (record.seed % 4)
}

export function makeLighting(source, send = fetch) {
  const clock = makeClock()
  let key, lyrics, record, timer, nextTry = 0, busy = false, live = false, waiting = false
  async function post(event) {
    if (busy || performance.now() < nextTry) return
    busy = true
    try {
      const res = await send(endpoint + event, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(450) })
      await res.body?.cancel()
      if (!res.ok) throw new Error('SignalRGB unavailable')
    } catch { nextTry = performance.now() + 3000 }
    finally { busy = false }
  }
  function tick() {
    const { song, nudge } = source()
    if (!clock.on && !waiting || !song || song.key !== key || !validPalette(song.palette)) {
      if (live && !busy) { live = false; return post('idle') }
      return
    }
    if (lyrics !== song.lyrics || !record) {
      lyrics = song.lyrics
      const parts = lyrics?.kind === 'timed' ? voices(lyrics, song.dur) : { lines: [] }
      record = score({ key, name: song.name, dur: song.dur, ...parts })
    }
    live = true
    return post(lightingFrame(record, song.palette, Math.max(0, clock.time() - nudge), song.reduced))
  }
  return {
    jump(at) { clock.jump(at, 1500) },
    hear(state, id) {
      if (key !== id) { key = id; record = null; clock.reset() }
      waiting = state.state === 'playing' && !!state.waiting
      clock.hear({ state: state.state, pos: state.pos ?? 0, at: onThisClock(state.at ?? Date.now()), waiting })
    },
    enable(on) {
      clearInterval(timer)
      if (on) {
        nextTry = 0
        timer = setInterval(tick, 100)
        timer.unref()
      } else if (live) {
        live = false
        return post('idle')
      }
    },
  }
}
