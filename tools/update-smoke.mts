// Exercise two disposable packaged copies, including the real restart. No production key,
// network, media player or normal profile. Run after npm run build on the target OS.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const mac = process.platform === 'darwin'
const rollback = process.argv.includes('--rollback')
const work = mkdtempSync(path.join(tmpdir(), "Aloud's test & update-"))
const dir = mac ? 'Aloud-darwin-arm64' : 'Aloud-win32-x64'
const folder = path.join(work, dir, mac ? 'Aloud.app' : '')
const resources = path.join(folder, mac ? 'Contents/Resources' : 'resources')
const main = path.join(resources, 'app/.compiled/src/main/main.js')
const manifest = path.join(resources, 'app/package.json')
const exe = path.join(folder, mac ? 'Contents/MacOS/Aloud' : 'Aloud.exe')
const profile = path.join(work, 'profile')
const result = path.join(work, 'result')
const zip = path.join(work, 'release.zip')
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const pub = publicKey.export({ type: 'spki', format: 'pem' })
mkdirSync(profile)
writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ shortcut: '', wild: 14 }))
const env = { ...process.env, ALOUD_PACK_OUT: work, ALOUD_PLAYER: mac ? 'cat' : 'more', ALOUD_APPLE: work }
Reflect.deleteProperty(env, 'ELECTRON_RUN_AS_NODE')
execFileSync(process.execPath, ['.compiled/tools/pack.mjs', process.platform, mac ? 'arm64' : 'x64'], {
  env,
  stdio: 'inherit',
})
const original = readFileSync(main, 'utf8')
const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
writeFileSync(path.join(resources, 'update.pub'), pub)
if (!mac) {
  const files = path.join(resources, 'aloud-files.json')
  writeFileSync(files, JSON.stringify([...JSON.parse(readFileSync(files, 'utf8')), 'resources/update.pub']))
}
function fixture(version: string, code: string) {
  writeFileSync(manifest, JSON.stringify({ ...pkg, version }))
  writeFileSync(main, code)
  if (mac) execFileSync('codesign', ['--force', '--deep', '--sign', '-', folder])
}
fixture(
  '1.0.1',
  `
  import { app } from 'electron'
  import fs from 'node:fs'
  app.setPath('userData', ${JSON.stringify(profile)})
  app.whenReady().then(() => {
    if (${rollback}) return app.exit(7)
    fs.writeFileSync(${JSON.stringify(result)}, app.getVersion())
    app.quit()
  })
`,
)
if (mac) execFileSync('ditto', ['-c', '-k', '--norsrc', '--noextattr', '--keepParent', folder, zip])
else execFileSync('tar', ['-a', '-c', '-f', zip, '-C', work, dir])
const digest = createHash('sha256').update(readFileSync(zip)).digest('hex')
const sums = ['mac-arm64', 'windows-x64'].map((t) => `${digest}  Aloud-1.0.1-${t}.zip\n`).join('')
const feed = JSON.stringify({ sums, signature: sign(null, Buffer.from(sums), privateKey).toString('base64') })
fixture(
  '1.0.0',
  `
  app.setPath('userData', ${JSON.stringify(profile)})
  if (process.env.ALOUD_UPDATE_FAILED) {
    fs.writeFileSync(${JSON.stringify(result)}, app.getVersion())
    app.exit(0)
  }
  globalThis.fetch = async url => {
    if (url.endsWith('/updates.json')) return new Response(${JSON.stringify(feed)})
    if (url.endsWith('/Aloud-1.0.1-${mac ? 'mac-arm64' : 'windows-x64'}.zip')) return new Response(fs.readFileSync(${JSON.stringify(zip)}))
    throw Error('Unexpected request')
  }
  app.on('browser-window-created', (_, win) => {
    win.webContents.once('did-finish-load', async () => {
      const wc = win.webContents
      const label = await wc.executeJavaScript(\`new Promise(resolve => {
        const timer = setInterval(() => {
          if (!document.getElementById('update').hidden) {
            clearInterval(timer)
            resolve(document.getElementById('updateText').textContent)
          }
        }, 100)
      })\`)
      console.log('Offer:', label)
      if (label !== 'Aloud 1.0.1 is available') return app.exit(2)
      await wc.executeJavaScript("window.aloud.say('update', 'approve')")
    })
  })
  ${original}
`,
)
const child = spawn(exe, ['--data=' + profile, '--quiet', '--enable-unsafe-swiftshader'], {
  cwd: work,
  env,
  stdio: 'inherit',
  windowsHide: true,
})
for (let i = 0; i < 450 && !existsSync(result); i++) await delay(200)
if (!existsSync(result)) {
  child.kill()
  throw new Error('Update did not relaunch. Inspect ' + work)
}
assert.equal(readFileSync(result, 'utf8'), rollback ? '1.0.0' : '1.0.1')
assert.equal(JSON.parse(readFileSync(path.join(profile, 'settings.json'), 'utf8')).wild, 14)
await delay(5500)
rmSync(work, { recursive: true, force: true, maxRetries: 3 })
console.log(rollback ? 'Restored 1.0.0 after launch failed.' : 'Updated to 1.0.1 and kept settings.')
