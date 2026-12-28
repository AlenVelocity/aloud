// What a look can lean on: where the type goes, a small WebGL wrapper, and
// numbers that stay the same every time a song is played. See README.md.
import { compose, typeset } from '../kinetic/type.js'
import { clamp, smooth, sustain, pieces, sceneAt } from '../kinetic/score.js'
import { isSolid, isUnspaced, capitals, upright } from '../faces.js'
import { isRTL, isJoined } from '../../shared/script.js'
export { clamp, smooth, sustain, pieces, sceneAt, isSolid, isUnspaced, isRTL, isJoined, capitals, upright }

export const mix = (a, b, k) => a + (b - a) * k
export const out = x => 1 - (1 - clamp(x)) ** 4
export const within = x => { x = clamp(x); return x < .5 ? 8 * x ** 4 : 1 - 8 * (1 - x) ** 4 }
// Settles past the mark and comes back, like something with weight.
export const spring = (x, bounce = .35) => x <= 0 ? 0 : 1 - Math.exp(-7 * x) * Math.cos(x * (7 + 12 * bounce))

// A repeatable 0..1 for (seed, n). Never Math.random: a seek has to land on the same picture.
export function rand(seed, n = 0) {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(n + 1, 0xc2b2ae35) | 0
  h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d)
  h = Math.imul(h ^ h >>> 12, 0x297a2d39)
  return ((h ^ h >>> 15) >>> 0) / 4294967296
}

const known = new Map()
let swatch
// Any CSS colour as [r, g, b], 0..1.
export function rgb(css) {
  if (known.has(css)) return known.get(css)
  swatch ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
  swatch.fillStyle = css
  swatch.fillRect(0, 0, 1, 1)
  const c = Array.from(swatch.getImageData(0, 0, 1, 1).data).slice(0, 3).map(v => v / 255)
  if (known.size > 400) known.clear()
  known.set(css, c)
  return c
}

/** How light a colour looks, 0 to 1. */
export function shine(c) {
  const [r, g, b] = c.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  return .2126 * r + .7152 * g + .0722 * b
}
/** The three papers by how light they are, since a song can open on any of them: { pale, dark, bright, deep: [a, b] }. */
export function sorted(ink) {
  const by = (a, b) => shine(b) - shine(a), types = ink.map(p => rgb(p.type)).sort(by), grounds = ink.map(p => rgb(p.ground)), bright = [...grounds].sort(by)[0]
  return { pale: types[0], dark: types.at(-1), bright, deep: grounds.filter(g => g !== bright) }
}

/**
 * Sets a line inside a box, using the same lockups as Prism.
 * Returns { pieces, reading, x, y, w, h }: each piece is a word (or a timed
 * syllable) with its own place, so it can be moved, scaled or cut up.
 *   { text, x, y, sx, sy, w, h, top, onset, release, word, hero, row, i, n, font, tracking, left }
 * x is the left edge of the ink and y is the baseline, both in canvas pixels.
 * top is the ink's height above the baseline. Draw one with ink().
 * options: voice 2 for a second voice, plain for one even row size, align 0 | .5 | 1
 */
export function place(ctx, line, box, { voice = 1, style = 'orbit', align, stretch = 1 } = {}) {
  const caption = voice === 2
  const layout = compose(ctx, line, caption ? 'caption' : style, Math.max(.25, box.w / box.h))
  const { rows, reading: under, w, h, spacing } = layout
  const read = under.length ? under.at(-1).y + under.at(-1).h - under[0].y : 0
  const rs = read ? Math.min(box.w / Math.max(...under.map(r => r.w)), box.h * (caption ? .24 : line.title ? .1 : .13) / read) : 0
  const gap = read ? Math.max(box.h * .07, caption ? under[0].h * rs * .55 : 0) : 0
  const room = box.h - gap - read * rs
  const zoom = Math.min(box.w / w, room / h) * stretch
  const left = box.x + (box.w - w * zoom) / 2, top = box.y + (room - h * zoom) / 2
  const out = []
  let y = 0
  rows.forEach((r, row) => {
    const sx = r.scale * r.stretch, shift = (w - sx * r.w) * (align ?? r.align)
    typeset(ctx, r, (p, x, scale) => out.push({
      ...p, row, hero: r.hero, release: p.word?.release,
      x: left + zoom * (shift + sx * x), y: top + zoom * (y + r.scale * r.top),
      sx: zoom * sx * scale, sy: zoom * r.scale, w: zoom * sx * scale * p.w, h: zoom * r.scale * r.h, top: zoom * r.scale * r.top,
    }))
    y += r.h * r.scale + spacing
  })
  out.forEach((p, i) => { p.i = i; p.n = out.length })
  const base = box.y + box.h - read * rs
  const reading = []
  for (const r of under) typeset(ctx, r, (p, x, scale) => reading.push({
    ...p, x: box.x + (box.w - r.w * rs) / 2 + rs * x, y: base + (r.y - under[0].y + r.top) * rs,
    sx: rs * scale, sy: rs, w: p.w * rs * scale, h: r.h * rs, top: r.top * rs,
  }))
  return { pieces: out, reading, x: left, y: top, w: w * zoom, h: h * zoom }
}

