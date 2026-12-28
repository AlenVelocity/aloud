import type { CanvasContext, Line } from '../looks/types.js'
import type { Span } from './score.js'
type LayoutLine = Pick<Line, 'text'> & Partial<Line>
interface Run extends Span {
  font: string
  tracking: number
  left: number
  w: number
  top: number
  bottom: number
  onset: number
  loose: number
}
type Row = ReturnType<typeof row>
function isHeadline({ word }: Run) {
  return word?.release != null && word.release - word.t > 0.72
}
import { faceFor, TALL, phraseStarts, isSolid, isUnspaced, capitals, upright } from '../faces.js'
import { isRTL, isJoined } from '../../shared/script.js'
import { pieces } from './score.js'

const em = 128
const letters = new Intl.Segmenter('ja', { granularity: 'grapheme' })

// A tied piece belongs with the one before it: a syllable of the same English
// word, or the middle of a phrase in a line without spaces. Rows are cut anywhere else first.
function spansOf(line: LayoutLine) {
  const spans = pieces(line),
    { text } = line
  if (!isUnspaced(text)) return spans.map((p, i) => (i && !p.space ? { ...p, tied: true } : p))
  const starts = phraseStarts(text),
    out = []
  if (!starts) return spans
  let at = 0
  for (const p of spans) {
    at = text.indexOf(p.text, at)
    if (at < 0) return spans
    let from = 0
    for (let i = 1; i <= p.text.length; i++) {
      if (i < p.text.length && !starts.has(at + i)) continue
      out.push({
        ...p,
        text: p.text.slice(from, i),
        space: !from && p.space,
        tied: !from && !p.space && out.length > 0 && !starts.has(at),
      })
      from = i
    }
    at += p.text.length
  }
  return out
}

function measure(
  ctx: Metrics,
  spans: Span[],
  weight: number,
  caps: boolean,
  limit: number,
  condensed = false,
  loose = 0,
) {
  const font = condensed
    ? `400 ${em}px ${TALL}`
    : `${weight} ${em}px ${faceFor(spans.map((p) => p.text).join(' '))}`
  const tracking = isSolid(spans.map((p) => p.text).join(''))
    ? 0
    : loose + (condensed ? 1 : weight > 800 ? -4 : -2)
  ctx.font = font
  ctx.letterSpacing = tracking + 'px'
  const runs: Run[] = []
  function run(span: Span) {
    const text = upright(caps ? capitals(span.text) : span.text)
    const m = ctx.measureText(text)
    const left = m.actualBoundingBoxLeft,
      right = m.actualBoundingBoxRight
    if (m.width > limit * em && !isJoined(text)) {
      const chars = Array.from(letters.segment(text), (s) => s.segment)
      if (chars.length > 1) {
        const mid = Math.ceil(chars.length / 2)
        run({ ...span, text: chars.slice(0, mid).join('') })
        run({ ...span, text: chars.slice(mid).join(''), space: false, tied: false })
        return
      }
    }
    runs.push({
      ...span,
      text,
      font,
      tracking,
      left,
      w: left + right || m.width,
      top: m.actualBoundingBoxAscent,
      onset: 0,
      loose,
      bottom: m.actualBoundingBoxDescent,
    })
  }
  for (const p of spans) run(p)
  return runs
}

const gap = (p: Run) => (p.space ? 36 + 2 * p.loose : 4 + p.loose)
function row(runs: Run[]) {
  const top = Math.max(...runs.map((p) => p.top))
  const bottom = Math.max(...runs.map((p) => p.bottom))
  const w = runs.reduce((x, p, i) => x + p.w + (i ? gap(p) : 0), 0)
  return {
    runs,
    top,
    w: Math.max(w, 1),
    h: Math.max(top + bottom, 36),
    scale: 1,
    stretch: 1,
    start: 0,
    y: 0,
    align: 0,
    hero: false,
  }
}

// A word stays whole. A long phrase without spaces may have to give.
const loose = (p: Run) => !p.tied || isUnspaced(p.text)

// Balance by ink width. Prefer a natural pause to a perfectly square lockup.
function wrap(runs: Run[], count: number) {
  const out = []
  let start = 0,
    remaining = row(runs).w
  for (let n = count; n > 1; n--) {
    const cuts = []
    for (let i = start + 1; i < runs.length; i++) if (loose(runs[i])) cuts.push(i)
    n = Math.min(n, cuts.length + 1)
    if (n < 2) break
    const goal = remaining / n
    let width = 0,
      cost = Infinity,
      end = cuts[0]
    for (let i = start; i < cuts.at(1 - n)!; i++) {
      const p = runs[i],
        next = runs[i + 1]
      width += p.w + (i === start ? 0 : gap(p))
      if (!loose(next)) continue
      const penalty = next.tied ? goal : /[、。！？,.!?]$/u.test(p.text) ? 0 : 0.16 * goal
      if (Math.abs(goal - width) + penalty < cost) {
        cost = Math.abs(goal - width) + penalty
        end = i + 1
      }
      if (width > goal * (next.tied ? 2 : 1.2)) break
    }
    const r = row(runs.slice(start, end))
    out.push(r)
    remaining -= r.w + gap(runs[end])
    start = end
  }
  out.push(row(runs.slice(start)))
  return out
}

