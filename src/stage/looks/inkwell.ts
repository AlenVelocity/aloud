import type { Ease, Page, Spell, Stop } from './inkwell-plan.js'
import type { Spot } from './dive-mask.js'
import type { Transform } from './dive-camera.js'
import type { Transform as Hang } from '../kinetic/moves.js'
import type {
  Box,
  CanvasContext,
  Ink,
  Layout,
  LeadPiece,
  LookFrame,
  LookRecord,
  LookView,
  Piece,
} from './types.js'
import { plan, upAt } from './inkwell-plan.js'
import { arrivals } from '../kinetic/moves.js'
import { chart } from './dive-mask.js'
import { times, after, inverse, SAME, sizeOf } from './dive-camera.js'
import { place, ink, rand, clamp, smooth, mix, sorted, shine, sustain, sceneAt } from './kit.js'

// Every line is a page inside a letter of the line before it. The camera falls
// into the ink, the ink is the next page, and words land on it one at a time.
// Nothing of a line can be seen until it is sung. When nobody sings the camera
// climbs back out, through every line it fell into, to the name of the song
// that all of it is inside of, and what is played spreads through the letters
// from where the voice left off. The other singers write in the ink: it
// spreads under a word of theirs, and the letters are the paper showing through.
//
// plan() puts the lines on pages and says where the camera is when. sheet()
// sets a page and seat() finds the letter it goes into. Both are fixed for a
// song, so draw() only follows the clock.
export const context = '2d'

interface Sheet {
  set: Layout
  reply: Layout | null
  /** Everything on the page, with the ink around it. */
  whole: Box
  enter: number
  dir: number
  tilt: number
}
interface Seat {
  /** Puts this page's plane in its parent's. */
  to: Transform
  spot: Spot
  host: LeadPiece
}
interface Colours {
  ground: number
  type: number
  /** The rows of the name take turns, so verses start in different inks. */
  second: number
  /** What a sound looks like in its letters: an ink that reads on the same paper. */
  ring: number
}
/** A word as it is right now: how it hangs, and how far its ink has spread. */
interface Mark {
  p: Piece
  hang: Hang[]
  colour: number
  spread: number
}
/** One ring in the ink: how far out it is, and how wide. */
interface Ring {
  r: number
  wide: number
}

const css = (c: number[]) => `rgb(${c.map((v) => Math.round(clamp(v) * 255)).join(' ')})`
const swift = (x: number) => ((x = clamp(x)) < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2)
const settle = (x: number) => 1 - (1 - clamp(x)) ** 3
// Gets faster until past the middle, and is quite still when it lands.
const plunge = (x: number) => ((x = clamp(x) ** 1.2), x ** 3 * (x * (6 * x - 15) + 10))
// The knock after something heavy stops, s seconds ago.
const knock = (s: number) => (s <= 0 ? 0 : Math.exp(-s * 9) * Math.sin(s * 27))
const EASE: Record<Ease, (x: number) => number> = {
  fall: plunge,
  step: smooth,
  climb: swift,
  hurry: smooth,
  drift: (x) => clamp(x) * (1.6 - 0.6 * clamp(x)),
}

type Enter = (typeof arrivals)[string]['from']
const ENTER: Enter[] = [
  arrivals.stretch.from,
  arrivals.hinge.from,
  (u) => {
    const z = Math.max(0, settle(u.k) + 0.15 * u.amp * knock(u.s))
    return { sx: z, sy: z }
  },
  (u) => {
    const z = 1 + u.amp * (0.19 * (1 - clamp(u.k) ** 3) - 0.06 * knock(u.s))
    return { sx: z, sy: z, alpha: clamp(u.k * 3) }
  },
]

// Three light inks and three dark ones. Every light one reads on every dark one, whatever the cover is.
const LIGHT = [0, 1, 2],
  DARK = [3, 4, 5]
function tones(inks: Ink[]) {
  const {
      bright,
      pale,
      dark,
      deep: [first, third],
    } = sorted(inks),
    top = Math.max(...third)
  const light = [pale, bright, third.map((v) => mix(v / top, 1, 0.42))].map((c) => {
    for (let n = 0; shine(c) < 0.5 && n < 20; n++) c = c.map((v) => mix(v, 1, 0.1))
    return c
  })
  const least = Math.min(...light.map(shine))
  const deep = ([first, third, dark] as number[][]).map((c) => {
    for (let n = 0; (least + 0.05) / (shine(c) + 0.05) < 5 && n < 40; n++) c = c.map((v) => v * 0.94)
    return c
  })
  if (Math.hypot(...deep[0].map((v, i) => v - deep[1][i])) < 0.16) deep[1] = deep[1].map((v) => v * 0.52)
  return [...light, ...deep]
}

