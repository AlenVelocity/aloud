import type { Message, PageMessages } from '../shared/ipc.js'
import { object, savedLyrics } from './lyrics/values.js'
import { valid } from './settings.js'
import { longestClipSeconds, SHAPES, type ClipRequest } from '../shared/clips.js'
import { lookOf } from '../stage/looks/index.js'
import { validPalette } from './lighting.js'

const maxSyncSeconds = 3
const hasKey = (value: unknown): value is Record<string, unknown> & { key: string } =>
  object(value) && typeof value.key === 'string'
const maxIdLength = 400
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const place = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0
const coverUrl = /^aloud:\/\/app\/covers\/[0-9a-f]{16}\.jpg(\?\d+)?$/
// Frames are counted, so a clip can be a little over what the lines in it come to.
const spareSeconds = 1
// The words can be later than the recording, and it still begins on a whole second of that.
const earliestSeconds = 2

function clipRequest(value: unknown): value is ClipRequest {
  if (!object(value) || !object(value.song) || !object(value.span)) return false
  const { song, look, shape, wild, heldNotes, still, first, last, span, at, sound } = value,
    { from, to } = span
  return (
    hasKey(song) &&
    typeof song.name === 'string' &&
    typeof song.artist === 'string' &&
    finite(song.dur) &&
    (song.art === null || (typeof song.art === 'string' && coverUrl.test(song.art))) &&
    valid.romaji(song.romaji) &&
    savedLyrics({ format: 1, ...(object(song.lyrics) ? song.lyrics : {}) }) &&
    lookOf(look)?.kind === 'words' &&
    typeof shape === 'string' &&
    Object.hasOwn(SHAPES, shape) &&
    finite(wild) &&
    typeof heldNotes === 'boolean' &&
    typeof still === 'boolean' &&
    place(first) &&
    place(last) &&
    first <= last &&
    finite(from) &&
    finite(to) &&
    from >= -earliestSeconds &&
    to > from &&
    to - from <= longestClipSeconds + spareSeconds &&
    finite(at) &&
    (sound === null || (object(sound) && place(sound.id) && finite(sound.shift)))
  )
}

// The preload types help callers. Validate again where untrusted page data reaches Electron.
export function isPageMessage(args: unknown[]): args is Message<PageMessages> {
  const [type, value] = args
  switch (type) {
    case 'update':
      return args.length === 2 && (value === 'approve' || value === 'later' || value === 'releases')
    case 'ready':
    case 'close':
    case 'full':
    case 'min':
    case 'access':
    case 'clipCancel':
    case 'clipShow':
      return value === undefined
    case 'clip':
      return clipRequest(value)
    case 'clipSound':
      return hasKey(value)
    case 'look':
    case 'visual':
    case 'wild':
    case 'romaji':
      return valid[type](value)
    case 'heldNotes':
    case 'lighting':
    case 'meter':
    case 'chrome':
      return typeof value === 'boolean'
    case 'sync':
      return finite(value) && Math.abs(value) <= maxSyncSeconds
    case 'nudge':
      return hasKey(value) && finite(value.by) && (value.id === undefined || typeof value.id === 'string')
    case 'palette':
      return hasKey(value) && validPalette(value.colors) && typeof value.reduced === 'boolean'
    case 'versions':
      return hasKey(value)
    case 'version':
      return hasKey(value) && typeof value.id === 'string'
    case 'lyricFile':
      return hasKey(value) && (value.reset === undefined || typeof value.reset === 'boolean')
    case 'player':
      return typeof value === 'string' && !!value && value.length <= maxIdLength
    case 'auto':
      return typeof value === 'boolean'
    case 'do':
      if (!object(value)) return false
      if (value.cmd === 'seek') return hasKey(value) && finite(value.at) && Number.isInteger(value.id)
      return value.cmd === 'toggle' || value.cmd === 'back' || value.cmd === 'next' || value.cmd === 'open'
    default:
      return false
  }
}
