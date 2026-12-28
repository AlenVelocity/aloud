// Treat catalogue replies and both generations of saved lyrics as untrusted.
// Keep the objects themselves so newer fields survive reads and refreshes.
import type { Lyrics, RawLine, TextLine, Word, ReadingRange, TimedReading } from '../../shared/lyrics.js'

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const optionalNumber = (value: unknown) => value === undefined || finite(value)
const optionalText = (value: unknown) => value === undefined || typeof value === 'string'
const optionalFlag = (value: unknown) => value === undefined || typeof value === 'boolean'

export interface CatalogueSong {
  trackId: number
  artistName: string
  trackName: string
  trackTimeMillis: number
  collectionName?: string
  primaryGenreName?: string
  artworkUrl100?: string
}
function catalogueSong(item: unknown): item is CatalogueSong {
  return (
    object(item) &&
    finite(item.trackId) &&
    finite(item.trackTimeMillis) &&
    typeof item.artistName === 'string' &&
    typeof item.trackName === 'string' &&
    optionalText(item.collectionName) &&
    optionalText(item.primaryGenreName) &&
    optionalText(item.artworkUrl100)
  )
}
export function catalogueResults(value: unknown): CatalogueSong[] {
  return object(value) && Array.isArray(value.results) ? value.results.filter(catalogueSong) : []
}

export interface Upload {
  id: number
  duration: number
  trackName: string
  artistName: string
  syncedLyrics?: string | null
  plainLyrics?: string | null
  instrumental?: boolean
  hasWordSync?: boolean
}
export function upload(item: unknown): item is Upload {
  return (
    object(item) &&
    finite(item.id) &&
    finite(item.duration) &&
    typeof item.trackName === 'string' &&
    typeof item.artistName === 'string' &&
    (item.syncedLyrics === null || optionalText(item.syncedLyrics)) &&
    (item.plainLyrics === null || optionalText(item.plainLyrics)) &&
    optionalFlag(item.instrumental) &&
    optionalFlag(item.hasWordSync)
  )
}

function word(value: unknown): value is Word {
  return (
    object(value) &&
    typeof value.text === 'string' &&
    finite(value.t) &&
    optionalNumber(value.end) &&
    optionalNumber(value.release)
  )
}
function readingRange(value: unknown): value is ReadingRange {
  return (
    Array.isArray(value) &&
    typeof value[0] === 'string' &&
    finite(value[1]) &&
    finite(value[2]) &&
    optionalFlag(value[3])
  )
}
function timedReading(value: unknown): value is TimedReading {
  return word(value) && finite(value.end)
}
function textLine(value: unknown): value is TextLine {
  if (!object(value) || typeof value.text !== 'string' || !optionalText(value.romaji)) return false
  const read = value.read
  return read === undefined || (Array.isArray(read) && (read.every(readingRange) || read.every(timedReading)))
}
function rawLine(value: unknown): value is RawLine {
  if (!object(value) || !textLine(value)) return false
  return (
    finite(value.t) &&
    optionalNumber(value.end) &&
    optionalText(value.agent) &&
    optionalFlag(value.background) &&
    optionalFlag(value.explicitEnd) &&
    (value.words === undefined || (Array.isArray(value.words) && value.words.every(word)))
  )
}

const called = (value: unknown) =>
  object(value) && typeof value.name === 'string' && typeof value.artist === 'string'

export function savedLyrics(value: unknown): value is Lyrics {
  if (
    !object(value) ||
    !Array.isArray(value.lines) ||
    !finite(value.format) ||
    !optionalNumber(value.saved) ||
    !optionalNumber(value.checked) ||
    !optionalNumber(value.timingVersion) ||
    !optionalText(value.lang) ||
    !optionalFlag(value.local) ||
    !optionalFlag(value.unused) ||
    !optionalText(value.picked) ||
    (value.source !== undefined && value.source !== 'apple') ||
    (value.sync !== undefined && value.sync !== 'word' && value.sync !== 'line') ||
    !optionalNumber(value.from) ||
    !optionalNumber(value.length) ||
    !(value.as === undefined || called(value.as)) ||
    (value.words !== null && !optionalNumber(value.words)) ||
    !optionalNumber(value.records) ||
    !optionalNumber(value.agree)
  )
    return false
  switch (value.kind) {
    case 'timed':
      return value.lines.every(rawLine)
    case 'untimed':
      return value.lines.every(textLine)
    case 'instrumental':
    case 'none':
      return value.lines.length === 0 && optionalFlag(value.offline) && optionalFlag(value.online)
    default:
      return false
  }
}
