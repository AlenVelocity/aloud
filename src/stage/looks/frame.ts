import type { FrameOptions, LookRecord, Scene, LookFrame, Levels, Ink } from './types.js'
import { sceneAt } from '../kinetic/score.js'

const shortWindowCssHeight = 440
// Everything a look is told about one moment.

// The type keeps to one box. The controls fade over the strip beneath it,
// so nothing has to move when they come up.
export function boxFor(w: number, h: number, dpr: number) {
  const short = h < shortWindowCssHeight * dpr
  const top = Math.min(h * 0.13, Math.max(h * 0.07, 44 * dpr))
  const bottom = Math.min(h * 0.34, (short ? 96 : 116) * dpr)
  return { x: w * 0.07, y: top, w: w * 0.86, h: h - top - bottom }
}

// Lost frames beyond this gap should reset feedback just like a seek.
const jumpThresholdSeconds = 0.25
const QUIET = { live: false, level: 0, bass: 0, mid: 0, high: 0, hit: 0 }
// With no sound to listen to, the words keep the beat.
function fromWords(line: Scene | undefined, t: number): Levels {
  if (!line || line.title)
    return {
      ...QUIET,
      level: 0.3 + 0.08 * Math.sin(t * 1.3),
      bass: 0.22 + 0.12 * Math.sin(t * 1.9),
      mid: 0.25,
      high: 0.12 + 0.06 * Math.sin(t * 3.1),
    }
  let from = line.t
  for (const w of line.words || []) if (w.t <= t) from = w.t
  const hit = Math.exp(-Math.max(0, t - from) * 5) * (from === line.t ? 1 : 0.6)
  return {
    live: false,
    level: 0.35 + 0.25 * hit,
    bass: 0.25 + 0.55 * hit,
    mid: 0.3 + 0.1 * Math.sin(t * 2.1),
    high: 0.15 + 0.3 * hit,
    hit,
  }
}

export function frameFor(
  record: LookRecord | null,
  ink: Ink[],
  canvas: Pick<HTMLCanvasElement, 'width' | 'height'>,
  t: number,
  before: number | undefined,
  {
    dpr = 1,
    wild = 0.5,
    still = false,
    levels,
    cut = false,
    heldNotes = false,
    box,
    fill = false,
  }: FrameOptions = {},
): LookFrame {
  const { width: w, height: h } = canvas,
    scenes = record?.scenes ?? []
  const line = sceneAt(scenes, t),
    dt = t - (before ?? NaN)
  const jump = cut || !Number.isFinite(dt) || dt < 0 || dt > jumpThresholdSeconds
  return {
    t,
    dt: jump ? 0 : dt,
    cut: jump,
    w,
    h,
    dpr,
    box: box ?? boxFor(w, h, dpr),
    fill,
    line,
    next: line && scenes[line.index + 1],
    last: line && scenes[line.index - 1],
    voices: (record?.vocals ?? []).filter((v) => v.t <= t && t < v.end),
    ink,
    wild,
    heldNotes: heldNotes && !still,
    still,
    levels: still ? QUIET : levels?.live ? levels : fromWords(line, t),
  }
}
