// Nothing to sing: a short strip of paper that says what to do. It unfolds a word at a time, waits, folds itself
// up again from one end and unfolds somewhere else. It never stays in one place, so nothing burns into the screen.
import { hash } from '../shared/text.js'
import { blend, palette } from '../shared/colour.js'
import { inOut, lin, dice, soft } from './fold/ease.js'
import { stack } from './fold/type.js'

const HOLD = 3.6, STEP = 0.42, D = 0.6, WAY = { right: [1, 0], left: [-1, 0], bottom: [0, 1], top: [0, -1] }, BACK = { right: 'left', left: 'right', top: 'bottom', bottom: 'top' }
export function makeIdle(words, name = 'aloud') {
  const roll = dice(hash(name + words) + 7), n = words.length, col = [...Array(7)].map((_, i) => palette(null, 'aloud ' + i)), shift = Math.floor(roll() * 7)
  const paint = i => { const p = col[(i + shift) % 7], a = [p.a, p.pale, p.b, p.c]; return { ground: p.deep, papers: a.slice(i % 4).concat(a.slice(0, i % 4)) } }
  // one round: the square left over from last time steps aside, the words open from it, and all but one fold away again
  const rounds = []; let left = null, clock = 0
  const grow = () => {
    const i = rounds.length, fits = ([x, y]) => x > -3 && x < 2 && y > -2 && y < 1 // four places across, two down
    let best = null
    for (let tries = 0; tries < 60 && !best; tries++) {
      // read left to right and downwards, so it is unfolded forwards that way or backwards the other way
      const fwd = roll() < 0.5, ways = fwd ? ['right', 'bottom'] : ['left', 'top'], cells = [], dirs = []; let at = left ? left.cell : [fwd ? -2 : 1, roll() < 0.5 ? 0 : -1]
      for (let k = left ? 0 : 1; k <= n; k++) { if (k === 1 && !left) { cells.push(at); dirs.push(null); continue } const d = ways[roll() < 0.68 ? 0 : 1]; at = [at[0] + WAY[d][0], at[1] + WAY[d][1]]; cells.push(at); dirs.push(d); if (cells.length === n) break }
      if (cells.every(fits)) best = { fwd, cells, dirs }
    }
    if (!best) { left = null; return grow() }
    const say = best.fwd ? words : [...words].reverse(), P = paint(i), faces = say.map((w, k) => ({ w, paper: P.papers[k % 4], ink: P.ground })), t0 = clock, open = t0 + 0.2, full = open + (n - 1) * STEP + D, keep = roll() < 0.5 ? 0 : n - 1
    const folds = []; best.cells.forEach((c, k) => { if (k) folds.push({ t: open + k * STEP, from: k - 1, to: k, dir: best.dirs[k] }); else if (left) folds.push({ t: open - 0.2, roll: left, to: 0, dir: best.dirs[0] }) })
    const away = full + HOLD, shut = []; if (keep) for (let k = 0; k < n - 1; k++) shut.push({ t: away + k * STEP, from: k, onto: k + 1, dir: best.dirs[k + 1] }); else for (let k = n - 1; k > 0; k--) shut.push({ t: away + (n - 1 - k) * STEP, from: k, onto: k - 1, dir: BACK[best.dirs[k]] })
    clock = away + (n - 1) * STEP + D - STEP + 0.25; rounds.push({ t0, t1: clock, cells: best.cells, faces, folds, shut, ground: P.ground, keep }); left = { cell: best.cells[keep], face: faces[keep] }
  }
  let base = null
  return {
    dur: 1e9, info: { idle: true },
    draw(c, W, H, now) {
      base ??= now - 0.01; let t = now - base; while (clock < t + 1) grow()
      // days later the list is still short
      while (rounds.length > 40 && rounds[1].t0 < t - 10) rounds.shift()
      const r = rounds.findLast(q => q.t0 <= t), before = rounds[rounds.indexOf(r) - 1], S = Math.min(W / 4.4, H / 2.5)
      c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = blend(before?.ground || r.ground, r.ground, soft((t - r.t0) / 0.9)); c.fillRect(0, 0, W, H)
      const pos = ([x, y]) => [W / 2 + (x + 0.5) * S, H / 2 + (y + 0.5) * S]
      const word = f => { c.font = `100px ${stack('round', f.w)}`; c.letterSpacing = '0px'; c.textAlign = 'left'; const m = c.measureText(f.w), l = -m.actualBoundingBoxLeft, iw = m.actualBoundingBoxRight - l, z = Math.min((S * 0.82) / iw, (S * 0.62) / 100); c.save(); c.scale(z, z); c.fillStyle = f.ink; c.fillText(f.w, -iw / 2 - l, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2); c.restore() }
      const lie = (cell, f) => { const [x, y] = pos(cell); c.save(); c.translate(x, y); c.fillStyle = f.paper; c.fillRect(-S / 2 - 0.5, -S / 2 - 0.5, S + 1, S + 1); word(f); c.restore() }
      const down = r.cells.map((_, k) => t >= (k ? r.folds.find(f => f.to === k).t + D : r.folds.find(f => f.to === 0) ? r.t0 + D : r.t0)), move = []
      if (!before) down[0] = true
      for (const f of r.folds) { const k = inOut(lin(t, f.t, f.t + D)); if (k >= 1) continue; if (f.roll) { move.push([f.roll.cell, f.dir, k, f.roll.face, r.faces[0]]); continue } if (k > 0) move.push([r.cells[f.from], f.dir, k, r.faces[f.from], r.faces[f.to]]) }
      for (const f of r.shut) { const k = inOut(lin(t, f.t, f.t + D)); if (k <= 0) continue; down[f.from] = false; if (k < 1) move.push([r.cells[f.from], f.dir, k, r.faces[f.from], r.faces[f.onto]]) }
      r.cells.forEach((cell, k) => { if (down[k]) lie(cell, r.faces[k]) }); for (const m of move) swing(c, S, pos(m[0]), m[1], m[2], m[3], m[4], word)
    },
  }
}
// one square swings over its edge onto the next place. it shows a on the way up and b on the way down
function swing(c, S, [px, py], dir, k, A, B, word) {
  if (k <= 0) { c.save(); c.translate(px, py); c.fillStyle = A.paper; c.fillRect(-S / 2, -S / 2, S, S); word(A); c.restore(); return }
  const v = dir === 'top' || dir === 'bottom', s = dir === 'right' || dir === 'bottom' ? 1 : -1, a = k * Math.PI, ex = px + (v ? 0 : (s * S) / 2), ey = py + (v ? (s * S) / 2 : 0), front = a > Math.PI / 2, f = front ? B : A, h = S / 2
  const at = d => { const q = 1 / (1 - (Math.sin(a) * d) / (S * 4)); return [-Math.cos(a) * d * q, q] }, [r1, q1] = at(S), N = 40
  c.fillStyle = blend(f.paper, front ? '#000000' : '#ffffff', 0.14 * Math.sin(a)); c.beginPath()
  if (v) { c.moveTo(ex - h, ey); c.lineTo(ex - h * q1, ey + s * r1); c.lineTo(ex + h * q1, ey + s * r1); c.lineTo(ex + h, ey) } else { c.moveTo(ex, ey - h); c.lineTo(ex + s * r1, ey - h * q1); c.lineTo(ex + s * r1, ey + h * q1); c.lineTo(ex, ey + h) } c.fill()
  for (let j = 0; j < N; j++) {
    const l = S / N, d0 = j * l, [a0, k0] = at(d0), [a1, k1] = at(d0 + l), g = (s * (a1 - a0)) / l, m = (k0 + k1) / 2; if (Math.abs(g) < 0.1) continue
    c.save(); c.translate(ex + (v ? 0 : s * a0), ey + (v ? s * a0 : 0)); v ? c.scale(m, g) : c.scale(g, m); c.beginPath(); v ? c.rect(-h, -l * 0.03, S, l * 1.06) : c.rect(-l * 0.03, -h, l * 1.06, S); c.clip()
    // the paper's own middle, seen from this strip. before it is upright we see the side it was lying on
    v ? c.translate(0, h - d0) : c.translate(h - d0, 0); if ((front ? s : -s) < 0) v ? c.scale(1, -1) : c.scale(-1, 1); word(f); c.restore()
  }
}