/** Part of the way along a turn, zoom and shift at once: a spiral about the point both ends share. */
function part(d: Transform, k: number): Transform {
  if (k <= 0) return SAME
  if (k >= 1) return d
  const z = sizeOf(d) ** k,
    turn = Math.atan2(d.a[1], d.a[0]) * k,
    a = [z * Math.cos(turn), z * Math.sin(turn)]
  const p = [1 - d.a[0], -d.a[1]],
    n = p[0] ** 2 + p[1] ** 2
  if (n < 1e-10) return { a, b: [d.b[0] * k, d.b[1] * k] }
  const q = [1 - a[0], -a[1]]
  return { a, b: times(d.b, [(q[0] * p[0] + q[1] * p[1]) / n, (q[1] * p[0] - q[0] * p[1]) / n]) }
}
const at = (m: Transform, x: number, y: number) => {
  const v = times(m.a, [x, y])
  return [v[0] + m.b[0], v[1] + m.b[1]]
}
function around(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  }
}
const grown = (b: Box, by: number) => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by })
const faceOf = (p: Piece) => ({ x: p.x, y: p.y - p.top, w: p.w, h: p.h })
const use = (g: CanvasContext, m: Transform) =>
  g.setTransform(m.a[0], m.a[1], -m.a[1], m.a[0], m.b[0], m.b[1])
function hang(g: CanvasContext, m: Hang, { x, y, w, top }: Piece) {
  const px = x + w * (m.ax ?? 0.5),
    py = y - top * (m.ay ?? 0.5)
  g.translate(px + (m.x ?? 0), py + (m.y ?? 0))
  if (m.r) g.rotate(m.r)
  if (m.skew) g.transform(1, 0, -m.skew, 1, 0, 0)
  g.scale(m.sx ?? 1, m.sy ?? 1)
  g.translate(-px, -py)
  if (m.alpha != null) g.globalAlpha *= clamp(m.alpha)
}
/** The ink around a word of the other singers. */
function pool(g: CanvasContext, p: Piece, width: number) {
  g.save()
  g.translate(p.x, p.y)
  g.scale(p.sx, p.sy)
  g.font = p.font
  g.letterSpacing = p.tracking + 'px'
  g.lineJoin = 'round'
  const by = width / Math.sqrt(p.sx * p.sy)
  g.lineWidth = 2 * by
  g.strokeText(p.text, p.left, 0)
  // A line this wide leaves holes around dots and accents. Narrower ones to all sides of it close them.
  g.lineWidth = 1.4 * by
  for (const [x, y] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ])
    g.strokeText(p.text, p.left + x * 0.3 * by, y * 0.3 * by)
  g.restore()
  // No daylight between the letters, or over a comma.
  g.beginPath()
  g.roundRect(p.x, p.y - p.top * 0.85, p.w, p.top * 0.85 + width * 0.6, p.top / 2)
  g.fill()
}
// Stroking type this large takes longer than the rest of the frame, so a pool is
// drawn once and stretched from then on. Only from close by does it need its own edge.
const closeUp = 1.6,
  // How many pixels of them to keep, and how many times the picture itself. A small picture is one of several.
  mostPixels = 24e6,
  mostSheets = 12

// What is played drops into the ink and spreads as rings. Low notes make wide, slow
// ones and high notes thin, quick ones, so a kick and a cymbal together come apart.
const BANDS = [
  { of: 'bass', wide: 0.13, speed: 0.62 },
  { of: 'mid', wide: 0.05, speed: 0.8 },
  { of: 'high', wide: 0.016, speed: 1 },
] as const
const ringSeconds = 1.6,
  // A note is a rise by this much, this long after the one before it.
  rise = 0.2,
  leastApart = 0.12

