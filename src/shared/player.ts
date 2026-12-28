export type PlaybackState = 'playing' | 'paused' | 'stopped' | 'closed' | 'denied' | 'broken'
export interface PlayerState {
  state: PlaybackState
  name?: string
  artist?: string
  album?: string
  dur?: number
  pos?: number
  /** Windows only: it says it plays, but can't be heard yet, because it is still loading. */
  waiting?: boolean
  /** Unix milliseconds at the point where the helper measured pos. */
  at?: number
}
export interface Artwork {
  name: string
  artist: string
  data: string
}
export interface SeekResult {
  id: number
  ok: boolean
}
export interface Level {
  value: number
  low?: number
  mid?: number
  high?: number
}
export type Transport = { cmd: 'toggle' | 'next' | 'back' | 'open' }
export type PlayerCommand =
  | Transport
  | { cmd: 'meter'; on: boolean }
  | { cmd: 'seek'; at: number; id: number; name: string; dur: number }
