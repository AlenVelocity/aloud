// Everything a look is told about one moment.
import { sceneAt } from '../kinetic/score.js'

// The type keeps to one box. The controls fade over the strip beneath it,
// so nothing has to move when they come up.
export function boxFor(w, h, dpr) {
  const short = h < 440 * dpr
  const top = Math.min(h * .13, Math.max(h * .07, 44 * dpr))
  const bottom = Math.min(h * .34, (short ? 96 : 116) * dpr)
  return { x: w * .07, y: top, w: w * .86, h: h - top - bottom }
}

const QUIET = { live: false, level: 0, bass: 0, mid: 0, high: 0, hit: 0 }
// With no sound to listen to, the words keep the beat.
function fromWords(line, t) {
  if (!line || line.title) return { ...QUIET, level: .3 + .08 * Math.sin(t * 1.3), bass: .22 + .12 * Math.sin(t * 1.9), mid: .25, high: .12 + .06 * Math.sin(t * 3.1) }
  let from = line.t
  for (const w of line.words || []) if (w.t <= t) from = w.t
  const hit = Math.exp(-Math.max(0, t - from) * 5) * (from === line.t ? 1 : .6)
  return { live: false, level: .35 + .25 * hit, bass: .25 + .55 * hit, mid: .3 + .1 * Math.sin(t * 2.1), high: .15 + .3 * hit, hit }
}

export function frameFor(record, ink, canvas, t, before, { dpr = 1, wild = .5, still = false, levels, cut = false } = {}) {
  const { width: w, height: h } = canvas, scenes = record?.scenes ?? []
  const line = sceneAt(scenes, t), dt = t - before
  const jump = cut || !Number.isFinite(dt) || dt < 0 || dt > .25
  return {
    t, dt: jump ? 0 : dt, cut: jump, w, h, dpr, box: boxFor(w, h, dpr),
    line, next: line && scenes[line.index + 1], last: line && scenes[line.index - 1],
    voices: (record?.vocals ?? []).filter(v => v.t <= t && t < v.end),
    ink, wild, still, levels: still ? QUIET : levels?.live ? levels : fromWords(line, t),
  }
}
