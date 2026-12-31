import {
  type Runway,
  type Flight,
  type Accent,
  measureHold,
  fly,
  follow,
  openVowels,
  paintFlight,
} from './dive-flight.js'
import type { DiveHold } from './dive-holds.js'
import type { Shot, Copy } from './dive-plan.js'
import type { Spot, Search } from './dive-mask.js'
import type { Transform } from './dive-camera.js'
import { chart } from './dive-mask.js'
import { plan } from './dive-plan.js'
import { times, after, inverse, about, SAME, spiral, sizeOf, fall, unfall } from './dive-camera.js'
import type { LookView, LookRecord, LookFrame, Box, Ink, Piece, Vocal } from './types.js'
import { place, rand, shine, sorted, clamp, smooth, mix, out } from './kit.js'

export { plan, fall, unfall, spiral }
interface Door extends Spot {
  turn: number
}
interface Path extends ReturnType<typeof spiral> {
  most: number
  steps: Transform[]
  to: Transform
}
export type Glyph = Piece & {
  ox?: number
  oy?: number
  give?: number
  onset?: number
  i?: number
  row?: number
}
interface Geometry extends Box {
  set: { pieces: Glyph[]; reading: Glyph[] }
  copies: Door[]
  door?: Door
  seat?: Door
  strip?: Box
  host?: Glyph
  run?: Runway
  accent?: Accent
}
interface Paint {
  ground: number
  type: number
  settled?: boolean
  plain?: boolean
  past?: boolean
  /** How much of it is there, 0 to 1. */
  come?: number
}
// The whole song is one camera move through its own letters. Every line sits
// inside the ink of the one before it, so the type of one is the ground of
// the next and there is no outside. In a break the camera finds the name
// of the song inside itself. A second voice has a faint copy behind it.
//
// plan() cuts the song into shots and decides how the camera gets from each
// to the next. geometry() sets a shot's type and finds where in it the camera
// can pass. Both are fixed for a song, so draw() only follows the clock.
export const context = '2d'

/** How much higher the narrow letters have to stand to be used where the broad ones were meant. */
const worthwhile = 1.12
/** How much of a fall goes by before a line that was kept back is all there. */
const arrivingShare = 0.3

