import type { Settings } from '../shared/ipc.js'
import type { LookId } from '../stage/looks/types.js'
import { LOOKS } from '../stage/looks/index.js'
import { MODES, type Mode } from '../shared/reading.js'
import { object } from './lyrics/values.js'

const ids = new Set<string>(LOOKS.map((l) => l.id))
const pictures = new Set<string>(LOOKS.filter((l) => l.kind !== 'words').map((l) => l.id))
export const valid = {
  look: (v: unknown): v is LookId => typeof v === 'string' && ids.has(v),
  visual: (v: unknown): v is LookId => typeof v === 'string' && pictures.has(v),
  wild: (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 20,
  romaji: (v: unknown): v is Mode => MODES.some((mode) => mode === v),
}
// Saved as shift since the Windows player makes up for its own delay. sync was the old, bigger value.
export interface Preferences extends Omit<Settings, 'sync'> {
  shift: number
  nudge: Record<string, number>
  /** The player to stay with. Without one, Aloud goes to the music app that starts last. */
  stay: { id: string; app: string } | null
  /** The id of the last player a song came from. */
  last: string
  bounds: Electron.Rectangle | null
  shortcut: string
}
const maxShiftSeconds = 3
const oldPlayerDelaySeconds = 1
// Every song used to need moving 1.0 s earlier on Windows. The player does that now, so only what goes beyond it is kept.
function shiftFrom(sync: unknown) {
  if (typeof sync !== 'number' || !Number.isFinite(sync) || !sync) return 0
  const tenths = Math.round((sync + oldPlayerDelaySeconds) * 10)
  return Math.max(-maxShiftSeconds, Math.min(maxShiftSeconds, tenths / 10))
}
export function migrate(s: Record<string, unknown>) {
  const { kinetic, prism, preset, sync, ...rest } = s
  // Kinetic and Prism used to be separate switches. Romaji used to mean "both".
  const look = 'kinetic' in s ? (kinetic ? 'auto' : 'lyrics') : rest.look
  const mode = typeof rest.romaji === 'boolean' ? (rest.romaji ? 'both' : 'off') : rest.romaji
  return {
    ...rest,
    ...('sync' in s ? { shift: shiftFrom(sync) } : {}),
    look: valid.look(look) ? look : 'auto',
    visual: valid.visual(rest.visual) ? rest.visual : 'auto',
    wild: valid.wild(rest.wild) ? rest.wild : 10,
    romaji: valid.romaji(mode) ? mode : 'off',
  } as const
}
function rectangle(value: unknown): value is Electron.Rectangle {
  return (
    !!value &&
    typeof value === 'object' &&
    'width' in value &&
    'height' in value &&
    'x' in value &&
    'y' in value &&
    [value.width, value.height, value.x, value.y].every(Number.isFinite)
  )
}
const player = (value: unknown) =>
  object(value) && typeof value.id === 'string' && value.id && typeof value.app === 'string'
    ? { id: value.id, app: value.app }
    : null
export function preferences(input: unknown): Preferences {
  const raw: Record<string, unknown> =
    input && typeof input === 'object' ? Object.fromEntries(Object.entries(input)) : {}
  const nudge: Record<string, number> = {}
  if (raw.nudge && typeof raw.nudge === 'object')
    for (const [key, value] of Object.entries(raw.nudge))
      if (typeof value === 'number' && Number.isFinite(value)) nudge[key] = value
  const migrated: Record<string, unknown> & ReturnType<typeof migrate> = migrate(raw)
  const { shift } = migrated
  return {
    ...migrated,
    shift: typeof shift === 'number' && Number.isFinite(shift) ? shift : 0,
    heldNotes: raw.heldNotes === true,
    lighting: raw.lighting === true,
    full: raw.full === true,
    nudge,
    stay: player(raw.stay),
    last: typeof raw.last === 'string' ? raw.last : '',
    bounds: rectangle(raw.bounds) ? raw.bounds : null,
    shortcut: typeof raw.shortcut === 'string' ? raw.shortcut : 'Ctrl+Alt+L',
  }
}
