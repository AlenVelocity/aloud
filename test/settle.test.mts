import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { loadLook } from '../src/stage/looks/index.js'
import { plan } from '../src/stage/looks/dive-plan.js'
import { ink, letters, place } from '../src/stage/looks/kit.js'
import { frameFor } from '../src/stage/looks/frame.js'
import { inks } from '../src/stage/kinetic/ink.js'
import { score } from '../src/stage/kinetic/score.js'
import type { Line } from '../src/stage/looks/types.js'

interface Mark {
  s: string
  x: number
  y: number
  size: number
}

// A page that knows where each letter lands on it. In its typeface some pairs stand closer together, as in the real one.
const close = new Set(['AY', 'AV', 'AW', 'AT', 'LO', 'LY', 'TA', 'TO', 'VA', 'WA', 'YO'])
const wide = (text: string, tracking: number) =>
  Array.from(text).reduce(
    (x, s, i, all) => x + 60 + tracking - (close.has((all[i - 1] + s).toUpperCase()) ? 14 : 0),
    0,
  )
function page(width: number, height: number, drawn?: Mark[]) {
  let now = [1, 0, 0, 1, 0, 0]
  const kept: [number[], number, string][] = [],
    tracking = () => parseFloat(ctx.letterSpacing) || 0
  const then = ([a, b, c, d, e, f]: number[]) => {
    const m = now
    now = [
      m[0] * a + m[2] * b,
      m[1] * a + m[3] * b,
      m[0] * c + m[2] * d,
      m[1] * c + m[3] * d,
      m[0] * e + m[2] * f + m[4],
      m[1] * e + m[3] * f + m[5],
    ]
  }
  const pen = {
    canvas: { width, height },
    globalAlpha: 1,
    letterSpacing: '0px',
    measureText: (s: string) => ({
      width: wide(s, tracking()),
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: wide(s, tracking()),
      actualBoundingBoxAscent: 90,
      actualBoundingBoxDescent: 0,
    }),
    // Inside a letter there is always ink.
    getImageData: (x: number, y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4).fill(255),
    }),
    createLinearGradient: () => ({ addColorStop() {} }),
    save: () => kept.push([now, ctx.globalAlpha, ctx.letterSpacing]),
    restore: () => {
      ;[now, ctx.globalAlpha, ctx.letterSpacing] = kept.pop()!
    },
    setTransform: (...m: number[]) => {
      now = m
    },
    transform: (...m: number[]) => then(m),
    translate: (x: number, y: number) => then([1, 0, 0, 1, x, y]),
    scale: (x: number, y: number) => then([x, 0, 0, y, 0, 0]),
    rotate: (r: number) => then([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
    fillText(text: string, x: number, y: number) {
      let before = ''
      for (const s of text) {
        before += s
        const at = x + wide(before, tracking()) - wide(s, tracking()) / 2
        if (s.trim() && ctx.globalAlpha > 0.3)
          drawn?.push({
            s,
            x: now[0] * at + now[2] * y + now[4],
            y: now[1] * at + now[3] * y + now[5],
            size: Math.hypot(now[0], now[1]),
          })
      }
    },
  }
  const ctx: typeof pen = new Proxy(pen, { get: (o, k) => (k in o ? Reflect.get(o, k) : () => {}) })
  return { width, height, getContext: () => ctx as unknown as CanvasRenderingContext2D }
}
function fake(t: TestContext) {
  const { OffscreenCanvas, Path2D } = globalThis
  Object.assign(globalThis, {
    OffscreenCanvas: class {
      constructor(w: number, h: number) {
        return page(w, h)
      }
    },
    Path2D: class {},
  })
  t.after(() => {
    Object.assign(globalThis, { OffscreenCanvas, Path2D })
  })
}

