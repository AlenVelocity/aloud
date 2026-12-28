import type { LeadPiece, Line, Box, Word } from './types.js'
import { place, ink, letters, isSolid, isJoined, capitals, upright } from './kit.js'
import { FACE, TALL, faceFor } from '../faces.js'
import { lim } from './coil-plan.js'

interface Slice {
  x0: number
  y0: number
  x1: number
  y1: number
  u0: number
  u1: number
  v0: number
  v1: number
  onset: number
  word?: Word | null
  row: number
  idx: number
  reading?: boolean
}
// ---- Typography Rasterization ----------------------------------------------

// Build a seamless repeating single-row marquee mask for 3D wrapped copies.
export function rasterCopyStrip(text: string, { hollow = false, romaji = '' } = {}) {
  const h = 256
  const raw = (text || '').trim()
  if (!raw) return new OffscreenCanvas(64, h)
  const cj = isSolid(raw)
  const display = cj ? upright(raw) : capitals(raw)
  const sep = cj ? '・' : '/'
  const weight = cj ? 900 : 400
  const face = cj ? FACE : TALL
  let size = cj ? 142 : 178

  const ruler = new OffscreenCanvas(16, 16).getContext('2d')!
  ruler.font = `${weight} ${size}px ${face}`
  ruler.letterSpacing = isJoined(raw) ? '0px' : cj ? '2px' : '3px'
  let textW = Math.max(40, ruler.measureText(display).width)
  let sepW = Math.max(24, ruler.measureText(sep).width)
  const minPad = Math.max(44, size * 0.34)

  const w = textW + sepW + minPad * 2 > 1880 ? 4096 : 2048
  const maxSlot = w * 0.92
  if (textW + sepW + minPad * 2 > maxSlot) {
    const shrink = maxSlot / (textW + sepW + minPad * 2)
    size = Math.max(82, Math.floor(size * shrink))
    ruler.font = `${weight} ${size}px ${face}`
    textW = Math.max(40, ruler.measureText(display).width)
    sepW = Math.max(20, ruler.measureText(sep).width)
  }

  const minUnit = textW + sepW + minPad * 2
  const reps = Math.max(1, Math.floor(w / minUnit))
  const slotW = w / reps
  const gapTotal = Math.max(sepW + 24, slotW - textW)
  const scaleX = slotW < textW + sepW + 16 ? slotW / (textW + sepW + 32) : 1

  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')!
  ctx.font = `${weight} ${size}px ${face}`
  ctx.letterSpacing = isJoined(raw) ? '0px' : cj ? '2px' : '3px'
  const metrics = ctx.measureText(display)
  const asc = metrics.actualBoundingBoxAscent || size * 0.78
  const desc = metrics.actualBoundingBoxDescent || size * 0.18
  const baseY = h * 0.5 + (asc - desc) * 0.5

  ctx.save()
  ctx.scale(scaleX, 1)
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  ctx.lineJoin = 'round'
  const step = slotW / scaleX
  const sepX = textW + (gapTotal / scaleX - sepW) * 0.5
  const paintPass = (fn: (s: string, x: number, y: number) => void) => {
    for (let i = 0; i < reps; i++) {
      const ox = i * step
      fn(display, ox, baseY)
      fn(sep, ox + sepX, baseY)
    }
  }
  if (hollow) {
    ctx.lineWidth = Math.max(6, 9 / Math.sqrt(scaleX))
    paintPass((s, x, y) => ctx.strokeText(s, x, y))
    ctx.globalCompositeOperation = 'destination-out'
    paintPass((s, x, y) => ctx.fillText(s, x, y))
  } else {
    paintPass((s, x, y) => ctx.fillText(s, x, y))
  }
  ctx.restore()

  if (romaji?.trim() && !hollow) {
    ctx.font = `600 30px ${faceFor(romaji)}`
    ctx.fillStyle = '#ffffff'
    const ru = romaji.trim().toUpperCase()
    const rw = Math.max(40, ctx.measureText(ru).width)
    const rReps = Math.max(1, Math.floor(w / (rw + 70)))
    const rSlot = w / rReps
    ctx.save()
    ctx.globalAlpha = 0.72
    for (let i = 0; i < rReps; i++) ctx.fillText(ru, i * rSlot, h - 14)
    ctx.restore()
  }
  return canvas
}

