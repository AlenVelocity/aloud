// Sets a line of words into a solid block: rows for Latin, rows or columns for Japanese. Every row fills the block's width,
// so a short row is big and a long row is small. Sizes come out in units of the block's own width.
import { isCJ, hasHangul, isCyrillic } from '../../shared/text.js'
import { cl } from './ease.js'

export const VOICES = {
  plain: { latin: 'plain', ja: 'plain-ja', track: -0.012, upper: false },
  round: { latin: 'round', ja: 'round-ja', track: 0, upper: false },
  slow: { latin: 'slow', ja: 'slow-ja', track: -0.01, upper: false },
  loud: { latin: 'loud', ja: 'loud-ja', track: 0.004, upper: true },
}
const TAIL = ',other,other-ja,"Apple SD Gothic Neo","Malgun Gothic","PingFang SC","Microsoft YaHei",sans-serif'
export const stack = (v, s) => {
  const V = VOICES[v]
  if (hasHangul(s)) return 'round,' + V.ja + TAIL
  if (isCyrillic(s)) return 'other,' + V.ja + TAIL
  return V.latin + ',' + V.ja + TAIL
}
export const columnStack = v => `${VOICES[v].ja}-column,${VOICES[v].ja},other-ja-column` + TAIL

const PX = 100
let probe = null, memo = new Map()
const ctx = () => (probe ??= new OffscreenCanvas(8, 8).getContext('2d'))
export const forget = () => { memo = new Map() }
export function ink(text, voice) {
  const id = voice + text; let r = memo.get(id); if (r) return r
  const c = ctx(); c.font = `${PX}px ${stack(voice, text)}`; c.letterSpacing = VOICES[voice].track * PX + 'px'; c.fontKerning = 'normal'
  const m = c.measureText(text)
  r = { l: -m.actualBoundingBoxLeft / PX, r: m.actualBoundingBoxRight / PX, up: m.actualBoundingBoxAscent / PX, down: m.actualBoundingBoxDescent / PX, adv: m.width / PX }
  r.w = Math.max(0.05, r.r - r.l); memo.set(id, r); return r
}

