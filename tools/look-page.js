// The page behind tools/look.mjs. Draws any moment of any song with one look.
import { typeReady } from '/page/type-setup.js'
import { voices } from '/shared/timing.js'
import { score, sceneAt } from '/stage/kinetic/score.js'
import { frameFor } from '/stage/looks/frame.js'
import { fileOf, lookOf } from '/stage/looks/index.js'
import { sample, inks } from '/stage/kinetic/ink.js'
await typeReady()
let view, canvas, record, ink, last
window.setup = async ({ look, song, lyrics, w, h, dpr = 2, cover, wild = .5, levels = true }) => {
  const mod = await import('/stage/looks/' + fileOf(look))
  view?.close?.()
  document.body.innerHTML = ''
  canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  canvas.style.cssText = 'width:100vw;display:block'
  document.body.append(canvas)
  const parts = lyrics.kind === 'timed' ? voices(lyrics, song.dur) : { lines: [] }
  record = score({ ...song, ...parts })
  let img = null
  if (cover) { img = new Image(); img.src = cover; await img.decode() }
  ink = inks(record.seed, sample(img))
  view = mod.open(canvas, look)
  view.cover?.(img)
  view.song(record)
  last = undefined
  Object.assign(window, { opts: { dpr, wild, levels: levels && !!lookOf(look)?.hears }, record })
  return { scenes: record.scenes.length, vocals: record.vocals.length, seed: record.seed }
}
// Pretend levels with a steady beat, so a frame is the same every time.
const pretend = t => {
  const beat = Math.exp(-((t * 2) % 1) * 5), off = Math.exp(-((t * 2 + .5) % 1) * 7)
  return { live: true, level: .35 + .3 * beat, bass: .2 + .7 * beat, mid: .3 + .25 * Math.sin(t * 2.3) ** 2, high: .15 + .5 * off, hit: beat }
}
window.frame = (t, extra = {}) => {
  view.draw(frameFor(record, ink, canvas, t, last, { ...window.opts, levels: window.opts.levels ? pretend(t) : undefined, ...extra }))
  last = t
}
window.grab = (type = 'image/jpeg', q = .9) => canvas.toDataURL(type, q).split(',')[1]
window.bench = async (from, n = 240) => {
  const gl = canvas.getContext('webgl2'), px = new Uint8Array(4), all = []
  for (let i = 0; i < n; i++) {
    const a = performance.now()
    frame(from + i / 60)
    if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    else canvas.getContext('2d').getImageData(0, 0, 1, 1)
    all.push(performance.now() - a)
  }
  all.sort((a, b) => a - b)
  return { median: +all[n >> 1].toFixed(2), p95: +all[Math.floor(n * .95)].toFixed(2), worst: +all.at(-1).toFixed(2), error: gl ? gl.getError() : 0 }
}
// A look saying its own name, for the menu.
const MONO = [{ ground: '#26262b', type: '#ffffff' }, { ground: '#2b2b31', type: '#ffffff' }, { ground: '#8d8d96', type: '#17171b' }]
window.thumb = async (look, name, at, w, h, cover) => {
  const line = (t, end) => ({ t, end, text: name })
  await setup({ look, song: { key: 'thumb' + name, name, dur: 30 }, w, h, dpr: 1, lyrics: { kind: 'timed', timingVersion: 9, lines: [line(1, 4), line(4.3, 7), { t: 7.4, end: 9, text: 'Aloud' }] }, cover })
  ink = MONO
  const draw = t => {
    const f = frameFor(record, ink, canvas, t, last, { dpr: 1, wild: .55, levels: pretend(t) })
    view.draw({ ...f, box: { x: w * .07, y: h * .1, w: w * .86, h: h * .8 } })
    last = t
  }
  for (let t = Math.max(0, at - 2.5); t < at; t += 1 / 60) draw(t)
  draw(at)
  return canvas.toDataURL('image/webp', .86).split(',')[1]
}
window.ready = true
