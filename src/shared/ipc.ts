import type { LookId } from '../stage/looks/types.js'
import type { Mode } from './reading.js'
import type { Lyrics, Recording } from './lyrics.js'
import type { PlaybackState, Level, Transport } from './player.js'

export interface Settings {
  /** Seconds every song's words are moved by, for sound that reaches the ears late. */
  sync: number
  look: LookId
  visual: LookId
  wild: number
  lighting: boolean
  romaji: Mode
  full: boolean
}
export interface Song extends Recording {
  key: string
  album: string
  art: string | null
  film: string | null
  nudge: number
  romaji: Mode
  lyrics: Lyrics | null
  soon?: boolean
}
export interface MainMessages {
  hello: Settings & { mac: boolean; quiet: boolean }
  state: { state: PlaybackState; pos: number; at: number; waiting: boolean; key: string | null }
  seekFailed: { key: string; id: number; state?: PlaybackState; pos: number; at: number }
  song: Song
  lyrics: Song
  art: { key: string; art: string }
  level: Level
  full: boolean
  note: string
}
export interface PageMessages extends Omit<Settings, 'full'> {
  ready: void
  do: Transport | { cmd: 'seek'; key: string; at: number; id: number }
  nudge: { key: string; by: number }
  meter: boolean
  palette: { key: string; colors: string; reduced: boolean }
  lyricFile: { key: string; reset?: boolean }
  chrome: boolean
  full: void
  close: void
  min: void
  access: void
}
export type Message<T> = { [K in keyof T]: T[K] extends void ? [type: K] : [type: K, data: T[K]] }[keyof T]
export interface AloudBridge {
  on(callback: (...message: Message<MainMessages>) => void): void
  say(...message: Message<PageMessages>): void
}
export type Tell = (...message: Message<MainMessages>) => void