// The previous line can still be sung after the camera has landed. A
// completed fall has exactly zero weight, even if the note is still held.
export function noteLean(t: number, start: number, end: number, departure?: Pick<Shot, 'go' | 'land'>) {
  const lung = (v: number) => 1 - Math.exp(-2.4 * Math.max(0, v - 0.08))
  const amount = lung(Math.min(t, end) - start)
  if (departure?.land != null) {
    const { go, land } = departure
    return amount * (1 - fall(Math.max(0, t - go) / (land - go)))
  }
  return t < end ? amount : amount * Math.exp(-11 * (t - end)) * Math.cos(9 * (t - end))
}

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
    if (!s.blank) {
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
      const options = {
        align: s.align,
        voice: s.reply ? 2 : 1,
        stretch: s.reply ? 0.76 : s.title ? 0.85 : 1,
      }
      let set = place(c, s.line, area, { ...options, style: s.style })
      // Broad letters leave most of a tall picture empty. The narrow ones stand higher in the same width.
      if (f.fill && !s.reply)
        for (const style of ['press', 'rush']) {
          const other = place(c, s.line, area, { ...options, style })
          if (other.h > set.h * worthwhile) set = other
        }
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
      k = shots[i + 1]?.way.pull ? 1 : shots[i].title ? 0 : rand(record!.seed + i * 17, 6) ** 3 * 0.6,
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
    if (!s.blank) {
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
            ...(next.title && { most: 0.26 }),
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
    const hold = record?.diveHolds?.get(i)
    if (hold) {
      const measure = (h: DiveHold) => measureHold(c, s, g.set.pieces, g.door, f, h)
      // A narrow picture has no room to travel in. The camera can still follow the letters that are there.
      Object.assign(g, measure(hold) ?? measure({ ...hold, motion: 'trace' }))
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

  // Through a title the camera gets going, keeps its speed and settles.
  function glide(long: number, x: number) {
    const a = Math.min(1.1, long * 0.3),
      b = Math.min(1.5, long * 0.35),
      speed = 1 / (long - a / 2 - b / 2),
      ease = (x: number) => x ** 3 - x ** 4 / 2
    if (x >= long) return 1
    return x < a
      ? speed * a * ease(Math.max(0, x) / a)
      : x > long - b
        ? 1 - speed * b * ease((long - x) / b)
        : speed * (a / 2 + x - a)
  }
  // How far along the way to the next shot, 0 to 1.
  function along(i: number, t: number, f: LookFrame, creeping = false): number {
    const s = shots[i],
      path = way(i, f)
    if (!path || (s.blank && t < s.go)) return 0
    // It is never quite still, and it is still moving when it lets go.
    const life = Math.max(0.2, s.go - s.cue),
      lived = Math.max(0, t - s.cue) / life
    const wish = 1.04 + 0.04 * Math.min(4.5, life)
    const far =
      path.depth < 0 ? -Math.log(wish) : Math.min(Math.log(wish), s.under.length ? 0.04 : 9, path.most / 1.15)
    const creep = (far / path.depth) * (lived < 1 ? lived : 1.15 - 0.15 * Math.exp((1 - lived) / 0.15))
    if (t <= s.go || creeping) return creep
    const long = s.land - s.go,
      elapsed = t - s.go
    const travel = s.title || (!s.blank && shots[i + 1].title) ? glide(long, elapsed) : fall(elapsed / long)
    return mix(creep, 1, travel)
  }

  // A note held is a breath: the camera leans in, or back, and lets go on the release.
  function breath(i: number, t: number, f: LookFrame) {
    const s = shots[i],
      g = geometry(i, f)
    if (s.reply) return SAME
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
      const k = noteLean(t, w.t, end, w === g.set.pieces.at(-1)!.word ? s : undefined)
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
    while (k + 1 < shots.length) {
      const next = shots[k + 1]
      const cue = next.title ? next.line.t : next.cue
      if (t < (f.still ? cue : shots[k].go)) break
      k++
    }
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
  const move = (m: Transform) => c.setTransform(m.a[0], m.a[1], -m.a[1], m.a[0], m.b[0], m.b[1])

  function word(p: Glyph, m: Transform, z: number, type: string) {
    move(z === 1 ? m : after(m, about(p.ox!, p.oy!, z)))
    c.translate(p.x, p.y)
    c.scale(p.sx, p.sy)
    c.font = p.font
    c.letterSpacing = p.tracking + 'px'
    c.fillStyle = type
    c.fillText(p.text, p.left, 0)
  }

  // A second impression just behind the face. It disappears as the camera
  // enters the letters, leaving a clean ground for the next line.
  function echo(p: Glyph, m: Transform, ground: number, type: number) {
    const depth = 1 - smooth(sizeOf(m) - 1)
    if (!depth) return
    const by = p.top * 0.075 * depth
    word(p, after(m, { a: [1, 0], b: [by, by] }), 1, shade(ground, type, 0.2))
  }

  // Leave the miniature of a later shot intact until its own approach.
  // By this point the previous shot has finished its held-note motion.
  function approaching(i: number, t: number) {
    const from = shots[i - 1]
    return from && t >= from.go + Math.min(0.09, (from.land - from.go) * 0.4)
  }

  function lettering(
    i: number,
    m: Transform,
    t: number,
    f: LookFrame,
    { ground, type, settled = false, plain = false, past = false, come = 1 }: Paint = shots[i],
  ) {
    const s = shots[i],
      g = geometry(i, f),
      scale = sizeOf(m)
    const run = f.heldNotes && !plain && !settled && ((pose && owner === i) || approaching(i, t)) && g.run
    const traveling = run && pose && owner === i && pose.start
    if (traveling) m = traveling
    if (g.w * scale < 7) return
    c.globalAlpha = smooth((g.w * scale - 7) / 12) * come
    const colour = shade(ground, type, 1),
      list: { p: Glyph; z: number; type: string; clip?: boolean }[] = []
    for (const p of g.set.pieces) {
      if (run && ((t < run.hold.start && p === run.b) || (traveling && (p === run.a || p === run.b))))
        continue
      if (run && p === run.a && t < run.hold.start) {
        const on = s.live === 'kick' ? 1 : smooth((t - p.onset! + 0.095) / 0.095)
        if (on > 0) list.push({ p: run.head, z: 1, type: shade(ground, type, on) })
        continue
      }
      if (run && owner === i && pose && !traveling && (p === run.a || p === run.b)) {
        const on = smooth((t - run.hold.release) / 0.13)
        let z = 1
        if (s.live !== 'stroke' && p === run.b)
          z += on * Math.min(0.095, p.give!) * Math.exp(-8 * (t - run.hold.release))
        list.push({ p, z, type: colour })
        continue
      }
      const x = p.x * m.a[0] - p.y * m.a[1] + m.b[0],
        y = p.x * m.a[1] + p.y * m.a[0] + m.b[1],
        far = (p.w + p.h) * scale
      if (x < -far || y < -far || x > f.w + far || y > f.h + far) continue
      if (s.reply && !plain) {
        const on = settled || past || !p.word ? 1 : smooth((t - p.onset! + 0.1) / 0.16)
        echo(p, m, ground, type)
        list.push({ p, z: 1, type: shade(ground, type, mix(0.42, 1, on)) })
        continue
      }
      if (settled || plain || !p.word || (past && s.live === 'stroke')) {
        list.push({ p, z: 1, type: colour })
        continue
      }
      const since = t - p.onset!,
        on = clamp((since + 0.03) / 0.06)
      const kick =
        1 + Math.min(p.give!, 0.095) * smooth((since + 0.045) / 0.045) * Math.exp(-8 * Math.max(0, since))
      // Once the camera lets go every word is there, whatever it came in by. Its
      // kick still has to fade by itself, or the last word jumps back into place.
      if (past || s.live === 'kick') list.push({ p, z: kick, type: colour })
      else if (s.live === 'tone') list.push({ p, z: kick, type: shade(ground, type, 0.3 + 0.7 * on) })
      else if (s.live === 'seeds') {
        const k = out((since + 0.05) / 0.14)
        list.push({ p, z: mix(0.13, 1, k) * (since > 0 ? kick : 1), type: colour })
      } else {
        // Pull back out of the stroke until it is a word.
        const k = out((since + 0.05) / 0.13)
        if (k > 0) list.push({ p, z: mix(7, 1, k), type: colour, clip: true })
      }
    }
    const alpha = c.globalAlpha
    if (pose && (i >= owner || shots[owner].way.pull)) c.globalAlpha *= 1 - pose.curtain
    const dim = c.globalAlpha
    for (const { p, z, type, clip } of list) {
      if (run && owner === i && pose && !traveling) c.globalAlpha = p === run.a || p === run.b ? alpha : dim
      if (accent && i === owner && !plain && g.accent) {
        c.globalAlpha = p.i! < accent.first || p.i! > accent.last ? alpha * (1 - accent.dim) : alpha
        if (!clip && openVowels(g.accent, accent.stretch, p, m, z, type, word)) continue
      }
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
    if (traveling) paintFlight(c, run!, pose!, f, colour, word)
    for (const p of g.set.reading) word(p, m, 1, colour)
    c.globalAlpha = 1
  }

  // Simultaneous voices share a strip above or below the lead.
  const setting = new Map<string, { pieces: Glyph[]; reading: Glyph[] }>()
  function reply(i: number, v: Vocal, f: LookFrame) {
    const s = shots[i],
      { strip, set: lead } = geometry(i, f),
      id = i + ':' + s.under.indexOf(v)
    let set = setting.get(id)
    if (!set) {
      // Voices that sing at once share the strip.
      const all = s.under.filter((o) => o.t < v.end && o.end > v.t),
        h = strip!.h / all.length
      // A short answer can otherwise dwarf a narrow row of the lead.
      const height = Math.min(h, ...lead.pieces.map((p) => p.top))
      const lane = { ...strip!, y: strip!.y + all.indexOf(v) * h + (h - height) / 2, h: height }
      set = place(c, v, lane, { voice: 2, style: s.style, align: s.align, stretch: 0.82 })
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
      const come = f.still ? 1 : smooth((t - v.t + 0.16) / 0.2),
        leave = f.still ? 0 : smooth((t - v.end + 0.04) / 0.16)
      const at = after(m, about(x, y, mix(0.96, 1, come)))
      c.globalAlpha = come * (1 - leave)
      for (const p of set.pieces) echo(p, at, s.ground, s.type)
      for (const p of [...set.pieces, ...set.reading]) {
        const on = f.still || !p.word ? 1 : smooth((t - p.onset! + 0.1) / 0.16)
        word(p, at, 1, shade(s.ground, s.type, mix(0.42, 0.875, on)))
      }
      c.globalAlpha = 1
    })
  }

  let pose: Flight | undefined, accent: ReturnType<typeof follow>, owner: number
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
      const { w, h, t } = f,
        now = [w, h, f.box.x, f.box.y, f.box.w, f.box.h].join()
      if (now !== size) {
        size = now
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
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.globalAlpha = 1
      c.fillStyle = css(palette[2])
      if (!shots.length) {
        c.fillRect(0, 0, w, h)
        return
      }

      let { k, m } = camera(t, f)
      const here = shots[k],
        back = shots[k - 1]
      if (!f.still) {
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

      owner = k
      pose = undefined
      accent = undefined
      const holds = f.heldNotes && !f.still && record?.diveHolds
      if (holds && back && t < (holds.get(k - 1)?.finish ?? -Infinity)) owner = k - 1
      const active = holds && holds.has(owner) && geometry(owner, f)
      if (active && (active.run || active.accent)) {
        // The shot remains in the previous plane for the first few frames
        // of a departure. Put the tail back into that plane before composing.
        const parent = owner === k ? SAME : inverse(way(owner, f)!.to)
        const base = after(m, parent)
        if (active.run) pose = fly(active.run, base, f)
        if (active.accent) accent = follow(active.accent, base, f)
        const camera = pose ?? accent
        if (camera) m = after(camera.view, inverse(parent))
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
        // A long silence leaves the time to read the next line in there, well before it is sung.
        if (shots[i].way.pull || shots[i - 1].hangs) break
        const parent = geometry(i - 1, f)
        if (
          f.heldNotes &&
          !f.still &&
          parent.run &&
          ((approaching(i - 1, t) &&
            t < parent.run.hold.release &&
            (parent.host === parent.run.b ||
              (parent.host === parent.run.a && parent.door!.x > parent.run.right))) ||
            (pose && i === owner + 1 && pose.curtain > 0.999))
        )
          break
        const host = parent.host,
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
      // It comes up as the camera sets off.
      const come =
        back?.hangs && !f.still ? smooth((t - back.go) / ((back.land - back.go) * arrivingShare)) : 1
      seen.sort((a, b) => a.depth - b.depth)
      const outer = seen[0].copy ?? shots[seen[0].i]
      c.fillStyle = shade(outer.ground, outer.type, 0)
      c.fillRect(0, 0, w, h)
      for (const o of seen) {
        if (o.i === owner && !o.copy && pose?.curtain) {
          c.setTransform(1, 0, 0, 1, 0, 0)
          c.fillStyle = shade(shots[owner].ground, shots[owner].type, 0)
          c.globalAlpha = pose.curtain
          c.fillRect(0, 0, w, h)
          c.globalAlpha = 1
        }
        lettering(o.i, o.m, t, f, {
          ...(o.copy ?? shots[o.i]),
          settled: f.still,
          plain: !!o.copy,
          past: !!o.past,
          come: o.i >= k ? come : 1,
        })
        if (o.i === k && !o.copy && here.under.length) company(k, o.m, t, f)
        if (o.i === k - 1 && !o.copy && back.under.length) company(k - 1, o.m, t, f)
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      // Set the shots to come one frame at a time.
      if (!k || t > back.land) {
        const soon = [k + 1, k + 2, k + 3]
        const i = soon.find((i) => i < shots.length && !known.has(i))
        if (i) geometry(i, f)
      }
    },
    close() {
      known.clear()
    },
  }
}
