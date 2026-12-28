import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { lightingFrame, makeLighting } from '../src/main/lighting.js'
import { score } from '../src/stage/kinetic/score.js'

const palette = '152845498688ffa51a'
const song = {
  key: 'private',
  name: 'Private title',
  dur: 90,
  palette,
  lyrics: {
    kind: 'timed' as const,
    lines: [{ t: 1, end: 4, text: 'lead', words: [{ text: 'lead', t: 1, end: 1.3, release: 3 }] }],
  },
}
const record = score({
  ...song,
  lines: song.lyrics.lines,
  vocals: [{ text: 'answer', kind: 'answer', of: 0, t: 2, end: 3 }],
})

test('a snapshot contains only colours, motion values and layout', () => {
  const frame = lightingFrame(record, palette, 2.5, false)
  assert.match(frame, /^[0-9a-f]{26}[0-3]$/)
  assert.equal(frame.slice(0, 18), palette)
  assert.equal(frame.slice(20, 24), 'ffff')
  assert.equal(lightingFrame(record, palette, 2.5, true).slice(18, 26), '00000080')
})

test('lighting sends nothing until enabled, then idles on pause', async () => {
  const events: string[] = []
  const lights = makeLighting(
    () => ({ song, nudge: 0 }),
    async (url, opts) => {
      assert.equal(opts.redirect, 'error')
      assert.equal(opts.method, 'POST')
      events.push(url)
      return { ok: true }
    },
  )
  lights.hear({ state: 'playing', pos: 2 }, song.key)
  const wait = () => new Promise((r) => setTimeout(r, 175))
  await wait()
  assert.deepEqual([...events], [])
  try {
    lights.enable(true)
    await wait()
    assert.match(events[0], /^http:\/\/127\.0\.0\.1:16034\/canvas\/event\?sender=Aloud&event=[a-f0-9]{27}$/)
    lights.hear({ state: 'paused', pos: 2.2 }, song.key)
    await wait()
    assert.ok(events.at(-1)!.endsWith('event=idle'))
  } finally {
    lights.enable(false)
  }
})

test('the actual SignalRGB LightScript filters other senders, paints and fades on loss', () => {
  const world = runEffect()
  const event = lightingFrame(record, palette, 2.5, false)
  world.onCanvasApiEvent({ sender: 'other', event })
  assert.equal(world.seen, 0)
  world.onCanvasApiEvent({ sender: 'Aloud', event })
  world.run(600)
  assert.ok(world.points().some((c) => Math.max(...c) > 60))
  world.run(6000)
  assert.ok(world.points().every((c) => Math.max(...c) === 0))
})

test('the room follows the colour cut on both passes of a refrain', () => {
  const track = score({
    ...song,
    lines: [
      { t: 0, end: 2, text: 'intro' },
      { t: 2, end: 4, text: 'hook' },
      { t: 4, end: 6, text: 'verse' },
      { t: 6, end: 9, text: 'hook' },
    ],
  })
  const first = (t: number, reduced = false) => lightingFrame(track, palette, t, reduced).slice(0, 6)
  assert.equal(first(1), palette.slice(0, 6))
  assert.equal(first(2.1), palette.slice(6, 12))
  assert.equal(first(6.1), first(2.1))
  assert.equal(first(6.1, true), first(1))
})

// Coral, teal and blue: together they make white.
const coral = 'ff8f6a004b440050b2'
const settings = [
  { prismLighting: 'false', fans: 'Off' },
  { prismLighting: 'true', fans: 'Off' },
  { prismLighting: 'true', fans: 'One ring' },
  { prismLighting: 'true', fans: 'Two rings' },
]
// Lines come every 2.4 s, with a held word in one and a second voice in the next.
function sing(world: Effect, ms: number, colours = coral) {
  const hex = (x: number) =>
    Math.round(255 * Math.max(0, Math.min(1, x)))
      .toString(16)
      .padStart(2, '0')
  for (const end = world.sung + ms; world.sung < end; world.sung += 100) {
    const t = world.sung
    const age = t % 2400,
      odd = Math.floor(t / 2400) % 2
    const cues = [age < 200 ? age / 200 : 1 - (age - 220) / 900, odd ? 0 : (age - 1200) / 400, odd]
    const event = colours + cues.map(hex).join('') + hex(0.5 + 0.4 * Math.sin(t / 900)) + '2'
    world.onCanvasApiEvent({ sender: 'Aloud', event })
    world.run(100)
  }
}

test('a coral cover lights up coral, not peach', () => {
  for (const host of settings) {
    const world = runEffect(host)
    sing(world, 1000)
    const lit = world.points().filter((c) => c[0] > 40 && c[0] > c[1])
    assert.ok(lit.length > 100)
    // An LED is linear, so #ff8f6a needs about 27% green and 14% blue. Sent as it is, it got 56% and 42%.
    for (const [r, g, b] of lit) assert.ok(g / r < 0.27 && b / r < 0.15, `${r},${g},${b}`)
  }
})

test('the colours take turns and never add up to white', () => {
  for (const host of settings) {
    const world = runEffect(host)
    const seen = new Set<number>()
    for (let i = 0; i < 40; i++) {
      sing(world, 300)
      for (const c of world.points()) {
        if (Math.max(...c) < 40) continue
        const [r, g, b] = c.map((v) => v / Math.max(...c))
        const which = r === 1 ? 0 : g === 1 ? 1 : 2
        seen.add(which)
        const low = Math.min(r, g, b)
        assert.ok(low < 0.12, `${host.fans}: ${c}`)
      }
    }
    assert.ok(seen.has(0))
  }
})

