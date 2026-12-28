import type { LookView } from './types.js'
import { place, ink } from './kit.js'

// The smallest look there is: each word set where it belongs, on its cue.
export const context = '2d'
export function open(canvas: HTMLCanvasElement): LookView {
  const c = canvas.getContext('2d', { alpha: false })!
  return {
    song() {},
    draw(f) {
      const pair = f.ink[f.line?.colour ?? 0]
      c.fillStyle = pair.ground
      c.fillRect(0, 0, f.w, f.h)
      if (!f.line) return
      c.fillStyle = c.strokeStyle = pair.type
      const set = place(c, f.line, f.voices.length ? { ...f.box, h: f.box.h * 0.68 } : f.box)
      for (const p of set.pieces)
        if (f.still || !p.word || f.t >= p.onset) ink(c, p, f.line.aside ? 4 * f.dpr : 0)
      for (const p of set.reading) ink(c, p)
      for (const v of f.voices)
        for (const p of place(
          c,
          v,
          { ...f.box, y: f.box.y + f.box.h * 0.74, h: f.box.h * 0.22 },
          { voice: 2 },
        ).pieces)
          ink(c, p, 2 * f.dpr)
    },
    close() {},
  }
}