// Start with speech-sized rows. Split out a held or final word when
// there is room to set it as a headline. Keep syllables of one word together.
function arrange(runs: Run[], count: number, caption: boolean, unspaced: boolean) {
  if (caption || count < 2 || runs.length < 2) return wrap(runs, count)
  const held = runs.findIndex((p) => isHeadline(p))
  let start = held < 0 ? runs.length - 1 : held
  let end = start + 1
  while (start && (runs[start].tied || (!unspaced && !runs[start].space))) start--
  while (end < runs.length && (runs[end].tied || (!unspaced && !runs[end].space))) end++
  if (
    start > 0 &&
    (held >= 0 || (!unspaced && runs[start].text.length >= 3)) &&
    end - start <= 4 &&
    row(runs.slice(0, start)).w < 16 * em
  ) {
    const last = runs.slice(end)
    const opening = wrap(runs.slice(0, start), Math.max(1, count - (last.length ? 2 : 1)))
    return [
      ...opening,
      row(runs.slice(start, end)),
      ...(last.length ? wrap(last, Math.ceil(row(last).w / (8 * em))) : []),
    ]
  }
  return wrap(runs, count)
}

// A caption is a second voice: one even size in a wide strip, in the same capitals and
// the same faces as the line it goes with. A long one takes the tall face, to stay large.
export function compose(ctx: Metrics, line: LayoutLine, style: string, aspect: number, caption = false) {
  const { id = 0 } = line
  const solid = isSolid(line.text),
    unspaced = isUnspaced(line.text),
    back = isRTL(line.text)
  const condensed = !solid && (style !== 'orbit' || (caption && line.text.length > 18))
  const limit = Math.max(7, aspect * 6)
  // Second voices are drawn with something round their letters, so those stand further apart.
  const runs = measure(ctx, spansOf(line), 1000, true, limit, condensed, caption ? 6 : 0)
  const width = row(runs).w / em
  // A caption stays on one row until a second one would make it a good deal larger.
  const target = Math.sqrt(width / Math.min(caption ? 16 : 3, aspect) / (caption ? 1.33 : 1.23))
  const feature = !caption && !unspaced && runs.length >= 3 && runs.at(-1)!.text.length >= 3
  const count = Math.max(feature ? 2 : 1, Math.round(target + (caption ? 0 : 0.24)))
  const rows = arrange(runs, count, caption, unspaced)
  let hero = rows.findIndex((r) => r.runs.some((p) => isHeadline(p)))
  if (hero < 0) hero = rows.length - 1
  // Mix a broad, heavy grotesk with the tall face inside one composition.
  if (condensed && !caption && (rows.length > 1 || line.hook)) {
    rows[hero] = row(measure(ctx, rows[hero].runs, 1000, true, Infinity))
  }
  const widest = Math.max(...rows.map((r) => r.w))
  let last = line.t ?? 0
  const timed = !!line.words?.length
  const align = caption || line.hook || style === 'orbit' ? 0.5 : style === 'fold' ? 1 : 0
  rows.forEach((r, i) => {
    r.hero = i === hero
    for (const p of r.runs) {
      if (p.word) last = p.word.t
      p.onset = last
    }
    r.start = r.runs[0].onset
    r.scale = caption ? 1 : Math.min(r.hero ? 3.25 : 2, widest / r.w)
    r.stretch = style === 'press' && !caption && !solid && r.hero ? 0.87 : 1
    r.align = style === 'rush' && !caption && !line.hook ? (i + (id >>> 4)) % 2 : back ? 1 - align : align
    if (back) turn(r)
  })
  const w = Math.max(...rows.map((r) => r.w * r.scale * r.stretch))
  const spacing = em * (solid || caption ? 0.23 : 0.14)
  const h = rows.reduce((y, r) => y + r.h * r.scale, 0) + spacing * (rows.length - 1)
  const reading = []
  if (line.romaji?.trim()) {
    const latin = measure(ctx, pieces({ text: line.romaji }), 600, false, 12)
    const n = Math.max(1, Math.round(row(latin).w / em / Math.max(8, aspect * 8)))
    let y = h + 0.45 * em
    for (const r of wrap(latin, n)) {
      r.y = y
      y += r.h + em * 0.32
      reading.push(r)
    }
  }
  return { rows, reading, w, h, spacing, timed, solid }
}

// Arabic and Hebrew run from the right. A few Latin words inside them still
// run from the left, so those keep their order. (The gap goes with the word on its right.)
function turn(r: Row) {
  const out = []
  for (let i = r.runs.length - 1; i >= 0; i--) {
    let j = i
    while (j > 0 && /\p{Script=Latin}/u.test(r.runs[j].text) && /\p{Script=Latin}/u.test(r.runs[j - 1].text))
      j--
    out.push(...r.runs.slice(j, i + 1))
    i = j
  }
  r.runs = out.map((p, i) => ({ ...p, space: i > 0 }))
}

// On a sustained note open up space for that word by gathering its
// neighbours inwards. Normalise back to the exact same measure.
export function typeset(
  ctx: Metrics,
  r: Row,
  draw: (run: Run, x: number, scale: number) => void,
  emphasis: ((run: Run) => number) | null = null,
) {
  const first = r.runs[0]
  ctx.font = first.font
  ctx.letterSpacing = first.tracking + 'px'
  let width = r.w
  if (emphasis) for (const p of r.runs) width += p.w * emphasis(p)
  const ratio = r.w / width
  let x = 0
  for (const p of r.runs) {
    if (x) x += gap(p)
    const scale = emphasis ? 1 + emphasis(p) : 1
    draw(p, x * ratio, scale * ratio)
    x += p.w * scale
  }
}
type Metrics = Pick<CanvasContext, 'font' | 'letterSpacing'> & {
  measureText(
    text: string,
  ): Pick<
    TextMetrics,
    | 'width'
    | 'actualBoundingBoxLeft'
    | 'actualBoundingBoxRight'
    | 'actualBoundingBoxAscent'
    | 'actualBoundingBoxDescent'
  >
}