/** Plays a song and returns every letter that was in place and then jumped, out of how many it followed. */
async function jumps(name: 'paper' | 'dive' | 'inkwell', key: string, dur: number, lines: Line[]) {
  const { open } = await loadLook(name)
  const drawn: Mark[] = [],
    canvas = page(1280, 720, drawn),
    look = open(canvas as unknown as HTMLCanvasElement)
  const found: string[] = [],
    frames: { t: number; all: Mark[]; says: string }[] = []
  const record = score({ key, name: 'Soundcheck', artist: 'Aloud', dur, vocals: [], lines })
  look.song(record)
  // A word is hit as it is sung, and that is meant to be sudden.
  const hits = lines.flatMap((l) => l.words ?? []).map((w) => w.t)
  let followed = 0
  for (let i = 0; i < record.dur * 60; i++) {
    const t = i / 60
    drawn.length = 0
    look.draw(frameFor(record, inks(1, null), canvas, t, t - 1 / 60))
    frames.push({ t, all: drawn.slice(), says: drawn.map((d) => d.s).join('') })
    const last = frames.slice(-7)
    // Only while the same letters are up, and have been for a moment.
    if (last.length < 7 || !drawn.length || last.some((f) => f.says !== last[0].says)) continue
    if (hits.some((at) => at > last[4].t - 1e-6 && at < last[5].t + 1e-6)) continue
    last[3].all.forEach((q, n) => {
      const step = (k: number) => [
        last[k].all[n].x - last[k - 1].all[n].x,
        last[k].all[n].y - last[k - 1].all[n].y,
      ]
      const [a, b, c] = [step(4), step(5), step(6)],
        far = Math.hypot(b[0] - (a[0] + c[0]) / 2, b[1] - (a[1] + c[1]) / 2)
      if (q.size < 0.3) return
      followed++
      // Real movement gets going and slows down. A jump is over in one frame, with nothing before or after it.
      if (far > 1 && far > 3 * Math.max(Math.hypot(...a), Math.hypot(...c)))
        found.push(`${q.s} by ${far.toFixed(1)}px at ${last[5].t.toFixed(2)}s`)
    })
  }
  look.close()
  return { found, followed }
}
const line = (text: string, t: number, end: number): Line => ({ text, t, end })
// The words of a line, evenly spread, up to a moment before its end.
const sung = (text: string, t: number, end: number, rest: number): Line => {
  const all = text.split(' '),
    beat = (end - rest - t) / Math.max(1, all.length - 1)
  return {
    text,
    t,
    end,
    words: all.map((s, i) => ({
      text: s,
      t: t + i * beat,
      end: t + i * beat + 0.1,
      release: t + i * beat + 0.1,
    })),
  }
}

test('a word in letters stands exactly where the whole word does', (t) => {
  fake(t)
  const drawn: Mark[] = [],
    ctx = page(1280, 720, drawn).getContext(),
    at = () => drawn.splice(0).map((d) => [d.s, Math.round(d.x * 1e3), Math.round(d.y * 1e3)])
  for (const text of ['PLAY LOUD TOMORROW', 'Way to Valley', '東京 タワー']) {
    const { pieces } = place(ctx, line(text, 0, 2), { x: 40, y: 40, w: 1200, h: 640 })
    pieces.forEach((p) => ink(ctx, p))
    const whole = at()
    pieces.flatMap((p) => letters(ctx, p)).forEach((p) => ink(ctx, p))
    assert.deepEqual(at(), whole)
  }
})

// Prism has the same moves, painted by the graphics card.
test('in Paper no letter jumps once it is in place', async (t) => {
  fake(t)
  const says = ['play it louder', 'always away', 'today you stay', 'low valley water'],
    all: string[] = []
  for (let key = 0; key < 8; key++) {
    const plain = says.map((s, i) => line(s, 0.5 + i * 3, 3.5 + i * 3)),
      words = says.map((s, i) => sung(s, 0.5 + i * 3, 3.5 + i * 3, 1.4))
    for (const lines of [plain, words]) {
      const { found, followed } = await jumps('paper', 'settle' + key, 13, lines)
      assert.ok(followed > 2000)
      all.push(...found)
    }
  }
  assert.deepEqual(all, [])
})

