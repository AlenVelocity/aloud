import type { DiveHold } from './dive-holds.js'
import type { Shot } from './dive-plan.js'
import type { Transform } from './dive-camera.js'
import type { LookFrame } from './types.js'
import type { Glyph } from './dive.js'
// A runway in the plane of the typeset line. Every advance is measured in
// that line's own font. The camera is a similarity transform, as in Dive.
import { after, times, sizeOf } from './dive-camera.js'
import { smooth, clamp, mix } from './kit.js'
const horizon = (a: number, b: number, x: number) => smooth((x - a) / (b - a))
const shift = (x: number, y = 0) => ({ a: [1, 0], b: [x, y] })
function at(m: Transform, x: number, y: number) {
  const p = times(m.a, [x, y])
  return [p[0] + m.b[0], p[1] + m.b[1]]
}
function point(x: number, y: number, cx: number, cy: number, z: number, roll: number): Transform {
  const a = [z * Math.cos(roll), z * Math.sin(roll)]
  const b = times(a, [x, y])
  return { a, b: [cx - b[0], cy - b[1]] }
}
function approach(m: Transform, to: Transform, k: number, x: number, y: number) {
  if (k === 0) return m
  if (k === 1) return to
  const a = at(m, x, y),
    b = at(to, x, y)
  const roll = (n: Transform) => Math.atan2(n.a[1], n.a[0])
  return point(
    x,
    y,
    mix(a[0], b[0], k),
    mix(a[1], b[1], k),
    Math.exp(mix(Math.log(sizeOf(m)), Math.log(sizeOf(to)), k)),
    mix(roll(m), roll(to), k),
  )
}
// A short ease at either end, with an even middle. No stopping at individual letters.
function cruise(t: number, easeIn: number, easeOut: number) {
  const integral = (v: number) => v * v * v * (1 - 0.5 * v)
  const speed = 1 / (1 - (easeIn + easeOut) / 2)
  if (t < easeIn) return speed * easeIn * integral(t / easeIn)
  if (t > 1 - easeOut) return 1 - speed * easeOut * integral((1 - t) / easeOut)
  return speed * (t - easeIn / 2)
}
// Measure once per layout. All three moves use the original letter positions.
export function measureHold(
  c: CanvasRenderingContext2D,
  s: Shot,
  pieces: Glyph[],
  door: { x: number; y: number; turn: number } | undefined,
  f: LookFrame,
  hold: DiveHold,
) {
  const a = pieces[hold.index],
    b = hold.joined ? pieces[hold.index + 1] : undefined
  const words = s.line.words!
  if (
    !a ||
    a.onset !== hold.start ||
    a.text !== words[hold.index]?.text.toUpperCase() ||
    (hold.joined &&
      (!b ||
        a.row !== b.row ||
        a.font !== b.font ||
        b.space ||
        b.onset !== hold.release ||
        b.text !== words[hold.index + 1]?.text.toUpperCase()))
  )
    return
  const vi = a.text.search(/[AEIOU]/)
  const vowel = a.text[vi]
  c.font = a.font
  c.letterSpacing = a.tracking + 'px'
  const text = a.text,
    before = text.slice(0, vi),
    coda = text.slice(vi + 1)
  const metrics = (t: string) => c.measureText(t)
  const ink = metrics(vowel)
  const width = (ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight) * a.sx
  // Deduct the advance of a possible coda, preserving the pair kerning.
  const pen = a.x + (a.left + metrics(text).width - metrics(text.slice(vi)).width) * a.sx
  const left = pen - ink.actualBoundingBoxLeft * a.sx
  const right = left + width
  const y = a.y - a.top * 0.5
  const sign = Math.sign(door?.turn ?? 0) || (s.i % 2 ? 1 : -1)
  if (hold.motion !== 'travel') {
    let first = hold.index
    while (first && !pieces[first].space && pieces[first - 1].row === a.row) first--
    const x = pieces[first].x
    const last = b ?? a
    const w = last.x + last.w - x
    // Open an existing double vowel without adding letters. Measure the
    // advances with the suffix attached, keeping the original kerning.
    let twin
    if (hold.motion === 'trace' && b && text[vi + 1] === vowel) {
      const rest = text.slice(vi + 2)
      const advance = (metrics(text.slice(vi)).width - metrics(rest).width) * a.sx
      // If the next shot is nested in this row, expand around that point.
      const anchor =
        door && door.y >= a.y - a.top && door.y <= a.y + a.h - a.top ? clamp((door.x - pen) / advance) : 0.5
      twin = {
        advance,
        anchor,
        prefix: { ...a, text: before },
        pair: { ...a, text: vowel + vowel, x: pen, left: 0 },
        suffix: { ...a, text: rest, x: pen + advance, left: 0 },
      }
    }
    return {
      accent: { hold, a, b, first, x, w, y, sign, left, end: twin ? pen + twin.advance : right, twin },
    }
  }
  if (!b) return
  const pitch = Math.max(width + 4 * a.sx, a.top * 0.565)
  const length = hold.returnAt - hold.start
  const count = Math.max(2, Math.min(20, Math.round((length - 0.22) * 5.6 * Math.min(1.43, a.top / pitch))))
  const d = count * pitch
  const tailLeft = coda ? right + 3 * a.sx : b.x
  const tailWidth = b.x + b.w - tailLeft
  const tailX = tailLeft + tailWidth * 0.5
  const exitZ = Math.min((0.915 * f.w) / (tailWidth + 0.72 * width), (0.72 * f.h) / a.top)
  // A very narrow viewport can never show the ending and lose the lead.
  if (exitZ * a.top < 0.2 * f.h || exitZ <= 0 || !Number.isFinite(exitZ)) return
  const margin = Math.min((tailLeft - left) * exitZ * 0.72, 0.152 * f.w)
  const endX = margin + exitZ * tailWidth * 0.5
  const turn = sign * 0.024
  const exit = point(tailX, y, endX, f.h * 0.48, exitZ, turn)
  const finish = hold.finish
  const head = { ...a, text: before + vowel }
  const letter = { ...a, text: vowel, x: pen, left: 0 }
  const ending = { ...letter, text: text.slice(vi) }
  return {
    run: {
      hold,
      a,
      b,
      head,
      letter,
      ending,
      endX,
      width,
      left,
      right,
      pitch,
      count,
      d,
      y,
      tailX,
      exit,
      exitZ,
      sign,
      turn,
      finish,
    },
  }
}
type Measured = NonNullable<ReturnType<typeof measureHold>>
export type Runway = NonNullable<Measured['run']>
export type Accent = NonNullable<Measured['accent']>

