import type { LookId, RendererId, LookRecord } from '../stage/looks/types.js'
import type { Shot } from '../stage/looks/director.js'
import { picture, shotAt } from '/stage/looks/director.js'
import { lookOf } from '/stage/looks/index.js'
import type { PageScore } from './prepare-song.js'

export type VisibleLook = 'lyrics' | RendererId

// Keep the requested setting separate from the renderer that can draw now.
// While Auto waits for a lyric search, it can show the title in the current word look.
export function selectLook(
  requested: LookId,
  visible: VisibleLook,
  waitingForWords: boolean,
  page: PageScore | null,
  record: LookRecord | null,
  shots: Shot[],
  timeSeconds: number,
  can: (id: LookId) => boolean,
): VisibleLook {
  if (requested === 'lyrics' || !can(requested)) return 'lyrics'
  if (requested !== 'auto' && lookOf(requested).kind === 'sound') return requested
  if (waitingForWords) {
    if (requested !== 'auto') return requested
    return lookOf(visible).kind === 'words' ? visible : 'prism'
  }
  if (page?.kind === 'timed' && page.lines.length) {
    if (requested !== 'auto') return requested
    return shots[shotAt(shots, timeSeconds)]?.id ?? 'lyrics'
  }
  if (page || !record) return 'lyrics'
  return picture(record.seed, can) ?? 'lyrics'
}
