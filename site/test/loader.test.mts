import assert from 'node:assert/strict'
import test from 'node:test'
import { loadView } from '../src/loader.ts'

test('a pending view never opens after its canvas was evicted', async () => {
  const slot = { gone: false }
  const pending = Promise.withResolvers<string>()
  const loaded = loadView(
    pending.promise,
    slot,
    () => assert.fail('opened'),
    () => assert.fail('failed'),
  )
  slot.gone = true
  pending.resolve('dive')
  await loaded
})

test('a rejected import or failed renderer setup invokes recovery', async () => {
  const reasons: unknown[] = []
  const fail = (reason: unknown) => reasons.push(reason)
  const missing = new Error('missing chunk')
  const broken = new Error('shader failed')
  await loadView(Promise.reject(missing), {}, () => assert.fail('opened'), fail)
  await loadView(
    Promise.resolve('prism'),
    {},
    () => {
      throw broken
    },
    fail,
  )
  assert.deepEqual(reasons, [missing, broken])
})