export function open(canvas: {
  getContext(kind: '2d', options: CanvasRenderingContext2DSettings): CanvasRenderingContext2D | null
}): LookView {
  const c = canvas.getContext('2d', { alpha: false })!,
    layer = new OffscreenCanvas(1, 1).getContext('2d')!
  let record: LookRecord | null = null,
    pages: Page[] = [],
    stops: Stop[] = [],
    spells: Spell[] = [],
    size = '',
    inks = '',
    swatch: number[][] = [],
    palette: string[] = [],
    W = 0,
    H = 0,
    room: Box = { x: 0, y: 0, w: 0, h: 0 },
    // The page whose first word is on its way over from the line before.
    hand: Page | null = null,
    charted: { page: Page; find: ReturnType<typeof chart> } | null = null
  const sheets = new Map<Page, Sheet>(),
    seats = new Map<Page, Seat>(),
    colours = new Map<Page, Colours>(),
    poses = new Map<Stop, Transform>(),
    moves = new Map<Stop, Transform>(),
    carries = new Map<Page, [from: Transform, to: Transform]>(),
    pools = new Map<Piece, OffscreenCanvas>(),
    low = BANDS.map(() => 1)
  let drops: { t: number; band: number; loud: number }[] = []

  function forget() {
    for (const kept of [sheets, seats, colours, poses, moves, carries, pools]) kept.clear()
    charted = null
  }

  // ---- The pages.
  // Wide enough to run together into one blot, or it would only be an outline.
  const spread = (p: Piece) => Math.min(p.top * 0.32, H * 0.045)
  const wetFace = (p: Piece) => grown(faceOf(p), spread(p))
  /** Lines set in a pool, with how they are read moved down until it is clear of the ink. */
  function inPool(l: Layout): Layout {
    if (!l.reading.length) return l
    const ink = around(l.pieces.map(wetFace)),
      text = around(l.reading.map(faceOf)),
      down = Math.max(0, ink.y + ink.h + text.h * 0.35 - text.y)
    return { ...l, reading: l.reading.map((q) => ({ ...q, y: q.y + down })) }
  }
  function sheet(p: Page): Sheet {
    const had = sheets.get(p)
    if (had) return had
    const s = p.line,
      seed = record!.seed + s.id,
      r = (n: number) => rand(seed + p.i, n),
      plain = s.title || s.hook,
      style = plain ? 'orbit' : ['press', 'orbit', 'rush', 'press'][Math.floor(r(5) * 4)],
      align = plain ? 0.5 : Math.floor(r(6) * 3) / 2,
      margin = H * 0.045
    let area = s.aside ? grown(room, -margin) : room,
      reply: Layout | null = null
    if (p.reply) {
      const share = H > W ? 0.22 : p.reply.romaji || p.reply.text.length > 24 ? 0.42 : 0.29,
        h = area.h * share
      const strip = { ...area, h, y: p.above ? area.y : area.y + area.h - h }
      reply = inPool(place(c, p.reply, grown(strip, -margin), { voice: 2, style, align: 0.5 }))
      area = { ...area, h: area.h * (0.95 - share), y: p.above ? area.y + area.h * (share + 0.05) : area.y }
    }
    let set = place(c, s, area, { style, align })
    // The other singers may not look louder than the lead. If a row of it is smaller than they are, it is set
    // in more even ones, as long as it fills its place as well.
    const least = (l: Layout) => Math.min(...l.pieces.map((q) => q.top))
    if (reply && least(set) < least(reply))
      for (const style of ['press', 'orbit', 'rush']) {
        const other = place(c, s, area, { style, align })
        if (least(other) > least(set) && other.h > 0.8 * set.h) set = other
      }
    if (s.aside) set = inPool(set)
    const made: Sheet = {
      set,
      reply,
      whole: around([
        ...set.pieces.map(s.aside ? wetFace : faceOf),
        ...set.reading.map(faceOf),
        ...(reply ? [...reply.pieces.map(wetFace), ...reply.reading.map(faceOf)] : []),
      ]),
      enter: Math.floor(rand(seed, 7) * ENTER.length),
      dir: rand(seed, 8) < 0.5 ? 1 : -1,
      tilt: s.title ? 0 : (r(9) - 0.5) * 0.05,
    }
    sheets.set(p, made)
    return made
  }

  /** The letter a page is in, and where. */
  function seat(p: Page): Seat {
    const had = seats.get(p)
    if (had) return had
    const o = p.parent!,
      words = sheet(o).set.pieces
    // Whichever is asked for first, they get the same places.
    const earlier = o.kids.slice(0, o.kids.indexOf(p)),
      avoid = earlier.map((k) => seat(k).spot)
    if (charted?.page !== o) charted = { page: o, find: chart({ pieces: words }, W, H) }
    const { find } = charted,
      r = (n: number) => rand(record!.seed + p.i * 131, n),
      need = grown(sheet(p).whole, 0.05 * Math.min(W, H))
    // The last word sung is where one is looking, so that is the one it goes into. Verses take turns.
    const favour = o.line.title
      ? words[(earlier.length + (record!.seed % 2)) % words.length]
      : words.reduce((a, b) => (b.onset >= a.onset ? b : a))
    const side = r(2) < 0.5 ? Math.PI / 2 : -Math.PI / 2,
      turns = r(1) < 0.55 ? [0, side, -side] : [side, 0, -side]
    let spot: Spot | null = null,
      turn = 0
    for (const how of [{}, { least: 0.003 }, { least: 0.0015, rough: true }]) {
      for (turn of turns)
        if ((spot = find('ink', turn, r(3), { most: 0.16, avoid, favour, need, ...how }))) break
      if (spot) break
    }
    if (!spot) {
      spot = { x: favour.x + favour.w * 0.1, y: favour.y - favour.top / 2, s: 0.004 }
      turn = 0
    }
    const { x, y, s } = spot,
      a = [s * Math.cos(turn), s * Math.sin(turn)],
      b = times(a, [W / 2, H / 2])
    const host =
      words.find((q) => x >= q.x && x <= q.x + q.w && y >= q.y - q.top && y <= q.y - q.top + q.h) ?? favour
    const made = { to: { a, b: [x - b[0], y - b[1]] }, spot, host }
    seats.set(p, made)
    return made
  }
  /** Sung twice in a row, the first word stays where it is and the page falls away behind it. */
  function stays(p: Page) {
    const o = p.parent
    if (!o || p.line.title || p.line.aside || !p.line.words?.length || p.line.text !== o.line.text)
      return false
    const [a] = sheet(o).set.pieces,
      [b] = sheet(p).set.pieces
    return sheet(o).set.pieces.length > 1 && a.text === b.text && seat(p).host !== a
  }

  /** The ink of the letter it is in is its paper. */
  function colour(p: Page): Colours {
    const had = colours.get(p)
    if (had) return had
    const r = (n: number) => rand(record!.seed + p.i * 97, n),
      pick = (list: number[], n: number, not?: number) => {
        const left = list.filter((v) => v !== not)
        return left[Math.floor(r(n) * left.length)]
      }
    const o = p.parent,
      ground = o ? inkOf(o, o.line.title ? seat(p).host : null) : pick(r(1) < 0.5 ? LIGHT : DARK, 2),
      other = LIGHT.includes(ground) ? DARK : LIGHT
    // What was around that letter goes out of sight, so another ink takes over.
    const type = pick(other, 3, o ? (o.line.aside ? colour(o).type : colour(o).ground) : undefined)
    const second = p.line.title ? pick(other, 4, type) : type,
      left = other.filter((v) => v !== type && v !== second)
    // The one that shows up best against the letters.
    const apart = (v: number) => Math.hypot(...swatch[v].map((x, i) => x - swatch[type][i])),
      ring = left.reduce((a, b) => (apart(b) > apart(a) ? b : a))
    const made = { ground, type, second, ring }
    colours.set(p, made)
    return made
  }
  function inkOf(p: Page, q: Partial<LeadPiece> | null) {
    const { ground, type, second } = colour(p)
    return p.line.aside ? ground : (q?.row ?? 0) % 2 ? second : type
  }

  // ---- The camera: a row of poses, each in the plane of some page.
  function frame(p: Page, r: Box, fill: number): Transform {
    const { tilt } = sheet(p),
      co = Math.abs(Math.cos(tilt)),
      si = Math.abs(Math.sin(tilt))
    const z = Math.min(fill * Math.min(room.w / (r.w * co + r.h * si), room.h / (r.w * si + r.h * co)), 3.4)
    const a = [z * Math.cos(tilt), z * Math.sin(tilt)],
      m = times(a, [r.x + r.w / 2, r.y + r.h / 2])
    return { a, b: [room.x + room.w / 2 - m[0], room.y + room.h / 2 - m[1]] }
  }
  function pose(s: Stop) {
    const had = poses.get(s)
    if (had) return had
    const { set, reply, whole } = sheet(s.page),
      { sung } = s,
      isUp = (q: LeadPiece) => upAt(s.page, q.onset) < sung!
    const words =
      sung == null
        ? []
        : [
            ...set.pieces.filter(isUp).map(s.page.line.aside ? wetFace : faceOf),
            ...(reply?.pieces ?? []).filter(isUp).map(wetFace),
          ]
    const made = frame(s.page, words.length ? around(words) : whole, s.fill)
    poses.set(s, made)
    return made
  }
  /** From one page's plane to another's, by the nearest page that both are in. */
  function between(from: Page, to: Page) {
    let up: Transform = SAME,
      down: Transform = SAME
    while (from !== to)
      if (from.depth >= to.depth) {
        up = after(seat(from).to, up)
        from = from.parent!
      } else {
        down = after(seat(to).to, down)
        to = to.parent!
      }
    return after(inverse(down), up)
  }
  /** What takes the picture at one stop to the picture at the next. */
  function move(i: number) {
    const had = moves.get(stops[i])
    if (had) return had
    const a = stops[i - 1],
      b = stops[i],
      made = after(after(pose(b), between(a.page, b.page)), inverse(pose(a)))
    moves.set(b, made)
    return made
  }
  function camera(t: number) {
    let n = 0
    while (n + 1 < stops.length && stops[n + 1].t <= t) n++
    let from = n
    while (from > 0 && stops[from].done > t) from--
    let m = pose(stops[from])
    for (let i = from + 1; i <= n; i++)
      m = after(part(move(i), EASE[stops[i].ease]((t - stops[i].t) / stops[i].long)), m)
    // Where stop from left the picture, in the plane of the page it was at.
    return { m, p: stops[from].page }
  }
  /** With reduced motion each line is simply there, and so is the name between them. */
  function settled(t: number) {
    const s = sceneAt(record!.scenes, t),
      p = pages.find((p) => p.line === s) ?? pages[0]
    return { m: frame(p, sheet(p).whole, 1), p }
  }

  // ---- The sound.
  /** The rings in the ink right now, and where on the screen they come from. */
  function ripples({ t, dt, cut, still, levels, wild }: LookFrame, m: Transform, p: Page) {
    const spell = still || !levels.live ? undefined : spells.find((s) => t >= s.from && t < s.to)
    if (cut || !spell) {
      drops = []
      low.fill(1)
    }
    if (!spell) return null
    BANDS.forEach(({ of }, band) => {
      const loud = levels[of],
        last = drops.findLast((d) => d.band === band)
      if (loud - low[band] > rise && t - (last?.t ?? -9) > leastApart) {
        drops.push({ t, band, loud })
        low[band] = loud
      }
      low[band] = Math.min(loud, low[band] + 0.5 * dt)
    })
    drops = drops.filter((d) => d.t > t - ringSeconds && d.t >= spell.from)
    const { whole } = sheet(spell.page),
      [x, y] = at(after(m, between(spell.page, p)), whole.x + whole.w / 2, whole.y + whole.h / 2),
      far = Math.hypot(W, H),
      // It is calm again by the time somebody sings.
      calm = smooth((t - spell.from) / 0.3) * smooth((spell.to - t) / 0.45) * mix(0.4, 1.6, wild)
    if (!calm || !drops.length || Math.hypot(x - W / 2, y - H / 2) > 2 * far) return null
    const rings = drops.map(({ t: from, band, loud }): Ring => {
      const age = (t - from) / ringSeconds,
        r = BANDS[band].speed * far * age
      return { r, wide: Math.min(2 * r, BANDS[band].wide * H * loud * calm * (1 - age ** 2)) }
    })
    return { x, y, rings }
  }
  let ringing: ReturnType<typeof ripples> = null

  // ---- Drawing.
  function seen(m: Transform, { x, y, w, h }: Box) {
    const p = [at(m, x, y), at(m, x + w, y), at(m, x, y + h), at(m, x + w, y + h)],
      xs = p.map((q) => q[0]),
      ys = p.map((q) => q[1])
    return Math.max(...xs) > 0 && Math.min(...xs) < W && Math.max(...ys) > 0 && Math.min(...ys) < H
  }
  function clean() {
    if (layer.canvas.width !== W || layer.canvas.height !== H) {
      layer.canvas.width = W
      layer.canvas.height = H
    }
    layer.globalCompositeOperation = 'source-over'
    layer.setTransform(1, 0, 0, 1, 0, 0)
    layer.clearRect(0, 0, W, H)
  }
  function lay() {
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.drawImage(layer.canvas, 0, 0)
  }

  /** The word both lines start with, on its way from where it was to where it will be. */
  function carry(p: Page, m: Transform, t: number) {
    const o = p.parent!,
      a = sheet(o).set.pieces[0],
      b = sheet(p).set.pieces[0],
      u = swift((t - p.go) / (p.cue - 0.02 - p.go))
    if (!carries.has(p)) {
      const seenAt = (q: Page, t: number) => {
        const now = camera(t)
        return after(now.m, between(q, now.p))
      }
      carries.set(p, [seenAt(o, p.go), seenAt(p, p.cue)])
    }
    const [from, to] = carries.get(p)!
    const [A, B, C] = [
      [0, 0],
      [1, 0],
      [0, 1],
    ].map(([i, j]) => {
      const g = at(from, a.x + a.w * i, a.y - a.top + a.top * j),
        h = at(to, b.x + b.w * i, b.y - b.top + b.top * j)
      return [mix(g[0], h[0], u), mix(g[1], h[1], u)]
    })
    const X = [(B[0] - A[0]) / b.w, (B[1] - A[1]) / b.w],
      Y = [(C[0] - A[0]) / b.top, (C[1] - A[1]) / b.top],
      top = b.y - b.top
    const word = (g: CanvasContext, tone: number) => {
      g.setTransform(X[0], X[1], Y[0], Y[1], A[0] - X[0] * b.x - Y[0] * top, A[1] - X[1] * b.x - Y[1] * top)
      g.fillStyle = palette[tone]
      ink(g, b)
    }
    word(c, colour(o).type)
    // Over the ink, which is the new page, it has the new page's colour.
    clean()
    use(layer, m)
    layer.fillStyle = '#000'
    for (const q of sheet(o).set.pieces.slice(1)) if (seen(m, faceOf(q))) ink(layer, q)
    layer.globalCompositeOperation = 'source-in'
    word(layer, colour(p).type)
    lay()
  }

  /** The pool of one word, drawn the first time it is asked for. */
  function print(p: Piece, tone: number) {
    let made = pools.get(p)
    if (!made) {
      const full = spread(p),
        pad = Math.ceil(full) + 2
      made = new OffscreenCanvas(Math.ceil(p.w) + 2 * pad, Math.ceil(p.h) + 2 * pad)
      const o = made.getContext('2d')!
      o.strokeStyle = o.fillStyle = palette[tone]
      o.translate(pad - p.x, pad - p.y + p.top)
      pool(o, p, full)
      let left = Math.min(mostPixels, W * H * mostSheets)
      for (const [q, c] of [...pools].reverse()) if ((left -= c.width * c.height) < 0) pools.delete(q)
    } else pools.delete(p)
    // The last ones used stay the longest.
    pools.set(p, made)
    return made
  }
  /** The ink of a word of the other singers, spread this far. zoom is how close one is to it. */
  function wet(g: CanvasContext, p: Piece, tone: number, width: number, zoom: number) {
    if (zoom > closeUp) return pool(g, p, width)
    const made = print(p, tone),
      { width: w, height: h } = made,
      more = width - spread(p)
    g.drawImage(
      made,
      p.x + p.w / 2 - w / 2 - more,
      p.y - p.top + p.h / 2 - h / 2 - more,
      w + 2 * more,
      h + 2 * more,
    )
  }

  /** The words of a page that are there at t, and how. */
  function marks(p: Page, m: Transform, t: number, f: LookFrame) {
    const { line: s, reply } = p,
      { set, reply: answer, enter, dir } = sheet(p),
      { ground } = colour(p),
      timed = !!s.words?.length && !s.title,
      amp = mix(0.35, 1.25, f.wild),
      last = set.pieces.at(-1)?.row ?? 0,
      lead: Mark[] = [],
      others: Mark[] = [],
      margin = 0.04 * W
    const over =
      f.still || t > 1 + Math.max(p.cue + 0.4, s.words?.at(-1)?.t ?? 0, reply?.words?.at(-1)?.t ?? 0)
    const run = (p: LeadPiece, k: number, since: number) => {
      const hold = f.still ? 0 : sustain(p.word, t)
      // It runs a little too far, and keeps running for as long as a note is held.
      const far = over
        ? 1
        : settle(k) * (1 + 0.6 * Math.exp(-7 * Math.max(0, since)) * Math.cos(9 * Math.max(0, since)))
      return spread(p) * (far + 0.4 * hold)
    }
    let before = s.t
    for (const q of set.pieces) {
      if (hand && !q.i && (p === hand || p === hand.parent)) continue
      const onset = upAt(p, q.onset)
      let k = 9,
        since = 9
      if (!over && !(!q.i && t >= p.cue - 0.02 && stays(p))) {
        const first = onset <= s.t + 0.04 && p.cue === s.t,
          late = timed ? 0 : (0.1 * q.i) / Math.max(1, q.n)
        // The very first page comes up by itself. On any other the first words are there on the cue.
        const from = first
            ? s.t - (p.parent ? 0.13 : 0) + late
            : onset - Math.min(0.1, Math.max(0.05, (onset - before) * 0.6)),
          to = first ? s.t + (p.parent ? 0.02 : 0.45) + late / 2 : onset + 0.025
        k = (t - from) / (to - from)
        since = t - to
        before = Math.max(before, onset)
        if (k < 0) continue
      }
      if (!seen(m, grown(faceOf(q), margin))) continue
      const mark: Mark = { p: q, hang: [], colour: inkOf(p, q), spread: s.aside ? run(q, k, since) : 0 }
      if (k < 1 || since < 0.9) {
        const h = ENTER[enter]({
          k,
          s: since,
          p: q,
          row: q.row,
          dir: dir * (q.row % 2 ? -1 : 1),
          amp,
          box: room,
          bass: 0,
          far: 0,
          through: 0,
          a: 0,
          b: 0,
        })
        // Under another row a word may not shoot up into it.
        mark.hang.push(q.row && h.sy! > 1.03 ? { ...h, sy: 1.03 } : h)
      }
      const hold = f.still || s.title ? 0 : sustain(q.word, t)
      if (hold) {
        const free = q.row === last && !answer
        mark.hang.push({
          sy: 1 + (free ? 0.06 : 0.012) * hold,
          sx: 1 + 0.02 * hold,
          ay: free ? 1 : 0.5,
        })
      }
      lead.push(mark)
    }
    for (const q of answer?.pieces ?? []) {
      const since = t - upAt(p, q.onset),
        k = over ? 1 : (since + 0.08) / 0.12
      if (k <= 0 || !seen(m, grown(faceOf(q), margin))) continue
      const z = mix(0.4, 1, settle(k)) + (over ? 0 : 0.1 * amp * knock(since))
      others.push({ p: q, hang: z === 1 ? [] : [{ sx: z, sy: z }], colour: ground, spread: run(q, k, since) })
    }
    return { lead, others, over }
  }
  function words(p: Page, m: Transform, t: number, f: LookFrame) {
    const { lead, others, over } = marks(p, m, t, f),
      { set, reply } = sheet(p),
      { type } = colour(p)
    const each = (g: CanvasContext, list: Mark[], paint: (m: Mark) => void) => {
      for (const mark of list) {
        g.save()
        for (const h of mark.hang) hang(g, h, mark.p)
        paint(mark)
        g.restore()
      }
    }
    const written = [...others, ...(p.line.aside ? lead : [])],
      // Only in the letters one is looking at. The paper stays quiet.
      size = (set.w * sizeOf(m)) / W,
      near = ringing ? smooth((size - 0.15) / 0.15) * smooth((2.8 - size) / 1.2) : 0,
      rings = near ? ringing : null,
      g = rings ? layer : c
    if (rings) clean()
    // First everything that is ink.
    use(g, m)
    g.strokeStyle = g.fillStyle = palette[type]
    each(g, written, ({ p, spread }) => wet(g, p, type, spread, sizeOf(m)))
    if (!p.line.aside)
      each(g, lead, ({ p, colour }) => {
        g.fillStyle = palette[colour]
        ink(g, p)
      })
    g.fillStyle = palette[type]
    const small = [
      { list: set.reading, from: p.cue - 0.1 },
      { list: reply?.reading ?? [], from: (p.reply?.t ?? 0) - 0.1 },
    ]
    for (const { list, from } of small) {
      if (!list.length || (t < from && !f.still)) continue
      g.save()
      g.globalAlpha *= over ? 1 : smooth((t - from) / 0.2)
      for (const q of list) if (seen(m, faceOf(q))) ink(g, q)
      g.restore()
    }
    if (rings) {
      layer.setTransform(1, 0, 0, 1, 0, 0)
      layer.globalCompositeOperation = 'source-atop'
      layer.strokeStyle = palette[colour(p).ring]
      for (const { r, wide } of rings.rings) {
        if (wide * near < 0.5) continue
        layer.lineWidth = wide * near
        layer.beginPath()
        layer.arc(rings.x, rings.y, r, 0, 2 * Math.PI)
        layer.stroke()
      }
      lay()
    }
    // Then the letters the ink left open.
    if (!written.length) return
    use(c, m)
    each(c, written, ({ p, colour }) => {
      c.fillStyle = palette[colour]
      ink(c, p)
    })
  }
  /** A page, and through its letters the ones that are in them. */
  function inside(p: Page, m: Transform, t: number, f: LookFrame, depth: number) {
    words(p, m, t, f)
    for (const k of p.kids) {
      if (depth >= 5 || t < k.cue - (f.still ? 0 : 0.15)) continue
      const n = after(m, seat(k).to)
      if (sizeOf(n) * W > 14 && seen(n, { x: 0, y: 0, w: W, h: H })) inside(k, n, t, f, depth + 1)
    }
  }

  return {
    song(r) {
      record = r
      ;({ pages, stops, spells } = r ? plan(r) : { pages: [], stops: [], spells: [] })
      drops = []
      forget()
    },
    draw(f) {
      const { w, h, t, box } = f,
        now = [w, h, ...Object.values(box)].join(),
        pairs = f.ink.map((p) => p.ground + p.type).join()
      if (pairs !== inks) {
        inks = pairs
        swatch = tones(f.ink)
        palette = swatch.map(css)
        colours.clear()
        pools.clear()
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.globalAlpha = 1
      if (!pages.length) {
        c.fillStyle = f.ink[0].ground
        c.fillRect(0, 0, w, h)
        return
      }
      if (now !== size) {
        size = now
        W = w
        H = h
        room = box
        forget()
      }
      let { m, p } = f.still ? settled(t) : camera(t)
      // Start from the page the camera is over, far enough out that the letters around it are there too.
      for (;;) {
        const middle = { x: W * 0.2, y: H * 0.2, w: W * 0.6, h: H * 0.6 }
        const k = p.kids.find((k) => {
          const to = seats.get(k)?.to
          return to && t >= k.cue - 0.6 && sizeOf(after(m, to)) > 0.3 && seen(after(m, to), middle)
        })
        if (!k) break
        m = after(m, seat(k).to)
        p = k
      }
      while (p.parent && sizeOf(m) < 7) {
        m = after(m, inverse(seat(p).to))
        p = p.parent
      }
      hand = f.still ? null : (pages.find((q) => t >= q.go && t < q.cue - 0.02 && stays(q)) ?? null)
      ringing = ripples(f, m, p)
      c.fillStyle = palette[colour(p).ground]
      c.fillRect(0, 0, w, h)
      inside(p, m, t, f, 0)
      if (hand) carry(hand, after(m, between(hand.parent!, p)), t)
      ahead(p, t)
    },
    close() {
      layer.canvas.width = layer.canvas.height = 1
    },
  }

  /** One thing a frame before it is needed: letters for the lines to come and for the way back out, then pools. */
  function ahead(p: Page, t: number) {
    const soon = pages.filter((q) => q.parent && q.cue > t - 1 && q.cue < t + 6)
    let next = soon.find((q) => !seats.has(q))
    for (let q: Page | null = p; !next && q?.parent; q = q.parent) if (!seats.has(q)) next = q
    if (next) return void seat(next)
    for (const q of soon.slice(0, 2)) {
      const { set, reply } = sheet(q),
        dry = [...(q.line.aside ? set.pieces : []), ...(reply?.pieces ?? [])].find((x) => !pools.has(x))
      if (dry) return void print(dry, colour(q).type)
    }
  }
}