const sprites = new Map()
// The letters in this font are built from overlapping strokes. Cutting the
// face back out of a wide line leaves one clean edge around the outside.
function hollow(p, width, colour) {
  const id = [p.font, p.tracking, p.text, p.sx.toFixed(2), p.sy.toFixed(2), width.toFixed(1), colour].join('|')
  let s = sprites.get(id)
  if (s) return s
  const pad = Math.ceil(width + 4), drop = (p.bottom ?? 0) * p.sy
  const canvas = new OffscreenCanvas(Math.ceil(p.w + pad * 2 + 8), Math.ceil(p.top + drop + pad * 2 + 8)), c = canvas.getContext('2d')
  c.translate(pad, pad + p.top)
  c.scale(p.sx, p.sy)
  c.font = p.font
  c.letterSpacing = p.tracking + 'px'
  c.lineJoin = 'round'
  c.strokeStyle = colour
  c.lineWidth = 2 * width / Math.sqrt(p.sx * p.sy)
  c.strokeText(p.text, p.left, 0)
  c.globalCompositeOperation = 'destination-out'
  c.fillText(p.text, p.left, 0)
  s = { canvas, x: -pad, y: -pad - p.top }
  if (sprites.size > 160) sprites.delete(sprites.keys().next().value)
  sprites.set(id, s)
  return s
}

/**
 * Paints one piece where place() put it. Move the context first to animate
 * it. outline (in pixels) draws a hollow letter in strokeStyle, which is how
 * Aloud shows a second voice.
 */
