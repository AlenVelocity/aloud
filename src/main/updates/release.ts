import { createHash, verify } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'

const releases = 'https://github.com/AlenVelocity/aloud/releases'
const maxArchive = 512 * 1024 * 1024
export const stable = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
export type Target = 'mac-arm64' | 'windows-x64'
export interface Release {
  version: string
  file: string
  sha256: string
}

export function target(platform: string, arch: string): Target | undefined {
  if (platform === 'darwin' && arch === 'arm64') return 'mac-arm64'
  if (platform === 'win32' && arch === 'x64') return 'windows-x64'
}

// Sign the exact bytes of SHA256SUMS. The filename binds each digest to its platform and version.
// No executable path, command or URL comes from the feed.
export function offer(
  json: string,
  publicKey: string,
  current: string,
  forTarget: Target,
): Release | undefined {
  const { sums, signature } = JSON.parse(json)
  if (
    typeof sums !== 'string' ||
    typeof signature !== 'string' ||
    !verify(null, Buffer.from(sums), publicKey, Buffer.from(signature, 'base64'))
  )
    throw new Error('Invalid update signature')
  const lines = sums.trimEnd().split('\n')
  const version = lines[0]?.match(/^[0-9a-f]{64}  Aloud-([\d.]+)-/)?.[1]
  if (!version || !stable.test(version) || lines.length !== 2) throw new Error('Invalid release')
  let result: Release | undefined
  for (const platform of ['mac-arm64', 'windows-x64'] as const) {
    const file = `Aloud-${version}-${platform}.zip`
    const sha256 = lines.find((line) => line.slice(64) === '  ' + file)?.slice(0, 64)
    if (!sha256 || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Incomplete release')
    if (platform === forTarget) result = { version, file, sha256 }
  }
  if (!stable.test(current)) return
  const installed = current.split('.').map(Number)
  const difference = version
    .split('.')
    .map((n, i) => Number(n) - installed[i])
    .find(Boolean)
  if (difference && difference > 0) return result
}

async function* download(
  url: string,
  limit: number,
  timeout: number,
  signal: AbortSignal,
  progress?: (percent: number) => void,
) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) })
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`)
  const total = Number(response.headers.get('content-length'))
  let bytes = 0,
    last = 0
  const reader = response.body.getReader()
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read()
      if (done) break
      bytes += chunk.length
      if (bytes > limit) throw new Error('Download too large')
      const percent = Math.min(100, Math.floor((bytes * 100) / total))
      if (total > 0 && percent > last) progress?.((last = percent))
      yield chunk
    }
  } finally {
    await reader.cancel()
  }
}

export async function latest(publicKey: string, current: string, platform: Target, signal: AbortSignal) {
  const chunks = []
  for await (const chunk of download(`${releases}/latest/download/updates.json`, 4096, 12_000, signal))
    chunks.push(chunk)
  return offer(Buffer.concat(chunks).toString(), publicKey, current, platform)
}

export async function archive(
  release: Release,
  dest: string,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  const url = `${releases}/download/v${release.version}/${release.file}`
  const hash = createHash('sha256')
  async function* checked() {
    for await (const chunk of download(url, maxArchive, 15 * 60_000, signal, progress)) {
      hash.update(chunk)
      yield chunk
    }
  }
  await pipeline(checked(), createWriteStream(dest, { flags: 'wx' }), { signal })
  if (hash.digest('hex') !== release.sha256) throw new Error('Update checksum mismatch')
}
