import type {
  Ink,
  LookRecord,
  LookModule,
  LookView,
  RendererId,
  FrameOptions,
} from '../src/stage/looks/types.js'
import type { Lyrics } from '../src/shared/lyrics.js'
interface Setup {
  look: RendererId
  song: { key: string; name: string; dur: number; artist?: string }
  lyrics: Lyrics
  w: number
  h: number
  dpr?: number
  cover?: string
  wild?: number
  levels?: boolean
}
// The page behind tools/look.mjs. Draws any moment of any song with one look.
import { typeReady } from '/page/type-setup.js'
import { voices } from '/shared/timing.js'
import { score } from '/stage/kinetic/score.js'
import { frameFor } from '/stage/looks/frame.js'
import { loadLook, lookOf } from '/stage/looks/index.js'
import { sample, inks } from '/stage/kinetic/ink.js'
await typeReady()
let view: LookView, canvas: HTMLCanvasElement, record: LookRecord, ink: Ink[], last: number | undefined
let opts: { dpr: number; wild: number; levels: boolean }
const setup = async ({ look, song, lyrics, w, h, dpr = 2, cover, wild = 0.5, levels = true }: Setup) => {
  const mod: LookModule = await loadLook(look)
  view?.close?.()
  document.body.innerHTML = ''
  canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  canvas.style.cssText = 'width:100vw;display:block'
  document.body.append(canvas)
  const parts = lyrics.kind === 'timed' ? voices(lyrics, song.dur) : { lines: [] }
  record = score({ ...song, ...parts })
  let img = null
  if (cover) {
    img = new Image()
    img.src = cover
    await img.decode()
  }
  ink = inks(record.seed, sample(img))
  view = mod.open(canvas, look)
  view.cover?.(img)
  view.song(record)
  last = undefined
  opts = { dpr, wild, levels: levels && !!lookOf(look)?.hears }
  Object.assign(window, { opts, record })
  return { scenes: record.scenes.length, vocals: record.vocals.length, seed: record.seed }
}
// Pretend levels with a steady beat, so a frame is the same every time.
const pretend = (t: number) => {
  const beat = Math.exp(-((t * 2) % 1) * 5),
    off = Math.exp(-((t * 2 + 0.5) % 1) * 7)
  return {
    live: true,
    level: 0.35 + 0.3 * beat,
    bass: 0.2 + 0.7 * beat,
    mid: 0.3 + 0.25 * Math.sin(t * 2.3) ** 2,
    high: 0.15 + 0.5 * off,
    hit: beat,
  }
}
const frame = (t: number, extra: FrameOptions = {}) => {
  view.draw(
    frameFor(record, ink, canvas, t, last, {
      ...opts,
      levels: opts.levels ? pretend(t) : undefined,
      ...extra,
    }),
  )
  last = t
}
const grab = (type = 'image/jpeg', q = 0.9) => canvas.toDataURL(type, q).split(',')[1]
const bench = async (from: number, n = 240) => {
  const own = canvas.getContext('webgl2'),
    gl = own ?? document.createElement('canvas').getContext('webgl2')!,
    px = new Uint8Array(4),
    all = []
  if (!own) {
    // Reading a 2D canvas back moves it to the CPU for good, which no look ever
    // sees in the app. Copy it into a texture and wait for that instead.
    const copy = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, copy)
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, copy, 0)
  }
  for (let i = 0; i < n; i++) {
    const a = performance.now()
    frame(from + i / 60)
    if (!own) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    all.push(performance.now() - a)
  }
  all.sort((a, b) => a - b)
  return {
    median: +all[n >> 1].toFixed(2),
    p95: +all[Math.floor(n * 0.95)].toFixed(2),
    worst: +all.at(-1)!.toFixed(2),
    error: gl.getError(),
  }
}
// A look saying its own name, for the menu.
const MONO = [
  { ground: '#26262b', type: '#ffffff' },
  { ground: '#2b2b31', type: '#ffffff' },
  { ground: '#8d8d96', type: '#17171b' },
]
const thumb = async (look: RendererId, name: string, at: number, w: number, h: number, cover?: string) => {
  const line = (t: number, end: number) => ({ t, end, text: name })
  await setup({
    look,
    song: { key: 'thumb' + name, name, dur: 30 },
    w,
    h,
    dpr: 1,
    lyrics: {
      kind: 'timed',
      timingVersion: 9,
      lines: [line(1, 4), line(4.3, 7), { t: 7.4, end: 9, text: 'Aloud' }],
    },
    cover,
  })
  ink = MONO
  const draw = (t: number) => {
    const f = frameFor(record, ink, canvas, t, last, { dpr: 1, wild: 0.55, levels: pretend(t) })
    view.draw({ ...f, box: { x: w * 0.07, y: h * 0.1, w: w * 0.86, h: h * 0.8 } })
    last = t
  }
  for (let t = Math.max(0, at - 2.5); t < at; t += 1 / 60) draw(t)
  draw(at)
  return canvas.toDataURL('image/webp', 0.86).split(',')[1]
}
function capture(t: number, warm: number, extra: FrameOptions, quality: number) {
  for (let s = Math.max(0, t - warm); s < t - 0.008; s += 1 / 60) frame(s, extra)
  frame(t, extra)
  return grab('image/jpeg', quality)
}
const harness = { setup, thumb, bench, capture, frame, grab }
export type Harness = typeof harness
Object.assign(window, harness, { ready: true })
