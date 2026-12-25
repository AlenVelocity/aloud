// Lays a sheet out. It starts as one panel, and every new line folds out from one whole side of everything sung before it,
// so the sheet is always a full rectangle and nothing can overlap.
import { isCJ } from '../../shared/text.js'
import { pieces, setRows, setColumns, latinShare, join } from './type.js'
import { dice, cl } from './ease.js'

const M = 0.05 // margin, as a share of half the panel's edge sum
const SIDES = ['right', 'bottom', 'left', 'top']

export function settings(line, voice, romaji) {
  if (line.blank) return [0.45, 0.6, 1, 1.6].map(a => ({ a, items: [], rows: 1, small: 0.2, bad: 0, blank: line.blank }))
  const ps = pieces(line, voice); if (!ps.length) return [{ a: 0.5, items: [], rows: 1, small: 0.2, bad: 0 }]
  const text = join(ps), under = romaji && line.romaji ? line.romaji : null, ja = isCJ(text) && latinShare(text) < 0.4
  const out = setRows(ps, voice, under).filter(o => !(ja && ps.length === 1 && o.a > 3)); if (ja) out.push(...setColumns(ps, voice, under)); else if (line.bit) out.push(...setColumns([{ text, i: -1 }], voice).map(o => ({ ...o, bad: 0 }))); out.forEach(o => { o.ja = ja; o.aside = ps.every(p => p.whole) })
  return out
}
// the panel's other edge, once one edge is known
const tall = (W, a) => (W * (a - a * M + M)) / (1 - M + a * M)
const wide = (H, a) => (H * (1 - M + a * M)) / (a - a * M + M)

export function layout(lines, voice, o = {}) {
  const roll = dice(o.seed || 1), want = o.aspect || 1.6
  const sets = lines.map(l => settings(l, voice, o.romaji))
  const noise = lines.map(() => SIDES.map(() => roll()))
  const rate = (p, W, H, i, across) => { // how good a panel looks by itself, when the camera is on it
    const asp = W / H, L = lines[i]
    // beside the sheet a panel should be about as tall as the window, under it about as wide, so paper reaches every edge
    const lo = L.bit ? 0.2 : across === false ? 1.75 : p.columns ? 0.55 : 0.85, hi = L.bit ? 6 : across ? 1.6 : 3.4
    let s = p.bad + (asp < lo ? Math.log(lo / asp) * 1.8 : asp > hi ? Math.log(asp / hi) * 1.8 : 0)
    const view = Math.min(0.88 * 1600 / W, 0.84 * 900 / H), m = (M * (W + H)) / 2, px = p.small * (W - 2 * m) * view
    if (px < 90) s += (90 - px) / 45
    return s
  }
  // the title and the artist are set the same way whatever follows them
  if (lines[0].title) sets[0] = [sets[0].reduce((a, b) => { const f = p => rate(p, 1, tall(1, p.a), 0) + Math.abs(Math.log(1 / tall(1, p.a) / 1.75)) * 1.3; return f(b) < f(a) ? b : a })]
  let beam = sets[0].map(p => { const W = 1, H = tall(1, p.a); return { s: rate(p, W, H, 0) + Math.abs(Math.log(W / H / 1.75)) * 1.3, x0: 0, y0: 0, x1: W, y1: H, last: null, list: [{ p, x: 0, y: 0, w: W, h: H, side: null }] } })
  for (let i = 1; i < lines.length; i++) {
    const next = [], twin = lines[i].text && lines[i].text === lines[i - 1].text
    for (const b of beam) {
      const BW = b.x1 - b.x0, BH = b.y1 - b.y0, area = BW * BH
      for (const p of sets[i]) SIDES.forEach((side, si) => {
        const across = side === 'left' || side === 'right', h = across ? BH : tall(BW, p.a), w = across ? wide(BH, p.a) : BW
        if (w <= 0 || h <= 0) return
        const grow = 1 + (w * h) / area, goal = p.aside ? 1.18 : 1.75
        let s = b.s + rate(p, w, h, i, across) + (lines[i].title ? 0 : noise[i][si] * 0.35)
        s += Math.abs(Math.log(grow / goal)) * (grow > goal ? 1.5 : 1)
        const back = p.ja && p.columns ? side === 'right' : side === 'left'; if (back) s += 0.5; if (side === 'top') s += 0.45
        if (p.ja && p.columns && !across) s += 0.25
        if (b.last === side) s += twin ? -0.7 : 0.45
        const na = lines[i].title ? want : (across ? BW + w : BW) / (across ? BH : BH + h), end = i === lines.length - 1; s += Math.abs(Math.log(na / want)) * (end ? 2.2 : 0.55)
        next.push({ b, p, side, w, h, s })
      })
    }
    next.sort((a, b) => a.s - b.s)
    beam = next.slice(0, lines[i].title ? 1 : 48).map(n => { const b = n.b, r = { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }; let x = b.x0, y = b.y0
      if (n.side === 'right') { x = b.x1; r.x1 += n.w } else if (n.side === 'left') { x = b.x0 - n.w; r.x0 = x } else if (n.side === 'bottom') { y = b.y1; r.y1 += n.h } else { y = b.y0 - n.h; r.y0 = y }
      return { ...r, s: n.s, last: n.side, list: [...b.list, { p: n.p, x, y, w: n.w, h: n.h, side: n.side }] } })
  }
  const b = beam[0]
  return { w: b.x1 - b.x0, h: b.y1 - b.y0, panels: b.list.map(q => ({ ...q, x: q.x - b.x0, y: q.y - b.y0, m: (M * (q.w + q.h)) / 2 })) }
}

