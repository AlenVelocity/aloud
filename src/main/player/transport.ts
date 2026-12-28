import type { PageMessages, Tell } from '../../shared/ipc.js'
import type { PlayerCommand, PlayerState, SeekResult } from '../../shared/player.js'
import type { CurrentSong } from '../recording.js'
const acknowledgementTimeoutMs = 3500,
  endGuardSeconds = 0.5
interface TransportOptions {
  mac: boolean
  playback: { song: CurrentSong | null; last: PlayerState | null }
  send: (command: PlayerCommand) => void
  tell: Tell
  lighting: { jump: (at: number) => void }
  sync: () => number
}
export function transport({ mac, playback, send, tell, lighting, sync }: TransportOptions) {
  let meter = false
  let pendingSeek: { key: string; at: number; id: number; track: CurrentSong; timer: NodeJS.Timeout } | null =
    null
  function seekResult({ id, ok }: SeekResult) {
    if (!pendingSeek || pendingSeek.id !== id) return
    const { key, at, timer, track: pendingTrack } = pendingSeek
    clearTimeout(timer)
    pendingSeek = null
    if (key !== playback.song?.key || pendingTrack !== playback.song) return
    if (ok) lighting.jump(at + (playback.last?.state === 'playing' ? sync() : 0))
    else
      tell('seekFailed', {
        key,
        id,
        state: playback.last?.state,
        pos: playback.last?.pos ?? 0,
        at: playback.last?.at ?? Date.now(),
      })
  }

  // The level meter, on Windows. It only listens while a look on screen wants it.
  function listen(on: boolean) {
    if (meter !== on) send({ cmd: 'meter', on })
    meter = on
  }

  function control(v: PageMessages['do']) {
    if (v.cmd !== 'seek') {
      send({ cmd: v.cmd })
      return
    }
    const { song } = playback
    if (!song || v.key !== song.key || !Number.isFinite(v.at)) return
    const at = Math.max(0, Math.min(song.dur - endGuardSeconds, v.at))
    const { id, key } = v
    if (!mac) {
      clearTimeout(pendingSeek?.timer)
      const timer = setTimeout(() => seekResult({ id, ok: false }), acknowledgementTimeoutMs)
      pendingSeek = { key, id, at, timer, track: song }
    }
    send({ cmd: 'seek', at, id, name: (song.said ?? song).name, dur: song.dur })
  }

  function reconnect() {
    if (meter) send({ cmd: 'meter', on: true })
  }
  return { listen, control, seekResult, reconnect }
}
