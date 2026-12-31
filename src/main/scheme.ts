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
/** own: folders under a name. one: single files under a name, by what comes after it. */
export function serve(
  own: Record<string, string> = {},
  one: Record<string, (id: string) => string | null> = {},
) {
  protocol.handle('aloud', (req) => {
    let [, place, ...rest] = decodeURIComponent(new URL(req.url).pathname).split('/')
    const file = rest.join('/')
    if (Object.hasOwn(one, place)) {
      const only = one[place](file)
      return only ? net.fetch(pathToFileURL(only).href) : new Response('', { status: 404 })
    }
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
