import type { Song } from '../shared/ipc.js'
import type { TextLine } from '../shared/lyrics.js'
import { inMode } from '/shared/reading.js'
import { reach, voices } from '/shared/timing.js'
import { diveHolds } from '/stage/looks/dive-holds.js'
import { score } from '/stage/kinetic/score.js'
import { cast } from '/stage/looks/director.js'
import type { RendererId } from '../stage/looks/types.js'
import { speak } from './type-setup.js'

type Identity = Pick<Song, 'key' | 'name' | 'artist' | 'dur'>
export type PageScore = Identity &
  (({ kind: 'timed' } & ReturnType<typeof voices>) | { kind: 'untimed'; lines: TextLine[]; vocals?: never })

export function prepareSong(
  song: Identity & Pick<Song, 'lyrics' | 'romaji'>,
  can: (id: RendererId) => boolean,
) {
  const { key, name, artist, lyrics, romaji } = song,
    dur = reach(song)
  const identity = { key, name, artist, dur }
  function displayLines() {
    if (lyrics?.kind === 'timed') return { kind: 'timed' as const, lines: inMode(lyrics.lines, romaji) }
    if (lyrics?.kind === 'untimed') return { kind: 'untimed' as const, lines: inMode(lyrics.lines, romaji) }
    return null
  }
  const displayed = displayLines()

  // A new script may require a font. While it loads, only show the title.
  const { tongue, fonts } = speak(displayed?.lines ?? [], `${name} ${artist}`)
  let page: PageScore | null = null
  if (displayed?.lines.length && !fonts) {
    if (displayed.kind === 'timed')
      page = { kind: 'timed', ...identity, ...voices({ ...lyrics, lines: displayed.lines }, dur) }
    else page = { ...displayed, ...identity }
  }
  const timed = page?.kind === 'timed' && page.lines.length > 0 ? page : null
  const record = score(timed ?? { ...identity, lines: [] })
  if (timed && lyrics?.kind === 'timed') record.diveHolds = diveHolds(record, lyrics)
  return { tongue, fonts, page, record, shots: timed ? cast(record, can) : [] }
}
