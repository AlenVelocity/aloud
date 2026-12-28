import type { ReadingRequest, ReadingReply } from './index.js'
import type { Tokenizer, IpadicFeatures } from 'kuromoji'
import { parentPort } from 'node:worker_threads'
import { scriptIn } from '../../shared/script.js'
import { read, teach } from './read.js'
import { createRequire } from 'node:module'
import path from 'node:path'

// Spells lines out in Latin letters, each by its own rules. Everything happens
// on this computer, away from the main thread.

function dictionaryFor(line: string, language: string) {
  const script = scriptIn(line)
  if (script === 'ja') return script
  if (script === 'zh' && !/^(ja|zh|yue)$/.test(language)) return script
  return language
}

const need = createRequire(import.meta.url)
let japanese: Promise<void>, mandarin: Promise<void>, cantonese: Promise<void>
const dictionaries: Record<string, () => Promise<void>> = {
  ja: () =>
    (japanese ??= new Promise<Tokenizer<IpadicFeatures>>((ok, no) => {
      const dicPath = path.join(path.dirname(need.resolve('kuromoji/package.json')), 'dict')
      const kuromoji: typeof import('kuromoji') = need('kuromoji')
      kuromoji.builder({ dicPath }).build((e, t) => (e ? no(e) : ok(t)))
    }).then((t) => teach('ja', (s) => t.tokenize(s)))),
  zh: () =>
    (mandarin ??= import('pinyin-pro').then((m) => teach('zh', (s) => m.pinyin(s, { type: 'array' })))),
  yue: () =>
    (cantonese ??= import('to-jyutping').then((m) =>
      teach('yue', (s) => m.getJyutpingList(s).map(([, sound]) => sound?.replace(/\d/g, '') ?? '')),
    )),
}
if (!parentPort) throw new Error('Reading requires a worker thread')
const port = parentPort
const reply = (message: ReadingReply) => port.postMessage(message)
port.on('message', async ({ id, lines, lang }: ReadingRequest) => {
  try {
    // A line of Japanese in a Korean song is still Japanese.
    const each = lines.map((line) => dictionaryFor(line, lang))
    for (const l of new Set(each)) await dictionaries[l]?.()
    reply({ id, out: lines.map((l, i) => read(l, each[i])) })
  } catch (e) {
    reply({ id, error: String(e) })
  }
})
