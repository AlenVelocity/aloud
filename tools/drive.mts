// Run npm run drive -- "<expression>" or "shot out.png" with --remote-debugging-port=9333.
import fs from 'node:fs'
import { object } from '../src/main/lyrics/values.js'

interface Reply {
  result?: {
    exceptionDetails?: { exception?: { description?: string } }
    result?: { value?: unknown }
    data?: string
  }
}
const list: unknown = await (await fetch('http://127.0.0.1:9333/json')).json()
if (!Array.isArray(list)) throw new Error('No debugging targets')
const target: unknown = list.find((x) => object(x) && typeof x.url === 'string' && x.url.startsWith('aloud:'))
if (!object(target) || typeof target.webSocketDebuggerUrl !== 'string') throw new Error('No Aloud page')
const ws = new WebSocket(target.webSocketDebuggerUrl)
let nextId = 0
const pending = new Map<number, (reply: Reply) => void>()
ws.onmessage = (e) => {
  const message: unknown = JSON.parse(String(e.data))
  if (!object(message) || typeof message.id !== 'number') return
  const resolve = pending.get(message.id)
  pending.delete(message.id)
  const result = message.result
  if (!object(result)) return resolve?.({})
  const details = result.exceptionDetails
  const description =
    object(details) && object(details.exception) && typeof details.exception.description === 'string'
      ? details.exception.description
      : ''
  resolve?.({
    result: {
      data: typeof result.data === 'string' ? result.data : undefined,
      result: object(result.result) ? { value: result.result.value } : undefined,
      exceptionDetails: details ? { exception: { description } } : undefined,
    },
  })
}
await new Promise((resolve, reject) => {
  ws.onopen = resolve
  ws.onerror = reject
})
export const send = (method: string, params: Record<string, unknown> = {}) =>
  new Promise<Reply>((resolve) => {
    pending.set(++nextId, resolve)
    ws.send(JSON.stringify({ id: nextId, method, params }))
  })
export async function run(expression: string) {
  const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  return result?.exceptionDetails
    ? 'ERR ' + (result.exceptionDetails.exception?.description || '')
    : result?.result?.value
}
export async function shot(out: string) {
  const image = (await send('Page.captureScreenshot', { format: 'png' })).result?.data
  if (!image) throw new Error('Screenshot failed')
  fs.writeFileSync(out, Buffer.from(image, 'base64'))
}
if (process.argv[1]?.endsWith('drive.mjs')) {
  const [action, file] = process.argv.slice(2)
  if (action === 'shot') await shot(file)
  else console.log(JSON.stringify(await run(action)))
  ws.close()
}
