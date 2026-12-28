import type { Artwork, Level, PlayerState, SeekResult, PlaybackState } from '../../shared/player.js'
export interface PlayerEvents {
  began: []
  trouble: [string]
  state: [PlayerState]
  art: [Artwork]
  level: [Level]
  seek: [SeekResult]
}
const states: PlaybackState[] = ['playing', 'paused', 'closed', 'stopped', 'denied', 'broken']
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPlaybackState = (v: unknown): v is PlaybackState => states.some((state) => state === v)
export function decodeReport(line: string) {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const {
    type,
    state,
    name,
    artist,
    album,
    dur,
    pos,
    at,
    waiting,
    data,
    id,
    ok,
    value,
    low,
    mid,
    high,
  }: Record<string, unknown> = Object.fromEntries(Object.entries(raw))
  switch (type) {
    case 'state':
      if (!isPlaybackState(state)) return null
      return {
        type,
        state,
        name: typeof name === 'string' ? name : undefined,
        artist: typeof artist === 'string' ? artist : undefined,
        album: typeof album === 'string' ? album : undefined,
        dur: finite(dur) ? dur : undefined,
        pos: finite(pos) ? pos : undefined,
        at: finite(at) ? at : undefined,
        waiting: waiting === true,
      } as const
    case 'seek':
      if (finite(id) && typeof ok === 'boolean') return { type, id, ok } as const
      break
    case 'art':
      if (typeof name === 'string' && typeof data === 'string')
        return { type, name, data, artist: typeof artist === 'string' ? artist : '' } as const
      break
    case 'level':
      if (finite(value))
        return {
          type,
          value,
          low: finite(low) ? low : undefined,
          mid: finite(mid) ? mid : undefined,
          high: finite(high) ? high : undefined,
        } as const
  }
  return null
}