// Monumental hero lead framing: short lines take 50–68% of box height and run
// across the full width of the window; long lines pack cleanly over 2–3 rows.
export function heroBoxFor(line: Line, box: Box, aspect: number) {
  const len = line.text?.length || 0
  const long = len > 40
  const short = len <= 16
  const hasReading = !!line.romaji?.trim()
  const hook = !!line.hook && !line.aside
  const portrait = aspect < 0.95

  let hFrac = line.title ? 0.52 : hook ? 0.68 : short ? 0.64 : 0.58
  if (long) hFrac = Math.max(hFrac, 0.72)
  else if (hasReading && !line.title) hFrac = Math.max(hFrac, 0.6)
  if (portrait) hFrac = Math.min(hFrac, long ? 0.58 : 0.48)

  const wFrac = portrait ? 0.96 : 0.98
  const w = box.w * wFrac
  const h = box.h * hFrac
  return {
    x: box.x + (box.w - w) * 0.5,
    y: box.y + (box.h - h) * 0.5,
    w,
    h,
  }
}

// Rasterize a lead line or second voice once at native pixel resolution, and
// compute non-overlapping piece/letter bounding boxes for per-word/letter 3D motion.
export function rasterHero(
  line: Line,
  box: Box,
  dpr: number,
  { voice = 1, hollow = false, style = 'press', splitLetters = false } = {},
) {
  const pad = Math.ceil(Math.max(18, 22 * dpr))
  const tw = Math.max(64, Math.ceil(box.w + pad * 2))
  const th = Math.max(64, Math.ceil(box.h + pad * 2))
  const canvas = new OffscreenCanvas(tw, th)
  const ctx = canvas.getContext('2d')!
  const localBox = { x: pad, y: pad, w: box.w, h: box.h }
  const set = place(ctx, line, localBox, { voice, style, align: 0.5 })

  const outline = hollow ? Math.max(2, (voice === 2 ? 2.8 : 3.6) * dpr) : 0
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  for (const p of set.pieces) ink(ctx, p, outline)
  for (const p of set.reading) ink(ctx, p)

  const rows = new Map<number, LeadPiece[]>()
  for (const p of set.pieces) {
    let list = rows.get(p.row)
    if (!list) {
      list = []
      rows.set(p.row, list)
    }
    list.push(p)
  }
  const rowKeys = [...rows.keys()].sort((a, b) => a - b)
  const rowBounds = new Map<number, { top: number; bot: number }>()
  for (const r of rowKeys) {
    const list = rows.get(r)!
    const top = Math.min(...list.map((p) => p.y - p.top))
    const bot = Math.max(...list.map((p) => p.y + (p.bottom ?? 0) * p.sy))
    rowBounds.set(r, { top, bot })
  }

  const slices: Slice[] = []
  const strokePad = outline + 4 * dpr
  const totalChars = set.pieces.reduce((n, p) => n + p.text.length, 0)
  const doLetters = splitLetters && totalChars <= 34

  rowKeys.forEach((rk, rIdx) => {
    const list = rows
      .get(rk)!
      .slice()
      .sort((a, b) => a.x - b.x)
    const rb = rowBounds.get(rk)!
    const prevRb = rIdx > 0 ? rowBounds.get(rowKeys[rIdx - 1]) : null
    const nextRb = rIdx < rowKeys.length - 1 ? rowBounds.get(rowKeys[rIdx + 1]) : null
    const y0 = Math.max(0, prevRb ? (prevRb.bot + rb.top) * 0.5 : rb.top - strokePad - 6)
    const y1 = Math.min(th, nextRb ? (rb.bot + nextRb.top) * 0.5 : rb.bot + strokePad + 6)

    const items: LeadPiece[] = []
    if (doLetters) {
      for (const p of list) {
        const ls = letters(ctx, p)
        if (ls.length) {
          for (const ch of ls)
            items.push({ ...ch, word: p.word, onset: p.onset, release: p.release, row: p.row })
        } else items.push(p)
      }
      items.sort((a, b) => a.x - b.x)
    } else {
      items.push(...list)
    }

    for (let i = 0; i < items.length; i++) {
      const p = items[i]
      const prev = items[i - 1],
        next = items[i + 1]
      const leftEdge = prev ? (prev.x + prev.w + p.x) * 0.5 : p.x - strokePad - 6
      const rightEdge = next ? (p.x + p.w + next.x) * 0.5 : p.x + p.w + strokePad + 6
      const x0 = lim(leftEdge, 0, tw)
      const x1 = lim(rightEdge, x0 + 1, tw)
      slices.push({
        x0,
        y0,
        x1,
        y1,
        u0: x0 / tw,
        u1: x1 / tw,
        v0: 1 - y1 / th,
        v1: 1 - y0 / th,
        onset: p.onset ?? line.t,
        word: p.word,
        row: p.row,
        idx: slices.length,
      })
    }
  })

  if (set.reading.length) {
    const lastRow = rowKeys.length ? rowBounds.get(rowKeys.at(-1)!) : null
    const rx0 = Math.max(0, Math.min(...set.reading.map((p) => p.x)) - strokePad - 6)
    const rx1 = Math.min(tw, Math.max(...set.reading.map((p) => p.x + p.w)) + strokePad + 6)
    const rTop = Math.min(...set.reading.map((p) => p.y - p.top))
    const rBot = Math.max(...set.reading.map((p) => p.y + (p.bottom ?? 0) * p.sy))
    const ry0 = Math.max(
      0,
      lastRow ? Math.max((lastRow.bot + rTop) * 0.5, rTop - strokePad - 4) : rTop - strokePad - 4,
    )
    const ry1 = Math.min(th, rBot + strokePad + 6)
    slices.push({
      x0: rx0,
      y0: ry0,
      x1: rx1,
      y1: ry1,
      u0: rx0 / tw,
      u1: rx1 / tw,
      v0: 1 - ry1 / th,
      v1: 1 - ry0 / th,
      onset: line.t,
      word: null,
      row: rowKeys.length,
      reading: true,
      idx: slices.length,
    })
  }

  const minY = slices.length ? Math.min(...slices.map((s) => s.y0)) : pad
  const maxY = slices.length ? Math.max(...slices.map((s) => s.y1)) : th - pad
  const minX = slices.length ? Math.min(...slices.map((s) => s.x0)) : pad
  const maxX = slices.length ? Math.max(...slices.map((s) => s.x1)) : tw - pad

  return {
    canvas,
    tw,
    th,
    pad,
    box,
    slices,
    bounds: { x0: minX, y0: minY, x1: maxX, y1: maxY },
    timed: !!line.words?.length,
  }
}

// Clamp desired cant so the rotated corners of the giant lead stay inside f.box.
export function safeCantFor(desired: number, hero: ReturnType<typeof rasterHero>, box: Box) {
  if (Math.abs(desired) < 0.002) return 0
  const inkW = Math.max(1, hero.bounds.x1 - hero.bounds.x0)
  const inkH = Math.max(1, hero.bounds.y1 - hero.bounds.y0)
  // Leave a small breathing margin inside f.box so rotated corners never clip.
  const roomY = Math.max(6, box.h * 0.5 - inkH * 0.5)
  const maxSin = lim(roomY / Math.max(1, inkW * 0.5), 0.055, 0.21)
  return Math.sign(desired) * Math.min(Math.abs(desired), Math.asin(maxSin))
}
