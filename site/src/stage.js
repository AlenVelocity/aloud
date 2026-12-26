// The stage: everything that happens above the dock. One of three things has
// it at a time.
//   the show    a song in a look, the app's own code
//   the typing  a line that is being typed or tapped
//   the fall    Dive, from the line that is up into the next room, moved by the scrollbar
import { frameFor } from '../../src/stage/looks/frame.js'
import { shotAt } from '../../src/stage/looks/director.js'
import { score } from '../../src/stage/kinetic/score.js'
import { voices } from '../../src/shared/timing.js'
import { setTongue } from './type.js'
import { can, load, lookOf } from './looks.js'
import { openTyping } from './typing.js'

const smooth = x => x * x * (3 - 2 * x), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))

export function openStage(host, { still, onLook = () => {}, onLoop = () => {} }) {
  const views = new Map(), broken = new Set(), effort = new Map()
  let settled = false, ink, cover = null, song = null, fixed = null, t = 0, on = null, playing = true, last = 0, laps = 0
  let size = { w: 1, h: 1, dpr: 1, low: 0, css: 1 }
  const sheet = name => { const c = document.createElement('canvas'); c.className = name; c.hidden = true; host.append(c); return c }
  const paper = sheet('typing'), well = sheet('fall'), typing = openTyping(paper)
  let line = null, fall = null, diveView = null, asked

  // ---- size. The app stops at 1440p too, and draws a look that can't keep up a little smaller.
  function resize() {
    const r = host.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2.5), W = r.width * dpr, H = r.height * dpr
    const fit = Math.min(1, Math.sqrt(2560 * 1440 / (W * H)))
    size = { w: Math.round(W * fit), h: Math.round(H * fit), dpr: dpr * fit, low: 0, css: r.width }
    for (const c of [paper, well]) { c.width = size.w; c.height = size.h }
    for (const [id, it] of views) fitView(id, it)
  }
  function fitView(id, it) {
    const k = effort.get(id) ?? 1
    it.canvas.width = Math.round(size.w * k)
    it.canvas.height = Math.round(size.h * k)
    it.k = k
    it.drawn = undefined
  }
  const boxIn = (w, h) => w > h ? { x: w * .06, y: h * .09, w: w * .88, h: h * .8 } : { x: w * .06, y: h * .08, w: w * .88, h: h * .82 }
  function frame(record, canvas, at, before, k = 1, more = {}) {
    const f = frameFor(record, ink, canvas, at, before, { dpr: size.dpr * k, still: still() || settled, ...more })
    f.box = boxIn(canvas.width, canvas.height)
    return f
  }

  // ---- the looks that are open: the one on, the one to come and one to go back to
  function drop(id) {
    const it = views.get(id)
    if (!it) return
    views.delete(id)
    it.gone = true
    try { it.view?.close() } catch {}
    it.canvas.remove()
    it.canvas.width = it.canvas.height = 1
    if (on === id) on = null
  }
  function ready(id) {
    if (broken.has(id) || !can(id)) return null
    const had = views.get(id)
    if (had) { had.used = performance.now(); return had }
    const it = { canvas: sheet('look'), view: null, song: null, drawn: undefined, used: performance.now(), k: 1 }
    views.set(id, it)
    it.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!it.gone) drop(id) })
    it.loading = load(id).then(mod => {
      if (it.gone) return
      fitView(id, it)
      it.view = mod.open(it.canvas, id)
      it.view.cover?.(cover)
    }).catch(e => { console.warn(id, 'will not run here', e); drop(id); broken.add(id) })
    const spare = [...views].filter(([k]) => k !== id && k !== on).sort((a, b) => b[1].used - a[1].used)
    for (const [k] of spare.slice(2)) drop(k)
    return it
  }
  function put(it) {
    if (it.song === song) return
    it.song = song
    setTongue(song.tongue)
    it.view.song(song.record)
    it.view.sung?.(song.sung)
    it.drawn = undefined
  }
  function paint(id, it, at, cut) {
    setTongue(song.tongue)
    it.view.draw(frame(song.record, it.canvas, at, it.drawn, it.k, { cut: cut || it.drawn === undefined }))
    it.drawn = at
  }
  function show(canvas) { for (const c of host.children) c.hidden = c !== canvas }

  const wanted = at => {
    const id = fixed && fixed !== 'auto' ? fixed : song.cast[shotAt(song.cast, at)].id
    return can(id) && !broken.has(id) ? id : 'dive'
  }
  // Two frames a look can't draw in time, on average, and it is drawn smaller.
  let slow = 0, seen = 0
  function judge(id, gap) {
    if (gap > 250) return
    seen++
    if (gap > 26) slow++
    if (seen < 90) return
    const k = effort.get(id) ?? 1
    if (slow > seen * .3 && k > .5) { effort.set(id, k * .8); const it = views.get(id); if (it) fitView(id, it) }
    seen = slow = 0
  }

  function perform(dt, gap) {
    if (!song) return
    if (playing) t += dt
    let cut = false
    if (t >= song.dur) { t = 0; cut = true; laps++; onLoop(laps) }
    // With reduced motion a line is simply there, for as long as it lasts.
    const id = wanted(t), it = ready(id)
    if (it?.view) {
      const turned = on !== id
      put(it)
      try { paint(id, it, t, cut || turned) } catch (e) { console.warn(id, e); drop(id); broken.add(id); return }
      it.used = performance.now()
      if (turned) { on = id; seen = slow = 0; onLook(id) }
      show(it.canvas)
      if (playing) judge(id, gap)
    } else if (on && views.get(on)?.view) { put(views.get(on)); paint(on, views.get(on), t, cut) }
    // Open the next one early and paint it once out of sight, so its first frame isn't the slow one.
    if (!fixed || fixed === 'auto') {
      const i = shotAt(song.cast, t), next = song.cast[i + 1] ?? song.cast[0]
      const n = ready(can(next.id) ? next.id : 'dive')
      if (n?.view && n.song !== song && next.id !== id) { put(n); try { paint(next.id, n, next.t + .5, true) } catch {} n.drawn = undefined }
    }
  }

  // ---- the fall
  // The line that is up and the headings to come, one inside the other, with
  // one camera going through them. All of it is a matter of t: the scrollbar
  // says how far down it is, and t is worked back from that.
  const GO = 2.46, LAND = 3.21, STEP = 2.71
  function aim(lines, key, tongue = 'latn') {
    const timed = lines.map((text, i) => ({ t: .5 + i * STEP, end: 1.9 + i * STEP, text, words: undefined, explicitEnd: true })), dur = lines.length * STEP + 4
    fall = { tongue, record: score({ key, name: '', artist: '', dur, ...voices({ lines: timed, local: true, timingVersion: 9 }, dur) }), fresh: true }
  }
  const curve = v => 1 / (1 + Math.exp(-9 * (v - .56))), zero = curve(0), NEAR = .17
  // Dive speeds up and slows down by itself. This takes that out again, so an
  // even scroll is an even fall.
  const moment = p => {
    if (p <= NEAR) return 1.9 + (GO - 1.9) * Math.sqrt(p / NEAR)
    const c = Math.min(curve(1), zero + (1 - zero) * (p - NEAR) / (1 - NEAR))
    return GO + (.56 - Math.log(1 / c - 1) / 9) * (LAND - GO)
  }
  /** Draws the way from line n to the next, p from 0 to 1. After that, rest is the seconds since it landed. */
  function dive({ n, p, rest = 0 }) {
    if (!fall) return false
    if (!diveView) { asked ??= load('dive').then(mod => { diveView = mod.open(well) }); return false }
    setTongue(fall.tongue)
    if (fall.fresh) { diveView.song(fall.record); fall.fresh = false }
    const at = n * STEP + (p >= 1 ? LAND + Math.min(rest, 1.4) : moment(.65 * p + .35 * smooth(p)))
    diveView.draw(frame(fall.record, well, at, undefined, 1, { still: false }))
    show(well)
    return true
  }

  return {
    resize,
    ink(pairs, img) { ink = pairs; if (img !== cover) { cover = img; for (const it of views.values()) it.view?.cover?.(img) } },
    /** Puts a song on from its beginning. */
    song(s, at = 0) { if (song === s && playing) return; song = s
      // Paused, the line is simply up.
      settled = !playing
      t = playing ? at : s.record.scenes[0].end - .05
      laps = 0; for (const it of views.values()) it.drawn = undefined },
    look(id) { fixed = id },
    get song_() { return song },
    get on() { return on },
    get t() { return t },
    get views() { return [...views.keys()] },
    /** The line that is up now, without its second voice. */
    get text() { return song?.lead(t).text ?? '' },
    get tongue() { return song?.tongue ?? 'latn' },
    get pair() { return ink[song?.lead(t).colour ?? 0] },
    restart() { t = 0; for (const it of views.values()) it.drawn = undefined },
    play(v) { playing = v; if (v) settled = false },
    get playing() { return playing },
    /** The look that should be up hasn't been drawn yet. It may still be on its way. */
    get due() { const it = song && views.get(wanted(t)); return !!song && (!it?.view || it.drawn === undefined) },
    type(l) { if (!l || !line) typing.reset(); line = l },
    aim,
    draw(now, { fall: way, idle }) {
      const gap = now - last, dt = Math.min(.05, gap / 1000)
      // Sixty a second is plenty for a look. The scrollbar and the keys get every frame there is.
      if (!way && !line && gap < 11) return
      last = now
      if (idle) return
      if (way && dive(way)) return
      if (line) {
        const { w, h } = size
        setTongue(line.tongue)
        typing.draw(line, { w, h, dpr: size.dpr, box: boxIn(w, h), pair: line.pair, dt, still: still(), now })
        return show(paper)
      }
      perform(dt, gap)
    },
  }
}
