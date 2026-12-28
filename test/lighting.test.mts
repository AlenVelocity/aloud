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
  const colors: string[] = []
  let now = 10000
  const canvas = {
    getContext: () => ({
      createLinearGradient: () => ({ addColorStop: (_: number, c: string) => colors.push(c) }),
      fillRect() {},
    }),
  }
  const host = {
    document: { getElementById: () => canvas },
    window: { requestAnimationFrame() {} },
    Date: { now: () => now },
  }
  const world = runEffect(host)
  const event = lightingFrame(record, palette, 2.5, false)
  world.onCanvasApiEvent({ sender: 'other', event })
  assert.equal(world.seen, 0)
  world.onCanvasApiEvent({ sender: 'Aloud', event })
  world.paint()
  assert.equal(colors.length, 21)
  assert.ok(new Set(colors).size > 1)
  now += 6000
  world.paint()
  assert.ok(colors.slice(-21).every((c) => c === 'rgb(0,0,0)'))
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

test('Prism lighting falls back to the wash when both field renderers are unavailable', () => {
  let drawn = 0,
    attempts = 0
  const canvas = {
    getContext: () => ({
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {
        drawn++
      },
    }),
  }
  const host = {
    prismLighting: 'false',
    window: { requestAnimationFrame() {} },
    document: {
      getElementById: () => canvas,
      createElement: () => ({
        getContext() {
          attempts++
          return null
        },
      }),
    },
  }
  const world = runEffect(host)
  world.onCanvasApiEvent({ sender: 'Aloud', event: lightingFrame(record, palette, 2.5, false) })
  world.paint()
  assert.equal(attempts, 0)
  world.prismLighting = 'true'
  world.last = 0
  world.paint()
  world.last = 0
  world.paint()
  assert.equal(attempts, 2)
  assert.equal(drawn, 3)
})

test('Prism animates its two-dimensional field in a Canvas 2D-only host', () => {
  const frames: Uint8ClampedArray[] = []
  let now = 10000
  const tile = {
    frame: new Uint8ClampedArray(0),
    createImageData(w: number, h: number) {
      return { data: new Uint8ClampedArray(w * h * 4) }
    },
    putImageData(image: { data: Uint8ClampedArray }) {
      this.frame = image.data.slice()
    },
  }
  const ctx = {
    drawImage() {
      frames.push(tile.frame)
    },
  }
  const host = {
    prismLighting: 'true',
    window: { requestAnimationFrame() {} },
    Date: { now: () => now },
    document: {
      getElementById: () => ({ getContext: () => ctx }),
      createElement: () => ({ getContext: (kind: string) => (kind === '2d' ? tile : null) }),
    },
  }
  const world = runEffect(host)
  for (const t of [1.2, 2.5]) {
    world.onCanvasApiEvent({ sender: 'Aloud', event: lightingFrame(record, palette, t, false) })
    world.paint()
    now += 400
  }
  assert.equal(frames.length, 2)
  assert.notDeepEqual(frames[0], frames[1])
  assert.notEqual(frames[0][0], frames[0][63 * 4])
  world.onCanvasApiEvent({ sender: 'Aloud', event: 'idle' })
  now += 6000
  world.paint()
  assert.ok(frames[2].every((v, i) => v === (i % 4 === 3 ? 255 : 0)))
})

interface Effect {
  onCanvasApiEvent(data: { sender: string; event: string }): void
  seen: number
  last: number
  paint(): void
}
function runEffect<T extends object>(host: T) {
  const html = fs.readFileSync(new URL('../src/signalrgb/Aloud.html', import.meta.url), 'utf8')
  const script = html.match(/<script>([\s\S]+)<\/script>/)
  assert.ok(script)
  vm.runInNewContext(script[1], host)
  assert.ok('onCanvasApiEvent' in host && typeof host.onCanvasApiEvent === 'function')
  return host as T & Effect
}
