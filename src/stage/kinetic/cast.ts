import type { Transform, Act } from './moves.js'
import type {
  Box,
  CanvasContext,
  LookFrame,
  LookRecord,
  Scene,
  Line,
  Vocal,
  Piece,
  LeadPiece,
  Layout,
} from '../looks/types.js'
type Paint = (piece: Piece) => void
interface Pen {
  lead: Paint
  voice: Paint
  /** The echoes a reply sends out. Leave it out if the look has its own way to do that. */
  ring?: Paint
  flat: Paint
}
type Cue = Pick<Act, 'enter' | 'leave' | 'live' | 'dir'> & { build?: boolean }
type SeededPiece = LeadPiece & { a: number; b: number }
interface CastLayout extends Layout {
  pieces: SeededPiece[]
  letters: (SeededPiece & { piece: SeededPiece })[]
  rows: { start: number; top: number; bottom: number }[]
}
interface PerformanceOptions {
  t: number
  from: number
  to: number
  gone: number
  far?: number
  still: boolean
  amp: number
  bass: number
  paint: Paint
  reading: Paint
  word: string
}
// Puts the words of a song on a 2D canvas, moving. Paper draws the result as
// it is. Prism reads it as printing plates. Nothing here remembers a frame.
import { place, letters, rand, clamp, smooth, sustain } from '../looks/kit.js'
import { arrivals, exits, lives, lights, direct, handover, mix } from './moves.js'

const layoutCacheLimit = 40
const WORD = ['stretch', 'swell', 'hinge', 'drop'],
  VOICE = ['track', 'swell', 'hinge', 'whip']
// How hard everything moves. Barely at 0, as it was meant at .5, too much at 1.
const force = (wild: number) => (wild < 0.5 ? mix(0.15, 1.075, 2 * wild) : mix(1.075, 2.3, 2 * wild - 1))

function hang(ctx: CanvasContext, m: Transform, x: number, y: number, w: number, h: number) {
  const px = x + w * (m.ax ?? 0.5),
    py = y - h * (m.ay ?? 0.5)
  ctx.translate(px + (m.x || 0), py + (m.y || 0))
  if (m.r) ctx.rotate(m.r)
  if (m.skew) ctx.transform(1, 0, -m.skew, 1, 0, 0)
  ctx.scale(m.sx ?? 1, m.sy ?? 1)
  ctx.translate(-px, -py)
  if (m.alpha != null) ctx.globalAlpha *= clamp(m.alpha)
}

