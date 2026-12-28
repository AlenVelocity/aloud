import type { Shot, Run, Copy } from './dive-plan.js'
import type { Spot, Search } from './dive-mask.js'
import type { Transform } from './dive-camera.js'
import { chart } from './dive-mask.js'
import { plan } from './dive-plan.js'
import { times, after, inverse, about, SAME, spiral, sizeOf, fall, unfall } from './dive-camera.js'
import type { LookView, LookRecord, LookFrame, Box, Ink, Piece, Vocal } from './types.js'
import { place, rand, shine, sorted, clamp, smooth, mix, out } from './kit.js'
import { SIGNS, pathOf } from './signs.js'

export { plan, fall, unfall, spiral }
interface Door extends Spot {
  turn: number
}
interface Path extends ReturnType<typeof spiral> {
  most: number
  steps: Transform[]
  to: Transform
}
type Glyph = Piece & { path?: Path2D; ox?: number; oy?: number; give?: number; onset?: number; i?: number }
interface Geometry extends Box {
  set: { pieces: Glyph[]; reading: Glyph[] }
  copies: Door[]
  door?: Door
  seat?: Door
  strip?: Box
  host?: Glyph
}
interface Paint {
  ground: number
  type: number
  settled?: boolean
  plain?: boolean
  past?: boolean
}
// The whole song is one camera move through its own letters. Every line sits
// inside the ink of the one before it, so the type of one is the ground of
// the next and there is no outside. Where nobody sings, it falls through the
// signs that sheet music has for a silence.
//
// The other singers are letters inside letters too: solid like the lead, with
// rings of their own ink round them that open as they come in and fade with
// distance, like the walls of the letters further out.
//
// plan() cuts the song into shots and decides how the camera gets from each
// to the next. geometry() sets a shot's type and finds where in it the camera
// can pass. Both are fixed for a song, so draw() only follows the clock.
export const context = '2d'

// The rings of a reply: how far out each one starts and ends, in the units a
// letter is drawn in, and how much of the ink is left in it.
const RINGS = [
  [6, 10, 1],
  [16, 19, 0.55],
  [25, 27, 0.3],
]
// How many pixels of them to keep, and how many times the picture itself. A small picture is one of several.
const PRINTED = 24e6,
  SHEETS = 12

// Every light tone reads on every dark one, whatever the cover is.
const css = (c: number[]) => `rgb(${c.map((v) => Math.round(clamp(v) * 255)).join(' ')})`
function tones(ink: Ink[]) {
  const {
    bright,
    pale,
    dark: black,
    deep: [first, third],
  } = sorted(ink)
  const top = Math.max(...third)
  // A light tint of the third colour, so lights are more than cream and one hue.
  const tint = third.map((v) => mix(v / top, 1, 0.42))
  const light = [pale, bright, tint].map((c) => {
    let n = 0
    while (shine(c) < 0.5 && n++ < 20) c = c.map((v) => mix(v, 1, 0.1))
    return c
  })
  const least = Math.min(...light.map(shine))
  const dark = ([first, third, black] as number[][]).map((c) => {
    let n = 0
    while ((least + 0.05) / (shine(c) + 0.05) < 5 && n++ < 40) c = c.map((v) => v * 0.94)
    return c
  })
  return [light[0], light[1], dark[0], dark[1], dark[2], light[2]]
}

