import type { DisplayLine, TextLine } from '../../shared/lyrics.js'
export type FocusSong = ({ kind: 'timed'; lines: DisplayLine[] } | { kind: 'untimed'; lines: TextLine[] }) & {
  dur: number
  vocals?: DisplayLine[]
}
export interface Picture {
  t: WebGLTexture
  w: number
  h: number
  pad: number
  back: number
}
type Cue = DisplayLine | { dot: true; t: number; end: number; text?: never }
interface Mark {
  r: number
  x0: number
  x1: number
  t: number
  end: number
  release?: number
}
export interface Item extends DisplayLine {
  dot?: boolean
  rows: { text: string; x: number }[]
  w: number
  h: number
  under?: string[]
  marks?: Mark[] | null
  back: boolean
  y: number
  i: number
  go: number
  speed: number
  pic?: Picture | null
  light?: number
  ink?: number
}
export type Column = Item[] & { tall: number }
// Where every line sits and how much in focus it is at any moment. No drawing here, only numbers.
import { FACE, faceFor, cutPhrases, isSolid, isUnspaced } from '../faces.js'
import { isRTL } from '../../shared/script.js'

const LEAD = 0.32 // a line starts moving in this long before it is sung
const GAP = 5.5 // a silence this long gets a dot of its own
export const READING = 0.59,
  READING_ROW = 0.76
export const ROW = 1.21,
  PAD = 0.19 // in ems
export const cl = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x),
  soft = (x: number) => {
    x = cl(x)
    return x * x * (3 - 2 * x)
  }

let ruler: OffscreenCanvasRenderingContext2D | undefined
const BASE = 100 // measured once at this size, then scaled
const seen = new Map<string, number>()
export function setType(context: OffscreenCanvasRenderingContext2D, s: string, size: number, weight = 710) {
  context.font = `${weight} ${size}px ${faceFor(s)}`
  context.letterSpacing = isSolid(s) ? '0px' : `${-0.036 * size}px`
}
function wide(s: string) {
  const id = FACE + s
  let w = seen.get(id)
  if (w == null) {
    ruler ??= new OffscreenCanvas(8, 8).getContext('2d')!
    setType(ruler, s, BASE)
    w = ruler.measureText(s).width
    if (seen.size > 5000) seen.clear()
    seen.set(id, w)
  }
  return w
}

const letters = new Intl.Segmenter('ja', { granularity: 'grapheme' })
// pieces that may not be broken: words, or the phrases of a line without spaces
const pieces = (s: string) =>
  s
    .split(/(?<=\s)/)
    .flatMap((w) => (isUnspaced(w) ? cutPhrases(w) : [w]))
    .filter(Boolean)

// rows of about the same length, as few as fit. a last row with one short word on it reads badly
function wrap(text: string, max: number) {
  let ps = pieces(text)
  if (ps.some((p) => wide(p.trimEnd()) > max))
    ps = ps.flatMap((p) => (wide(p.trimEnd()) > max ? Array.from(letters.segment(p), (l) => l.segment) : [p]))
  const fill = (lim: number) => {
    const rows = ['']
    for (const p of ps) {
      const r = rows.at(-1)
      if (r && wide((r + p).trimEnd()) > lim) rows.push(p)
      else rows[rows.length - 1] = r + p
    }
    return rows
  }
  const best = fill(max)
  if (best.length < 2) return best
  let lo = max / best.length,
    hi = max
  for (let i = 0; i < 9; i++) {
    const m = (lo + hi) / 2
    if (fill(m).length > best.length || fill(m).some((r) => wide(r.trimEnd()) > max)) lo = m
    else hi = m
  }
  return fill(hi)
}

