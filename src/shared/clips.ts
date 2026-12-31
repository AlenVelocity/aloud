import type { RendererId } from '../stage/looks/types.js'
import type { Song } from './ipc.js'

// A few lines of a song as a video. The page chooses them, and a window that nobody sees draws the file.

export const longestClipSeconds = 30
export const framesPerSecond = 60
/** dpr says how large a pixel of the look is, so that a phone gets what a phone would show. */
export const SHAPES = {
  tall: { w: 1080, h: 1920, dpr: 3 },
  wide: { w: 1920, h: 1080, dpr: 1.5 },
} as const
export type Shape = keyof typeof SHAPES

/** Everything a clip is made of. It is a copy, so the next song can come on while it is being saved. */
export interface ClipRequest {
  song: Pick<Song, 'key' | 'name' | 'artist' | 'dur' | 'art' | 'romaji' | 'lyrics'>
  look: RendererId
  shape: Shape
  /** 0 to 1. */
  wild: number
  /** Whether Dive follows the long notes. */
  heldNotes: boolean
  /** Without the large movements, as it was in the preview. */
  still: boolean
  /** The first and the last scene in it, in the score of the whole song. */
  first: number
  last: number
  /** From when to when, in the time of the lyrics. */
  span: { from: number; to: number }
  /** Where it begins in the recording, in seconds. */
  at: number
  /** The file somebody gave for it. Its sound for lyric time t is at t + shift. */
  sound: { id: number; shift: number } | null
}
export type ClipState =
  | { state: 'idle' | 'failed' }
  | { state: 'making'; done: number }
  /** at is where it begins in the song. */
  | { state: 'saved'; at: number }
/** The file somebody chose for this song, what is wrong with it, or that it takes a moment. */
export type ClipSound = { key: string } & (
  { id: number; name: string; url: string } | { problem: string } | { reading: true }
)

/** What the hidden window and the main process say to each other. */
export interface MakerMessages {
  ready: void
  progress: number
  done: Uint8Array<ArrayBuffer>
  failed: string
}
export interface MakerBridge {
  on(callback: (request: ClipRequest) => void): void
  say<K extends keyof MakerMessages>(
    ...message: MakerMessages[K] extends void ? [type: K] : [type: K, data: MakerMessages[K]]
  ): void
}

export const clock = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
