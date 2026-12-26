// Paper: flat colour, heavy type, nothing else. The words do all the moving.
import { openCast } from '../kinetic/cast.js'
import { ink } from './kit.js'

export const context = '2d'

export function open(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false }), cast = openCast(ctx)
  let width = 0
  const pen = {
    lead: p => ink(ctx, p), flat: p => ink(ctx, p),
    voice: p => ink(ctx, p, width), ring: p => ink(ctx, p, width * .6),
  }
  return {
    song: cast.song,
    draw(frame) {
      const { w, h } = frame
      width = Math.max(2, h * .0075)
      // The paper turns over halfway through a change of line, not on top of a word.
      const pair = frame.ink[cast.colour(frame)]
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = pair.ground
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = ctx.strokeStyle = pair.type
      cast.draw(frame, pen)
    },
    close() {},
  }
}
