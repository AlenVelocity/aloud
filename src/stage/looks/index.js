// Every way Aloud can show a song, and the one place they are opened.
import { frameFor } from './frame.js'

// words: needs timed lyrics. sound: plays under any song, or with none.
// energy says what that slider does to a look. Without it, the look sets its own.
// hears: moves with the music. The others only follow the singing.
export const LOOKS = [
  { id: 'auto', name: 'Auto', kind: 'any', says: 'Casts every song for you', energy: 'How hard everything moves' },
  { id: 'lyrics', name: 'Lyrics', kind: 'page', says: 'The whole song, line by line' },
  { id: 'prism', name: 'Prism', kind: 'words', says: 'Printed in plates that slide apart', energy: 'How far the plates slide' },
  { id: 'paper', name: 'Paper', kind: 'words', says: 'Flat colour, heavy type', energy: 'How hard the words land' },
  { id: 'dive', name: 'Dive', kind: 'words', says: 'The next line is inside this one' },
  { id: 'stretch', name: 'Stretch', kind: 'words', says: 'Every word fights for the room' },
  { id: 'coil', name: 'Coil', kind: 'words', says: 'Type wrapped round something turning' },
  { id: 'liquid', name: 'Liquid', kind: 'words', says: 'One body of metal, melting into words' },
  { id: 'dust', name: 'Dust', kind: 'words', says: 'A third of a million grains', energy: 'How far the beat throws the grains', hears: true },
  { id: 'trails', name: 'Trails', kind: 'words', says: 'The words feed the machine', energy: 'How fast the echoes run' },
  { id: 'melt', name: 'Melt', kind: 'sound', says: 'Paint that never dries', energy: 'How hard it boils', hears: true },
  { id: 'sleeve', name: 'Sleeve', kind: 'sound', says: 'The cover comes apart', energy: 'How often it breaks, and how small', hears: true },
  { id: 'iris', name: 'Iris', kind: 'sound', says: 'Light folding round a ring', energy: 'How wide the music opens it', hears: true },
  { id: 'slipstream', name: 'Slipstream', kind: 'sound', says: 'Down the tunnel', energy: 'How much the walls bend', hears: true },
  { id: 'silk', name: 'Silk', kind: 'sound', says: 'Ribbons of light', energy: 'How high the ribbons swing', hears: true },
]
export const lookOf = id => LOOKS.find(l => l.id === id)

const FILES = { iris: 'neon', slipstream: 'neon', silk: 'neon' }
export const fileOf = id => `./${FILES[id] ?? id}.js`

/**
 * Keeps the looks that are on, or about to be, each with a canvas of its own.
 * Opening one compiles shaders, so ready() does it ahead of time and draw()
 * only ever shows a look that has already painted a frame.
 */
export function openLooks(host, trouble = () => {}) {
  const open = new Map(), broken = new Set()
  let record = null, cover = null, on = null, last, size = { w: 1, h: 1, dpr: 1 }

  function drop(id) {
    const it = open.get(id)
    if (!it) return
    open.delete(id)
    it.gone = true
    try { it.view?.close() } catch {}
    it.canvas.remove()
    it.canvas.width = it.canvas.height = 1
    if (on === id) on = null
  }
  function fail(id, e) {
    console.warn(id, 'unavailable', e)
    drop(id)
    broken.add(id)
    trouble(id)
  }
  /** Loads a look and gives it the song. Resolves to true once it can draw. */
  function ready(id) {
    if (broken.has(id)) return Promise.resolve(false)
    const had = open.get(id)
    if (had) { had.used = performance.now(); return had.loading }
    const canvas = document.createElement('canvas')
    canvas.hidden = true
    canvas.className = 'look'
    host.append(canvas)
    const it = { canvas, view: null, drawn: undefined, used: performance.now() }
    open.set(id, it)
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!it.gone) { drop(id); trouble(null) } })
    it.loading = import(fileOf(id)).then(mod => {
      if (it.gone) return false
      canvas.width = size.w
      canvas.height = size.h
      it.view = mod.open(canvas, id)
      it.view.cover?.(cover)
      it.view.song(record)
      return true
    }).catch(e => { fail(id, e); return false })
    // Two on the go and one to come back to. The rest give their memory back.
    const spare = [...open].filter(([k]) => k !== id && k !== on).sort((a, b) => b[1].used - a[1].used)
    for (const [k] of spare.slice(2)) drop(k)
    return it.loading
  }
  function each(f) {
    for (const [id, it] of [...open]) if (it.view) try { f(it) } catch (e) { fail(id, e) }
  }
  return {
    ready,
    get on() { return on },
    has: id => !!open.get(id)?.view,
    broken: id => broken.has(id),
    forgive() { broken.clear() },
    song(r) { record = r; last = undefined; each(it => { it.view.song(r); it.drawn = undefined }) },
    cover(img) { cover = img; each(it => it.view.cover?.(img)) },
    /** The size everything is drawn at, in pixels. */
    room(w, h, dpr) { size = { w, h, dpr }; each(it => { it.canvas.width = w; it.canvas.height = h; it.drawn = undefined }) },
    hide() { if (on) { const it = open.get(on); if (it) it.canvas.hidden = true } on = null },
    /** Draws one moment. False if the look isn't ready, in which case what was up stays up. */
    draw(id, t, ink, options) {
      const it = open.get(id)
      if (!it?.view) { ready(id); return false }
      const turned = on !== id
      try {
        it.view.draw(frameFor(record, ink, it.canvas, t, it.drawn, { ...options, levels: lookOf(id).hears && options.levels, dpr: size.dpr, cut: options.cut || turned && it.drawn === undefined }))
      } catch (e) { fail(id, e); return false }
      it.drawn = last = t
      it.used = performance.now()
      if (turned) {
        it.canvas.hidden = false
        const old = open.get(on)
        if (old) old.canvas.hidden = true
        on = id
      }
      return true
    },
    /** Paints one hidden frame, so the first one on screen isn't the slow one. */
    warm(id, t, ink, options) {
      const it = open.get(id)
      if (!it?.view || on === id) return
      try { it.view.draw(frameFor(record, ink, it.canvas, t, undefined, { ...options, levels: lookOf(id).hears && options.levels, dpr: size.dpr, cut: true })); it.drawn = undefined } catch (e) { fail(id, e) }
    },
    get last() { return last },
  }
}
