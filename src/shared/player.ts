export type PlaybackState = 'playing' | 'paused' | 'stopped' | 'closed' | 'denied' | 'broken'
/** What a player lets Aloud do. */
export interface Can {
  seek: boolean
  /** Only to whole seconds. */
  whole: boolean
  next: boolean
  back: boolean
}
export interface PlayerState {
  state: PlaybackState
  /** The id and name of the player it comes from. A helper that leaves them out only knows Apple Music. */
  from?: string
  app?: string
  /** It comes from a browser, or another app that isn't there for music. It can be anything, and is called anything. */
  web?: boolean
  can?: Can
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
/** Anything on this computer that has something to play. */
export interface OpenPlayer {
  id: string
  app: string
  /** An app that is only there for music. Aloud goes to it when it starts. */
  music: boolean
  playing: boolean
  name: string
  artist: string
}
export interface PlayerIcon {
  id: string
  size: number
  /** Base64 of size × size pixels of blue, green, red and alpha. */
  data: string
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
  | { cmd: 'follow'; stay: string | null; last: string | null }
  | { cmd: 'turn'; to: string }
  | { cmd: 'meter'; on: boolean }
  | { cmd: 'seek'; at: number; id: number; name: string; dur: number }
export const isAppleMusic = (from?: string) => !from || /applemusic|itunes/i.test(from)
