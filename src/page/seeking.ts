import type { Song, MainMessages, AloudBridge } from '../shared/ipc.js'
import type { PlaybackClock } from '../shared/clock.js'
import { onThisClock } from '../shared/clock.js'
import { seekTarget } from './dial.js'

const windowsGraceMs = 3500
const macGraceMs = 400
// On Windows the new sound was there 0.16 s after Aloud asked for it.
const windowsSoundDelayMs = 160
/** Seconds the words of one song can be moved by. A video can have a scene of a minute before the music starts. */
export const furthestNudge = 120
export const tenth = (by: number, end: number) => Math.max(-end, Math.min(end, Math.round(by * 10) / 10))

// Screen coordinates and seek requests use song time. The Windows offset is
// for sound that reaches the ears late, so it only counts while it plays.
export function seeking(clock: PlaybackClock, offsetSeconds: () => number, send: AloudBridge['say']) {
  let seekId = 0
  return {
    time: () => Math.max(0, clock.time() - offsetSeconds()),
    seek(
      song: Song | null,
      positionSeconds: number,
      windows: boolean,
      follow: () => void,
      // Apple Music on Windows is the only one that can't stop between two seconds
      whole = windows,
    ) {
      if (!song || !Number.isFinite(positionSeconds)) return
      const target = seekTarget(positionSeconds, song.dur, whole)
      if (windows) clock.jump(target + offsetSeconds(), windowsGraceMs, windowsSoundDelayMs)
      else clock.jump(target, macGraceMs)
      follow()
      send('do', { cmd: 'seek', key: song.key, at: target, id: ++seekId })
    },
    recover(song: Song | null, report: MainMessages['seekFailed']) {
      if (report.key !== song?.key || report.id !== seekId) return false
      clock.reset()
      clock.hear({ state: report.state ?? 'stopped', pos: report.pos, at: onThisClock(report.at) })
      return true
    },
  }
}
