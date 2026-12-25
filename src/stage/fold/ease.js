export const cl = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
export const mix = (a, b, k) => a + (b - a) * k
export const lin = (t, a, b) => cl((t - a) / (b - a || 1e-9))
export const smooth = x => { x = cl(x); return x * x * x * (x * (x * 6 - 15) + 10) }
export const soft = x => { x = cl(x); return x * x * (3 - 2 * x) }
export const out = x => 1 - (1 - cl(x)) ** 3
export const inOut = x => { x = cl(x); return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2 }
// the same number every time for the same seed and step
export function dice(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