// How a panel comes open: in one piece, row by row like a letter, or as slats side by side. Pieces are in the panel's own units.
export function cuts(q, style) {
  const it = q.p.items.filter(i => i.kind !== 'r'), side = q.side || 'bottom', iw = q.w - 2 * q.m, one = [{ x: 0, y: 0, w: q.w, h: q.h, hinge: side, items: q.p.items }]
  if (style === 'one' || it.length < 2 || it.length > 6) return one
  const read = q.p.items.filter(i => i.kind === 'r')
  if (!q.p.columns) {
    if (side === 'top') return one
    const e = [0]; for (let i = 1; i < it.length; i++) e.push(q.m + ((it[i - 1].bot + it[i].top) / 2) * iw); e.push(q.h)
    return it.map((x, i) => ({ x: 0, y: e[i], w: q.w, h: e[i + 1] - e[i], hinge: side === 'bottom' ? 'bottom' : side, items: i === it.length - 1 ? [x, ...read] : [x] }))
  }
  if (side === 'right' || read.length) return one
  const e = [q.w]; for (let i = 1; i < it.length; i++) e.push(q.m + ((it[i - 1].x + it[i].x + it[i].w) / 2) * iw); e.push(0)
  return it.map((x, i) => ({ x: e[i + 1], y: 0, w: e[i] - e[i + 1], h: q.h, hinge: side === 'left' ? 'left' : side, items: [x] }))
}

// Puts the sheets on the table in rows, all as large as each other, so the whole song reads as one map.
export function table(sheets, want = 1.7) {
  const asp = sheets.map(s => s.w / s.h), n = asp.length; let best = null
  for (let rows = 1; rows <= n; rows++) {
    const total = asp.reduce((a, b) => a + b, 0), out = [[]]; let sum = 0
    asp.forEach((a, i) => { if (out.at(-1).length && out.length < rows && sum + a / 2 > (total * out.length) / rows) out.push([]); out.at(-1).push(i); sum += a })
    const g = 0.02, H = out.reduce((s, r) => s + (1 - g * (r.length - 1)) / r.reduce((x, i) => x + asp[i], 0), 0) + g * (out.length - 1), off = Math.abs(Math.log(1 / H / want))
    if (!best || off < best.off) best = { off, out, H, g }
  }
  let y = 0; const S = 4000
  best.out.forEach((r, ri) => {
    const h = (1 - best.g * (r.length - 1)) / r.reduce((x, i) => x + asp[i], 0); let x = 0
    for (const i of r) { const k = (h * S) / sheets[i].h; Object.assign(sheets[i], { x: x * S, y: y * S, k }); x += h * asp[i] + best.g }
    y += h + best.g
  })
  return { w: S, h: best.H * S }
}
export { cl }
