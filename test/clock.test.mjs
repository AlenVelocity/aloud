import test from 'node:test'; import assert from 'node:assert/strict'; import { makeClock, onThisClock } from '../src/page/clock.js'
const rig = () => { let n = 1000; const c = makeClock(() => n), go = ms => (n += ms), hear = (pos, state = 'playing') => c.hear({ state, pos, at: n }); return { c, go, hear } }
test('counts on between reports', () => { const { c, go, hear } = rig(); hear(10); go(200); assert.ok(Math.abs(c.time() - 10.2) < 1e-6) })
test('one late report does not make it jump, two do', () => { const { c, go, hear } = rig(); hear(10); go(250); hear(10.25); go(250); hear(40); assert.ok(Math.abs(c.time() - 10.5) < 0.01); go(250); hear(40.25); assert.ok(Math.abs(c.time() - 40.25) < 0.01) })
test('never runs backwards over a small correction', () => { const { c, go, hear } = rig(); hear(10); let last = 0; for (let i = 0; i < 200; i++) { go(8); if (i % 30 === 29) hear(10 + i * 0.008 - (i % 60 ? 0.05 : 0)); const t = c.time(); assert.ok(t >= last - 0.001, `${t} after ${last}`); last = t } })
test('a pause holds still', () => { const { c, go, hear } = rig(); hear(10); go(250); hear(10.25, 'paused'); go(5000); assert.equal(c.time(), 10.25) })

test('a seek ignores in-flight reports, then accepts the new position', () => {
  const { c, go, hear } = rig()
  hear(10)
  go(200)
  c.jump(70)
  c.hear({ state: 'playing', pos: 10.1, at: 1100 })
  go(80)
  hear(10.3)
  assert.equal(c.time(), 70.08)
  go(40)
  hear(70.1)
  assert.equal(c.time(), 70.1)
})

test('a refused seek eventually falls back to the player, even while paused', () => {
  const { c, go, hear } = rig()
  hear(20, 'paused')
  c.jump(90)
  go(200)
  hear(20, 'paused')
  assert.equal(c.time(), 90)
  go(250)
  hear(20, 'paused')
  assert.equal(c.time(), 20)
})

test('the dial holds a Windows seek through delayed intermediate slider reports', () => {
  const {c,go,hear} = rig()
  hear(25)
  c.jump(150,1800)
  for (let i = 1; i <= 5; i++) {
    go(250)
    hear(25 + .25*i)
    assert.equal(c.time(),150 + .25*i)
  }
  go(250)
  hear(151.4)
  assert.equal(c.time(),151.4)
})

test('a cold Windows slider can report the exact target after a slow request', () => {
  const {c,go,hear} = rig()
  hear(25)
  c.jump(70,3500)
  go(2200)
  hear(27.2)
  assert.equal(c.time(),72.2)
  hear(70)
  assert.equal(c.time(),70)
})

test('song time survives a computer that slept', t => {
  // On a Mac the page's clock stops during sleep, and the time of day doesn't.
  const real = Date.now, asleep = 3600e3
  t.mock.method(Date, 'now', () => real() + asleep)
  const c = makeClock()
  c.hear({ state: 'playing', pos: 61, at: onThisClock(Date.now() - 200) })
  assert.ok(Math.abs(c.time() - 61.2) < .05, String(c.time()))
})