// ---- pieces a line can be broken between
let phrases = s => [s]
export const setPhrases = f => { phrases = f }
const SMALL = /^(a|an|the|of|to|in|on|at|my|your|i|i'm|and|or|but|is|it|for|with|la|le|de|un|une|el|y)$/i
const clean = s => s.replace(/(?<!\d)[,.;:]+|[,.;:]+(?!\d)/g, m => (/^\.{2,}$/.test(m) ? '…' : '')).replace(/["“”«»]/g, '').replace(/[、。，．「」『』【】]/g, ' ').replace(/…+$/, '').replace(/\s+/g, ' ')
export function pieces(line, voice) {
  const up = VOICES[voice].upper, set = s => { s = clean(s).trim(); return up ? s.toLocaleUpperCase() : s }
  const out = []; let depth = 0
  const add = (raw, i) => {
    const open = /^[^)）]*[(（\[［]/.test(raw), aside = depth > 0 || open
    for (const ch of raw) { if (/[(（\[［]/.test(ch)) depth++; else if (/[)）\]］]/.test(ch)) depth = Math.max(0, depth - 1) }
    const text = set(raw.replace(/[()（）\[\]［］]/g, ' ')); if (!text) return
    out.push({ text, i, aside, stop: /[,.!?;:、。！？…]["”」』]?$/.test(raw.trim()) })
  }
  if (line.words) {
    let joint = ''
    line.words.forEach((w, i) => { add(w.text, i); const p = out.at(-1); if (p?.i === i) { p.glue = isCJ(w.text) && isCJ(line.words[i + 1]?.text ?? '') && !/\s$/.test(w.text) } joint += w.text })
    // Japanese pieces can only be parted between phrases
    if (isCJ(joint)) { const ends = new Set(); let n = 0; for (const p of phrases(joint)) { n += p.length; ends.add(n) } n = 0; line.words.forEach((w, i) => { n += w.text.length; const p = out.find(o => o.i === i); if (p) p.tight = p.glue && !ends.has(n) }) }
  } else for (const part of line.text.split(/\s+/)) {
    if (!isCJ(part)) add(part, -1)
    else { const ps = phrases(part); ps.forEach((p, k) => { const n = out.length; add(p, -1); if (out.length > n) out.at(-1).glue = k < ps.length - 1 }) }
  }
  if (out.length && out.every(p => p.aside)) out.forEach(p => { p.aside = false; p.whole = true })
  return out
}
export const join = ps => ps.map((p, i) => p.text + (i < ps.length - 1 && !p.glue ? ' ' : '')).join('')

function breaks(ps, most) {
  const n = ps.length, must = ps.map((p, i) => i < n - 1 && p.aside !== ps[i + 1].aside), can = ps.map((p, i) => i < n - 1 && !p.tight), out = []
  const spots = []; for (let i = 0; i < n - 1; i++) if (can[i] || must[i]) spots.push(i)
  const make = set => { const rows = [[]]; ps.forEach((p, i) => { rows.at(-1).push(p); if (i < n - 1 && (must[i] || set.has(i))) rows.push([]) }); return rows }
  const len = ps.map(p => ink(p.text, 'plain').adv + 0.25), total = len.reduce((a, b) => a + b, 0)
  if (spots.length <= 8) { for (let m = 0; m < 1 << spots.length; m++) { const s = new Set(spots.filter((_, k) => m >> k & 1)); if (s.size < most) out.push(make(s)) } return out }
  // long lines: even rows, and the same leaning a little to either end
  for (let r = 1; r <= most; r++) for (const lean of [-0.35, 0, 0.35]) {
    const s = new Set(); let sum = 0, k = 1; const w = [...Array(r)].map((_, i) => 1 + lean * (r > 1 ? (2 * i) / (r - 1) - 1 : 0)), W = w.reduce((a, b) => a + b, 0); let goal = (w[0] / W) * total
    for (let i = 0; i < n - 1 && k < r; i++) { sum += len[i]; if (spots.includes(i) && sum + len[i + 1] / 2 > goal) { s.add(i); goal += (w[k++] / W) * total } }
    out.push(make(s))
  }
  return out
}

const GAP = 0.13
/** All good ways to set these pieces as rows. a = height / width. Items are placed in a box 1 wide. */
export function setRows(ps, voice, under = null) {
  const out = []
  for (const rows of breaks(ps, 6)) {
    const R = rows.map(r => ({ r, text: join(r), aside: r[0].aside })), M = R.map(x => ink(x.text, voice)), size = M.map(m => 1 / m.w)
    const lead = Math.max(...R.map((x, i) => (x.aside ? 0 : size[i])), 0) || Math.max(...size)
    R.forEach((x, i) => { if (x.aside) size[i] = Math.min(size[i], lead * 0.42) })
    const main = size.filter((_, i) => !R[i].aside), hi = Math.max(...main), lo = Math.min(...main); if (hi / lo > 4.2) continue
    let y = 0; const items = []
    R.forEach((x, i) => {
      const m = M[i], s = size[i], g = GAP * (i ? Math.min(s, size[i - 1]) : 0); y += g + m.up * s
      const words = []; let pre = ''; x.r.forEach((p, k) => { words.push({ text: p.text, x: (pre ? ink(pre, voice).adv : 0) * s - m.l * s, i: p.i, w: ink(p.text, voice).adv * s }); pre += p.text + (k < x.r.length - 1 && !p.glue ? ' ' : '') })
      items.push({ kind: 'h', text: x.text, x: -m.l * s, y, s, top: y - m.up * s, bot: y + m.down * s, w: m.w * s, words, aside: x.aside }); y += m.down * s
    })
    let bad = 0; rows.slice(0, -1).forEach(r => { const last = r.at(-1); if (SMALL.test(last.text)) bad += 0.35; if (last.stop) bad -= 0.25 })
    // a second voice reads as one quiet row, not a stack of tiny ones
    const aside = R.map((x, i) => (x.aside ? M[i].w * size[i] : 1)); if (aside.filter(w => w < 1).length > 1) bad += aside.reduce((b, w) => b + (1 - w) * 0.7, 0)
    if (hi / lo > 3) bad += (hi / lo - 3) * 0.6; if (rows.length > 1 && hi / lo < 1.15) bad += 0.15
    out.push(done({ items, h: y, small: lo, rows: rows.length, bad }, voice, under))
  }
  return thin(out)
}

// ---- columns, for Japanese
const run = /[A-Za-z0-9'!?&%.-]+(?: [A-Za-z0-9'!?&%.-]+)*|[\s\S]/gu
export function setColumns(ps, voice, under = null) {
  const out = []
  for (const cols of breaks(ps, 5)) {
    const C = cols.map(c => {
      const gl = []; let y = 0
      c.forEach((p, pi) => { if (pi && !c[pi - 1].glue) y += 0.35; for (const [s] of p.text.matchAll(run)) { if (s === ' ') { y += 0.35; continue } if (/^[A-Za-z0-9]/.test(s) || s.length > 1) { if (s.length <= 2) { gl.push({ s, y, kind: 'up', i: p.i }); y += 0.92 } else { const m = ink(s, voice); gl.push({ s, y: y + 0.06, kind: 'side', i: p.i }); y += m.adv + 0.12 } } else { gl.push({ s, y, kind: 'one', i: p.i }); y += 1 } } })
      return { gl, len: y, aside: c[0].aside }
    })
    const size = C.map(c => 1 / c.len), lead = Math.max(...size.filter((_, i) => !C[i].aside), 0) || Math.max(...size)
    C.forEach((c, i) => { if (c.aside) size[i] = Math.min(size[i], lead * 0.45) })
    const main = size.filter((_, i) => !C[i].aside), hi = Math.max(...main), lo = Math.min(...main); if (hi / lo > 2.7) continue
    const W = size.reduce((s, z, i) => s + z + (i ? 0.16 * Math.min(z, size[i - 1]) : 0), 0)
    let x = W; const items = C.map((c, i) => { if (i) x -= 0.16 * Math.min(size[i], size[i - 1]); x -= size[i]; const s = size[i] / W; return { kind: 'v', x: x / W, y: 0, s, top: 0, bot: (c.len * size[i]) / W, w: s, glyphs: c.gl, aside: c.aside } })
    const bad = (hi / lo > 2 ? (hi / lo - 2) * 0.8 : 0) + (C.length === 1 && C[0].len > 9 ? 0.6 : 0)
    out.push(done({ items, h: 1 / W, small: lo / W, rows: C.length, bad, columns: true }, voice, under))
  }
  return thin(out)
}
// the small reading line underneath
function done(o, voice, under) {
  if (under) {
    const m = ink(under, 'plain'), big = Math.max(...o.items.map(i => i.s)); let rows = [under]
    if (1 / m.w < big * 0.13 && under.includes(' ')) { const w = under.split(' '), h = Math.ceil(w.length / 2); rows = [w.slice(0, h).join(' '), w.slice(h).join(' ')] }
    const s = Math.min(big * 0.3, ...rows.map(r => 1 / ink(r, 'plain').w)); o.h += big * 0.1
    for (const r of rows) { o.h += s * 0.86; o.items.push({ kind: 'r', text: r, x: 0, y: o.h, s, top: o.h - s * 0.8, bot: o.h + s * 0.2 }); o.h += s * 0.22 }
  }
  o.a = o.h; return o
}
// keep the best few of each shape
function thin(list) {
  const by = new Map()
  for (const o of list) { const k = Math.round(Math.log2(o.a) * 2.5), b = by.get(k) || []; b.push(o); by.set(k, b) }
  return [...by.values()].flatMap(b => b.sort((x, y) => x.bad - y.bad).slice(0, 2))
}
export const latinShare = s => (s.match(/[A-Za-z]/g) || []).length / (s.replace(/\s/g, '').length || 1)

// ---- drawing. the context is already in the box's own units
export function drawItem(c, it, voice, ink0, state) {
  const k = it.s / PX, V = it.kind === 'r' ? 'plain' : voice
  c.letterSpacing = VOICES[V].track * PX + 'px'; c.fontKerning = 'normal'; c.textAlign = 'left'
  if (it.kind !== 'v') {
    c.font = `${PX}px ${stack(V, it.text)}`
    if (!state || it.kind === 'r') { c.fillStyle = ink0; c.save(); c.translate(it.x, it.y); c.scale(k, k); c.fillText(it.text, 0, 0); c.restore(); return }
    for (const w of it.words) { const q = state(w.i); if (!q) continue; c.fillStyle = q.k; c.save(); c.translate(w.x + w.w / 2, it.y - it.s * 0.3); c.scale(k * q.s, k * q.s); c.fillText(w.text, -w.w / 2 / k, 0.3 * PX); c.restore() }
    return
  }
  c.letterSpacing = '0px'
  const f = columnStack(voice)
  for (const g of it.glyphs) {
    const q = state ? state(g.i) : null; if (state && !q) continue
    c.fillStyle = q ? q.k : ink0; c.save(); c.translate(it.x + it.s / 2, it.y + (g.y + 0.5) * it.s); c.scale(k * (q?.s ?? 1), k * (q?.s ?? 1))
    if (g.kind === 'one') { c.font = `${PX}px ${f}`; c.textAlign = 'center'; c.fillText(g.s, 0, 0.38 * PX) }
    else if (g.kind === 'up') { c.font = `${g.s.length > 1 ? 78 : PX}px ${stack(voice, g.s)}`; c.textAlign = 'center'; c.fillText(g.s, 0, 0.35 * PX) }
    else { c.font = `${PX}px ${stack(voice, g.s)}`; c.textAlign = 'left'; c.translate(0, -0.5 * PX); c.rotate(Math.PI / 2); c.fillText(g.s, 0, 0.35 * PX) }
    c.restore()
  }
}
export { cl }
