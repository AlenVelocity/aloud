import type { ReadingRange, TextLine } from '../../shared/lyrics.js'
import { Worker } from 'node:worker_threads'
import { scriptOf } from '../../shared/script.js'
import { slavic } from './letters.js'

// The page can ask for any song spelled out in Latin letters. A worker does it, and its dictionaries are only in memory while they are used.

// Written only in Cantonese. Songs from Hong Kong often don't use them, so the record can say so too.
const CANTONESE = /[嘅咗哋喺冇嚟啲嗰佢唔咁乜嘢啱咩噉嗌攞瞓]/u
export function tongueOf({ lines, lang }: { lines: TextLine[]; lang?: string }) {
  const { id } = scriptOf(lines)
  if (id === 'zh')
    return lang === 'yue' || lines.filter((l) => CANTONESE.test(l.text)).length > 1 ? 'yue' : 'zh'
  return id === 'cyrl' ? 'cyrl-' + slavic(lines.map((l) => l.text).join(' ')) : id
}

export interface ReadingRequest {
  id: number
  lang: string
  lines: string[]
}
type Readings = (ReadingRange[] | null)[]
export type ReadingReply = { id: number; out: Readings } | { id: number; error: string }
interface Pending {
  resolve: (readings: Readings) => void
  reject: (reason: Error) => void
}
const dictionaryLifetimeMs = 120_000

export function createReader(workerEntry = new URL('./worker.js', import.meta.url)) {
  let worker: Worker | undefined,
    requestId = 0,
    timer: NodeJS.Timeout | undefined
  const waiting = new Map<number, Pending>()

  function discard(current: Worker, error: Error) {
    // A terminating worker can exit after the replacement started.
    if (current !== worker) return
    clearTimeout(timer)
    worker = undefined
    for (const pending of waiting.values()) pending.reject(error)
    waiting.clear()
  }
  function start() {
    const current = new Worker(workerEntry)
    current.on('message', (message: ReadingReply) => {
      const job = waiting.get(message.id)
      waiting.delete(message.id)
      if ('error' in message) job?.reject(new Error(message.error))
      else job?.resolve(message.out)
    })
    current.on('error', (error) => discard(current, error))
    current.on('exit', () => discard(current, new Error('Reading worker exited')))
    current.unref()
    return current
  }
  function stop() {
    if (!worker) return
    const current = worker
    discard(current, new Error('Reading worker stopped'))
    return current.terminate()
  }
  function spellOut(lines: TextLine[], lang: string) {
    const current = (worker ??= start())
    clearTimeout(timer)
    timer = setTimeout(stop, dictionaryLifetimeMs)
    timer.unref()
    const request: ReadingRequest = { id: ++requestId, lang, lines: lines.map((line) => line.text) }
    return new Promise<Readings>((resolve, reject) => {
      waiting.set(request.id, { resolve, reject })
      current.postMessage(request)
    })
  }
  return { spellOut, stop }
}
export const { spellOut } = createReader()
