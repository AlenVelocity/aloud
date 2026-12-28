import type { CanvasContext, Line, Box, Piece, LeadPiece, Layout, Ink } from './types.js'
import { compose, typeset } from '../kinetic/type.js'
import { clamp, smooth, sustain, pieces, sceneAt } from '../kinetic/score.js'
import { isSolid, isUnspaced, capitals, upright } from '../faces.js'
import { isRTL, isJoined } from '../../shared/script.js'

// What a look can lean on: where the type goes, a small WebGL wrapper, and
// numbers that stay the same every time a song is played. See README.md.
export { clamp, smooth, sustain, pieces, sceneAt, isSolid, isUnspaced, isRTL, isJoined, capitals, upright }

export const mix = (a: number, b: number, k: number) => a + (b - a) * k
export const out = (x: number) => 1 - (1 - clamp(x)) ** 4
export const within = (x: number) => {
  x = clamp(x)
  return x < 0.5 ? 8 * x ** 4 : 1 - 8 * (1 - x) ** 4
}
// Settles past the mark and comes back, like something with weight.
export const spring = (x: number, bounce = 0.35) =>
  x <= 0 ? 0 : 1 - Math.exp(-7 * x) * Math.cos(x * (7 + 12 * bounce))

// A repeatable 0..1 for (seed, n). Never Math.random: a seek has to land on the same picture.
export function rand(seed: number, n = 0) {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(n + 1, 0xc2b2ae35)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

const known = new Map<string, [number, number, number]>()
let swatch: OffscreenCanvasRenderingContext2D | undefined
// Any CSS colour as [r, g, b], 0..1.
export function rgb(css: string) {
  if (known.has(css)) return known.get(css)!
  swatch ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
  swatch.fillStyle = css
  swatch.fillRect(0, 0, 1, 1)
  const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data
  const c: [number, number, number] = [r / 255, g / 255, b / 255]
  if (known.size > 400) known.clear()
  known.set(css, c)
  return c
}

/** How light a colour looks, 0 to 1. */
export function shine(c: number[]) {
  const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** The three papers by how light they are, since a song can open on any of them: { pale, dark, bright, deep: [a, b] }. */
export function sorted(ink: Ink[]) {
  const by = (a: number[], b: number[]) => shine(b) - shine(a),
    types = ink.map((p) => rgb(p.type)).sort(by),
    grounds = ink.map((p) => rgb(p.ground)),
    bright = [...grounds].sort(by)[0]
  return { pale: types[0], dark: types.at(-1)!, bright, deep: grounds.filter((g) => g !== bright) }
}

/**
 * Sets a line inside a box, using the same lockups as Prism.
 * Returns { pieces, reading, x, y, w, h }: each piece is a word (or a timed
 * syllable) with its own place, so it can be moved, scaled or cut up.
 *   { text, x, y, sx, sy, w, h, top, onset, release, word, hero, row, i, n, font, tracking, left }
 * x is the left edge of the ink and y is the baseline, both in canvas pixels.
 * top is the ink's height above the baseline. Draw one with ink().
 * options: voice 2 for a second voice (give it the style of its lead, so both are set alike), align 0 | .5 | 1
 */
export function place(
  ctx: CanvasContext,
  line: Pick<Line, 'text'> & Partial<Line>,
  box: Box,
  {
    voice = 1,
    style = 'orbit',
    align,
    stretch = 1,
  }: { voice?: number; style?: string; align?: number; stretch?: number } = {},
): Layout {
  const caption = voice === 2
  const layout = compose(ctx, line, style, Math.max(0.25, box.w / box.h), caption)
  const { rows, reading: under, w, h, spacing } = layout
  const read = under.length ? under.at(-1)!.y + under.at(-1)!.h - under[0].y : 0
  const rs = read
    ? Math.min(
        box.w / Math.max(...under.map((r) => r.w)),
        (box.h * (caption ? 0.24 : line.title ? 0.1 : 0.13)) / read,
      )
    : 0
  const gap = read ? Math.max(box.h * 0.07, caption ? under[0].h * rs * 0.55 : 0) : 0
  const room = box.h - gap - read * rs
  const zoom = Math.min(box.w / w, room / h) * stretch
  const left = box.x + (box.w - w * zoom) / 2,
    top = box.y + (room - h * zoom) / 2
  const out: LeadPiece[] = []
  let y = 0
  rows.forEach((r, row) => {
    const sx = r.scale * r.stretch,
      shift = (w - sx * r.w) * (align ?? r.align)
    typeset(ctx, r, (p, x, scale) =>
      out.push({
        ...p,
        i: 0,
        n: 0,
        row,
        hero: r.hero,
        release: p.word?.release,
        x: left + zoom * (shift + sx * x),
        y: top + zoom * (y + r.scale * r.top),
        sx: zoom * sx * scale,
        sy: zoom * r.scale,
        w: zoom * sx * scale * p.w,
        h: zoom * r.scale * r.h,
        top: zoom * r.scale * r.top,
      }),
    )
    y += r.h * r.scale + spacing
  })
  out.forEach((p, i) => {
    p.i = i
    p.n = out.length
  })
  const base = box.y + box.h - read * rs
  const reading: Piece[] = []
  for (const r of under)
    typeset(ctx, r, (p, x, scale) =>
      reading.push({
        ...p,
        x: box.x + (box.w - r.w * rs) / 2 + rs * x,
        y: base + (r.y - under[0].y + r.top) * rs,
        sx: rs * scale,
        sy: rs,
        w: p.w * rs * scale,
        h: r.h * rs,
        top: r.top * rs,
      }),
    )
  return { pieces: out, reading, x: left, y: top, w: w * zoom, h: h * zoom }
}

const sprites = new Map<string, { canvas: OffscreenCanvas; x: number; y: number }>()
// The letters in this font are built from overlapping strokes. Cutting the
// face back out of a wide line leaves one clean edge around the outside.
function hollow(p: Piece, width: number, colour: string) {
  const id = [p.font, p.tracking, p.text, p.sx.toFixed(2), p.sy.toFixed(2), width.toFixed(1), colour].join(
    '|',
  )
  let s = sprites.get(id)
  if (s) return s
  const pad = Math.ceil(width + 4),
    drop = (p.bottom ?? 0) * p.sy
  const canvas = new OffscreenCanvas(Math.ceil(p.w + pad * 2 + 8), Math.ceil(p.top + drop + pad * 2 + 8)),
    c = canvas.getContext('2d')!
  c.translate(pad, pad + p.top)
  c.scale(p.sx, p.sy)
  c.font = p.font
  c.letterSpacing = p.tracking + 'px'
  c.lineJoin = 'round'
  c.strokeStyle = colour
  c.lineWidth = (2 * width) / Math.sqrt(p.sx * p.sy)
  c.strokeText(p.text, p.left, 0)
  c.globalCompositeOperation = 'destination-out'
  c.fillText(p.text, p.left, 0)
  s = { canvas, x: -pad, y: -pad - p.top }
  if (sprites.size > 160) sprites.delete(sprites.keys().next().value!)
  sprites.set(id, s)
  return s
}

/**
 * Paints one piece where place() put it. Move the context first to animate
 * it. outline (in pixels) draws a hollow letter in strokeStyle, which is how
 * Paper shows a second voice.
 */
export function ink(ctx: CanvasContext, p: Piece, outline = 0) {
  if (outline) {
    const s = hollow(p, outline, String(ctx.strokeStyle))
    ctx.drawImage(s.canvas, p.x + s.x, p.y + s.y)
    return
  }
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.scale(p.sx, p.sy)
  ctx.font = p.font
  ctx.letterSpacing = p.tracking + 'px'
  ctx.fillText(p.text, p.left, 0)
  ctx.restore()
}

const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' })
/** The letters of a piece, each one a piece of its own and exactly where it stands in the word. Joined writing comes back whole. */
export function letters(ctx: CanvasContext, p: LeadPiece) {
  if (isJoined(p.text) || isRTL(p.text)) return [{ ...p, k: 0, of: 1 }]
  ctx.font = p.font
  ctx.letterSpacing = p.tracking + 'px'
  const out: (LeadPiece & { k: number; of: number })[] = []
  let before = ''
  const all = Array.from(graphemes.segment(p.text), (s) => s.segment)
  all.forEach((text, k) => {
    const m = ctx.measureText(text)
    before += text
    if (!text.trim()) return
    // Measured up to and including this letter, since a pair like AY or LO stands closer together.
    const from = ctx.measureText(before).width - m.width
    out.push({
      ...p,
      text,
      k,
      of: all.length,
      left: 0,
      x: p.x + (from + p.left) * p.sx,
      w: (m.actualBoundingBoxRight || m.width) * p.sx,
    })
  })
  return out
}

export { screen } from './gpu.js'
