import type { Ink } from './types.js'
import type { Glyph, Transform, Cell, PaintCell, Plan, Tones, Rect } from './stretch-tree.js'
import { sum, snap } from './stretch-tree.js'
import { holding, recut } from './stretch-shares.js'
import { rgb, mix, smooth } from './kit.js'

export const PLAIN: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0]

export function openPaint(c: CanvasRenderingContext2D) {
  let nowFont: string | null,
    tones: Tones,
    W: number,
    H: number,
    G: number,
    still: boolean,
    bounce: number,
    songSeed: number
  // -- painting --

  function face(font: string) {
    if (nowFont !== font) {
      c.font = font
      nowFont = font
    }
  }

  function stamp(g: Glyph, x: number, y: number, w: number, h: number, m: Transform, spin?: boolean) {
    if (w < 0.6 || h < 1) return
    // Small letters keep to whole pixels, so a slow squeeze can reuse them
    // instead of cutting a new size every frame.
    if (h < 170 && w > 8) {
      w = Math.round(w)
      h = Math.round(h)
    }
    face(g.font)
    if (spin) {
      // Long marks stand up in vertical writing.
      const sx = h / g.w,
        sy = w / g.h
      c.setTransform(
        0,
        m[3] * sx,
        -m[0] * sy,
        0,
        m[0] * (x + w - g.up * sy) + m[4],
        m[3] * (y + g.l * sx) + m[5],
      )
    } else if (m[6]) {
      const sx = w / g.w,
        sy = h / g.h,
        u = x + g.l * sx,
        v = y + g.up * sy
      c.setTransform(0, -m[3] * sx, m[0] * sy, 0, m[0] * (m[6][0] + v) + m[4], m[3] * (m[6][1] - u) + m[5])
    } else {
      const sx = w / g.w,
        sy = h / g.h
      c.setTransform(m[0] * sx, 0, 0, m[3] * sy, m[0] * (x + g.l * sx) + m[4], m[3] * (y + g.up * sy) + m[5])
    }
    if (g.slab) {
      c.fillRect(0, -1, 1, 0.2)
      c.fillRect(0.29, -0.81, 0.42, 0.62)
      c.fillRect(0, -0.2, 1, 0.2)
    } else c.fillText(g.ch, 0, 0)
  }

  const RING = [
    [0.85, 0.85],
    [-0.85, 0.85],
    [0.85, -0.85],
    [-0.85, -0.85],
  ]

  function drawCell(q: Cell, colours: string[][], t: number, m: Transform, hollow?: boolean, plan?: Plan) {
    const { leaf } = q
    let { x, y, w, h } = q
    const tone = colours[leaf.tone] ?? colours[0]
    c.setTransform(m[0], 0, 0, m[3], m[4], m[5])
    c.fillStyle = tone[0]
    // A pixel over the far edges closes the seam. The next cell covers it.
    c.fillRect(x, y, w + 1 / Math.max(0.05, m[0]), h + 1 / Math.max(0.05, m[3]))
    if (w * m[0] < 2 || h * m[3] < 2) return
    if (q.turn) {
      x = q.turn[1] - q.y - q.h
      y = q.x - q.turn[0]
      w = q.h
      h = q.w
      m = [m[0], m[1], m[2], m[3], m[4], m[5], q.turn]
    }
    const list = q.from == null ? leaf.glyphs : leaf.glyphs.slice(q.from, q.to),
      n = list.length
    if (!n) return
    const px = Math.min(G * 0.85, w * 0.16),
      py = Math.min(G * 0.85, h * 0.16)
    x += px
    y += py
    w -= 2 * px
    h -= 2 * py
    const long = leaf.stack ? h : w,
      gap = Math.min(G * 0.8, (long * 0.22) / n),
      room = long - gap * (n - 1)
    // Inside the word: a held note pulls its vowel, syllables take their turn.
    const hold = !still && plan?.timed ? holding(leaf, t, still, bounce) : 0
    const cut = plan && !plan.timed && n > 1 ? recut(plan, t, still, bounce, songSeed) : null,
      word = plan ? plan.words.indexOf(leaf) : 0
    const pull = (i: number) => {
      let k = cut ? cut(50 + word, i, plan!.scene.title ? 0.6 : 0.35) : 1
      if (hold) k += hold * (leaf.pull[i] * 2.4 + 0.12 * Math.sin(t * 9 - i * 1.3)) * 0.9
      if (leaf.parts.length > 1 && !still) {
        const part = leaf.parts.findLast((p) => p.from <= i)!
        if (part.word)
          k +=
            0.75 *
            Math.max(0, snap(t - part.word.t + 0.1, 0.4)) *
            (1 - smooth((t - (part.word.release ?? part.word.end)) / 0.2))
      }
      if (plan?.way === 'inflate' && !still && t < plan.scene.t + 0.5) {
        const all = plan.words.reduce((s, w) => s + w.glyphs.length, 0),
          base = plan.words.slice(0, plan.words.indexOf(leaf)).reduce((s, w) => s + w.glyphs.length, 0)
        k *= Math.max(
          0.02,
          base + i
            ? snap(t - plan.start - 0.05 - (Math.max(0.05, plan.lead - 0.24) * (base + i)) / all, 0.7)
            : 1,
        )
      }
      return Math.max(0.02, k)
    }
    const from = q.from ?? 0,
      v = list.map((g, i) => (leaf.stack ? 1 / g.a : g.a) * pull(i + from)),
      all = sum(v)
    let p = 0
    const line = hollow || leaf.hollow ? Math.max(1.5, Math.min(W, H) * 0.0085) : 0
    const spots = list.map((g, i): Rect => {
      const s = (room * v[i]) / all,
        r: Rect = leaf.stack ? [x, y + p, w, s] : [x + p, y, s, h]
      p += s + gap
      return r
    })
    if (!line) {
      c.fillStyle = tone[1]
      list.forEach((g, i) => stamp(g, ...spots[i], m, leaf.stack && g.turn))
      return
    }
    // Hollow: the letter a little larger all round, then cut back out. Moving
    // copies keeps the line the same width however far the letter is pulled.
    c.fillStyle = tone[1]
    const l = (i: number) => Math.min(line, spots[i][2] * 0.09, spots[i][3] * 0.09)
    list.forEach((g, i) => {
      const [a, b, d, e] = spots[i],
        z = l(i)
      for (const [ox, oy] of RING)
        stamp(g, a + z + ox * z, b + z + oy * z, d - 2 * z, e - 2 * z, m, leaf.stack && g.turn)
    })
    c.fillStyle = tone[0]
    list.forEach((g, i) => {
      const [a, b, d, e] = spots[i],
        z = l(i)
      stamp(g, a + z, b + z, d - 2 * z, e - 2 * z, m, leaf.stack && g.turn)
    })
  }

  function drawCells(list: PaintCell[], t: number, m: Transform = PLAIN, clip?: Rect) {
    for (const q of list) {
      if ('slab' in q) {
        const [x, y, w, h] = q.slab,
          [kx, ky, dx, dy] = q.fit
        c.save()
        c.setTransform(1, 0, 0, 1, 0, 0)
        c.beginPath()
        // Whole pixels, or the soft edge of the cut shows through the letters.
        const x0 = Math.round(x),
          y0 = Math.round(y)
        c.rect(x0, y0, Math.round(x + w) - x0, Math.round(y + h) - y0)
        c.clip()
        nowFont = null
        drawCells(q.cells, t, [kx, 0, 0, ky, dx, dy], q.slab)
        c.restore()
        nowFont = null
        continue
      }
      if (clip) {
        const x = q.x * m[0] + m[4],
          y = q.y * m[3] + m[5]
        if (
          x > clip[0] + clip[2] ||
          y > clip[1] + clip[3] ||
          x + q.w * m[0] < clip[0] ||
          y + q.h * m[3] < clip[1]
        )
          continue
      }
      const plan = q.leaf.plan
      drawCell(q, plan ? tones[plan.scene.colour] : tones.voice, t, m, plan?.scene.aside, plan)
    }
  }

  const shades = new Map<string, string>()
  function blendOf(ground: string) {
    if (!shades.has(ground))
      shades.set(
        ground,
        `rgb(${rgb(ground)
          .map((x) => Math.round(x * 208))
          .join(' ')})`,
      )
    return shades.get(ground)!
  }

  function dye(ink: Ink[]) {
    const id = ink.map((p) => p.ground + p.type).join()
    if (tones?.id === id) return
    const css = (v: number[]) => `rgb(${v.map((x) => Math.round(x * 255)).join(' ')})`,
      blend = (a: string, b: string, k: number) => css(rgb(a).map((v, i) => mix(v, rgb(b)[i], k)))
    const light = (v: string) => {
      const [r, g, b] = rgb(v).map((x) => (x <= 0.04 ? x / 12.9 : ((x + 0.055) / 1.055) ** 2.4))
      return 0.213 * r + 0.715 * g + 0.072 * b
    }
    const contrast = (a: string, b: string) => {
      const x = light(a),
        y = light(b)
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
    }
    const apart = (a: string, b: string) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]))
    // The second block colour comes from the other pairs, as long as this
    // line's letters read on it and it can be told from the first.
    tones = ink.map((p, i) => {
      const others = [i === 1 ? '' : ink[2 - i].ground, ink[0].type, ink[2].type, ink[1].ground].filter(
        Boolean,
      )
      const dark = light(p.type) < light(p.ground)
      const second =
        others.find((x) => contrast(x, p.type) >= 4 && apart(x, p.ground) > 0.2) ??
        blend(p.ground, dark ? '#000' : '#fff', dark ? 0.16 : 0.14)
      return Object.assign(
        [
          [p.ground, p.type],
          [second, p.type],
          [p.type, p.ground],
        ],
        {
          deep: [
            blend(p.ground, '#000', 0.42),
            blend(p.ground, '#000', 0.52),
            dark ? blend(p.ground, '#000', 0.27) : blend(p.ground, p.type, 0.1),
          ],
        },
      )
    }) as Tones
    tones.id = id
  }

  return {
    stamp,
    face,
    drawCells,
    blendOf,
    begin(
      ink: Ink[],
      width: number,
      height: number,
      gutter: number,
      reduced: boolean,
      elasticity: number,
      seed: number,
    ) {
      nowFont = null
      W = width
      H = height
      G = gutter
      still = reduced
      bounce = elasticity
      songSeed = seed
      dye(ink)
      return tones
    },
  }
}
