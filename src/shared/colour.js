// A song's colours. The cover gives the hues. How light and strong each one is comes from here, so a dull cover still makes a bright page.
import { dice } from '../stage/fold/ease.js'
import { hash } from './text.js'

const D = Math.PI / 180
function lab2rgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
}
const toS = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), toL = x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
export function lch(L, C, h) { // backs off the strength until the screen can show it
  for (let c = C; ; c -= 0.005) { const q = lab2rgb(L, c * Math.cos(h * D), c * Math.sin(h * D)); if (c <= 0 || q.every(x => x > -0.002 && x < 1.002)) return '#' + q.map(x => Math.round(toS(Math.min(1, Math.max(0, x))) * 255).toString(16).padStart(2, '0')).join('') }
}
export function toLch(r, g, b) {
  [r, g, b] = [r, g, b].map(x => toL(x / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { L, C: Math.hypot(A, B), h: (Math.atan2(B, A) / D + 360) % 360 }
}
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const lum = h => { const [r, g, b] = rgb(h).map(x => toL(x / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const mixes = new Map()
export function blend(a, b, k) {
  k = Math.round(k * 64) / 64; if (k <= 0) return a; if (k >= 1) return b
  const id = a + b + k; let r = mixes.get(id); if (r) return r
  if (mixes.size > 4000) mixes.clear()
  const p = rgb(a), q = rgb(b); r = '#' + p.map((x, i) => Math.round(x + (q[i] - x) * k).toString(16).padStart(2, '0')).join(''); mixes.set(id, r); return r
}

// where each hue looks like itself: [hue, lightness, strength]
const BEST = [[0, 0.64, 0.17], [25, 0.64, 0.185], [45, 0.71, 0.165], [70, 0.79, 0.155], [92, 0.86, 0.16], [115, 0.84, 0.17], [145, 0.7, 0.16], [170, 0.71, 0.12], [200, 0.71, 0.115], [235, 0.66, 0.135], [262, 0.53, 0.18], [285, 0.5, 0.18], [310, 0.58, 0.17], [340, 0.68, 0.165], [360, 0.64, 0.17]]
const at = h => { h = (h + 360) % 360; const i = BEST.findIndex(b => b[0] >= h), b = BEST[i], a = BEST[Math.max(0, i - 1)], k = (h - a[0]) / (b[0] - a[0] || 1); return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k] }
const vivid = h => { const [L, C] = at(h); return lch(L, C, h) }
const far = (a, b) => Math.abs(((a - b + 540) % 360) - 180)

/** pixels: Uint8ClampedArray of a small cover, or null. Returns {a, b, c, deep, pale, soft} as hex. */
export function palette(pixels, name) {
  const roll = dice(hash(name)), bins = Array(36).fill(0); let colour = 0, n = 0
  if (pixels) for (let i = 0; i < pixels.length; i += 4) { const p = toLch(pixels[i], pixels[i + 1], pixels[i + 2]); n++; if (p.C < 0.035 || p.L < 0.12 || p.L > 0.97) continue; const w = Math.min(p.C, 0.2) ** 1.4; bins[Math.floor(p.h / 10) % 36] += w; colour += w }
  const hues = []
  if (colour / (n || 1) > 0.0012) {
    const b = bins.map((x, i) => x + 0.6 * (bins[(i + 1) % 36] + bins[(i + 35) % 36]))
    for (let k = 0; k < 3; k++) { let best = -1; b.forEach((x, i) => { if (hues.every(h => far(h, i * 10 + 5) >= 45) && (best < 0 || x > b[best])) best = i }); if (best >= 0 && b[best] > colour * 0.05) hues.push(best * 10 + 5) }
  }
  if (!hues.length) hues.push([28, 60, 88, 150, 195, 240, 268, 300, 345][Math.floor(roll() * 9)])
  // the partners the cover doesn't have: far enough to be another colour, never a strict opposite
  const turn = roll() < 0.5 ? 1 : -1
  if (hues.length < 2) hues.push((hues[0] + turn * (105 + roll() * 40) + 360) % 360)
  if (hues.length < 3) { let h = 0, d = -1; for (let x = 0; x < 360; x += 10) { const m = Math.min(...hues.map(y => far(x, y))) + roll() * 25; if (m > d) { d = m; h = x } } hues.push(h) }
  const [h0, h1, h2] = hues, dark = [h0, h1, h2].sort((x, y) => at(x)[0] - at(y)[0])[0]
  return { a: vivid(h0), b: vivid(h1), c: vivid(h2), deep: lch(0.27, 0.095, dark), pale: lch(0.955, 0.03, at(h0)[0] > at(h1)[0] ? h0 : h1), soft: lch(0.86, 0.085, h1), hues }
}

// The five ways a sheet can be coloured. Each: the table, then papers with their ink, then the back of the paper.
export function schemes(p, seed) {
  const roll = dice(seed), all = [p.a, p.b, p.c, p.deep, p.pale, p.soft]
  const inked = (paper, like = []) => { const ok = all.filter(k => k !== paper && contrast(k, paper) >= 4.3); const pick = like.find(k => ok.includes(k)); return { paper, ink: pick || (contrast(p.pale, paper) > contrast(p.deep, paper) ? p.pale : p.deep) } }
  const S = [
    { ground: p.a, papers: [inked(p.deep, [p.pale]), inked(p.pale, [p.deep]), inked(p.b), inked(p.c)], back: p.soft },
    { ground: p.deep, papers: [inked(p.b), inked(p.pale, [p.deep]), inked(p.a), inked(p.soft, [p.deep])], back: p.c },
    { ground: p.pale, papers: [inked(p.a), inked(p.deep, [p.b, p.a, p.c, p.pale]), inked(p.c), inked(p.b)], back: p.b },
    { ground: p.b, papers: [inked(p.pale, [p.deep]), inked(p.deep, [p.a, p.c, p.pale]), inked(p.a), inked(p.c)], back: p.c },
    { ground: p.soft, papers: [inked(p.deep, [p.c, p.a, p.pale]), inked(p.a), inked(p.b), inked(p.pale, [p.deep])], back: p.a },
    { ground: p.c, papers: [inked(p.deep, [p.pale]), inked(p.pale, [p.deep]), inked(p.a), inked(p.b)], back: p.b },
  ]
  const from = Math.floor(roll() * S.length)
  return S.map((_, i) => S[(i + from) % S.length])
}