export function ink(ctx, p, outline = 0) {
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
export function letters(ctx, p) {
  if (isJoined(p.text) || isRTL(p.text)) return [{ ...p, k: 0, of: 1 }]
  ctx.font = p.font
  ctx.letterSpacing = p.tracking + 'px'
  const out = []
  let before = ''
  const all = Array.from(graphemes.segment(p.text), s => s.segment)
  all.forEach((text, k) => {
    const m = ctx.measureText(text)
    before += text
    if (!text.trim()) return
    // Measured up to and including this letter, since a pair like AY or LO stands closer together.
    const from = ctx.measureText(before).width - m.width
    out.push({ ...p, text, k, of: all.length, left: 0, x: p.x + (from + p.left) * p.sx,
      w: (m.actualBoundingBoxRight || m.width) * p.sx })
  })
  return out
}

const FULL = `out vec2 uv;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}`
const VERSION = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n'

/** WebGL 2 without the ceremony. uv runs 0..1 from the bottom left. */
export function screen(canvas, options) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', ...options })
  if (!gl) throw new Error('WebGL 2 unavailable')
  gl.getExtension('EXT_color_buffer_float')
  gl.getExtension('OES_texture_float_linear')
  const own = { programs: [], textures: [], buffers: [] }
  const set = {
    [gl.FLOAT]: (l, v) => Array.isArray(v) || v.length ? gl.uniform1fv(l, v) : gl.uniform1f(l, v),
    [gl.FLOAT_VEC2]: (l, v) => gl.uniform2fv(l, v), [gl.FLOAT_VEC3]: (l, v) => gl.uniform3fv(l, v), [gl.FLOAT_VEC4]: (l, v) => gl.uniform4fv(l, v),
    [gl.INT]: (l, v) => gl.uniform1i(l, v), [gl.BOOL]: (l, v) => gl.uniform1i(l, v ? 1 : 0),
    [gl.FLOAT_MAT2]: (l, v) => gl.uniformMatrix2fv(l, false, v), [gl.FLOAT_MAT3]: (l, v) => gl.uniformMatrix3fv(l, false, v), [gl.FLOAT_MAT4]: (l, v) => gl.uniformMatrix4fv(l, false, v),
  }
  /** program(fragment, vertex?) -> (values) => binds it and sets its uniforms by name. Pass a texture for a sampler. */
  function program(fragment, vertex = FULL) {
    const P = gl.createProgram()
    for (const [kind, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(kind)
      gl.shaderSource(s, VERSION + code)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s))
      gl.attachShader(P, s)
      gl.deleteShader(s)
    }
    gl.linkProgram(P)
    if (!gl.getProgramParameter(P, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(P))
    own.programs.push(P)
    const at = new Map()
    let unit = 0
    for (let i = 0; i < gl.getProgramParameter(P, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(P, i), sampler = u.type === gl.SAMPLER_2D
      at.set(u.name.replace('[0]', ''), { type: u.type, loc: gl.getUniformLocation(P, u.name), unit: sampler ? unit++ : -1, many: u.size > 1 })
    }
    return values => {
      gl.useProgram(P)
      for (const k in values) {
        const u = at.get(k)
        if (!u) continue
        if (u.unit >= 0) {
          gl.activeTexture(gl.TEXTURE0 + u.unit)
          gl.bindTexture(gl.TEXTURE_2D, values[k]?.tex ?? values[k])
          gl.uniform1i(u.loc, u.unit)
        } else if (u.many && u.type === gl.FLOAT) gl.uniform1fv(u.loc, values[k])
        else set[u.type]?.(u.loc, values[k])
      }
    }
  }
  /** texture(w, h, {format: 'rgba8'|'r8'|'rgba16f'|'rgba32f'|'rg16f'|'r16f', filter, wrap}) */
  function texture(w, h, { format = 'rgba8', filter = 'linear', wrap = 'clamp', data = null } = {}) {
    const [inner, outer, type] = {
      rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
      rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
      rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT], r16f: [gl.R16F, gl.RED, gl.HALF_FLOAT],
    }[format]
    const tex = gl.createTexture()
    own.textures.push(tex)
    gl.activeTexture(gl.TEXTURE15)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, outer, type, data)
    const f = filter === 'nearest' ? gl.NEAREST : gl.LINEAR
    const e = { clamp: gl.CLAMP_TO_EDGE, repeat: gl.REPEAT, mirror: gl.MIRRORED_REPEAT }[wrap]
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, e], [gl.TEXTURE_WRAP_T, e]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    return { tex, w, h, inner, outer, type,
      /** Copies a 2D canvas in. Row 0 of the canvas ends up at the top (uv.y = 1). */
      from(source) {
        gl.activeTexture(gl.TEXTURE15)
        gl.bindTexture(gl.TEXTURE_2D, tex)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
        gl.texImage2D(gl.TEXTURE_2D, 0, inner, outer, type, source)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        this.w = source.width
        this.h = source.height
      },
      free() { gl.deleteTexture(tex) } }
  }
  /** A texture that can be drawn into: target.bind(), then draw. */
  function target(w, h, options) {
    const t = texture(w, h, options), fbo = gl.createFramebuffer()
    own.buffers.push(fbo)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { ...t, fbo, bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h) },
      free() { gl.deleteFramebuffer(fbo); t.free() } }
  }
  const empty = gl.createVertexArray()
  return {
    gl, program, texture, target,
    /** Back to the canvas itself. */
    bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height) },
    /** One triangle over everything. */
    fill() { gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3) },
    get lost() { return gl.isContextLost() },
    close() {
      own.programs.forEach(p => gl.deleteProgram(p))
      own.textures.forEach(t => gl.deleteTexture(t))
      own.buffers.forEach(b => gl.deleteFramebuffer(b))
    },
  }
}