export function openCast(ctx: CanvasContext) {
  let record: LookRecord | null,
    acts: Act[] = [],
    company: ReturnType<typeof lanes>[] = [],
    spoken: number[] = []
  const sets = new Map<string, CastLayout>()

  function song(r: LookRecord | null) {
    record = r
    sets.clear()
    if (!r) return
    acts = direct(r, rand)
    // Everyone who sings while a scene is up, and when the last of them stops.
    company = r.scenes.map((s) =>
      lanes(r.vocals.filter((v) => v.text.trim() && v.t < s.until - 0.1 && v.end > s.t + 0.1)),
    )
    spoken = r.scenes.map((s, i) =>
      s.title
        ? s.until - 0.5
        : Math.max(
            s.words?.at(-1)?.release ?? 0,
            (s.words?.at(-1)?.t ?? NaN) + 0.2 || 0,
            s.words ? 0 : s.end,
            ...company[i].filter((v) => v.end < s.until + 0.1).map((v) => v.end),
            s.t,
          ),
    )
  }
  // Voices that overlap get a shelf each.
  function lanes(list: Vocal[]) {
    const ends: number[] = []
    const out = list.map((v) => {
      let lane = ends.findIndex((e) => e <= v.t + 0.02)
      if (lane < 0) lane = ends.length
      ends[lane] = v.end
      return { ...v, lane }
    })
    return Object.assign(out, { shelves: ends.length })
  }

  function setting(line: Line, box: Box, options: NonNullable<Parameters<typeof place>[3]>) {
    const id = [
      line.text,
      line.t,
      line.romaji || '',
      Math.round(box.w),
      Math.round(box.h),
      options.voice || 1,
    ].join('|')
    const cached = sets.get(id)
    if (cached) return cached
    const layout = place(ctx, line, box, options)
    function seedPieces<Piece extends LeadPiece>(pieces: Piece[]) {
      return pieces.map((p, i) =>
        Object.assign(p, {
          i,
          n: pieces.length,
          a: rand(line.id ?? 7, i * 2),
          b: rand(line.id ?? 7, i * 2 + 1),
        }),
      )
    }
    const words = seedPieces(layout.pieces)
    const glyphs = words.flatMap((piece) => letters(ctx, piece).map((letter) => ({ ...letter, piece })))
    const set: CastLayout = {
      ...layout,
      pieces: words,
      letters: seedPieces(glyphs),
      rows: [],
    }
    for (const p of set.pieces)
      ((set.rows[p.row] ??= { start: p.onset, top: Infinity, bottom: -Infinity }),
        (set.rows[p.row].top = Math.min(set.rows[p.row].top, p.y - p.top)),
        (set.rows[p.row].bottom = Math.max(set.rows[p.row].bottom, p.y - p.top + p.h)))
    if (sets.size > layoutCacheLimit) sets.delete(sets.keys().next().value!)
    sets.set(id, set)
    return set
  }

  const looks = (line: Scene) => {
    const seed = line.id + line.index
    return {
      style: ['press', 'orbit', 'rush', 'fold'][Math.floor(rand(seed, 5) * 4)],
      align: line.hook || line.title ? 0.5 : Math.floor(rand(seed, 6) * 3) / 2,
    }
  }

  /** One line in its box. from and to are when it arrives, k is how far gone it is (0 = still here). */
  function put(
    line: Line & { until: number },
    act: Cue,
    set: CastLayout,
    box: Box,
    { t, from, to, gone, far = 1, still, amp, bass, paint, reading, word }: PerformanceOptions,
  ) {
    const timed = !!line.words?.length && !still
    const enter = arrivals[act.enter],
      leave = gone > 0 ? exits[act.leave] : undefined,
      s = t - to
    const through = clamp((t - line.t) / Math.max(0.5, line.until - line.t))
    const base = {
      row: 0,
      dir: act.dir,
      amp,
      bass,
      box,
      far,
      through,
      s: t - line.t,
      p: { x: set.x, y: set.y + set.h, w: set.w, h: set.h },
      a: rand(line.id ?? 3, 71),
      b: rand(line.id ?? 3, 72),
    }
    const span = Math.max(0.001, to - from)
    ctx.save()
    if (gone >= 1) {
      ctx.restore()
      return
    }
    if (!still) {
      const live = lives[act.live](base)
      if (live?.whole) hang(ctx, live.whole, set.x, set.y + set.h, set.w, set.h)
      if (enter.whole && t < to + 0.9)
        hang(ctx, enter.from({ ...base, k: (t - from) / span, s }), set.x, set.y + set.h, set.w, set.h)
      if (leave?.whole) hang(ctx, leave.from({ ...base, k: gone }), set.x, set.y + set.h, set.w, set.h)
      if (act.build && timed && set.rows.length > 1) build(set, box, t)
    }
    // Going from letters to whole words may not move anything. A wave runs
    // through the letters, so it keeps them. In a line that only leaves by
    // letters, everything but the leaving still happens to its words.
    const loose =
      !still && ((enter.letters && (timed || t < to + 0.9 || act.live === 'wave')) || leave?.letters)
    let before = line.t
    const parts: (SeededPiece & { piece?: SeededPiece })[] = loose ? set.letters : set.pieces
    for (const drawn of parts) {
      const p = enter.letters ? drawn : (drawn.piece ?? drawn)
      let k = 9,
        after = 9
      if (!still) {
        const first = !timed || p.onset <= line.t + 0.04
        if (first) {
          // Everybody is in place by the cue, however the arrival is staggered.
          const late = timed || enter.whole ? 0 : ((enter.spread ?? 0.3) * p.i) / Math.max(1, p.n - 1)
          const start = from + span * late
          after = t - (start + span * (1 - (timed || enter.whole ? 0 : (enter.spread ?? 0.3))))
          k = enter.whole ? 9 : 1 + after / Math.max(0.001, span * (1 - (timed ? 0 : (enter.spread ?? 0.3))))
          if (enter.whole && t < from) continue
        } else {
          const start = p.onset - Math.min(0.13, Math.max(0.05, (p.onset - before) * 0.6)),
            end = p.onset + 0.025
          k = (t - start) / (end - start)
          after = t - end
        }
        if (p.onset > before) before = p.onset
        if (k < 0) continue
      }
      const how = p.onset > line.t + 0.04 && (enter.whole || enter.few) ? arrivals[word] : enter
      const dir = act.dir * (p.row % 2 ? -1 : 1),
        u = { ...base, p, row: p.row, dir, a: p.a, b: p.b }
      ctx.save()
      if (!still) {
        const live = lives[act.live](u)
        if (live && !live.whole) hang(ctx, live, p.x, p.y, p.w, p.top)
        if (leave && !leave.whole) {
          const part = leave.letters ? drawn : p
          const move = leave.from({ ...u, p: part, a: part.a, b: part.b, k: gone })
          hang(ctx, move, part.x, part.y, part.w, part.top)
        }
        if ((k < 1 || after < 0.9) && !how.whole)
          hang(ctx, how.from({ ...u, k, s: after }), p.x, p.y, p.w, p.top)
        const hold = sustain(p.word, t),
          punch = timed && t >= p.onset ? Math.exp(-(t - p.onset) * 11) : 0
        if (hold || punch > 0.02)
          hang(
            ctx,
            { sy: 1 + 0.09 * hold + 0.05 * amp * punch, sx: 1 + 0.02 * hold + 0.025 * amp * punch, ay: 0 },
            p.x,
            p.y,
            p.w,
            p.top,
          )
      }
      paint(drawn)
      ctx.restore()
    }
    ctx.restore()
    if (set.reading.length) {
      ctx.save()
      ctx.globalAlpha *= still ? 1 : smooth((t - from) / span) * (1 - clamp(gone * 1.6))
      for (const p of set.reading) reading(p)
      ctx.restore()
    }
  }
  // Fill the box with the rows sung so far, and pull back as each one lands.
  function build(set: CastLayout, box: Box, t: number) {
    let top = set.rows[0].top,
      bottom = set.rows[0].bottom
    for (const r of set.rows.slice(1)) bottom = mix(bottom, r.bottom, smooth((t - r.start + 0.12) / 0.2))
    const zoom = Math.min(1.9, set.h / Math.max(1, bottom - top))
    ctx.translate(box.x + box.w / 2, set.y + set.h / 2)
    ctx.scale(Math.min(zoom, (box.w / set.w) * 1.04), Math.min(zoom, (box.w / set.w) * 1.04))
    ctx.translate(-(set.x + set.w / 2), -(top + bottom) / 2)
  }

  /** Where the lead stands. It makes room for a reply only once it has finished. */
  function rooms(index: number, box: Box, t: number, still: boolean) {
    const list = company[index]
    if (!list.length) return { whole: box, lead: box, strip: null }
    const tall = list.some((v) => v.romaji) ? 0.44 : 0.34,
      share = Math.min(0.56, tall + 0.1 * (list.shelves - 1))
    const top = { ...box, h: box.h * (1 - share - 0.05) }
    const strip = { x: box.x, w: box.w, y: box.y + box.h * (1 - share), h: box.h * share }
    if (list.some((v) => v.kind !== 'answer')) return { whole: top, lead: top, strip }
    const k = still ? Number(t > list[0].t - 0.1) : smooth((t - list[0].t + 0.2) / 0.24)
    return { whole: box, lead: { ...box, h: mix(box.h, top.h, k) }, strip }
  }

  function scene(
    index: number,
    frame: LookFrame,
    pen: Pen,
    { from, to, gone = 0 }: { from: number; to: number; gone?: number },
  ) {
    if (!record) return
    const { t, box, still, wild, levels } = frame,
      line = record.scenes[index],
      act = acts[index],
      amp = force(wild)
    const { whole, lead, strip } = rooms(index, box, t, still)
    const seed = line.id + index,
      bass = levels.bass
    const set = setting(line, whole, looks(line))
    const shared = { t, still, amp, bass, word: WORD[Math.floor(rand(seed, 8) * WORD.length)] }
    const solid: Paint = line.aside ? (p) => pen.voice(p) : (p) => pen.lead(p)
    ctx.save()
    if (lead !== whole && lead.h < whole.h) {
      const z = lead.h / whole.h
      ctx.translate(box.x + box.w / 2, box.y)
      ctx.scale(z, z)
      ctx.translate(-box.x - box.w / 2, -box.y)
    }
    if (line.aside && !still) rings(line, set, t, line.t, pen)
    put(line, act, set, whole, {
      ...shared,
      from,
      to,
      gone,
      far: whole.h / lead.h,
      paint: solid,
      reading: (p) => pen.flat(p),
    })
    ctx.restore()
    if (!strip) return
    for (const v of company[index]) {
      if (still ? t < v.t || t >= v.end : t < v.t - 0.12 || t >= v.end) continue
      const high = strip.h / company[index].shelves,
        space = { ...strip, y: strip.y + v.lane * high, h: high * 0.9 }
      // Set like the line it belongs to, also when it runs on into the next one.
      const { style, align } = looks(record.scenes[v.of ?? index] ?? line)
      const reply = setting(v, space, { voice: 2, style, align }),
        n = Math.round(v.t * 100)
      const turn = {
        enter: VOICE[Math.floor(rand(record.seed, n) * VOICE.length)],
        leave: 'plates',
        live: v.end - v.t > 1 ? 'shelves' : 'still',
        dir: n % 2 ? 1 : -1,
      }
      ctx.save()
      ctx.globalAlpha *= still ? 1 : clamp((v.end - t) / 0.12)
      if (v.kind === 'answer' && !still) rings(v, reply, t, v.t, pen)
      put({ ...v, until: v.end }, turn, reply, space, {
        ...shared,
        amp: amp * 0.45,
        word: 'swell',
        from: v.t - 0.12,
        to: v.t + 0.02,
        gone: 0,
        paint: (p) => pen.voice(p),
        reading: (p) => pen.flat(p),
      })
      ctx.restore()
    }
  }
  // A reply rings: the same outline again, larger and fainter.
  function rings(line: Line, set: CastLayout, t: number, from: number, { ring }: Pen) {
    if (!ring) return
    for (let j = 3; j; j--) {
      const q = (t - from - j * 0.09) / 0.8
      if (q <= 0 || q >= 1) continue
      const z = 1 + (0.05 + 0.07 * j) * (1 - (1 - q) ** 3)
      ctx.save()
      ctx.globalAlpha *= 0.6 * (1 - q)
      hang(ctx, { sx: z, sy: z }, set.x, set.y + set.h, set.w, set.h)
      for (const p of set.pieces) if (!line.words || t >= p.onset + j * 0.09) ring(p)
      ctx.restore()
    }
  }

  return {
    song,
    /** Which of the three papers is up. It turns halfway through a change of line. */
    colour({ t, line, next, still }: LookFrame) {
      if (!line) return 0
      const lead = still || !next ? 0 : handover(line, next, spoken[line.index])
      return next && lead && t > next.t - lead * 0.5 ? next.colour : line.colour
    },
    /** Draws a moment and reports what the light should do. */
    draw(frame: LookFrame, pen: Pen) {
      const { t, line, next, still, levels, wild } = frame
      if (!line || !record) return null
      const i = line.index,
        before = record.scenes[i - 1]
      const lead = still ? 0 : handover(line, next, spoken[i]),
        begin = next ? next.t - lead : Infinity
      const came = before ? handover(before, line, spoken[i - 1]) : 0
      const k = clamp((t - begin) / (lead || 1)),
        leaving = lead > 0.13 ? clamp(k / 0.66) : k
      const from = before ? line.t - came * 0.72 : line.t,
        to = Math.max(line.t, from + (before ? 0.13 : 0.6))
      if (k < 1) scene(i, frame, pen, { from, to, gone: still ? 0 : leaving })
      const start = begin + lead * 0.28
      if (next && !still && t > start)
        scene(i + 1, frame, pen, { from: start, to: Math.max(next.t, start + 0.13) })
      // From here on the picture belongs to whichever line it is showing most of.
      const turned = k > 0.5,
        on = turned && next ? next : line,
        act = acts[on.index]
      const s = Math.max(0, t - on.t),
        through = clamp(s / Math.max(0.5, on.until - on.t)),
        amp = force(wild)
      const onset = (on.words || []).reduce((at, w) => (w.t <= t ? w.t : at), on.t)
      const light = lights[act.light]({ angle: act.angle, s, through, bass: levels.bass })
      const arriving = arrivals[act.enter],
        out = exits[acts[i].leave]
      const slip = still
        ? 0
        : turned || k === 0
          ? arriving.slip && t < on.t + 0.3
            ? arriving.slip({
                k: turned && next ? (t - start) / Math.max(0.05, next.t - start) : (t - from) / (to - from),
              })
            : 0
          : (out.slip?.({ k: leaving }) ?? 0)
      const voices = frame.voices.reduce(
        (n, v) => Math.max(n, smooth((t - v.t) / 0.2) * smooth((v.end - t) / 0.2)),
        0,
      )
      return {
        line: on,
        rows: setting(on, rooms(on.index, frame.box, t, still).whole, looks(on)).rows.length,
        field: act.field,
        light,
        slip: slip * amp,
        angle: act.angle,
        amp,
        age: s,
        hit:
          still || on.title
            ? 0
            : Math.exp(-(t - onset) * 6) * (t >= onset ? 1 : 0) * (onset === on.t ? 1 : 0.55),
        hold: still ? 0 : Math.max(0, ...(on.words || []).map((w) => sustain(w, t))),
        reply: Math.max(voices, on.aside ? 0.8 : 0),
        // How fresh the last word of the other singers is.
        pop: still
          ? 0
          : [...frame.voices, ...(on.aside ? [on] : [])].reduce((n, v) => {
              const at = (v.words ?? []).reduce((at, w) => (w.t <= t ? Math.max(at, w.t) : at), v.t)
              return t < at ? n : Math.max(n, Math.exp(-(t - at) * 5.5) * (at === v.t ? 1 : 0.6))
            }, 0),
      }
    },
  }
}
