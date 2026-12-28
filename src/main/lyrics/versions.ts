import type { Lyrics, TimedLyrics, RawLine, Recording, Version } from '../../shared/lyrics.js'
import type { Candidate } from './choose.js'
import { key } from '../../shared/text.js'
import { addWords, bare, candidates, find, settleOn } from './index.js'
import { choose, difference, TIMING_VERSION } from './choose.js'

// Every way a song has been written down that isn't the same as another one, for somebody who wants to choose for
// themselves. Aloud's own pick puts several uploads together. These are the uploads as they are.

/** Nine moving pictures is what fits in a window, and what a graphics card will open next to the page's own. */
export const maximumVersions = 9
// Closer than this and nobody can tell two of them apart by watching.
const sameStartSeconds = 0.15
const sameStraySeconds = 0.25
const sameShare = 0.94
const sameWording = 0.97
const minimumLines = 3

export type Usable = Version['lyrics']
export const usable = (l: Lyrics | null | undefined): l is Usable =>
  (l?.kind === 'timed' || l?.kind === 'untimed') && l.lines.length > 0

function same(a: RawLine[], b: RawLine[]) {
  const d = difference(a, b)
  return (
    d.shared >= sameShare &&
    d.wording >= sameWording &&
    Math.abs(d.late) <= sameStartSeconds &&
    d.stray <= sameStraySeconds
  )
}

/** Puts uploads that say the same thing at the same time together, the ones most people filed first. */
export function group(records: Candidate[]) {
  const groups: { first: Candidate; copies: number }[] = []
  // An upload with a time for every word stands for the ones without.
  const best = [...records].sort((a, b) => Number(!!b.exact) - Number(!!a.exact))
  for (const r of best) {
    if (r.lines.length < minimumLines) continue
    const had = groups.find((g) => same(g.first.lines, r.lines))
    if (had) had.copies++
    else groups.push({ first: r, copies: 1 })
  }
  return groups.sort((a, b) => b.copies - a.copies).map((g) => g.first)
}

/**
 * Looks everywhere. known are the ones there already, which come first and are never repeated.
 * Gives Aloud's own pick as well, for a song that has been using something else since before it had one.
 */
export async function findVersions(song: Recording, known: Version[], signal?: AbortSignal) {
  const found = await find(song, signal),
    { list, length, as } = found
  // One that was chosen earlier stays in its place among the others.
  const versions = known.filter((v) => v.id === 'aloud' || v.id === 'file'),
    chosen = known.filter((v) => !versions.includes(v))
  if (!versions.some((v) => v.id === 'aloud')) {
    const pick = await settleOn(song, found, signal)
    if (usable(pick)) versions.unshift({ id: 'aloud', lyrics: pick })
  }
  const like = (lyrics: TimedLyrics) => (v: Version) =>
    v.lyrics.kind === 'timed' && same(v.lyrics.lines, lyrics.lines)
  const put = (v: Version) => {
    if (!versions.includes(v)) versions.push(v)
  }
  const uploads = group(candidates(list)).slice(0, maximumVersions + known.length)
  await addWords(uploads, signal)
  for (const r of uploads) {
    const got = choose([r], length ?? song.dur, { title: bare(song.name) })
    if (!got) continue
    const lyrics: TimedLyrics = {
      kind: 'timed',
      timingVersion: TIMING_VERSION,
      sync: got.sync,
      ...(length ? { length } : {}),
      ...(as ? { as } : {}),
      lines: got.lines,
      from: r.id,
    }
    const had = chosen.find(like(lyrics))
    if (had) put(had)
    else if (!versions.some(like(lyrics))) put({ id: 'lrclib:' + r.id, lyrics })
  }
  // Words without times are only worth showing when there is nothing better.
  if (!versions.some((v) => v.lyrics.kind === 'timed'))
    for (const r of list) {
      if (r.timed || r.lines.length < minimumLines) continue
      const lyrics: Usable = {
        kind: 'untimed',
        from: r.id,
        ...(as ? { as } : {}),
        lines: r.lines.map(({ text }) => ({ text })),
      }
      const text = wording(lyrics)
      if (!versions.some((v) => wording(v.lyrics) === text)) versions.push({ id: 'lrclib:' + r.id, lyrics })
    }
  // The one in use is always there, whatever has to go for it.
  const late = chosen.filter((v) => versions.indexOf(v) < 0 || versions.indexOf(v) >= maximumVersions)
  return [...versions.filter((v) => !late.includes(v)).slice(0, maximumVersions - late.length), ...late]
}
const wording = (l: Usable) => l.lines.map(({ text }) => key(text)).join('')
