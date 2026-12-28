import type {
  Artwork,
  Can,
  Level,
  OpenPlayer,
  PlayerIcon,
  PlayerState,
  SeekResult,
  PlaybackState,
} from '../../shared/player.js'
import { object } from '../lyrics/values.js'
export interface PlayerEvents {
  began: []
  trouble: [string]
  state: [PlayerState]
  players: [OpenPlayer[]]
  icon: [PlayerIcon]
  art: [Artwork]
  level: [Level]
  seek: [SeekResult]
}
const states: PlaybackState[] = ['playing', 'paused', 'closed', 'stopped', 'denied', 'broken']
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPlaybackState = (v: unknown): v is PlaybackState => states.some((state) => state === v)
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
function abilities(v: unknown): Can | undefined {
  if (!object(v)) return undefined
  return { seek: v.seek === true, whole: v.whole === true, next: v.next === true, back: v.back === true }
}
function openPlayer(v: unknown): OpenPlayer[] {
  if (!object(v)) return []
  const id = text(v.id),
    app = text(v.app)
  if (!id || !app) return []
  return [
    {
      id,
      app,
      music: v.music === true,
      playing: v.playing === true,
      name: text(v.name) ?? '',
      artist: text(v.artist) ?? '',
    },
  ]
}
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
    from,
    app,
    web,
    can,
    list,
    size,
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
        from: text(from),
        app: text(app),
        web: web === true,
        can: abilities(can),
        name: typeof name === 'string' ? name : undefined,
        artist: typeof artist === 'string' ? artist : undefined,
        album: typeof album === 'string' ? album : undefined,
        dur: finite(dur) ? dur : undefined,
        pos: finite(pos) ? pos : undefined,
        at: finite(at) ? at : undefined,
        waiting: waiting === true,
      } as const
    case 'players':
      if (Array.isArray(list)) return { type, list: list.flatMap(openPlayer) } as const
      break
    case 'icon':
      if (typeof id === 'string' && typeof data === 'string' && finite(size))
        return { type, id, size, data } as const
      break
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
