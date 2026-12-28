import type { Offer } from '../shared/ipc.js'
import type { Lyrics } from '../shared/lyrics.js'
import { scriptOf } from '../shared/script.js'

// What to write under a version, so that nobody has to spot the difference by themselves.
// Everything is said next to the one in use.

const SCRIPTS: Record<string, string> = {
  latn: 'In Latin letters',
  ja: 'In Japanese',
  ko: 'In Korean',
  zh: 'In Chinese',
  cyrl: 'In Cyrillic',
  grek: 'In Greek',
  arab: 'In Arabic',
  hebr: 'In Hebrew',
  thai: 'In Thai',
}
// Under this it is in time as far as anybody can tell.
const noticeableSeconds = 0.075
const strayingSeconds = 0.25
const sameWording = 0.97
const muchTheSameWording = 0.6
// Fewer lines than this in common, and there is nothing to tell the time by.
const fewestLines = 5
const mostShared = 0.9
const mostFacts = 2

export const wordByWord = (lyrics: Lyrics) =>
  lyrics.sync === 'word' || (lyrics.kind === 'timed' && lyrics.lines.some((line) => line.words?.length))
const howTimed = (lyrics: Lyrics) =>
  lyrics.kind === 'untimed' ? 'Not timed' : wordByWord(lyrics) ? 'Word by word' : 'Line by line'
export const provider = (lyrics: Lyrics) =>
  lyrics.local ? 'Your file' : lyrics.source === 'apple' ? 'Apple Music' : 'LRCLIB'

function seconds(by: number) {
  const size = Math.abs(by)
  return size < 10 ? Math.max(0.1, size).toFixed(1) : String(Math.round(size))
}
function differences(offer: Offer, using: Offer) {
  const facts: string[] = [],
    { lyrics, compared } = offer
  const { id } = scriptOf(lyrics.lines)
  if (id !== scriptOf(using.lyrics.lines).id) facts.push(SCRIPTS[id] ?? 'In another script')
  else if (compared) {
    const { shared, wording, late, stray, lines } = compared,
      by = late + offer.nudge - using.nudge,
      more = lyrics.lines.length - using.lyrics.lines.length
    if (wording < sameWording)
      facts.push(wording < muchTheSameWording ? 'Different words' : 'Some other words')
    // The same words cut in other places.
    else if (shared < mostShared && more) facts.push(more > 0 ? 'Shorter lines' : 'Longer lines')
    if (lines >= fewestLines && Math.abs(by) >= noticeableSeconds)
      facts.push(`${seconds(by)} s ${by < 0 ? 'earlier' : 'later'}`)
    else if (lines >= fewestLines && stray > strayingSeconds) facts.push('Some timing differs')
  }
  if (howTimed(lyrics) !== howTimed(using.lyrics)) facts.push(howTimed(lyrics))
  return facts
}

/** What makes this version different, as a text and in its parts, and where it is from. */
export function describe(offer: Offer, using: Offer | undefined) {
  const from = offer.id === 'aloud' ? 'Aloud’s pick' : provider(offer.lyrics)
  if (offer.id === using?.id) return { what: 'In use', parts: ['In use'], from }
  // With nothing in use there is nothing to put it next to.
  const facts = using ? differences(offer, using) : [howTimed(offer.lyrics)]
  const parts = facts
    .slice(0, mostFacts)
    .map((fact, i) => (i ? ', ' + fact[0].toLowerCase() + fact.slice(1) : fact))
  if (!parts.length) parts.push('Almost the same')
  return { what: parts.join(''), parts, from }
}
