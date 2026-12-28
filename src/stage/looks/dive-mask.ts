import type { Box, CanvasContext, Piece } from './types.js'

export interface Spot {
  x: number
  y: number
  s: number
}
export interface Search {
  most?: number
  avoid?: Spot[]
  favour?: Piece | null
  box?: Box
  rough?: boolean
  least?: number
  need?: Box
}
const RW = 640
let scratch: OffscreenCanvasRenderingContext2D | undefined
/**
 * Finds where the camera can pass through a set line. ink is the letters,
 * hole what they close in. A spot { x, y, s } is where the screen's middle
 * goes, s times its size, with all of need clear of any edge.
 */
export function chart(set: { pieces: Piece[] }, w: number, h: number) {
  const k = RW / Math.max(w, h),
    cw = Math.max(8, Math.round(w * k)),
    ch = Math.max(8, Math.round(h * k))
  const pad = (scratch ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!)
  pad.canvas.width = cw
  pad.canvas.height = ch
  pad.scale(k, k)
  for (const p of set.pieces) paint(pad, p)
  const px = pad.getImageData(0, 0, cw, ch).data,
    ink = new Uint8Array(cw * ch)
  for (let i = 0; i < ink.length; i++) ink[i] = px[i * 4 + 3] === 255 ? 1 : 0
  const table = (test: (i: number) => number | boolean) => {
    const sum = new Int32Array((cw + 1) * (ch + 1))
    for (let y = 0; y < ch; y++)
      for (let x = 0, line = 0; x < cw; x++) {
        line += Number(test(y * cw + x))
        sum[(y + 1) * (cw + 1) + x + 1] = sum[y * (cw + 1) + x + 1] + line
      }
    return sum
  }
  let solid: Int32Array | undefined, enclosed: Int32Array | undefined, open: Int32Array | undefined
  // Anything the outside can't reach is a hole.
  function holes() {
    const seen = new Uint8Array(cw * ch),
      todo = [0]
    for (let x = 0; x < cw; x++) todo.push(x, (ch - 1) * cw + x)
    for (let y = 0; y < ch; y++) todo.push(y * cw, y * cw + cw - 1)
    while (todo.length) {
      const i = todo.pop()!
      if (seen[i] || px[i * 4 + 3] > 60) continue
      seen[i] = 1
      const x = i % cw
      if (x) todo.push(i - 1)
      if (x < cw - 1) todo.push(i + 1)
      if (i >= cw) todo.push(i - cw)
      if (i < (ch - 1) * cw) todo.push(i + cw)
    }
    return table((i) => !px[i * 4 + 3] && !seen[i])
  }
  return function find(
    region: string,
    turn: number,
    pick: number,
    { most = 0.19, avoid = [], favour, box, rough, least = 0.008, need = { x: 0, y: 0, w, h } }: Search = {},
  ) {
    const sum =
      region === 'hole'
        ? (enclosed ??= holes())
        : region === 'open'
          ? (open ??= table((i) => !px[i * 4 + 3]))
          : (solid ??= table((i) => ink[i]))
    const c = Math.cos(turn),
      s = Math.sin(turn)
    // What has to be clear, turned, in cells around the middle of the screen.
    const corners = [
      [need.x, need.y],
      [need.x + need.w, need.y],
      [need.x, need.y + need.h],
      [need.x + need.w, need.y + need.h],
    ].map(([x, y]) => [((x - w / 2) * c - (y - h / 2) * s) * k, ((x - w / 2) * s + (y - h / 2) * c) * k])
    const x0 = Math.min(...corners.map((p) => p[0])),
      xn = Math.max(...corners.map((p) => p[0]))
    const y0 = Math.min(...corners.map((p) => p[1])),
      yn = Math.max(...corners.map((p) => p[1]))
    const fits = (x: number, y: number, z: number) => {
      const l = Math.floor(x + x0 * z),
        r = Math.ceil(x + xn * z) + 1,
        t = Math.floor(y + y0 * z),
        b = Math.ceil(y + yn * z) + 1
      if (l < 0 || t < 0 || r > cw || b > ch) return false
      const n = cw + 1
      return sum[b * n + r] - sum[t * n + r] - sum[b * n + l] + sum[t * n + l] === (r - l) * (b - t)
    }
    const cells = new Map<number, Spot>()
    let best = 0
    const from = box ?? { x: 0, y: 0, w, h },
      x1 = Math.min(cw, (from.x + from.w) * k),
      y1 = Math.min(ch, (from.y + from.h) * k)
    for (let y = Math.max(1, Math.round(from.y * k)); y < y1; y += 2)
      for (let x = Math.max(1, Math.round(from.x * k)); x < x1; x += 2) {
        const cell = Math.floor((x / cw) * 14) + 20 * Math.floor((y / ch) * 8),
          known = cells.get(cell)
        if (!fits(x, y, Math.max(least, known ? known.s * 1.03 : 0, best * 0.5))) continue
        let lo = least,
          hi = most * 1.4
        for (let i = 0; i < 7; i++) {
          const m = (lo + hi) / 2
          fits(x, y, m) ? (lo = m) : (hi = m)
        }
        best = Math.max(best, lo)
        cells.set(cell, { x: x / k, y: y / k, s: lo })
      }
    const all = []
    for (const q of cells.values()) {
      if (
        q.s < best * 0.62 ||
        avoid.some(
          (a) => Math.hypot(a.x - q.x, a.y - q.y) < Math.hypot(w, h) * 0.62 * (a.s + Math.min(q.s, most)),
        )
      )
        continue
      const near =
        favour &&
        q.x > favour.x &&
        q.x < favour.x + favour.w &&
        q.y > favour.y - favour.top &&
        q.y < favour.y - favour.top + favour.h
      all.push({ ...q, s: Math.min(most, q.s * 0.84), weight: (q.s / best) ** 2 * (near ? 3 : 1) })
    }
    // The map is coarse and an N has notches finer than a cell, so look
    // again at the chosen place from as close as the camera will get.
    const near = (q: Spot) => {
      const z = 150 / (Math.max(need.w, need.h) * q.s)
      pad.canvas.width = Math.ceil(need.w * q.s * z)
      pad.canvas.height = Math.ceil(need.h * q.s * z)
      pad.scale(q.s * z, q.s * z)
      pad.translate(-need.x, -need.y)
      pad.translate(w / 2, h / 2)
      pad.rotate(-turn)
      pad.scale(1 / q.s, 1 / q.s)
      pad.translate(-q.x, -q.y)
      for (const p of set.pieces)
        if (Math.abs(p.x + p.w / 2 - q.x) < p.w && Math.abs(p.y - p.top / 2 - q.y) < p.h * 1.5) paint(pad, p)
      const d = pad.getImageData(0, 0, pad.canvas.width, pad.canvas.height).data,
        want = solid === sum ? 255 : 0
      for (let i = 3; i < d.length; i += 4) if (d[i] !== want) return false
      return true
    }
    for (let tries = 0; all.length && tries < 8; tries++) {
      let at = pick * all.reduce((x, q) => x + q.weight, 0)
      const q = all.find((q) => (at -= q.weight) <= 0) ?? all.at(-1)!
      if (rough || near(q)) return q
      // Smaller once, then somewhere else.
      if (near({ ...q, s: q.s * 0.7 })) return { ...q, s: q.s * 0.7 }
      all.splice(all.indexOf(q), 1)
    }
    return null
  }
}

function paint(c: CanvasContext, p: Piece) {
  c.save()
  c.translate(p.x, p.y)
  c.scale(p.sx, p.sy)
  c.font = p.font
  c.letterSpacing = p.tracking + 'px'
  c.fillText(p.text, p.left, 0)
  c.restore()
}
