import type { LookId } from '../stage/looks/types.js'
import type { Mode } from './reading.js'
import type { ClipRequest, ClipSound, ClipState } from './clips.js'
import type { Lyrics, Recording, Version } from './lyrics.js'
import type { Can, PlaybackState, Level, OpenPlayer, Transport } from './player.js'

export interface Settings {
  /** Seconds every song's words are moved by, for sound that reaches the ears late. */
  sync: number
  look: LookId
  visual: LookId
  wild: number
  heldNotes: boolean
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
export interface ListedPlayer extends OpenPlayer {
  /** A data URL. */
  icon: string | null
}
export interface PlaybackReport {
  state: PlaybackState
  pos: number
  at: number
  waiting: boolean
  key: string | null
  /** The player it comes from. null on a Mac, where that is always Apple Music. */
  from: string | null
  app: string | null
  can: Can | null
}
/** How a version differs from the one in use. See difference() for what each of these is. */
export interface Comparison {
  shared: number
  wording: number
  late: number
  stray: number
  lines: number
}
export interface Offer extends Version {
  nudge: number
  compared?: Comparison
}
/** The versions of a song's lyrics. using is the id of the one in use. */
export interface Versions {
  key: string
  using: string
  list: Offer[]
  state: 'searching' | 'done' | 'offline'
}
export type Update =
  | { state: 'available'; version: string }
  | { state: 'downloading'; percent: number }
  | { state: 'installing' | 'failed' | 'hidden' }
export interface MainMessages {
  update: Update
  hello: Settings & { mac: boolean; quiet: boolean }
  state: PlaybackReport
  /** stay: the one it stays with, or null while it goes to whichever music app starts. */
  players: { stay: { id: string; app: string; icon: string | null } | null; list: ListedPlayer[] }
  seekFailed: { key: string; id: number; state?: PlaybackState; pos: number; at: number }
  song: Song
  lyrics: Song
  art: { key: string; art: string }
  level: Level
  full: boolean
  note: string
  versions: Versions
  clip: ClipState
  clipSound: ClipSound
}
export interface PageMessages extends Omit<Settings, 'full'> {
  update: 'approve' | 'later' | 'releases'
  ready: void
  do: Transport | { cmd: 'seek'; key: string; at: number; id: number }
  /** The id of the one to turn to. What is playing goes along. */
  player: string
  /** Whether to go to a music app when it starts, or to stay with the one that is on. */
  auto: boolean
  /** id is for a version that is only being tried. */
  nudge: { key: string; by: number; id?: string }
  meter: boolean
  palette: { key: string; colors: string; reduced: boolean }
  lyricFile: { key: string; reset?: boolean }
  versions: { key: string }
  version: { key: string; id: string }
  clip: ClipRequest
  clipCancel: void
  /** Asks for the file that the song is in. */
  clipSound: { key: string }
  /** Where the last one was saved. */
  clipShow: void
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
