import { execFile } from 'node:child_process'
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { archive, type Release } from './release.js'
import { swap } from './swap.js'

const run = promisify(execFile)
const mac = process.platform === 'darwin'
const unpacker = mac
  ? '/usr/bin/ditto'
  : path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/tar.exe')
const resources = mac ? 'Contents/Resources' : 'resources'

export async function checkFolder(folder: string) {
  if (mac) {
    if (!folder.endsWith('.app') || folder.includes('/AppTranslocation/'))
      throw new Error('Move Aloud to Applications')
    return
  }
  // People can unzip the portable build into an existing directory. Never replace a shared folder.
  const inventory: string[] = JSON.parse(
    await readFile(path.join(folder, 'resources/aloud-files.json'), 'utf8'),
  )
  const shipped = new Set(inventory)
  for (const file of await readdir(folder, { recursive: true })) {
    if (!shipped.has(file.replaceAll('\\', '/'))) throw new Error('Other files in the Aloud folder')
  }
}

export async function unpack(work: string, release: Release, publicKey: string, signal: AbortSignal) {
  const zip = path.join(work, 'download.zip')
  await run(unpacker, mac ? ['-x', '-k', zip, work] : ['-xf', zip, '-C', work], { signal, windowsHide: true })
  const next = path.join(work, mac ? 'Aloud.app' : 'Aloud-win32-x64')
  const root = path.join(next, resources)
  const pkg = JSON.parse(await readFile(path.join(root, 'app/package.json'), 'utf8'))
  if (
    pkg.name !== 'aloud' ||
    pkg.version !== release.version ||
    (await readFile(path.join(root, 'update.pub'), 'utf8')).replaceAll('\r', '').trim() !==
      publicKey.replaceAll('\r', '').trim()
  )
    throw new Error('Unexpected update contents')
  await access(path.join(next, mac ? 'Contents/MacOS/Aloud' : 'Aloud.exe'))
  await access(path.join(root, 'app/.compiled/src/main/main.js'))
  await access(path.join(root, 'app/players/bin', mac ? 'player-mac' : 'player-windows.exe'))
  if (!mac) await checkFolder(next)
  if (mac) await run('/usr/bin/codesign', ['--verify', '--deep', next], { signal })
  await rm(zip)
}

export async function install(
  release: Release,
  publicKey: string,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  const folder = path.resolve(path.dirname(process.execPath), mac ? '../..' : '.')
  await checkFolder(folder)
  const work = await mkdtemp(path.join(path.dirname(folder), '.aloud-update-'))
  try {
    await archive(release, path.join(work, 'download.zip'), signal, progress)
    progress(100)
    await unpack(work, release, publicKey, signal)
    await checkFolder(folder)
    await swap(work, folder, signal)
  } catch (e) {
    await rm(work, { recursive: true, force: true, maxRetries: 3 })
    throw e
  }
}
