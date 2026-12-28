import test from 'node:test'
import assert from 'node:assert/strict'
import { ink, letters, place } from '../src/stage/looks/kit.js'
import { frameFor } from '../src/stage/looks/frame.js'
import { inks } from '../src/stage/kinetic/ink.js'
import { score } from '../src/stage/kinetic/score.js'

// A page that knows where each letter lands on it. In its typeface some pairs stand closer together, as in the real one.
const close = new Set(['AY', 'AV', 'AW', 'AT', 'LO', 'LY', 'TA', 'TO', 'VA', 'WA', 'YO'])
const wide = (text, tracking) => Array.from(text).reduce((x, s, i, all) => x + 60 + tracking - (close.has((all[i - 1] + s).toUpperCase()) ? 14 : 0), 0)
function page(width, height, drawn) {
  let now = [1, 0, 0, 1, 0, 0]
  const kept = [], tracking = () => parseFloat(ctx.letterSpacing) || 0
  const then = ([a, b, c, d, e, f]) => { const m = now; now = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]] }
  const ctx = new Proxy({
    canvas: { width, height }, globalAlpha: 1, letterSpacing: '0px',
    measureText: s => ({ width: wide(s, tracking()), actualBoundingBoxLeft: 0, actualBoundingBoxRight: wide(s, tracking()), actualBoundingBoxAscent: 90, actualBoundingBoxDescent: 0 }),
    // Inside a letter there is always ink.
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    save: () => kept.push([now, ctx.globalAlpha, ctx.letterSpacing]),
    restore: () => { [now, ctx.globalAlpha, ctx.letterSpacing] = kept.pop() },
    setTransform: (...m) => { now = m }, transform: (...m) => then(m),
    translate: (x, y) => then([1, 0, 0, 1, x, y]), scale: (x, y) => then([x, 0, 0, y, 0, 0]),
    rotate: r => then([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
    fillText(text, x, y) {
      let before = ''
      for (const s of text) {
        before += s
        const at = x + wide(before, tracking()) - wide(s, tracking()) / 2
        if (s.trim() && ctx.globalAlpha > .3) drawn?.push({ s, x: now[0] * at + now[2] * y + now[4], y: now[1] * at + now[3] * y + now[5], size: Math.hypot(now[0], now[1]) })
      }
    },
  }, { get: (o, k) => k in o ? o[k] : () => {} })
  return { width, height, getContext: () => ctx }
}
function fake(t) {
  const { OffscreenCanvas, Path2D } = globalThis
  globalThis.OffscreenCanvas = class { constructor(w, h) { return page(w, h) } }
  globalThis.Path2D = class {}
  t.after(() => { Object.assign(globalThis, { OffscreenCanvas, Path2D }) })
}

/** Plays a song and returns every letter that was in place and then jumped, out of how many it followed. */
async function jumps(name, key, dur, lines) {
  const { open } = await import(`../src/stage/looks/${name}.js`)
  const drawn = [], canvas = page(1280, 720, drawn), look = open(canvas), found = [], frames = []
  const record = score({ key, name: 'Soundcheck', artist: 'Aloud', dur, vocals: [], lines })
  look.song(record)
  // A word is hit as it is sung, and that is meant to be sudden.
  const hits = lines.flatMap(l => l.words ?? []).map(w => w.t)
  let followed = 0
  for (let i = 0; i < record.dur * 60; i++) {
    const t = i / 60
    drawn.length = 0
    look.draw(frameFor(record, inks(1, null), canvas, t, t - 1 / 60))
    frames.push({ t, all: drawn.slice(), says: drawn.map(d => d.s).join('') })
    const last = frames.slice(-7)
    // Only while the same letters are up, and have been for a moment.
    if (last.length < 7 || !drawn.length || last.some(f => f.says !== last[0].says)) continue
    if (hits.some(at => at > last[4].t - 1e-6 && at < last[5].t + 1e-6)) continue
    last[3].all.forEach((q, n) => {
      const step = k => [last[k].all[n].x - last[k - 1].all[n].x, last[k].all[n].y - last[k - 1].all[n].y]
      const [a, b, c] = [step(4), step(5), step(6)], far = Math.hypot(b[0] - (a[0] + c[0]) / 2, b[1] - (a[1] + c[1]) / 2)
      if (q.size < .3) return
      followed++
      // Real movement gets going and slows down. A jump is over in one frame, with nothing before or after it.
      if (far > 1 && far > 3 * Math.max(Math.hypot(...a), Math.hypot(...c))) found.push(`${q.s} by ${far.toFixed(1)}px at ${last[5].t.toFixed(2)}s`)
    })
  }
  look.close()
  return { found, followed }
}
const line = (text, t, end) => ({ text, t, end })
// The words of a line, evenly spread, up to a moment before its end.
const sung = (text, t, end, rest) => {
  const all = text.split(' '), beat = (end - rest - t) / Math.max(1, all.length - 1)
  return { text, t, end, words: all.map((s, i) => ({ text: s, t: t + i * beat, end: t + i * beat + .1, release: t + i * beat + .1 })) }
}

test('a word in letters stands exactly where the whole word does', t => {
  fake(t)
  const drawn = [], ctx = page(1280, 720, drawn).getContext(), at = () => drawn.splice(0).map(d => [d.s, Math.round(d.x * 1e3), Math.round(d.y * 1e3)])
  for (const text of ['PLAY LOUD TOMORROW', 'Way to Valley', '東京 タワー']) {
    const { pieces } = place(ctx, line(text, 0, 2), { x: 40, y: 40, w: 1200, h: 640 })
    pieces.forEach(p => ink(ctx, p))
    const whole = at()
    pieces.flatMap(p => letters(ctx, p)).forEach(p => ink(ctx, p))
    assert.deepEqual(at(), whole)
  }
})

// Prism has the same moves, painted by the graphics card.
test('in Paper no letter jumps once it is in place', async t => {
  fake(t)
  const says = ['play it louder', 'always away', 'today you stay', 'low valley water'], all = []
  for (let key = 0; key < 8; key++) {
    const plain = says.map((s, i) => line(s, .5 + i * 3, 3.5 + i * 3)), words = says.map((s, i) => sung(s, .5 + i * 3, 3.5 + i * 3, 1.4))
    for (const lines of [plain, words]) {
      const { found, followed } = await jumps('paper', 'settle' + key, 13, lines)
      assert.ok(followed > 2000)
      all.push(...found)
    }
  }
  assert.deepEqual(all, [])
})

test('in Dive the last word does not jump when the camera lets go', async t => {
  fake(t)
  const says = ['keep it warm', 'the kettle sings', 'leave a light on', 'walk me home', 'nobody is asleep'], all = []
  for (let key = 0; key < 8; key++) {
    const { found, followed } = await jumps('dive', 'settle' + key, 9, says.map((s, i) => sung(s, .5 + i * 1.5, 2 + i * 1.5, .3)))
    assert.ok(followed > 2000)
    all.push(...found)
  }
  assert.deepEqual(all, [])
})
