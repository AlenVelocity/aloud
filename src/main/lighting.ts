import type { PlayerState } from '../shared/player.js'
import type { Lyrics } from '../shared/lyrics.js'
import type { LookRecord } from '../stage/looks/types.js'
interface LightingSong {
  key: string
  name: string
  dur: number
  lyrics?: Lyrics
  palette?: string
  reduced?: boolean
}
type Sender = (url: string, options: RequestInit) => Promise<{ ok: boolean; body?: ReadableStream | null }>
const requestTimeoutMs = 450,
  reconnectDelayMs = 3000,
  snapshotIntervalMs = 100
// Only the lighting state crosses the loopback connection. The LightScript
// interpolates between snapshots independently of the display's refresh rate.
import { makeClock, onThisClock } from '../shared/clock.js'
import { reach, voices } from '../shared/timing.js'
import { score, sceneAt, sustain, clamp, smooth } from '../stage/kinetic/score.js'

const endpoint = 'http://127.0.0.1:16034/canvas/event?sender=Aloud&event='
const byte = (x: number) =>
  Math.round(255 * clamp(x))
    .toString(16)
    .padStart(2, '0')
export const validPalette = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{18}$/.test(s)

export function lightingFrame(record: LookRecord, palette: string, t: number, reduced = false) {
  const line = sceneAt(record.scenes, t)
  if (!line) return 'idle'
  // The first swatch follows the typography's current paper colour.
  const split = reduced ? 0 : line.colour * 6
  palette = palette.slice(split) + palette.slice(0, split)
  const age = t - line.t
  const pulse = !line.title && age >= 0 ? smooth(age / 0.2) * (1 - smooth((age - 0.22) / 0.9)) : 0
  const hold = Math.max(0, ...(line.words || []).map((w) => sustain(w, t)))
  const echo = record.vocals.some((v) => t >= v.t && t < v.end)
  const phase = t * (0.24 + (record.seed % 19) * 0.014)
  const movement = reduced ? [0, 0, 0, 0.5] : [pulse, hold, Number(echo), 0.5 + 0.5 * Math.sin(phase)]
  return palette + movement.map(byte).join('') + (record.seed % 4)
}

export function makeLighting(
  source: () => { song: LightingSong | null; nudge: number },
  send: Sender = fetch,
) {
  const clock = makeClock()
  let key: string | null | undefined,
    lyrics: Lyrics | undefined,
    record: LookRecord | null = null,
    timer: NodeJS.Timeout | undefined,
    nextTry = 0,
    busy = false,
    live = false,
    waiting = false
  async function post(event: string) {
    if (busy || performance.now() < nextTry) return
    busy = true
    try {
      const res = await send(endpoint + event, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(requestTimeoutMs),
      })
      await res.body?.cancel()
      if (!res.ok) throw new Error('SignalRGB unavailable')
    } catch {
      nextTry = performance.now() + reconnectDelayMs
    } finally {
      busy = false
    }
  }
  function tick() {
    const { song, nudge } = source()
    if ((!clock.on && !waiting) || !song || song.key !== key || !validPalette(song.palette)) {
      if (live && !busy) {
        live = false
        return post('idle')
      }
      return
    }
    if (lyrics !== song.lyrics || !record) {
      lyrics = song.lyrics
      const dur = reach(song),
        parts = lyrics?.kind === 'timed' ? voices(lyrics, dur) : { lines: [] }
      record = score({ key, name: song.name, dur, ...parts })
    }
    live = true
    return post(lightingFrame(record, song.palette, Math.max(0, clock.time() - nudge), song.reduced))
  }
  return {
    jump(at: number) {
      clock.jump(at, 1500)
    },
    hear(state: PlayerState, id: string | null) {
      if (key !== id) {
        key = id
        record = null
        clock.reset()
      }
      waiting = state.state === 'playing' && !!state.waiting
      clock.hear({
        state: state.state,
        pos: state.pos ?? 0,
        at: onThisClock(state.at ?? Date.now()),
        waiting,
      })
    },
    enable(on: boolean) {
      clearInterval(timer)
      if (on) {
        nextTry = 0
        timer = setInterval(tick, snapshotIntervalMs)
        timer.unref()
      } else if (live) {
        live = false
        return post('idle')
      }
    },
  }
}