// Track the sung syllable or settle on the whole word in its existing plane.
export function follow(r: Accent, m: Transform, f: LookFrame) {
  const { hold, a, b, x, w, y, sign, left, end } = r
  const { start, finish, returnAt } = hold
  const { t } = f
  if (t <= start || t >= finish) return
  const trace = hold.motion === 'trace'
  const duration = returnAt - start
  const u = clamp((t - start) / duration)
  const arrive = horizon(start, start + Math.min(0.56, duration * 0.5), t)
  const leave = horizon(returnAt, finish, t)
  const weight = arrive * (1 - leave)
  const v = cruise(r.twin ? clamp((u - 0.24) / 0.76) : u, 0.35, 0.32)
  const swing = Math.sin(v * Math.PI)
  const center = x + w / 2
  let aim = center,
    scale: number,
    roll: number
  if (trace) {
    // Start on the ink bearing the sound, move towards the next mark.
    // A short handoff keeps the travel shallow enough to read the ending.
    const from = b ? mix(left, end, 0.38) : x + w * 0.29
    const to = b ? b.x + b.w * 0.25 : x + w * 0.71
    aim = mix(from, to, v)
    const room = clamp((finish - returnAt) / 0.34)
    const peak = Math.min((f.w * (b ? 0.78 : 1.18)) / a.w, (f.h * 0.67) / a.top, 3.5)
    scale = 1 + (Math.max(1.18, peak) - 1) * (0.68 + 0.32 * swing) * room
    roll = sign * mix(-0.095, 0.045, v)
  } else {
    scale = Math.min((f.w * 0.81) / w, (f.h * 0.58) / a.top, 2.7)
    scale = Math.max(1.08, scale) * (0.94 + 0.085 * v)
    roll = sign * (0.065 - 0.085 * v)
  }
  const target = point(aim, y, f.w * 0.5, f.h * (0.46 - 0.02 * swing), scale, roll)
  return {
    view: approach(m, target, weight, aim, y),
    first: r.first,
    last: hold.index + (b ? 1 : 0),
    dim: weight * (trace ? 0.47 : 0.68),
    stretch: r.twin ? 0.56 * horizon(0.09, 0.51, u) * (1 - horizon(0.55, 1, u)) : 0,
  }
}

