// What the page may store, and how settings from an older Aloud carry over.
import { LOOKS } from '../stage/looks/index.js'
import { MODES } from '../shared/reading.js'

const ids = new Set(LOOKS.map(l => l.id)), pictures = new Set(LOOKS.filter(l => l.kind !== 'words').map(l => l.id))
export const valid = {
  look: v => ids.has(v),
  visual: v => pictures.has(v),
  wild: v => Number.isInteger(v) && v >= 0 && v <= 20,
  romaji: v => MODES.includes(v),
}

export function migrate(s) {
  // Every song used to need moving 1.0 s earlier on Windows. The player does that now, so only what goes beyond it is kept.
  if ('sync' in s) {
    const { sync, ...others } = s
    s = { ...others, shift: sync ? Math.max(-3, Math.min(3, Math.round(sync * 10 + 10) / 10)) : 0 }
  }
  // Kinetic lyrics used to be a switch, with Prism as a second one under it.
  if ('kinetic' in s) s.look = s.kinetic ? 'auto' : 'lyrics'
  const { kinetic, prism, preset, ...rest } = s
  // Romaji used to be on or off. On meant under the line.
  if (typeof rest.romaji === 'boolean') rest.romaji = rest.romaji ? 'both' : 'off'
  for (const k in valid) if (!valid[k](rest[k])) rest[k] = { look: 'auto', visual: 'auto', wild: 10, romaji: 'off' }[k]
  return rest
}
