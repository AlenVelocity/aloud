// Romaji is worked out on this computer, off the main thread. The dictionary is only in memory while it is used.
import { Worker } from 'node:worker_threads'
let w = null, n = 0, timer = 0; const waiting = new Map()
export function addRomaji(lines) {
  if (!w) {
    w = new Worker(new URL('./romaji-worker.js', import.meta.url)); w.unref()
    w.on('message', m => { const f = waiting.get(m.id); waiting.delete(m.id); m.error ? f?.no(new Error(m.error)) : f?.ok(m.out) })
    w.on('error', e => { for (const f of waiting.values()) f.no(e); waiting.clear(); w = null })
  }
  clearTimeout(timer); timer = setTimeout(() => { w?.terminate(); w = null }, 120000); timer.unref?.()
  return new Promise((ok, no) => { waiting.set(++n, { ok, no }); w.postMessage({ id: n, lines: lines.map(l => l.text) }) })
}
