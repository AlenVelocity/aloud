// Where every line sits and how much in focus it is at any moment. No drawing here, only numbers.
import { isCJ } from '/shared/text.js'

const LEAD = 0.32 // a line starts moving in this long before it is sung
const GAP = 5.5 // a silence this long gets a dot of its own
export const ROW = 1.2, PAD = 0.62 // in ems
export const FACE = '"words", "words-ja", "PingFang SC", "Microsoft YaHei", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif'
export const cl = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), soft = x => { x = cl(x); return x * x * (3 - 2 * x) }

let phrases = s => [...s]
export const setPhrases = f => (phrases = f)
const ruler = new OffscreenCanvas(8, 8).getContext('2d')
const BASE = 100 // measured once at this size, then scaled
const seen = new Map()
function wide(s) { let w = seen.get(s); if (w == null) { ruler.font = `${BASE}px ${FACE}`; ruler.letterSpacing = isCJ(s) ? '0px' : '-1.8px'; w = ruler.measureText(s).width; if (seen.size > 5000) seen.clear(); seen.set(s, w) } return w }

// pieces that may not be broken: words, or Japanese phrases
const pieces = s => s.split(/(?<=\s)/).flatMap(w => (isCJ(w) ? phrases(w) : [w])).filter(Boolean)

// rows of about the same length, as few as fit. a last row with one short word on it reads badly
function wrap(text, max) {
  let ps = pieces(text); if (ps.some(p => wide(p.trimEnd()) > max)) ps = ps.flatMap(p => (wide(p.trimEnd()) > max ? [...p] : [p]))
  const fill = lim => { const rows = ['']; for (const p of ps) { const r = rows.at(-1); if (r && wide((r + p).trimEnd()) > lim) rows.push(p); else rows[rows.length - 1] = r + p } return rows }
  const best = fill(max); if (best.length < 2) return best
  let lo = max / best.length, hi = max; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (fill(m).length > best.length || fill(m).some(r => wide(r.trimEnd()) > max)) lo = m; else hi = m }
  return fill(hi)
}

// some records leave out the space after a comma
const spaced = s => (isCJ(s) ? s : s.replace(/([,;!?]"?)(?=\p{L})/gu, '$1 '))

/** Lines as they are sung, with a dot wherever nobody sings for a while. */
export function script(song) {
  const out = [], timed = song.kind === 'timed'; let from = 0
  if (!timed) return song.lines.map(l => ({ text: spaced(l.text), romaji: l.romaji, t: 0, end: 0 }))
  for (const l of song.lines) {
    if (l.t - from >= (out.length ? GAP : 3.5)) out.push({ dot: true, t: out.length ? from + 0.5 : 0, end: l.t })
    out.push({ text: spaced(l.text), romaji: l.romaji, words: l.words?.map(w => ({ ...w, text: spaced(w.text) })), t: l.t, end: Math.max(l.end || 0, l.t + 0.3) }); from = Math.max(from, out.at(-1).end)
  }
  return out
}

/** Lays a script out in a column. em is the size of the letters and col the width, in pixels. */
export function layout(items, em, col) {
  const max = (col / em) * BASE; let y = 0
  items.forEach((it, i) => {
    if (it.dot) { it.rows = []; it.w = em; it.h = em * 0.55 }
    else {
      const rows = wrap(it.text, max), under = it.romaji ? wrap(it.romaji, max / 0.46) : []
      it.rows = rows.map(r => ({ text: r.trimEnd(), x: 0 })); it.under = under.map(r => r.trimEnd())
      it.w = (Math.max(...rows.map(r => wide(r.trimEnd())), ...under.map(r => wide(r.trimEnd()) * 0.46)) / BASE) * em
      it.h = (rows.length * ROW + it.under.length * 0.62) * em; it.marks = it.words && marks(it, rows, em)
    }
    it.y = y; it.i = i; y += it.h + em * 0.62
  })
  // when each one takes the middle, and how quickly
  items.forEach((it, i) => { it.go = it.t - LEAD; const room = Math.min(it.go - (items[i - 1]?.go ?? -9), (items[i + 1]?.go ?? 1e9) - it.go); it.speed = cl(5.2 / Math.max(0.05, room), 8.5, 24) })
  items.tall = y; return items
}
// where each sung word begins and ends, in the row it landed on
function marks(it, rows, em) {
  const out = [], starts = []; let n = 0; for (const r of rows) { starts.push(n); n += r.length } let from = 0
  for (const w of it.words) {
    const s = w.text.trim(); if (!s) continue; const a = it.text.indexOf(s, from); if (a < 0) return null
    let b = a + s.length; from = b; let r = starts.findLastIndex(x => x <= a)
    const x = k => (wide(rows[r].slice(0, k - starts[r])) / BASE) * em
    // a word split over two rows is sung on both, one after the other
    for (let p = a; p < b; r++) { const e = Math.min(b, starts[r + 1] ?? 1e9), at = q => w.t + ((w.end - w.t) * (q - a)) / (b - a); out.push({ r, x0: x(p), x1: x(e), t: at(p), end: at(e) }); p = e }
  }
  return out
}

// how far the light has come in each row
export function heads(it, t, out) {
  out.fill(-1e4); if (!it.marks) { out.fill(1e5); return 0 }
  let held = 0
  for (const m of it.marks) if (t >= m.t) { const u = cl((t - m.t) / Math.max(0.05, m.end - m.t)); out[m.r] = u >= 1 ? m.x1 : m.x0 + (m.x1 - m.x0) * u; if (u < 1) held = soft((m.end - m.t - 0.5) / 1.2) * Math.sin(Math.PI * u) }
  const last = it.marks.at(-1); it.rows.forEach((_, r) => { if (last.r > r || t >= last.end) { if (out[r] > -1e4 || t >= last.end) { if (it.marks.findLast(m => m.r === r)?.end <= t) out[r] = 1e5 } } })
  for (let r = it.rows.length; r < out.length; r++) out[r] = 1e5
  return held
}

/** How far the column has moved up at t. Every line gives its own push, so a quick run of them flows. */
export function scroll(items, t) {
  if (!items.length) return 0
  let y = items[0].y
  for (let i = 1; i < items.length; i++) { const it = items[i]; if (it.go > t) break; const x = (t - it.go) * it.speed; y += (middle(it) - middle(items[i - 1])) * (x > 14 ? 1 : 1 - Math.exp(-x) * (1 + x)) }
  return y - items[0].y + middle(items[0])
}
// a tall line is held by its own middle
const middle = it => it.y + it.h / 2

/** 0 to 1: is this one being sung */
export function focus(items, i, t) {
  const it = items[i], next = items[i + 1], off = Math.max(it.end + 0.15, next ? next.go : it.end + 1)
  return soft((t - it.go) / 0.42) * (1 - soft((t - off) / 0.5))
}
