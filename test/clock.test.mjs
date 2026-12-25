import test from 'node:test'; import assert from 'node:assert/strict'; import { makeClock } from '../src/page/clock.js'
const rig = () => { let n = 1000; const c = makeClock(() => n), go = ms => (n += ms), hear = (pos, state = 'playing') => c.hear({ state, pos, at: n }); return { c, go, hear } }
test('counts on between reports', () => { const { c, go, hear } = rig(); hear(10); go(200); assert.ok(Math.abs(c.time() - 10.2) < 1e-6) })
test('one late report does not make it jump, two do', () => { const { c, go, hear } = rig(); hear(10); go(250); hear(10.25); go(250); hear(40); assert.ok(Math.abs(c.time() - 10.5) < 0.01); go(250); hear(40.25); assert.ok(Math.abs(c.time() - 40.25) < 0.01) })
test('never runs backwards over a small correction', () => { const { c, go, hear } = rig(); hear(10); let last = 0; for (let i = 0; i < 200; i++) { go(8); if (i % 30 === 29) hear(10 + i * 0.008 - (i % 60 ? 0.05 : 0)); const t = c.time(); assert.ok(t >= last - 0.001, `${t} after ${last}`); last = t } })
test('a pause holds still', () => { const { c, go, hear } = rig(); hear(10); go(250); hear(10.25, 'paused'); go(5000); assert.equal(c.time(), 10.25) })
