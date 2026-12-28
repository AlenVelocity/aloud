// Sign only a complete pair of stable archives built with Aloud's pinned key.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { offer, stable } from '../src/main/updates/release.js'

const pem =
  process.env.ALOUD_UPDATE_KEY || readFileSync(path.join(homedir(), '.config/aloud-release/update-key.pem'))
const key = createPrivateKey(pem)
const pub = readFileSync('build/update.pub', 'utf8').replaceAll('\r\n', '\n')
if (
  key.asymmetricKeyType !== 'ed25519' ||
  createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString().trim() !== pub.trim()
)
  throw new Error('The release key does not match build/update.pub')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
if (!stable.test(version)) throw new Error('Expected a stable version')
const sums = readFileSync('dist/SHA256SUMS', 'utf8')
const expected =
  ['mac-arm64', 'windows-x64']
    .map((target) => {
      const file = `Aloud-${version}-${target}.zip`
      const hash = createHash('sha256')
        .update(readFileSync('dist/' + file))
        .digest('hex')
      return `${hash}  ${file}`
    })
    .sort()
    .join('\n') + '\n'
if (sums !== expected) throw new Error('Release files do not match SHA256SUMS')
const signature = sign(null, Buffer.from(sums), key).toString('base64')
const json = JSON.stringify({ sums, signature })
if (offer(json, pub, '0.0.0', 'mac-arm64')?.version !== version) throw new Error('Invalid release')
writeFileSync('dist/updates.json', json)