type PaintWord = (p: Glyph, m: Transform, z: number, type: string) => void

export function openVowels(
  r: Accent,
  stretch: number,
  p: Glyph,
  m: Transform,
  z: number,
  type: string,
  word: PaintWord,
) {
  if (!stretch || !r.twin || p.row !== r.a.row) return false
  const { advance, anchor, prefix, pair, suffix } = r.twin
  const dx = advance * stretch
  const start = after(m, shift(-anchor * dx)),
    end = after(m, shift((1 - anchor) * dx))
  if (p !== r.a) word(p, p.i! < r.hold.index ? start : end, z, type)
  else {
    if (prefix.text) word(prefix, start, z, type)
    word({ ...pair, sx: pair.sx * (1 + stretch) }, start, z, type)
    if (suffix.text) word(suffix, end, z, type)
  }
  return true
}

export type Flight = NonNullable<ReturnType<typeof fly>>
export function fly(r: Runway, m: Transform, f: LookFrame) {
  const { hold, a, exit, y, tailX, exitZ, turn, sign, finish, d, left, width } = r
  const { t, w, h } = f
  const duration = hold.returnAt - hold.start
  const u = clamp((t - hold.start) / duration)
  if (t >= finish || t < hold.start) return
  if (t >= hold.returnAt) {
    const ret = horizon(hold.returnAt, finish, t)
    return { view: approach(exit, m, ret, tailX, y), curtain: 1 - horizon(0.04, 0.86, ret), ret, u }
  }
  const x0 = left + width * 0.62
  const wait = Math.min(0.16, 0.155 / duration)
  const v = cruise(clamp((u - wait) / (1 - wait)), 0.21, 0.22)
  const rise = horizon(0, Math.min(0.35, 0.38 / duration), u)
  const bank = Math.sin(Math.PI * v)
  const scale = Math.min((0.68 * h) / a.top, Math.max(1.15 * exitZ, (0.55 * h) / a.top))
  const arrival = horizon(1 - Math.min(0.46, 0.54 / duration), 1, u)
  const z = Math.exp(mix(Math.log(scale * (1 + 0.12 * bank)), Math.log(exitZ), arrival))
  const roll = sign * (0.134 * Math.cos(Math.PI * v) + 0.075 * bank)
  const cx = mix(0.425 * w, r.endX, arrival)
  const aim = mix(x0, tailX, arrival)
  const target = point(aim, y, cx, h * (0.48 - 0.025 * bank), z, mix(roll, turn, arrival))
  const view = approach(m, target, rise, x0, y)
  const start = after(view, shift(-v * d)),
    end = after(view, shift((1 - v) * d))
  return { start, end, view, curtain: horizon(0.02, 0.26, u), u, v, arrival, ret: 0 }
}
export function paintFlight(
  c: CanvasRenderingContext2D,
  r: Runway,
  pose: Flight,
  f: LookFrame,
  colour: string,
  word: PaintWord,
) {
  if (!pose.start) return
  const { head, letter, ending, b, count, pitch } = r
  const { start, end, u, v } = pose
  const draw = (p: Glyph, m: Transform, opacity = 1, offset = 0) => {
    if (opacity < 0.001) return
    c.globalAlpha = opacity
    word(p, offset ? after(m, shift(offset)) : m, 1, colour)
  }
  // The final vowel is shared with the original spelling. All earlier ones
  // pass out of view. No scrolling back to recover the word.
  draw(head, start, 1 - horizon(0.68, 0.94, u))
  for (let i = 1; i < count; i++) {
    const lit = horizon(i - 1.25, i - 0.12, v * count + 1.28 * horizon(0.01, 0.27, u)) * horizon(0, 0.09, u)
    const behind = 1 - horizon(i + 1.5, i + 4.6, v * count)
    draw(letter, start, lit * behind * (1 - horizon(0.68, 1, pose.arrival)), i * pitch)
  }
  const last = horizon(count - 1.35, count - 0.2, v * count + 1.22 * horizon(0.02, 0.26, u))
  const release = horizon(r.hold.returnAt - 0.115, r.hold.returnAt, f.t)
  draw(ending, end, last)
  draw(b, end, last * (0.34 + 0.66 * release))
  c.globalAlpha = 1
}
