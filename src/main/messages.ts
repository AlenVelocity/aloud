import type { Message, PageMessages } from '../shared/ipc.js'
import { object } from './lyrics/values.js'
import { valid } from './settings.js'
import { validPalette } from './lighting.js'

const maxSyncSeconds = 3
const hasKey = (value: unknown): value is Record<string, unknown> & { key: string } =>
  object(value) && typeof value.key === 'string'
const maxIdLength = 400
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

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
      return value === undefined
    case 'look':
    case 'visual':
    case 'wild':
    case 'romaji':
      return valid[type](value)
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
