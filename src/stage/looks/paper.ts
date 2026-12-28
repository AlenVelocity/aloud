import type { LookView, Piece, Ink } from './types.js'
import { openCast } from '../kinetic/cast.js'
import { ink } from './kit.js'

// Paper: flat colour, heavy type, nothing else. The words do all the moving.

export const context = '2d'

export function open(canvas: HTMLCanvasElement): LookView {
  const ctx = canvas.getContext('2d', { alpha: false })!,
    cast = openCast(ctx)
  let width = 0,
    pair: Ink
  const pen = {
    lead: (p: Piece) => ink(ctx, p),
    flat: (p: Piece) => ink(ctx, p),
    // Cut out of the same paper, so its own echoes pass behind it.
    voice(p: Piece) {
      ctx.fillStyle = pair.ground
      ink(ctx, p)
      ctx.fillStyle = pair.type
      ink(ctx, p, width)
    },
    ring: (p: Piece) => ink(ctx, p, width * 0.6),
  }
  return {
    song: cast.song,
    draw(frame) {
      const { w, h } = frame
      width = Math.max(2, h * 0.0075)
      // The paper turns over halfway through a change of line, not on top of a word.
      pair = frame.ink[cast.colour(frame)]
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = pair.ground
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = ctx.strokeStyle = pair.type
      cast.draw(frame, pen)
    },
    close() {},
  }
}
