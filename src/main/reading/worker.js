// Spells lines out in Latin letters, each by its own rules. Everything happens
// on this computer, away from the main thread.
import { parentPort } from 'node:worker_threads'
import { scriptIn } from '../../shared/script.js'
import { read, teach } from './read.js'
import { createRequire } from 'node:module'
import path from 'node:path'

const need = createRequire(import.meta.url)
let japanese, mandarin, cantonese
const dictionaries = {
  ja: () => japanese ??= new Promise((ok, no) => {
    const dicPath = path.join(path.dirname(need.resolve('kuromoji/package.json')), 'dict')
    need('kuromoji').builder({ dicPath }).build((e, t) => e ? no(e) : ok(t))
  }).then(t => teach('ja', s => t.tokenize(s))),
  zh: () => mandarin ??= import('pinyin-pro').then(m => teach('zh', s => m.pinyin(s, { type: 'array' }))),
  yue: () => cantonese ??= import('to-jyutping').then(m => teach('yue', s => m.getJyutpingList(s).map(([, sound]) => sound?.replace(/\d/g, '') ?? ''))),
}
parentPort.on('message', async ({ id, lines, lang }) => {
  try {
    // A line of Japanese in a Korean song is still Japanese.
    const each = lines.map(l => { const s = scriptIn(l); return s === 'ja' || s === 'zh' && !/^(ja|zh|yue)$/.test(lang) ? s : lang })
    for (const l of new Set(each)) await dictionaries[l]?.()
    parentPort.postMessage({ id, out: lines.map((l, i) => read(l, each[i])) })
  } catch (e) { parentPort.postMessage({ id, error: String(e) }) }
})