test('Colour depth goes from the exact shade to the strongest one', () => {
  const blue = (depth: number) => {
    const world = runEffect({ depth })
    sing(world, 1000)
    const [r, , b] = world.points().reduce((a, c) => (c[0] > a[0] ? c : a))
    return b / r
  }
  assert.ok(blue(0) > 0.12 && blue(0) < 0.15)
  assert.ok(blue(100) < 0.01)
})

test('a black cover borrows the loud colour instead of going out', () => {
  const world = runEffect({ fans: 'Two rings' })
  sing(world, 1000, '17151cf0ebe4c8401f')
  const [r, g, b] = world.at(200, 114)
  assert.ok(r > 15 && g < r / 3 && b < r / 3, `${r},${g},${b}`)
})

test('matching fans: one colour in the centre while the edge goes round', () => {
  const world = runEffect({ fans: 'Two rings' })
  sing(world, 1000)
  let turned = 0,
    before = ''
  const colours = new Set<string>()
  for (let i = 0; i < 48; i++) {
    sing(world, 100)
    // Left half of the fan in the layout is the centre, right half the edge.
    const centre = [97, 114, 131].map((y) => world.at(190, y))
    for (const c of centre) assert.ok(c[0] >= c[1] && c[0] >= c[2], `centre ${c}`)
    assert.deepEqual(centre[0], centre[1])
    assert.deepEqual(centre[1], centre[2])
    const edge = [
      [217, 90],
      [232, 102],
      [236, 114],
      [232, 126],
      [217, 138],
    ].map(([x, y]) => world.at(x, y))
    for (const c of edge) if (Math.max(...c) > 40) colours.add(String(c.indexOf(Math.max(...c))))
    if (String(edge) !== before) turned++
    before = String(edge)
  }
  assert.ok(turned > 40, `${turned} of 48`)
  assert.ok(colours.size > 1)
})

test('reduced motion holds every light still', () => {
  const world = runEffect({ fans: 'Two rings', engine: { audio: { level: -3 } } })
  const still = lightingFrame(record, coral, 2.5, true)
  for (let i = 0; i < 20; i++) {
    world.onCanvasApiEvent({ sender: 'Aloud', event: still })
    world.run(100)
  }
  const before = String(world.points())
  for (let i = 0; i < 90; i++) {
    world.engine!.audio.level = i % 4 ? -30 : -1
    world.onCanvasApiEvent({ sender: 'Aloud', event: still })
    world.run(100)
    assert.equal(String(world.points()), before)
  }
})

test('loud music gives at most three pushes a second', () => {
  const world = runEffect({ fans: 'Two rings', engine: { audio: { level: -40 } } })
  const event = lightingFrame(record, coral, 2.5, false)
  let kicks = 0,
    at = 0
  for (let i = 0; i < 500; i++) {
    world.engine!.audio.level = i % 5 ? -40 : -1
    world.onCanvasApiEvent({ sender: 'Aloud', event })
    world.run(20)
    if (world.kickAt !== at) kicks++
    at = world.kickAt
  }
  assert.ok(kicks > 5 && kicks <= 30, `${kicks} in ten seconds`)
})

interface Effect {
  onCanvasApiEvent(data: { sender: string; event: string }): void
  seen: number
  kickAt: number
  engine?: { audio: { level: number } }
  sung: number
  run(ms: number): void
  points(): number[][]
  at(x: number, y: number): number[]
}
// SignalRGB's own renderer: a 2D canvas, no WebGL, and settings as globals.
function runEffect(settings: object = {}) {
  let now = 10000,
    frame = () => {},
    shown: { width: number; data: Uint8ClampedArray } = { width: 1, data: new Uint8ClampedArray(4) }
  const canvas = () => ({
    getContext: (kind: string) =>
      kind === '2d'
        ? {
            createImageData: (width: number, height: number) => ({
              width,
              height,
              data: new Uint8ClampedArray(width * height * 4),
            }),
            putImageData: (image: typeof shown) => (shown = image),
            drawImage() {},
          }
        : null,
  })
  const point = (i: number) => [...shown.data.slice(4 * i, 4 * i + 3)]
  const host = {
    ...settings,
    sung: 0,
    window: { requestAnimationFrame: (next: () => void) => (frame = next) },
    Date: { now: () => now },
    document: { getElementById: canvas, createElement: canvas },
    run(ms: number) {
      for (const end = now + ms; now < end;) {
        now += 20
        frame()
      }
    },
    points: () => Array.from({ length: shown.data.length / 4 }, (_, i) => point(i)),
    at: (x: number, y: number) => point(Math.floor(y / 5) * shown.width + Math.floor(x / 5)),
  }
  const html = fs.readFileSync(new URL('../src/signalrgb/Aloud.html', import.meta.url), 'utf8')
  const script = html.match(/<script>([\s\S]+)<\/script>/)
  assert.ok(script)
  // Inside a function its variables are locals, which run a good deal faster than sandbox globals.
  const inside = vm.runInNewContext(
    `(function (Math) {${script[1]}
      return { onCanvasApiEvent, state: () => ({ seen, kickAt }) } })(Math)`,
    host,
  )
  return Object.defineProperties(host, {
    onCanvasApiEvent: { value: inside.onCanvasApiEvent },
    seen: { get: () => inside.state().seen },
    kickAt: { get: () => inside.state().kickAt },
  }) as unknown as Effect
}
