import type { AloudBridge, Song } from '../shared/ipc.js'
import type { LookId } from '../stage/looks/types.js'

export interface DialOptions {
  clock: { time(): number }
  /** whole: the player can only be moved to whole seconds. */
  info(): { song: Song | null; whole: boolean; nudge: number; sync: number; wild: number }
  seek(positionSeconds: number): void
  wake(): void
  cueAt(positionSeconds: number): string
}
export interface PanelOptions {
  say: AloudBridge['say']
  choose(id: LookId): void
  audition(id: LookId | null): void
  setWild(energy: number): void
  setNudge(seconds: number): void
  setSync(seconds: number): void
  wake(): void
  versions(): void
  clip(): void
}
export interface ControlOptions
  extends
    Omit<DialOptions, 'wake'>,
    Omit<PanelOptions, 'wake' | 'choose' | 'audition' | 'versions' | 'clip'> {
  versions: { open(): void; key(e: KeyboardEvent): boolean }
  clips: { open(): void; key(e: KeyboardEvent): boolean }
  follow(): void
  /** The first line is being sung right now. */
  firstLine(): void
  looks: Pick<PanelOptions, 'choose' | 'audition'> & {
    visual(): void
    words(): void
    step(by: number): void
  }
}
