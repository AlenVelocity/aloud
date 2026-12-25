// Talks to a running Aloud that was started with --remote-debugging-port=9333. node tools/drive.mjs "<javascript>" or node tools/drive.mjs shot out.png
import fs from 'node:fs'
const list = await (await fetch('http://127.0.0.1:9333/json')).json(), ws = new WebSocket(list.find(x => x.url.startsWith('aloud:')).webSocketDebuggerUrl); let n = 0; const wait = new Map()
ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m) }; await new Promise(r => (ws.onopen = r))
export const send = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })) })
export const run = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.result?.exceptionDetails ? 'ERR ' + (r.result.exceptionDetails.exception?.description || '') : r.result?.result?.value }
export const shot = async out => fs.writeFileSync(out, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
if (process.argv[1]?.endsWith('drive.mjs')) { const [a, b] = process.argv.slice(2); if (a === 'shot') await shot(b); else console.log(JSON.stringify(await run(a))); ws.close() }
