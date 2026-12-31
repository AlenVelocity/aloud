import type { DisplayLine, DisplayWord, Vocal as SongVocal } from '../../shared/lyrics.js'
import type { LOOKS } from './index.js'

export type CoverImage = HTMLCanvasElement | HTMLImageElement | ImageBitmap | OffscreenCanvas

export type LookId = (typeof LOOKS)[number]['id']
export type RendererId = Exclude<LookId, 'auto' | 'lyrics'>
export type LookKind = 'page' | 'any' | 'words' | 'sound'
export interface LookInfo {
  id: LookId
  kind: LookKind
  name: string
  says: string
  energy?: string
  hears?: boolean
}

export type Word = DisplayWord
export interface Line extends DisplayLine {
  id?: number
  title?: boolean
  hook?: boolean
}
export interface Scene extends Line {
  id: number
  index: number
  /** Boundary of this picture, possibly later than the final sung note. */
  until: number
  title: boolean
  hook: boolean
  repeat: boolean
  section: number
  colour: number
}
export interface Vocal extends Omit<SongVocal, 'of'> {
  of: number | null
}
export interface LookRecord {
  /** Source-timed holds by Dive shot, independent of the displayed fill. */
  diveHolds?: ReadonlyMap<number, import('./dive-holds.js').DiveHold>
  seed: number
  pace: number
  scenes: Scene[]
  vocals: Vocal[]
  dur: number
  name: string
  note: string
  artist: string
  style: string
  breath: number
}

export interface Ink {
  ground: string
  type: string
}
export interface Levels {
  live: boolean
  level: number
  bass: number
  mid: number
  high: number
  hit: number
}
export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export type CanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Positions use canvas pixels. x is the ink edge, y the baseline. */
export interface Piece extends Box {
  text: string
  sx: number
  sy: number
  top: number
  bottom: number
  font: string
  tracking: number
  left: number
  word?: Word
  space?: boolean
}
export interface LeadPiece extends Piece {
  onset: number
  release?: number
  row: number
  hero: boolean
  i: number
  n: number
}
export interface Layout extends Box {
  pieces: LeadPiece[]
  reading: Piece[]
}
export interface FrameOptions {
  heldNotes?: boolean
  dpr?: number
  wild?: number
  still?: boolean
  levels?: Levels | { live: false }
  cut?: boolean
  /** Where the type goes, if there are no controls to stay clear of. */
  box?: Box
  /** The type should be as large as it goes, at the cost of the look's usual letters. */
  fill?: boolean
}
export interface LookFrame {
  heldNotes?: boolean
  /** Absolute song time and elapsed song seconds since this canvas last drew. */
  t: number
  dt: number
  cut: boolean
  w: number
  h: number
  dpr: number
  box: Box
  fill: boolean
  line: Scene | undefined
  next: Scene | undefined
  last: Scene | undefined
  voices: Vocal[]
  ink: Ink[]
  levels: Levels
  wild: number
  still: boolean
}
export interface LookView {
  song(record: LookRecord | null): void
  draw(frame: LookFrame): void
  close(): void
  cover?(image: CoverImage | null): void
}
export interface LookModule {
  context: '2d' | 'webgl2'
  open(canvas: HTMLCanvasElement, id: RendererId): LookView
}
