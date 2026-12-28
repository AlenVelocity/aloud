import type { Lyrics } from './lyrics.js'

/** Which version of a song's lyrics this is. */
export const versionOf = (lyrics?: Lyrics | null) => lyrics?.picked ?? (lyrics?.local ? 'file' : 'aloud')

// Moving the words of a song corrects one version of them, so each has a value of its own. The automatic pick keeps
// the name the value had when there was only one. So does a file that was moved before then.
const name = (key: string, id: string) => (id === 'aloud' ? key : `${key}:${id}`)
type Nudges = Record<string, number>
export const nudgeOf = (all: Nudges, key: string, id: string) =>
  all[name(key, id)] ?? (id === 'file' ? all[key] : undefined) ?? 0
export function setNudge(all: Nudges, key: string, id: string, by: number) {
  if (by || (id === 'file' && all[key])) all[name(key, id)] = by
  else delete all[name(key, id)]
}
