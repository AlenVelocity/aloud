import { context2d } from './dom.js'
import type { Box, Ink, LeadPiece } from '../../src/stage/looks/types.js'
export interface TypingLine {
  text: string
  words: string[]
  lit?: number | null
  caret?: boolean
  tongue: string
  pair: Ink
}
interface TypingFrame {
  w: number
  h: number
  box: Box
  dpr: number
  pair: Ink
  dt: number
  still: boolean
  now: number
}
interface Animation {
  x: number
  y: number
  sx: number
  sy: number
  on: number
  hit: number
}
// What a line looks like while it is still being typed or tapped: as large as
// it fits, set by the app's own type, every word sliding to its new place.
import { place, ink, rgb, mix, clamp } from '../../src/stage/looks/kit.js'

const css = (a: string, b: string, k: number) =>
  `rgb(${rgb(a)
    .map((v, i) => Math.round(255 * mix(v, rgb(b)[i], k)))
    .join(' ')})`
export function openTyping(canvas: HTMLCanvasElement) {
  const c = context2d(canvas, { alpha: false })
  let at: Animation[] = [],
    id = '',
    set: { pieces: LeadPiece[] } = { pieces: [] }
  return {
    /** lit is how many words are on. null lights all of them. */
    draw(
      { text, words, lit = null, caret }: TypingLine,
      { w, h, box, dpr, pair, dt, still, now }: TypingFrame,
    ) {
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.fillStyle = pair.ground
      c.fillRect(0, 0, w, h)
      const next = [text, w, h, box.x, box.h].join('|')
      if (next !== id) {
        id = next
        set = text.trim()
          ? place(c, { text, words: words.map((w, k) => ({ text: w, t: k, end: k + 1 })) }, box, {
              style: 'press',
            })
          : { pieces: [] }
      }
      at.length = Math.min(at.length, set.pieces.length)
      for (const [i, p] of set.pieces.entries()) {
        const on = lit === null || (p.word?.t ?? 0) < lit,
          a = at[i]
        // A new word starts a little small, in place. The others make room for it.
        const s =
          a ??
          (at[i] = {
            x: p.x + p.w * 0.06,
            y: p.y - p.top * 0.06,
            sx: p.sx * 0.88,
            sy: p.sy * 0.88,
            on: on ? 1 : 0,
            hit: 1,
          })
        const k = still ? 1 : 1 - Math.exp(-dt * 26)
        for (const v of ['x', 'y', 'sx', 'sy'] as const) s[v] += (p[v] - s[v]) * k
        if (on && s.on < 0.5) s.hit = 1
        s.on += ((on ? 1 : 0) - s.on) * (still ? 1 : 1 - Math.exp(-dt * 40))
        s.hit *= Math.exp(-dt * 9)
        const swell = still || lit === null ? 1 : 1 + 0.06 * s.hit * s.on
        c.save()
        c.translate(s.x + p.w / 2, s.y - p.top / 2)
        c.scale(swell, swell)
        c.translate(-(s.x + p.w / 2), -(s.y - p.top / 2))
        c.fillStyle = css(pair.ground, pair.type, mix(0.26, 1, clamp(s.on)))
        ink(c, { ...p, x: s.x, y: s.y, sx: s.sx, sy: s.sy })
        c.restore()
      }
      if (!caret) return
      const last = set.pieces.at(-1),
        tall = last ? last.top : box.h * 0.6,
        wide = Math.max(3 * dpr, Math.min(w, h) * 0.012)
      const x = last ? Math.min(last.x + last.w + wide * 1.4, w - wide * 1.5) : box.x,
        y = last ? last.y : box.y + box.h * 0.8
      if (still || now % 1000 < 560) {
        c.fillStyle = pair.type
        c.fillRect(x, y - tall, wide, tall)
      }
    },
    reset() {
      at = []
      id = ''
    },
  }
}
