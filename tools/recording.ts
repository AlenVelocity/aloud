import { object } from '../src/main/lyrics/values.js'
import type { Recording } from '../src/shared/lyrics.js'
export function recording(value: unknown): value is Recording {
  return (
    object(value) &&
    typeof value.name === 'string' &&
    typeof value.artist === 'string' &&
    typeof value.dur === 'number' &&
    Number.isFinite(value.dur) &&
    (value.album === undefined || typeof value.album === 'string')
  )
}