export function open(canvas: {
  getContext(kind: '2d', options: CanvasRenderingContext2DSettings): CanvasRenderingContext2D | null
}): LookView {
  const c = canvas.getContext('2d', { alpha: false })!
  let shots: Shot[] = [],
    record: LookRecord | null = null,
    size = '',
    inks = '',
    palette: number[][] = []
  const known = new Map<number, Geometry>(),
    shades = new Map<number, string>()

  const shade = (from: number, to: number, k: number) => {
    k = Math.round(clamp(k) * 16)
    const id = from * 1000 + to * 100 + k
    if (!shades.has(id)) shades.set(id, css(palette[from].map((v, i) => mix(v, palette[to][i], k / 16))))
    return shades.get(id)!
  }

  // The type of a shot, where it goes and how much of the screen it takes.
  const laid = new Map<number, Geometry>()
  function layout(i: number, f: LookFrame) {
    if (laid.has(i)) return laid.get(i)!
    const s = shots[i],
      next = shots[i + 1],
      { w, h, box } = f
    let g: Geometry = { set: { pieces: [], reading: [] }, copies: [], x: 0, y: 0, w, h }
    if (s.sign != null) {
      const { w: a, h: b } = SIGNS[s.sign],
        z = Math.min((w * 0.84) / a, (h * 0.94) / b),
        x = (w - a * z) / 2,
        y = (h - b * z) / 2
      g = {
        set: {
          pieces: [
            {
              path: pathOf(s.sign),
              x,
              y: y + b * z,
              top: b * z,
              w: a * z,
              h: b * z,
              sx: z,
              sy: z,
              text: '',
              left: 0,
              bottom: 0,
              font: '',
              tracking: 0,
            },
          ],
          reading: [],
        },
        copies: [],
        x,
        y,
        w: a * z,
        h: b * z,
      }
    } else if (!s.blank) {
      // Leave the camera room to creep in, and more of it for a long note.
      const held = Math.max(0, ...(s.line.words ?? []).map((v) => (v.release ?? v.end) - v.t))
      const shy = next?.way.pull
        ? 0.01
        : Math.min(0.09, 0.02 + 0.016 * (s.end - s.cue) + (held > 0.7 ? 0.03 : 0))
      let area = {
          x: box.x + box.w * shy,
          y: box.y + box.h * shy,
          w: box.w * (1 - 2 * shy),
          h: box.h * (1 - 2 * shy),
        },
        strip
      if (s.under.length) {
        const part = h > w ? 0.2 : 0.25
        strip = { ...area, h: area.h * part, y: s.high ? area.y : area.y + area.h * (1 - part) }
        area = { ...area, h: area.h * (0.91 - part), y: s.high ? area.y + area.h * (part + 0.09) : area.y }
      }
      const set = place(c, s.line, area, { style: s.style, align: s.align })
      const all = [...set.pieces, ...set.reading, ...(strip ? [{ ...strip, top: 0 }] : [])]
      const x = Math.min(...all.map((p) => p.x)),
        y = Math.min(...all.map((p) => p.y - p.top))
      g = {
        set,
        strip,
        copies: [],
        x,
        y,
        w: Math.max(...all.map((p) => p.x + p.w)) - x,
        h: Math.max(...all.map((p) => p.y - p.top + p.h)) - y,
      }
    }
    laid.set(i, g)
    return g
  }

  // What must fit inside the letter it sits in. Just the type is enough, and
  // then the edges of that letter stay in sight around it. Some fill the screen.
  function clear(i: number, f: LookFrame) {
    const g = layout(i, f),
      k = shots[i + 1]?.way.pull ? 1 : shots[i].sign != null ? 0 : rand(record!.seed + i * 17, 6) ** 3 * 0.6,
      m = 0.035 * Math.min(f.w, f.h)
    const x = mix(g.x - m, 0, k),
      y = mix(g.y - m, 0, k)
    return { x, y, w: mix(g.x + g.w + m, f.w, k) - x, h: mix(g.y + g.h + m, f.h, k) - y }
  }

  /** The spots in a shot: door for what comes next, seat for what it pulled out of. */
  function geometry(i: number, f: LookFrame) {
    if (known.has(i)) return known.get(i)!
    const s = shots[i],
      next = shots[i + 1],
      { w, h } = f,
      g = layout(i, f),
      { set } = g
    if (s.sign != null) {
      // Its widest spots are known. What comes next goes in one of them, as big as a circle there allows.
      const { spots } = SIGNS[s.sign],
        [x, y, r] = spots[Math.floor(rand(record!.seed + i * 131, 2) * spots.length)]
      const p = set.pieces[0],
        need = clear(i + 1, f),
        { turn } = next.way,
        z = (0.94 * r * p.sx) / (Math.hypot(need.w, need.h) / 2)
      const off = times(
        [z * Math.cos(turn), z * Math.sin(turn)],
        [need.x + (need.w - w) / 2, need.y + (need.h - h) / 2],
      )
      g.door = { x: p.x + x * p.sx - off[0], y: p.y - p.top + y * p.sy - off[1], s: z, turn }
    } else if (!s.blank) {
      const find = chart(set, w, h)
      const r = (n: number) => rand(record!.seed + i * 131, n)
      const seek = (way: string, turn: number, n: number, options?: Search) => {
        const got =
          find(way, turn, r(n), options) ??
          (way === 'hole'
            ? find('open', turn, r(n), { ...options, most: 0.1, box: g })
            : find(way, 0, r(n), { ...options, least: 0.002 }))
        return got ?? { x: g.x + g.w / 2, y: g.y + g.h / 2, s: 0.02 }
      }
      const doors: Door[] = []
      if (s.way.pull) doors.push((g.seat = { ...seek('ink', s.way.turn, 1), turn: s.way.turn }))
      s.way.copies.forEach((copy, k) => {
        const turn = s.way.copies[k + 1]?.turn ?? 0
        g.copies.push({ ...seek('ink', turn, 5 + k, { avoid: g.copies, need: clear(i, f) }), turn })
      })
      if (next && !next.way.pull) {
        const quick = s.land - s.go < 0.4
        g.door = {
          ...seek(next.way.region, next.way.turn, 2, {
            avoid: doors,
            need: clear(i + 1, f),
            favour: quick ? set.pieces.at(-1) : null,
            ...(next.sign != null && { most: 0.26 }),
          }),
          turn: next.way.turn,
        }
      }
      // Each word grows from the middle of its own fattest stroke.
      for (const p of set.pieces) {
        const at = find('ink', 0, 0.5, {
          most: 1,
          least: 0.001,
          rough: true,
          box: { x: p.x, y: p.y - p.top, w: p.w, h: p.h },
        })
        const held = [g.door, g.seat].find(
          (d) => d && d.x >= p.x && d.x <= p.x + p.w && d.y >= p.y - p.top && d.y <= p.y - p.top + p.h,
        )
        const q = held ?? at ?? { x: p.x + p.w / 2, y: p.y - p.top / 2 }
        p.ox = q.x
        p.oy = q.y
        if (held && held === g.door) g.host = p
        const tight = (!p.space && p.i) || set.pieces[p.i! + 1]?.space === false
        p.give = Math.min(((tight ? 3 : 30) * p.sx) / Math.max(p.w, 1), (22 * p.sy) / Math.max(p.h, 1))
      }
    }
    known.set(i, g)
    return g
  }

  const nest = (spot: Door, f: LookFrame) => {
    const a = [spot.s * Math.cos(spot.turn), spot.s * Math.sin(spot.turn)],
      m = times(a, [f.w / 2, f.h / 2])
    return { a, b: [spot.x - m[0], spot.y - m[1]] }
  }
  const ways = new Map<number, Path>()
  /** From shot i to the one after it. to puts its plane in this one's, steps does so for the copies between. */
  function way(i: number, f: LookFrame) {
    if (ways.has(i)) return ways.get(i)!
    const next = shots[i + 1]
    if (!next) return null
    const a = geometry(i, f),
      b = geometry(i + 1, f),
      steps = []
    let to, turn
    if (next.way.pull) {
      to = inverse(nest(b.seat!, f))
      turn = -b.seat!.turn
    } else {
      to = nest(a.door!, f)
      turn = a.door!.turn
      for (const q of b.copies) {
        steps.push(to)
        to = after(to, nest(q, f))
        turn += q.turn
      }
    }
    const path = { to, steps, most: 0, ...spiral(to, turn) }
    path.most = room(a, f, 0.4, (v) => path.at(v / path.depth))
    ways.set(i, path)
    return path
  }

  // The most of something, up to max, that still leaves every letter of a shot on the screen.
  function room(g: Geometry, f: LookFrame, max: number, at: (v: number) => Transform) {
    const pad = 0.016 * f.w,
      ok = (v: number) => {
        const m = at(v)
        return [
          [g.x, g.y],
          [g.x + g.w, g.y],
          [g.x, g.y + g.h],
          [g.x + g.w, g.y + g.h],
        ].every((q) => {
          const p = times(m.a, q),
            x = p[0] + m.b[0],
            y = p[1] + m.b[1]
          return x > pad && y > pad && x < f.w - pad && y < f.h - pad
        })
      }
    if (ok(max)) return max
    let lo = 0,
      hi = max
    for (let i = 0; i < 9; i++) {
      const v = (lo + hi) / 2
      ok(v) ? (lo = v) : (hi = v)
    }
    return lo
  }

  // An even fall of depth in long seconds: it gets going, keeps its speed and settles.
  function sunk(depth: number, long: number, x: number) {
    const a = Math.min(1.1, long * 0.3),
      b = Math.min(1.5, long * 0.35),
      speed = depth / (long - a / 2 - b / 2),
      ease = (x: number) => x ** 3 - x ** 4 / 2
    if (x >= long) return depth
    return x < a
      ? speed * a * ease(Math.max(0, x) / a)
      : x > long - b
        ? depth - speed * b * ease((long - x) / b)
        : speed * (a / 2 + x - a)
  }
  const sinking = (run: Run, t: number) => sunk(run.depths.at(-1)!, run.end - run.start, t - run.start)
  /** Shares out a silence by how deep each sign in it is, so that the speed never changes on the way. */
  function pace(run: Run, f: LookFrame) {
    if (run.size === size) return run
    run.size = size
    // The line has crept a little of the way by itself.
    run.crept = along(run.from, run.start, f)
    run.depths = [0]
    for (let i = run.from; i <= run.to; i++)
      run.depths.push(run.depths.at(-1)! + way(i, f)!.depth * (i === run.from ? 1 - run.crept : 1))
    for (let i = run.from + 1; i <= run.to; i++) {
      let lo = run.start,
        hi = run.end
      for (let n = 0; n < 30; n++) {
        const m = (lo + hi) / 2
        sinking(run, m) < run.depths[i - run.from] ? (lo = m) : (hi = m)
      }
      shots[i].cue = shots[i].go = shots[i - 1].land = lo
    }
    return run
  }

  // How far along the way to the next shot, 0 to 1.
  function along(i: number, t: number, f: LookFrame, creeping = false): number {
    const s = shots[i],
      path = way(i, f)
    if (!path || (s.blank && t < s.go)) return 0
    if (s.run && (i > s.run.from || (t > s.run.start && !creeping))) {
      const { depths, from, crept } = pace(s.run, f),
        n = i - from,
        u = clamp((sinking(s.run, t) - depths[n]) / (depths[n + 1] - depths[n]))
      return n ? u : mix(crept, 1, u)
    }
    // It is never quite still, and it is still moving when it lets go.
    const life = Math.max(0.2, s.go - s.cue),
      lived = Math.max(0, t - s.cue) / life
    const wish = 1.04 + 0.04 * Math.min(4.5, life)
    const far =
      path.depth < 0 ? -Math.log(wish) : Math.min(Math.log(wish), s.under.length ? 0.04 : 9, path.most / 1.15)
    const creep = (far / path.depth) * (lived < 1 ? lived : 1.15 - 0.15 * Math.exp((1 - lived) / 0.15))
    if (t <= s.go || creeping) return creep
    return 1 - (1 - creep) * (1 - fall((t - s.go) / (s.land - s.go)))
  }

  // A note held is a breath: the camera leans in, or back, and lets go on the release.
  function breath(i: number, t: number, f: LookFrame) {
    const s = shots[i],
      g = geometry(i, f)
    let m = SAME,
      now: Transform | undefined
    for (const p of g.set.pieces) {
      const w = p.word
      if (!w) continue
      const end = w.release ?? w.end,
        long = end - w.t
      if (!w || !(long > 0.55) || t < w.t || (p.i && g.set.pieces[p.i - 1].word === w)) continue
      const last = p.i === g.set.pieces.length - 1,
        back = last && s.inhale
      const lung = (v: number) => 1 - Math.exp(-2.4 * Math.max(0, v - 0.08))
      // The last word of a line lets go on the way down. Springing back first would be a stumble.
      const left =
        s.land && w === g.set.pieces.at(-1)!.word ? 1 - fall(Math.max(0, t - s.go) / (s.land - s.go)) : 0
      const k =
        t < end || left
          ? lung(Math.min(long, t - w.t)) * (left || 1)
          : lung(long) * Math.exp(-11 * (t - end)) * Math.cos(9 * (t - end))
      // The creep has moved the type since it was set. Lean from where it is now.
      now ??= way(i, f)?.at(along(i, Math.min(t, s.go ?? t), f, true)) ?? SAME
      const q = times(now.a, [p.ox!, p.oy!]),
        turn = 0.04 * (i % 2 ? 1 : -1)
      const lean = (v: number) => about(q[0] + now!.b[0], q[1] + now!.b[1], 1 + v, back ? 0 : v * turn)
      const most = back
        ? -0.1
        : room(g, f, (last ? 0.22 : 0.15) * Math.min(1, 0.45 + long / 2.2), (v) => after(lean(v), now!))
      m = after(lean(most * k), m)
    }
    return m
  }

  /** The shot being sung at t, or the one being flown to, and where its plane is. */
  function camera(t: number, f: LookFrame) {
    let k = 1
    while (k + 1 < shots.length && (f.still ? shots[k + 1].cue : shots[k].go) <= t) k++
    if (f.still) return { k, m: SAME }
    if (k === 1 && t < shots[0].go) k = 0
    const back = shots[k - 1]
    let m = SAME
    if (k) {
      let rest = SAME
      if (k > 1) {
        // What was left of the landing before this one fades as the camera goes.
        const left = 1 - along(k - 2, t, f),
          hush = 1 - smooth((t - back.go) / (back.land - back.go))
        if (left * hush > 1e-6) rest = after(way(k - 2, f)!.at(1 - left * hush), way(k - 2, f)!.to)
      }
      m = after(after(way(k - 1, f)!.at(along(k - 1, t, f)), rest), way(k - 1, f)!.to)
    }
    if (t > shots[k].cue || !k) m = after(way(k, f)?.at(along(k, t, f)) ?? SAME, m)
    return { k, m }
  }
  // Every sign has its own middle to fall towards. The mean of a moment before
  // and a moment after rounds the corner from one to the next.
  function steady(k: number, t: number, f: LookFrame, wide: number) {
    const mid = [f.w / 2, f.h / 2]
    let sum = 0,
      zoom = 0,
      turn = 0,
      x = 0,
      y = 0,
      first
    for (let n = -8; n <= 8; n++) {
      const one = camera(t + (n / 9) * wide, f),
        share = (1 - (n / 9) ** 2) ** 2
      let { m } = one
      for (let i = one.k; i > k; i--) m = after(m, inverse(way(i - 1, f)!.to))
      for (let i = one.k; i < k; i++) m = after(m, way(i, f)!.to)
      const back = inverse(m),
        at = times(back.a, mid),
        angle = Math.atan2(m.a[1], m.a[0])
      first ??= angle
      sum += share
      zoom += share * Math.log(sizeOf(m))
      turn += share * (angle - 2 * Math.PI * Math.round((angle - first) / (2 * Math.PI)))
      x += share * (at[0] + back.b[0])
      y += share * (at[1] + back.b[1])
    }
    const z = Math.exp(zoom / sum),
      a = [z * Math.cos(turn / sum), z * Math.sin(turn / sum)],
      at = times(a, [x / sum, y / sum])
    return { a, b: [mid[0] - at[0], mid[1] - at[1]] }
  }

  const move = (m: Transform) => c.setTransform(m.a[0], m.a[1], -m.a[1], m.a[0], m.b[0], m.b[1])

  function word(p: Glyph, m: Transform, z: number, type: string) {
    move(z === 1 ? m : after(m, about(p.ox!, p.oy!, z)))
    if (p.path) {
      c.translate(p.x, p.y - p.top)
      c.scale(p.sx, p.sy)
      c.fillStyle = type
      c.fill(p.path)
      return
    }
    c.translate(p.x, p.y)
    c.scale(p.sx, p.sy)
    c.font = p.font
    c.letterSpacing = p.tracking + 'px'
    c.fillStyle = type
    c.fillText(p.text, p.left, 0)
  }

  // Stroking large type costs more than the rest of a frame together, so each
  // ring is printed once, a word at a time, and only scaled from then on.
  const prints = new Map<Glyph, { tone: string; sheets: OffscreenCanvas[]; size: number; used: number }>()
  let printed = 0,
    printable = PRINTED,
    count = 0
  function forget(p: Glyph) {
    printed -= prints.get(p)?.size ?? 0
    prints.delete(p)
  }
  function print(p: Glyph, ground: number, type: number) {
    const tone = ground + '|' + type,
      made = prints.get(p)
    if (made?.tone === tone) {
      made.used = count
      return made.sheets
    }
    forget(p)
    const fine = Math.min(1, 320 / p.h),
      sheets = RINGS.flatMap(([from, to, left]) =>
        [to, from].map((edge, k) => {
          const { w, h } = reach(p, edge),
            sheet = new OffscreenCanvas(Math.ceil(w * fine), Math.ceil(h * fine)),
            s = sheet.getContext('2d')!
          s.scale(sheet.width / w, sheet.height / h)
          s.translate((w - p.w) / 2, (h - p.top - drop(p)) / 2 + p.top)
          s.scale(p.sx, p.sy)
          s.font = p.font
          s.letterSpacing = p.tracking + 'px'
          s.lineJoin = 'round'
          s.lineWidth = 2 * edge
          s.fillStyle = s.strokeStyle = shade(ground, type, k ? 0 : left)
          s.strokeText(p.text, p.left, 0)
          s.fillText(p.text, p.left, 0)
          return sheet
        }),
      ),
      size = sheets.reduce((n, s) => n + s.width * s.height, 0)
    // Make room, but never by dropping a word that is on screen.
    for (const [old, { used }] of prints) if (printed + size > printable && used < count - 1) forget(old)
    prints.set(p, { tone, sheets, size, used: count })
    printed += size
    return sheets
  }
  const drop = (p: Glyph) => (p.bottom ?? 0) * p.sy
  /** The ink of a word and a ring round it, with a pixel or two to spare. */
  const reach = (p: Glyph, edge: number) => ({
    w: p.w + 2 * edge * p.sx + 4,
    h: p.top + drop(p) + 2 * edge * p.sy + 4,
  })

  // Outermost ring first, and all the words of one ring before the next, so
  // that rings of neighbours run together instead of crossing.
  function rings(list: { p: Glyph; m: Transform; z: number; since: number }[], ground: number, type: number) {
    for (let j = RINGS.length - 1; j >= 0; j--)
      for (const k of [0, 1])
        for (const { p, m, z, since } of list) {
          // They leave the letter one after another and stop a little late, like a ripple.
          const s = (since - 0.02 - 0.055 * j) / 0.34,
            // They close again as the camera goes in. A print that much larger would be a blur.
            shut = smooth((Math.log2(sizeOf(m)) - 0.2) / 0.9),
            open = (s <= 0 ? 0 : s >= 4 ? 1 : 1 - Math.exp(-4.6 * s) * Math.cos(5.4 * s)) * (1 - shut)
          if (open < 0.02) continue
          const edge = RINGS[j][1 - k],
            full = reach(p, edge),
            now = reach(p, edge * open)
          move(z === 1 ? m : after(m, about(p.ox!, p.oy!, z)))
          c.translate(p.x + p.w / 2, p.y + (drop(p) - p.top) / 2)
          c.scale(now.w / full.w, now.h / full.h)
          c.drawImage(print(p, ground, type)[2 * j + k], -full.w / 2, -full.h / 2, full.w, full.h)
        }
  }
  // Print one word that is about to be sung, if there is one.
  function prepare(k: number, f: LookFrame) {
    if (printed > printable) return
    for (let i = k; i < Math.min(shots.length, k + 3); i++) {
      if (!known.has(i)) return
      const s = shots[i],
        words = [
          ...(s.reply ? geometry(i, f).set.pieces : []),
          ...s.under.flatMap((v) => (f.t > v.end ? [] : reply(i, v, f).pieces)),
        ]
      const p = words.find((p) => prints.get(p)?.tone !== s.ground + '|' + s.type)
      if (p) {
        print(p, s.ground, s.type)
        return
      }
    }
  }

  function lettering(
    i: number,
    m: Transform,
    t: number,
    f: LookFrame,
    { ground, type, settled = false, plain = false, past = false }: Paint = shots[i],
  ) {
    const s = shots[i],
      g = geometry(i, f),
      scale = sizeOf(m)
    if (g.w * scale < 7) return
    c.globalAlpha = smooth((g.w * scale - 7) / 12)
    const colour = shade(ground, type, 1),
      list: { p: Glyph; m: Transform; z: number; since: number; type: string; clip?: boolean }[] = []
    for (const p of g.set.pieces) {
      const x = p.x * m.a[0] - p.y * m.a[1] + m.b[0],
        y = p.x * m.a[1] + p.y * m.a[0] + m.b[1],
        far = (p.w + p.h) * scale
      if (x < -far || y < -far || x > f.w + far || y > f.h + far) continue
      if (settled || plain || !p.word || (past && s.live === 'stroke')) {
        list.push({ p, m, z: 1, since: settled || plain ? 9 : t - s.cue, type: colour })
        continue
      }
      const since = t - p.onset!,
        on = clamp((since + 0.03) / 0.06)
      const kick =
        1 + Math.min(p.give!, 0.095) * smooth((since + 0.045) / 0.045) * Math.exp(-8 * Math.max(0, since))
      // Once the camera lets go every word is there, whatever it came in by. Its
      // kick still has to fade by itself, or the last word jumps back into place.
      if (past || s.live === 'kick') list.push({ p, m, z: kick, since, type: colour })
      else if (s.live === 'tone')
        list.push({ p, m, z: kick, since, type: shade(ground, type, 0.3 + 0.7 * on) })
      else if (s.live === 'seeds') {
        const k = out((since + 0.05) / 0.14)
        list.push({ p, m, z: mix(0.13, 1, k) * (since > 0 ? kick : 1), since, type: colour })
      } else {
        // Pull back out of the stroke until it is a word.
        const k = out((since + 0.05) / 0.13)
        if (k > 0) list.push({ p, m, z: mix(7, 1, k), since, type: colour, clip: true })
      }
    }
    // The coloured copies on the way in fly past too fast for rings.
    if (s.reply && !plain) rings(list, ground, type)
    for (const { p, z, type, clip } of list) {
      if (!clip) {
        word(p, m, z, type)
        continue
      }
      c.save()
      move(m)
      c.beginPath()
      c.rect(p.x - 2, p.y - p.top - 2, p.w + 4, p.h + 4)
      c.clip()
      word(p, m, z, type)
      c.restore()
    }
    for (const p of g.set.reading) word(p, m, 1, colour)
    c.globalAlpha = 1
  }

  // The voice under the lead hangs at another depth, so it slides against it.
  const setting = new Map<string, { pieces: Glyph[]; reading: Glyph[] }>()
  function reply(i: number, v: Vocal, f: LookFrame) {
    const s = shots[i],
      { strip } = geometry(i, f),
      id = i + ':' + s.under.indexOf(v)
    let set = setting.get(id)
    if (!set) {
      // Voices that sing at once share the strip.
      const all = s.under.filter((o) => o.t < v.end && o.end > v.t),
        h = strip!.h / all.length
      const lane = { ...strip!, y: strip!.y + all.indexOf(v) * h, h: all.length > 1 ? h * 0.86 : h }
      set = place(c, v, lane, { voice: 2, style: s.style, align: s.align })
      setting.set(id, set)
    }
    return set
  }
  function company(i: number, m: Transform, t: number, f: LookFrame) {
    const s = shots[i],
      g = geometry(i, f)
    s.under.forEach((v) => {
      if (t < v.t - 0.16 || t > v.end + 0.12 || (f.still && (t < v.t || t > v.end))) return
      const set = reply(i, v, f),
        x = g.strip!.x + g.strip!.w / 2,
        y = g.strip!.y + g.strip!.h / 2
      const come = f.still ? 1 : out((t - v.t + 0.16) / 0.3),
        leave = f.still ? 0 : clamp((t - v.end + 0.04) / 0.16)
      let z = mix(0.2, 1, come) * (1 - 0.8 * leave ** 2)
      const from = g.door ?? g.seat ?? { x: g.x + g.w / 2, y: g.y + g.h / 2 },
        k = v.kind === 'answer' ? 1 - come : 0
      const own = after(
        { a: [1, 0], b: [(from.x - x) * k, (from.y - y) * k] },
        about(x, y, z * (f.still ? 1 : 1 + 0.05 * clamp((t - v.t) / 2))),
      )
      c.globalAlpha = Math.min(1, come * 1.6) * (1 - leave)
      const at = after(m, own),
        type = shade(s.ground, s.type, 1)
      rings(
        set.pieces.map((p) => ({ p, m: at, z: 1, since: f.still ? 9 : t - v.t })),
        s.ground,
        s.type,
      )
      for (const p of [...set.pieces, ...set.reading]) word(p, at, 1, type)
      c.globalAlpha = 1
    })
  }

  return {
    song(r) {
      record = r
      shots = r ? plan(r) : []
      known.clear()
      laid.clear()
      ways.clear()
      setting.clear()
    },
    draw(f) {
      count++
      const { w, h, t } = f,
        now = [w, h, f.box.x, f.box.y, f.box.w, f.box.h].join()
      if (now !== size) {
        size = now
        printable = Math.min(PRINTED, w * h * SHEETS)
        known.clear()
        laid.clear()
        ways.clear()
        setting.clear()
      }
      const pairs = f.ink.map((p) => p.ground + p.type).join()
      if (pairs !== inks) {
        inks = pairs
        palette = tones(f.ink)
        shades.clear()
        prints.clear()
        printed = 0
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.globalAlpha = 1
      c.fillStyle = css(palette[2])
      if (!shots.length) {
        c.fillRect(0, 0, w, h)
        return
      }

      const run = shots.find((s) => s.run && t < s.run.end)?.run
      if (run && t > run.start - 0.2) pace(run, f)
      let { k, m } = camera(t, f)
      const here = shots[k],
        back = shots[k - 1]
      if (!f.still) {
        const wide = run ? Math.min(0.75, t - run.start, run.end - t) : 0
        if (wide > 0.02) m = steady(k, t, f, wide)
        // Nothing out here is level for long.
        const drift =
          0.015 *
          Math.sin(
            (t * 2 * Math.PI) / (3 + 2.4 * Math.min(4, record!.pace || 3)) + rand(record!.seed, 12) * 6,
          )
        let lean = after(about(w / 2, h * 0.45, 1, drift), breath(k, t, f))
        if (k && t < back.land + 0.5) lean = after(lean, breath(k - 1, t, f))
        m = after(lean, m)
      }

      // Everything in sight, outermost first.
      const seen: { i: number; m: Transform; depth: number; past?: boolean; copy?: Copy }[] = [
        { i: k, m, depth: 0 },
      ]
      let q = m,
        depth = 0
      // The walls of the letter it is in stand nearer than the line, so they part.
      const walls = (i: number) => {
        // Nothing comes after the last line, so it has no landing of its own.
        const since = Math.max(0, t - (shots[i + 1].land ?? t))
        return about(
          w / 2,
          h * 0.45,
          1 + 0.45 * (1 - Math.exp(-since / 3.2)),
          0.025 * (1 - Math.exp(-since / 4)) * (i % 2 ? 1 : -1),
        )
      }
      for (let i = k - 1; i >= Math.max(0, k - 2); i--) {
        const path = way(i, f)!,
          out = shots[i + 1].way.pull
        q = after(out || f.still ? q : after(q, walls(i)), inverse(path.to))
        depth += out ? 1 : -1
        // Pulling out put it in a new letter. The one it came in by is gone.
        if (i < k - 1 && !out && here.way.pull) break
        seen.push({ i, m: q, depth, past: true })
        if (!out)
          path.steps.forEach((step, n) =>
            seen.push({
              i: i + 1,
              m: after(q, step),
              depth: depth + (n + 1) / 9,
              copy: shots[i + 1].way.copies[n],
            }),
          )
        if (f.still && !out) {
          seen.length = 1
          break
        }
      }
      q = m
      depth = 0
      for (let i = k + 1; i < Math.min(shots.length, k + 3); i++) {
        if (shots[i].way.pull) break
        const host = geometry(i - 1, f).host,
          live = shots[i - 1].live
        if (!f.still && host?.word && t < host.onset! + 0.06 && (live === 'seeds' || live === 'stroke')) break
        const path = way(i - 1, f)!
        path.steps.forEach((step, n) =>
          seen.push({ i, m: after(q, step), depth: depth + (n + 1) / 9, copy: shots[i].way.copies[n] }),
        )
        q = after(q, path.to)
        if (sizeOf(q) < 0.004) break
        seen.push({ i, m: q, depth: ++depth })
      }
      seen.sort((a, b) => a.depth - b.depth)
      const outer = seen[0].copy ?? shots[seen[0].i]
      c.fillStyle = shade(outer.ground, outer.type, 0)
      c.fillRect(0, 0, w, h)
      for (const o of seen) {
        lettering(o.i, o.m, t, f, {
          ...(o.copy ?? shots[o.i]),
          settled: f.still,
          plain: !!o.copy,
          past: !!o.past,
        })
        if (o.i === k && !o.copy && here.under.length) company(k, o.m, t, f)
        if (o.i === k - 1 && !o.copy && back.under.length) company(k - 1, o.m, t, f)
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      // Set the shots to come while nothing is moving, one a frame. Before a
      // silence that takes in the lines after it, since there is no stop on the way.
      if (!k || t > back.land) {
        const soon = [k + 1, k + 2, k + 3],
          next = shots.slice(k, k + 4).find((s) => s.run && s.run.end > t)?.run
        if (next) soon.push(next.to + 1, next.to + 2, next.to + 3)
        const i = soon.find((i) => i < shots.length && !known.has(i))
        if (i) geometry(i, f)
        else prepare(k, f)
      }
    },
    close() {
      known.clear()
      prints.clear()
    },
  }
}
