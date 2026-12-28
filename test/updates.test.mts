import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { archive, latest, offer, target } from '../src/main/updates/release.js'
import { updates } from '../src/main/updates/index.js'
import { isPageMessage } from '../src/main/messages.js'
import type { Update } from '../src/shared/ipc.js'

const pair = generateKeyPairSync('ed25519')
const key = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
const digest = createHash('sha256').update('fixture').digest('hex')
const sums = `${digest}  Aloud-0.10.0-mac-arm64.zip\n${digest}  Aloud-0.10.0-windows-x64.zip\n`
function signed(text: string) {
  return JSON.stringify({
    sums: text,
    signature: sign(null, Buffer.from(text), pair.privateKey).toString('base64'),
  })
}
const feed = signed(sums)
const release = { version: '0.10.0', file: 'Aloud-0.10.0-windows-x64.zip', sha256: digest }

test('only a newer stable release for this machine is offered', () => {
  assert.equal(target('darwin', 'arm64'), 'mac-arm64')
  assert.equal(target('darwin', 'x64'), undefined)
  assert.equal(target('win32', 'x64'), 'windows-x64')
  assert.equal(target('linux', 'x64'), undefined)
  assert.deepEqual(offer(feed, key, '0.9.9', 'windows-x64'), release)
  assert.equal(offer(feed, key, '0.9.9', 'mac-arm64')?.file, 'Aloud-0.10.0-mac-arm64.zip')
  for (const current of ['0.10.0', '0.10.1', '1.0.0', '0.2.0-dev'])
    assert.equal(offer(feed, key, current, 'windows-x64'), undefined)
})

test('reject altered signatures and malformed, mixed or partial releases', () => {
  for (const json of [
    feed.replace('0.10', '1.10'),
    '{}',
    signed(sums.split('\n')[0]),
    signed(sums.replace('0.10.0', '0.9.0')),
    signed(sums.replaceAll('0.10.0', '0.11.0-beta')),
    signed(sums.replace('windows-x64', 'windows-../x64')),
  ])
    assert.throws(() => offer(json, key, '0.2.0', 'windows-x64'))
  assert.ok(isPageMessage(['update', 'approve']))
  assert.ok(!isPageMessage(['update', 'approve', 'some-url']))
  assert.ok(!isPageMessage(['update', { download: 'anything' }]))
})

test('one check per launch, no download until approved, Later lasts across reloads', async () => {
  for (const later of [true, false]) {
    const events: Update[] = []
    let checks = 0,
      applied = 0,
      quits = 0
    const updater = updates(
      '0.2.0',
      key,
      (s) => events.push(s),
      () => quits++,
      async () => {
        checks++
        return release
      },
      async (r, _, __, progress) => {
        assert.deepEqual(r, release)
        applied++
        progress(50)
        progress(100)
      },
      'windows-x64',
    )
    await updater.approve()
    await Promise.all([updater.ready(), updater.ready()])
    assert.equal(checks, 1)
    assert.deepEqual(events, [{ state: 'available', version: release.version }])
    assert.equal(applied, 0)
    if (later) updater.later()
    await updater.ready()
    await Promise.all([updater.approve(), updater.approve()])
    assert.equal(applied, later ? 0 : 1)
    assert.equal(quits, applied)
    assert.equal(events.at(-1)?.state, later ? 'hidden' : 'installing')
  }
})

test('download locations are fixed and a corrupt archive never passes verification', async (t) => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'aloud-test-'))
  t.after(() => rm(temp, { force: true, recursive: true }))
  const signal = new AbortController().signal
  const urls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url)
    return new Response(urls.length === 1 ? feed : urls.length === 2 ? 'fixture' : 'damaged')
  })
  assert.deepEqual(await latest(key, '0.2.0', 'windows-x64', signal), release)
  await archive(release, path.join(temp, 'ok'), signal, () => {})
  assert.equal(await readFile(path.join(temp, 'ok'), 'utf8'), 'fixture')
  await assert.rejects(
    archive(release, path.join(temp, 'bad'), signal, () => {}),
    /checksum/,
  )
  assert.deepEqual(urls.slice(0, 2), [
    'https://github.com/AlenVelocity/aloud/releases/latest/download/updates.json',
    'https://github.com/AlenVelocity/aloud/releases/download/v0.10.0/Aloud-0.10.0-windows-x64.zip',
  ])
})

test('offline discovery stays quiet and a failed install never quits the app', async (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const offline of [true, false]) {
    const states: Update[] = []
    let quit = false
    const updater = updates(
      '0.2.0',
      key,
      (s) => states.push(s),
      () => {
        quit = true
      },
      async () => {
        if (offline) throw Error('offline')
        return release
      },
      async () => {
        throw Error('locked')
      },
      'windows-x64',
    )
    await updater.ready()
    await updater.approve()
    assert.equal(quit, false)
    assert.equal(states.at(-1)?.state, offline ? undefined : 'failed')
  }
})