test('in Dive the last word does not jump when the camera lets go', async (t) => {
  fake(t)
  const says = ['keep it warm', 'the kettle sings', 'leave a light on', 'walk me home', 'nobody is asleep'],
    all: string[] = []
  for (let key = 0; key < 8; key++) {
    const { found, followed } = await jumps(
      'dive',
      'settle' + key,
      9,
      says.map((s, i) => sung(s, 0.5 + i * 1.5, 2 + i * 1.5, 0.3)),
    )
    assert.ok(followed > 2000)
    all.push(...found)
  }
  assert.deepEqual(all, [])
})

test('with held notes off a lingering voice cannot jerk the camera back into the previous line', async (t) => {
  fake(t)
  const lead = sung('almost home', 0.5, 2.5, 0.7)
  // The next line arrives while the previous singer is still finishing.
  // The camera has only a tenth of a second to move to it.
  lead.words!.at(-1)!.release = 2.5
  const lines = [lead, sung('we go', 2, 3.5, 0.7), line('again', 3.5, 5)]
  const { found, followed } = await jumps('dive', 'overlap', 5, lines)
  assert.ok(followed > 0)
  assert.deepEqual(found, [])
})

test('Dive follows a long note in a narrow picture too, with only the letters that are there', async (t) => {
  fake(t)
  const { open } = await loadLook('dive')
  const mark = (text: string, t: number, end: number) => ({ text, t, end, release: end })
  const lead: Line = {
    text: 'my father',
    t: 1,
    end: 4.4,
    words: [mark('my', 1, 1.4), mark('fa', 1.4, 3), mark('ther', 3, 4.4)],
  }
  const lines = [lead, line('again', 5, 6)]
  const record = score({ key: 'narrow', name: 'Soundcheck', artist: 'Aloud', dur: 7, vocals: [], lines })
  const shot = plan(record).findIndex((s) => s.line.text === lead.text)
  record.diveHolds = new Map([
    [
      shot,
      { motion: 'travel', index: 1, start: 1.4, release: 3, joined: true, returnAt: 3, finish: 3.6 } as const,
    ],
  ])
  const drawnAt = (w: number, h: number, at: number, heldNotes: boolean) => {
    const drawn: Mark[] = [],
      canvas = page(w, h, drawn),
      look = open(canvas as unknown as HTMLCanvasElement)
    look.song(record)
    look.draw(frameFor(record, inks(1, null), canvas, at, at - 1 / 60, { heldNotes }))
    look.close()
    return { says: drawn.map((d) => d.s).join(''), size: Math.max(...drawn.map((d) => d.size)) }
  }
  // Wide enough, it travels along more of them.
  assert.match(drawnAt(1280, 720, 2.2, true).says, /AA/)
  const [on, off] = [true, false].map((held) => drawnAt(300, 900, 2.2, held))
  // The next line is inside this one, and near enough to be seen by then.
  assert.equal(on.says.replace('AGAIN', ''), off.says)
  assert.ok(on.size > off.size * 1.1)
  // Back in its place for the line after it.
  assert.deepEqual(drawnAt(300, 900, 3.7, true), drawnAt(300, 900, 3.7, false))
})

test('in Inkwell a word stays put on its page, in a line and on the way back out', async (t) => {
  fake(t)
  const says = ['keep it warm', 'keep the kettle on', 'leave a light on', 'walk me home', 'nobody is asleep'],
    all: string[] = []
  for (let key = 0; key < 8; key++) {
    const { found, followed } = await jumps(
      'inkwell',
      'settle' + key,
      24,
      says.map((s, i) => {
        const at = 0.5 + i * 2 + (i > 2 ? 9 : 0)
        return sung(s, at, at + 2, 0.7)
      }),
    )
    assert.ok(followed > 2000)
    all.push(...found)
  }
  assert.deepEqual(all, [])
})
