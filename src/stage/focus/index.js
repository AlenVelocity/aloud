// Focus. The cover is so close that it is only light. Lines wait in the distance, come into focus as they are sung, and go.
import { makeGL } from './gl.js'
import { script, layout, heads, scroll, focus, cl, soft } from './lines.js'

export function openStage(canvas) {
  let gl = makeGL(canvas), acts = [], lights = [], drift = 0, browse = 0, browsed = 0, W = 0, H = 0, calm = 0, room = null, spots = []
  const ink = [1, 1, 1]
  const drop = a => a.items.forEach(it => { if (it.pic) { gl.drop(it.pic.t); it.pic = null } })
  const place = a => { drop(a); if (room) { a.em = room.em; layout(a.items, a.em, room.width) } a.pose = null }

  return {
    /** Puts a song on. The one before it goes out of focus. song = {kind, lines, dur} or null */
    song(song) { acts.forEach(a => (a.leaving = true)); browse = 0; if (song) { const a = { song, items: script(song), show: 0, jump: 0, last: null }; acts.push(a); place(a) } },
    /** The picture the light comes from */
    cover(img) { lights.push({ img, t: gl.cover(img), k: lights.length ? 0 : 1 }); if (lights.length > 3) gl.drop(lights.splice(1, 1)[0].t) },
    /** room = {x, width, middle, em, floor} in pixels: where the words go */
    room(r) { room = r; acts.forEach(place) },
    /** Looks up or down the song by hand */
    browse(d) { const a = acts.at(-1); if (!a || a.leaving || !a.items.length) return; const y = a.at || 0; browse = cl(browse + d, -y, a.items.tall - y); browsed = 4 },
    /** The time of the line at a point, or null */
    hit(x, y) { const s = spots.find(s => x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h); return s && acts.at(-1)?.song.kind === 'timed' ? s.t : null },
    get resting() { return calm > 1.6 },
    reopen() { gl = makeGL(canvas); lights.forEach(l => (l.t = gl.cover(l.img))); acts.forEach(a => a.items.forEach(it => (it.pic = null))) },

    /** t is the song's time. dt is how long the last frame took. moving: is the song playing. */
    draw(t, dt, { moving, idle = null, floor = 0 }) {
      W = canvas.width; H = canvas.height; if (gl.lost() || !room) return
      drift += dt * (moving ? 1 : idle ? 0.6 : 0); calm = moving || idle ? 0 : calm + dt
      const top = lights.at(-1); if (top && top.k < 1) { top.k = Math.min(1, top.k + dt / 1.1); calm = 0; if (top.k === 1) lights.splice(0, lights.length - 1).forEach(l => gl.drop(l.t)) }
      gl.begin(W, H); if (top) gl.light((lights.at(-2) || top).t, top.t, soft(top.k), drift + 40, 1)
      if (idle) { const s = 0.5 + 0.5 * Math.sin(drift * 1.6); gl.dot(idle.x, idle.y, idle.r * (0.94 + 0.08 * s), idle.r * (0.62 - 0.55 * s), idle.show * 0.95, ink) }
      browsed -= dt; if (browsed < 0 && browse) { browse *= Math.exp(-dt * 7); calm = 0; if (Math.abs(browse) < 0.5) browse = 0 }
      const free = soft(Math.abs(browse) / (room.em * 1.5)); spots = []; let made = 0
      for (const a of [...acts]) {
        a.show = cl(a.show + (a.leaving ? -dt / 0.45 : dt / 0.7)); if (a.leaving && a.show <= 0) { drop(a); acts.splice(acts.indexOf(a), 1); continue }
        if (a.show < 1) calm = 0
        if (!a.leaving) a.t = t; act(a, a.t ?? t, dt, a.leaving ? 0 : browse, free, floor, () => made++ < 2)
      }
    },
  }

  function act(a, t, dt, browse, free, floor, may) {
    const { items, em, song } = a, n = items.length; if (!n) return
    const timed = song.kind === 'timed', long = Math.max(0, items.tall - H * 0.5)
    const pos = q => (timed ? scroll(items, q) : H * 0.2 + long * cl((q - 6) / Math.max(20, song.dur - 16)))
    // after a seek the column travels to its new place instead of being there
    const y = pos(t); if (a.last != null && Math.abs(t - a.last - dt) > 0.3) { a.jump = cl(a.jump + a.at - y, -H * 1.1, H * 1.1); calm = 0 }
    a.last = t; a.at = y; a.jump *= Math.exp(-dt * 6.5); if (Math.abs(a.jump) < 0.3) a.jump = 0; else calm = 0
    const fresh = !a.pose; a.pose ??= items.map(() => ({ f: 0, far: 9 })); const ease = fresh ? 1 : 1 - Math.exp(-dt * 15), show = soft(a.show)
    let cur = 0; if (timed) while (cur < n - 1 && items[cur + 1].go <= t) cur++
    const order = []
    for (let i = 0; i < n; i++) {
      const it = items[i], p = a.pose[i], f = timed ? focus(items, i, t) : 0
      p.f += (f - p.f) * ease; const far = Math.abs(i - cur) + (i < cur ? 0.6 : 0); p.far += (far - p.far) * (fresh ? 1 : 1 - Math.exp(-dt * 7))
      // the lines below follow a moment later, one after the other
      const lag = timed && i > cur && dt < 0.1 ? Math.min(6, i - cur) * 0.035 : 0, up = lag ? pos(t - lag) : y
      const top = room.middle + it.y - up - a.jump - browse, seen = top < H * 1.05 && top + it.h > -H * 0.05
      if (seen) order.push([Math.abs(top + it.h / 2 - room.middle), it, p, top, i]); else if (it.pic && (top > H * 2.2 || top < -H * 1.5)) { gl.drop(it.pic.t); it.pic = null }
    }
    order.sort((x, y) => x[0] - y[0])
    for (const [d, it, p, top, i] of order) {
      if (it.dot) { if (timed) dot(it, p, t, top, em, show, free); continue }
      if (!it.pic) { if (!fresh && !may() ) { calm = 0; continue } it.pic = gl.line(it, em); it.born = fresh ? 1 : 0 }
      it.born = Math.min(1, it.born + dt / 0.25)
      const edge = soft((d / H - 0.2) / 0.3), f = p.f
      const blur = timed ? (1 - f) * Math.min(3, 0.35 + p.far * 0.62) * (1 - free) + (1 - show) * 2.4 : edge * 2 * (1 - free) + (1 - show) * 2.4
      const rest = timed ? Math.max(0.055, 0.4 - p.far * 0.075) * (1 - f) + f * 0.34 : 0.86 - edge * 0.5, held = timed ? heads(it, t, gl.heads) : (gl.heads.fill(1e5), 0)
      const z = timed ? 0.965 + 0.035 * f : 1
      gl.words(it.pic, em, room.x, top + (it.h * (1 - z)) / 2, z, { blur: cl(blur, 0, 3), rest: rest + (0.55 - rest) * free * (1 - f), lit: f, show: show * it.born, held, tint: ink, floor: [floor * 0.78, Math.max(floor, H * 0.14)] })
      spots.push({ x: room.x - em * 0.3, y: top - em * 0.2, w: it.w + em * 0.6, h: it.h + em * 0.4, t: it.t })
    }
  }
  // nobody is singing: a soft light that sharpens to a dot just as the next line begins
  function dot(it, p, t, top, em, show, free) {
    const left = it.end - t, sharp = soft(1 - (left - 0.25) / 3.2), r = em * 0.25, s = 0.5 + 0.5 * Math.sin((t - it.t) * 1.9)
    const go = Math.max(p.f, 0.2 / (1 + p.far * 0.5)) * show; if (go < 0.004) return
    gl.dot(room.x + r * 1.05, top + it.h / 2, r * (1 + 0.16 * s * (1 - sharp)), Math.max(1.2, em * (0.5 - 0.1 * s) * (1 - sharp) * 0.62), go * (0.6 + 0.4 * sharp), ink)
  }
}
