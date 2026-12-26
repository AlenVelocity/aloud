import { makeGL } from './gl.js'
import { script, layout, heads, sustain, scroll, current, cl, soft } from './lines.js'

export function openStage(canvas) {
  let gl = makeGL(canvas), room, drift = 0, calm = 0, floor = 0
  let act = null, spots = [], hover = null, manual = null, timeout = 0
  const lights = []
  const drop = it => {
    if (it.pic) gl.drop(it.pic.t)
    it.pic = null
  }
  function place() {
    if (!act || !room) return
    act.items.forEach(drop)
    act.responses.forEach(drop)
    layout(act.items, room.em, room.width)
    act.responseEm = Math.round(room.em * .73)
    layout(act.responses, act.responseEm, room.width * .93)
    act.at = null
    manual = null
    calm = 0
  }
  function follow() {
    manual = null
    hover = null
    calm = 0
  }
  return {
    song(song) {
      act?.items.forEach(drop)
      act?.responses.forEach(drop)
      const responses = (song?.vocals ?? []).map(l => ({ ...l }))
      act = song ? { song, items: script(song), responses, show: 0 } : null
      spots = []
      follow()
      place()
    },
    cover(img) {
      lights.push({ img, t: gl.cover(img), k: lights.length ? 0 : 1 })
      if (lights.length > 2) gl.drop(lights.shift().t)
      calm = 0
    },
    room(r) { room = r; floor = null; place() },
    browse(d) {
      if (act?.at == null || !d) return
      const items = act.items, last = items.at(-1)
      manual = cl((manual ?? act.at) + d, items[0].h / 2, last.y + last.h / 2)
      timeout = 5
      calm = 0
    },
    follow,
    cueAt(t) {
      if (act?.song.kind !== 'timed') return ''
      return act.items[current(act.items, t)]?.text ?? ''
    },
    get browsing() { return manual !== null },
    hover(t) { if (t !== hover) { hover = t; calm = 0 } },
    hit(x, y) {
      if (act?.song.kind !== 'timed' || y >= canvas.height - floor) return null
      return spots.find(s => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h)?.t ?? null
    },
    get floor() { return floor },
    get resting() { return calm > 1.5 && manual === null },
    reopen() {
      gl = makeGL(canvas)
      lights.forEach(l => (l.t = gl.cover(l.img)))
      act?.items.forEach(it => (it.pic = null))
      act?.responses.forEach(it => (it.pic = null))
      calm = 0
    },
    draw(t, dt, options) {
      const W = canvas.width, H = canvas.height
      if (gl.lost() || !room) return
      const { moving, reduced, scrubbing } = options
      calm = moving || scrubbing ? 0 : calm + dt
      if (moving && !reduced) drift += dt
      if (manual !== null && (scrubbing || (timeout -= dt) <= 0)) follow()
      floor ??= options.floor
      floor += (options.floor - floor) * (reduced ? 1 : 1 - Math.exp(-dt * 16))
      if (Math.abs(floor - options.floor) < .5) floor = options.floor
      else calm = 0
      gl.begin(W, H)
      const light = lights.at(-1)
      if (light) {
        light.k = reduced ? 1 : Math.min(1, light.k + dt / .8)
        if (light.k === 1 && lights.length > 1) gl.drop(lights.shift().t)
        gl.light(lights[0].t, light.t, soft(light.k), drift + 40)
      }
      if (!act?.items.length) return
      const { items, song } = act, { em, x } = room, height = H - floor
      const timed = song.kind === 'timed', index = current(items, t)
      const snap = scrubbing || reduced || act.at == null
      const ease = snap ? 1 : 1 - Math.exp(-dt * 16)
      const progress = cl((t - 6) / Math.max(20, song.dur - 16))
      const line = items[index]
      const center = line.y + line.h / 2
      const target = !timed ? height * .22 + Math.max(0, items.tall - height * .5) * progress
        : snap ? center : scroll(items, t)
      // A manual scroll pins a place in the song even as playback moves on.
      // A drag on the dial skips the travel and shows the destination immediately.
      if (snap || manual !== null) act.at = manual ?? target
      else {
        const delta = target - act.at
        act.at = Math.abs(delta) < .5 ? target : target - cl(delta, -height, height) * (1 - ease)
      }
      if (hover != null && Math.abs(target - act.at) > em * .15 && manual === null) hover = null
      act.show = reduced ? 1 : Math.min(1, act.show + dt / .32)
      // Keep the lead on the left. Reserve a second, right-aligned band
      // only while other voices sing, with each voice on its own clock.
      const responseEm = act.responseEm
      const active = []
      let extra = 0
      for (const voice of act.responses) {
        if (t < voice.t - .18 || t >= voice.end + .18 || manual !== null) {
          drop(voice)
          continue
        }
        const fade = Math.min(soft((t - voice.t + .18) / .18), soft((voice.end + .18 - t) / .18))
        const scale = reduced || scrubbing ? Number(t >= voice.t && t < voice.end) : fade
        if (!scale) continue
        active.push({ voice, scale })
        extra += (voice.h + responseEm * .42) * scale
      }
      const middle = height * .475 - extra * .5
      spots = []
      for (let i = 0; i < items.length; i++) {
        const it = items[i], top = middle + it.y - act.at + (i > index ? extra : 0)
        if (top > height || top + it.h < 0) {
          if (top > height * 1.5 || top + it.h < -height * .5) drop(it)
          continue
        }
        const distance = Math.abs(top + it.h / 2 - middle) / height
        const lit = timed && i === index ? 1 : 0
        const resting = manual !== null ? .76 : !timed ? .91 : (i < index ? .43 : .58) - .33 * distance
        const rest = hover === it.t && !it.dot ? .88 : resting
        it.light = (it.light ?? lit) * (1 - ease) + lit * ease
        it.ink = (it.ink ?? rest) * (1 - ease) + rest * ease
        if (it.dot) {
          if (active.length) continue
          const y = top + it.h / 2
          const edge = soft(Math.min(y, height - y) / (height * .18))
          for (let j = 0; j < 3; j++) {
            const beat = soft(3 * (t - it.t) / (it.end - it.t) - j)
            const opacity = (.28 + it.light * (.15 + .57 * beat)) * act.show * edge
            gl.dot(x + em * (.16 + j * .42), y, em * .125, 1, opacity, [1, 1, 1])
          }
          continue
        }
        it.pic ??= gl.line(it, em)
        if (timed && !scrubbing && it.light > .001) heads(it, t, gl.heads)
        else gl.heads.fill(1e5)
        const note = lit && !scrubbing && !reduced ? sustain(it, t) : null
        const side = it.back ? x + room.width - it.w : x
        gl.words(it.pic, em, side, top, { note, rest: it.ink, lit: it.light, show: soft(act.show), floor })
        if (top + it.h > height * .04 && top < height * .96) spots.push({ x: side - em * .25, y: top - em * .32, w: it.w + em * .5, h: it.h + em * .64, t: it.t })
      }
      let y = middle + line.y - act.at + line.h
      for (const { voice, scale } of active) {
        const left = x + room.width - voice.w
        const top = y + responseEm * .42
        voice.pic ??= gl.line(voice, responseEm)
        if (scrubbing) gl.heads.fill(1e5)
        else heads(voice, t, gl.heads)
        gl.words(voice.pic, responseEm, left, top, {
          note: reduced || scrubbing ? null : sustain(voice, t),
          rest: .56, lit: 1, floor, show: scale * act.show * .95,
        })
        spots.push({ x: left, y: top, w: voice.w, h: voice.h, t: voice.t })
        y += (voice.h + responseEm * .42) * scale
      }
    },
  }
}
