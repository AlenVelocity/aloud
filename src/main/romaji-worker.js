import { parentPort } from 'node:worker_threads'
import { createRequire } from 'node:module'
import path from 'node:path'
import { romaji } from './romaji-table.js'
import { isCJ } from '../shared/text.js'
const need = createRequire(import.meta.url), kuromoji = need('kuromoji'), dic = path.join(path.dirname(need.resolve('kuromoji/package.json')), 'dict')
let ready; const get = () => (ready ??= new Promise((ok, no) => kuromoji.builder({ dicPath: dic }).build((e, t) => (e ? no(e) : ok(t)))))
parentPort.on('message', async ({ id, lines }) => { try { const t = await get(); parentPort.postMessage({ id, out: lines.map(l => (isCJ(l) ? romaji(t.tokenize(l)) : null)) }) } catch (e) { parentPort.postMessage({ id, error: String(e) }) } })
