// Finds the song's own parts from what repeats and where it pauses. Each part becomes a sheet.
// A part that comes back is the same sheet again, turned over.
import { key, alike, median } from '../../shared/text.js'

const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && alike(a, b) >= 0.8)
const MOST = 9

export function parts(lines) {
  const n = lines.length; if (!n) return []
  const k = lines.map(l => key(l.text)), gap = lines.map((l, i) => (i ? l.t - lines[i - 1].end : 9)), step = median(lines.slice(1).map((l, i) => l.t - lines[i].t)) || 3
  const cut = new Set([0])
  lines.forEach((l, i) => { if (i && gap[i] > Math.max(2.6, step * 0.9)) cut.add(i) })
  for (let lag = 1; lag < n; lag++) for (let i = 0, run = 0; i <= n - lag; i++) {
    if (i < n - lag && k[i] && same(k[i], k[i + lag])) { run++; continue }
    if (run >= 3 && lag >= run) { for (const e of [i - run, i, i - run + lag, i + lag]) if (e < n) cut.add(e) }
    run = 0
  }
  let at = [...cut].sort((a, b) => a - b), out = at.map((a, i) => [a, at[i + 1] ?? n])
  // no part of one or two lines, unless it stands alone in time
  for (let i = 0; i < out.length;) {
    const [a, b] = out[i]
    if (b - a >= 3 || out.length === 1) { i++; continue }
    const before = i ? gap[a] : 1e9, after = i < out.length - 1 ? gap[b] : 1e9
    if (Math.min(before, after) > 6 && b - a > 1) { i++; continue }
    if (before <= after && out[i - 1][1] - out[i - 1][0] < MOST) { out[i - 1][1] = b; out.splice(i, 1) } else if (after < 1e9) { out[i + 1][0] = a; out.splice(i, 1) } else if (i) { out[i - 1][1] = b; out.splice(i, 1) } else i++
  }
  const halve = ([a, b]) => {
    if (b - a <= MOST) return [[a, b]]
    let best = a + 3, score = -1; const mid = (a + b) / 2
    for (let i = a + 3; i <= b - 3; i++) { const s = gap[i] + 0.4 - Math.abs(i - mid) * 0.12 + ((i - a) % 4 === 0 ? 0.35 : 0); if (s > score) { score = s; best = i } }
    return [...halve([a, best]), ...halve([best, b])]
  }
  out = out.flatMap(halve)

  // sheets, and which panel each line lands on
  const sheets = []
  for (const [a, b] of out) {
    const mine = []; for (let i = a; i < b; i++) mine.push(i)
    let hit = null
    for (const s of sheets) {
      const left = s.panels.map((_, i) => i), to = mine.map(i => { const j = left.findIndex(p => same(k[s.panels[p]], k[i])); return j < 0 ? -1 : left.splice(j, 1)[0] })
      const share = to.filter(x => x >= 0).length / mine.length, back = to.filter(x => x >= 0).length / s.panels.length
      if (share >= 0.6 && to.filter(x => x >= 0).length >= 2 && back > 0.3 && (!hit || share > hit.share)) hit = { s, to, share }
    }
    if (hit) { hit.s.visits.push(mine.map((i, j) => ({ line: i, panel: hit.to[j] < 0 ? hit.s.panels.push(i) - 1 : hit.to[j] }))) }
    else sheets.push({ panels: mine.slice(), visits: [mine.map((i, j) => ({ line: i, panel: j }))] })
  }
  return sheets
}
