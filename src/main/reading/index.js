// The page can ask for any song spelled out in Latin letters. A worker does it, and its dictionaries are only in memory while they are used.
import { Worker } from 'node:worker_threads'
import { scriptOf } from '../../shared/script.js'
import { slavic } from './letters.js'

// Written only in Cantonese. Songs from Hong Kong often don't use them, so the record can say so too.
const CANTONESE = /[嘅咗哋喺冇嚟啲嗰佢唔咁乜嘢啱咩噉嗌攞瞓]/u
export function tongueOf({ lines, lang }) {
  const { id } = scriptOf(lines)
  if (id === 'zh') return lang === 'yue' || lines.filter(l => CANTONESE.test(l.text)).length > 1 ? 'yue' : 'zh'
  return id === 'cyrl' ? 'cyrl-' + slavic(lines.map(l => l.text).join(' ')) : id
}

let w = null, n = 0, timer = 0; const waiting = new Map()
export function spellOut(lines, lang) {
  if (!w) {
    w = new Worker(new URL('./worker.js', import.meta.url))
    w.on('message', m => { const f = waiting.get(m.id); waiting.delete(m.id); m.error ? f?.no(new Error(m.error)) : f?.ok(m.out) })
    w.on('error', e => { for (const f of waiting.values()) f.no(e); waiting.clear(); w = null })
    // Listening holds the program open again, so this comes last.
    w.unref()
  }
  clearTimeout(timer); timer = setTimeout(() => { w?.terminate(); w = null }, 120000); timer.unref?.()
  return new Promise((ok, no) => { waiting.set(++n, { ok, no }); w.postMessage({ id: n, lang, lines: lines.map(l => l.text) }) })
}