// some records leave out the space after a comma
const spaced = (s: string) => (isUnspaced(s) ? s : s.replace(/([,;!?]"?)(?=\p{L})/gu, '$1 '))

/** Lines as they are sung, with a dot wherever nobody sings for a while. */
export function script(song: FocusSong): Cue[] {
  const out: Cue[] = [],
    timed = song.kind === 'timed'
  let from = 0
  if (!timed) return song.lines.map((l) => ({ text: spaced(l.text), romaji: l.romaji, t: 0, end: 0 }))
  for (const l of song.lines) {
    if (l.t - from >= (out.length ? GAP : 3.5))
      out.push({ dot: true, t: out.length ? from + 0.5 : 0, end: l.t })
    out.push({
      text: spaced(l.text),
      romaji: l.romaji,
      words: l.words?.map((w) => ({ ...w, text: spaced(w.text) })),
      t: l.t,
      end: Math.max(l.end || 0, l.t + 0.3),
    })
    from = Math.max(from, out.at(-1)!.end)
  }
  return out
}

/** Lays a script out in a column. em is the size of the letters and col the width, in pixels. */
export function layout(cues: Cue[], em: number, col: number) {
  // Measured in place, so a resize retains the focus and texture state of each line.
  const items = cues as Column
  const max = (col / em) * BASE
  let y = 0
  items.forEach((it, i) => {
    if (it.dot) {
      it.rows = []
      it.w = em
      it.h = em * 0.55
    } else {
      const rows = wrap(it.text, max),
        under = it.romaji ? wrap(it.romaji, max / READING) : []
      it.rows = rows.map((r) => ({ text: r.trimEnd(), x: 0 }))
      it.under = under.map((r) => r.trimEnd())
      it.w =
        (Math.max(...rows.map((r) => wide(r.trimEnd())), ...under.map((r) => wide(r.trimEnd()) * READING)) /
          BASE) *
        em
      it.h = (rows.length * ROW + it.under.length * READING_ROW) * em
      it.marks = it.words?.length ? marks(it, rows, em) : null
    }
    // Arabic and Hebrew start at the right, so everything along the line is measured from there.
    it.back = !it.dot && isRTL(it.text)
    it.y = y
    it.i = i
    y += it.h + em * 0.71
  })
  // when each one takes the middle, and how quickly
  items.forEach((it, i) => {
    it.go = it.t - LEAD
    const room = Math.min(it.go - (items[i - 1]?.go ?? -9), (items[i + 1]?.go ?? 1e9) - it.go)
    it.speed = cl(5.2 / Math.max(0.05, room), 8.5, 24)
  })
  items.tall = y
  return items
}
// where each sung word begins and ends, in the row it landed on
function marks(it: Item, rows: string[], em: number) {
  const out = [],
    starts: number[] = []
  let n = 0
  for (const r of rows) {
    starts.push(n)
    n += r.length
  }
  let from = 0
  for (const w of it.words!) {
    const s = w.text.trim()
    if (!s) continue
    const a = it.text.indexOf(s, from)
    if (a < 0) return null
    let b = a + s.length
    from = b
    let r = starts.findLastIndex((x) => x <= a)
    const x = (k: number) => (wide(rows[r].slice(0, k - starts[r])) / BASE) * em
    // a word split over two rows is sung on both, one after the other
    for (let p = a; p < b; r++) {
      const e = Math.min(b, starts[r + 1] ?? 1e9),
        at = (q: number) => w.t + ((w.end - w.t) * (q - a)) / (b - a)
      out.push({ r, x0: x(p), x1: x(e), t: at(p), end: at(e), release: e === b ? w.release : undefined })
      p = e
    }
  }
  return out
}

// how far the light has come in each row
export function heads(
  it: { marks?: Mark[] | null; rows: unknown[] },
  t: number,
  out: Float32Array | number[],
) {
  out.fill(1e5)
  if (!it.marks?.length || t >= it.marks.at(-1)!.end) return
  out.fill(-1e4, 0, it.rows.length)
  for (const m of it.marks) {
    if (t < m.t) continue
    const u = cl((t - m.t) / Math.max(0.05, m.end - m.t))
    out[m.r] = m.x0 + (m.x1 - m.x0) * u
  }
  for (let r = 0; r < it.rows.length; r++) {
    if ((it.marks.findLast((m) => m.r === r)?.end ?? Infinity) <= t) out[r] = 1e5
  }
}

/** How far the column has moved up at t. Every line gives its own push, so a quick run of them flows. */
export function scroll(items: Item[], t: number) {
  if (!items.length) return 0
  let y = items[0].y
  for (let i = 1; i < items.length; i++) {
    const it = items[i]
    if (it.go > t) break
    const x = (t - it.go) * it.speed
    y += (middle(it) - middle(items[i - 1])) * (x > 14 ? 1 : 1 - Math.exp(-x) * (1 + x))
  }
  return y - items[0].y + middle(items[0])
}
// a tall line is held by its own middle
const middle = (it: Item) => it.y + it.h / 2

export function current(items: { t: number }[], t: number) {
  let i = 0
  while (i + 1 < items.length && items[i + 1].t <= t) i++
  return i
}

// Only real, sustained notes get a lift. Intensity follows song time, so a
// pause, scrub or backwards seek needs no separate animation state.
export function sustain(it: { marks?: Mark[] | null }, t: number) {
  const m =
    it.marks && it.marks.find((m) => m.release != null && m.t <= t && t < m.release && m.release - m.t > 0.58)
  if (!m?.release) return null
  const lift = soft((t - m.t) / 0.28) * soft((m.release - t) / 0.22)
  return [m.x0, m.x1, m.r, lift]
}
