// The page is served from the app itself, never from the network.
import { protocol, net } from 'electron'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
export const COMPILED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const ROOT = path.dirname(COMPILED)
const PLACES: Record<string, string> = {
  page: 'src/page',
  stage: 'src/stage',
  shared: 'src/shared',
  fonts: 'fonts',
  tools: 'tools',
  lib: 'node_modules',
}
export const declare = () =>
  protocol.registerSchemesAsPrivileged([
    { scheme: 'aloud', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ])
export function serve(own: Record<string, string> = {}) {
  protocol.handle('aloud', (req) => {
    let [, place, ...rest] = decodeURIComponent(new URL(req.url).pathname).split('/')
    const file = rest.join('/')
    const root = place === 'lib' || place === 'fonts' ? ROOT : COMPILED
    const base = Object.hasOwn(own, place)
      ? own[place]
      : Object.hasOwn(PLACES, place)
        ? path.join(root, PLACES[place])
        : undefined
    if (!base) return new Response('', { status: 404 })
    const full = path.join(base, place === 'lib' ? file.replace(/^budoux\//, 'budoux/module/') : file)
    if (!full.startsWith(base + path.sep)) return new Response('', { status: 403 })
    return net.fetch(pathToFileURL(full).href)
  })
}
