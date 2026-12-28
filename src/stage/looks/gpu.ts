import type { CoverImage } from './types.js'

export type Screen = ReturnType<typeof screen>
export type Texture = ReturnType<Screen['texture']>
export type Target = ReturnType<Screen['target']>
interface TextureOptions {
  format?: 'rgba8' | 'r8' | 'rgba16f' | 'rgba32f' | 'rg16f' | 'r16f'
  filter?: 'nearest' | 'linear'
  wrap?: 'clamp' | 'repeat' | 'mirror'
  data?: ArrayBufferView<ArrayBuffer> | null
}
type Uniform = number | boolean | number[] | Float32Array<ArrayBuffer> | Texture | WebGLTexture
type Vector = number[] | Float32Array<ArrayBuffer>
const FULL = `out vec2 uv;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}`
const VERSION = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n'

/** WebGL 2 without the ceremony. uv runs 0..1 from the bottom left. */
export function screen(canvas: HTMLCanvasElement, options?: WebGLContextAttributes) {
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    powerPreference: 'high-performance',
    ...options,
  })
  if (!context) throw new Error('WebGL 2 unavailable')
  const gl = context
  gl.getExtension('EXT_color_buffer_float')
  gl.getExtension('OES_texture_float_linear')
  const own = {
    programs: [] as WebGLProgram[],
    textures: [] as WebGLTexture[],
    buffers: [] as WebGLFramebuffer[],
  }
  const set: Record<number, (l: WebGLUniformLocation | null, v: Uniform) => void> = {
    [gl.FLOAT]: (l, v) => (typeof v === 'number' ? gl.uniform1f(l, v) : gl.uniform1fv(l, v as Vector)),
    [gl.FLOAT_VEC2]: (l, v) => gl.uniform2fv(l, v as Vector),
    [gl.FLOAT_VEC3]: (l, v) => gl.uniform3fv(l, v as Vector),
    [gl.FLOAT_VEC4]: (l, v) => gl.uniform4fv(l, v as Vector),
    [gl.INT]: (l, v) => gl.uniform1i(l, v as number),
    [gl.BOOL]: (l, v) => gl.uniform1i(l, v ? 1 : 0),
    [gl.FLOAT_MAT2]: (l, v) => gl.uniformMatrix2fv(l, false, v as Vector),
    [gl.FLOAT_MAT3]: (l, v) => gl.uniformMatrix3fv(l, false, v as Vector),
    [gl.FLOAT_MAT4]: (l, v) => gl.uniformMatrix4fv(l, false, v as Vector),
  }
  /** program(fragment:string, vertex?) -> (values) => binds it and sets its uniforms by name. Pass a texture for a sampler. */
  function program(fragment: string, vertex = FULL) {
    const P = gl.createProgram()
    for (const [kind, code] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const s = gl.createShader(kind)
      if (!s) throw new Error('Shader unavailable')
      gl.shaderSource(s, VERSION + code)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error(gl.getShaderInfoLog(s) ?? 'Shader compilation failed')
      gl.attachShader(P, s)
      gl.deleteShader(s)
    }
    gl.linkProgram(P)
    if (!gl.getProgramParameter(P, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(gl.getProgramInfoLog(P) ?? 'Shader link failed')
    own.programs.push(P)
    const at = new Map<
      string,
      { type: number; loc: WebGLUniformLocation | null; unit: number; many: boolean }
    >()
    let unit = 0
    for (let i = 0; i < gl.getProgramParameter(P, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(P, i)!,
        sampler = u.type === gl.SAMPLER_2D
      at.set(u.name.replace('[0]', ''), {
        type: u.type,
        loc: gl.getUniformLocation(P, u.name),
        unit: sampler ? unit++ : -1,
        many: u.size > 1,
      })
    }
    return (values: Record<string, Uniform>) => {
      gl.useProgram(P)
      for (const k in values) {
        const u = at.get(k)
        if (!u) continue
        if (u.unit >= 0) {
          gl.activeTexture(gl.TEXTURE0 + u.unit)
          gl.bindTexture(gl.TEXTURE_2D, (values[k] as Texture)?.tex ?? (values[k] as WebGLTexture))
          gl.uniform1i(u.loc, u.unit)
        } else if (u.many && u.type === gl.FLOAT) gl.uniform1fv(u.loc, values[k] as Vector)
        else set[u.type]?.(u.loc, values[k])
      }
    }
  }
  /** texture(w, h, {format: 'rgba8'|'r8'|'rgba16f'|'rgba32f'|'rg16f'|'r16f', filter, wrap}) */
  function texture(
    w: number,
    h: number,
    { format = 'rgba8', filter = 'linear', wrap = 'clamp', data = null }: TextureOptions = {},
  ) {
    const [inner, outer, type] = {
      rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
      r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
      rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
      rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
      rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT],
      r16f: [gl.R16F, gl.RED, gl.HALF_FLOAT],
    }[format]
    const tex = gl.createTexture()
    own.textures.push(tex)
    gl.activeTexture(gl.TEXTURE15)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, outer, type, data)
    const f = filter === 'nearest' ? gl.NEAREST : gl.LINEAR
    const e = { clamp: gl.CLAMP_TO_EDGE, repeat: gl.REPEAT, mirror: gl.MIRRORED_REPEAT }[wrap]
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, f],
      [gl.TEXTURE_MAG_FILTER, f],
      [gl.TEXTURE_WRAP_S, e],
      [gl.TEXTURE_WRAP_T, e],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v)
    return {
      tex,
      w,
      h,
      inner,
      outer,
      type,
      /** Copies a 2D canvas in. Row 0 of the canvas ends up at the top (uv.y = 1). */
      from(source: CoverImage) {
        gl.activeTexture(gl.TEXTURE15)
        gl.bindTexture(gl.TEXTURE_2D, tex)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
        gl.texImage2D(gl.TEXTURE_2D, 0, inner, outer, type, source)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        this.w = source.width
        this.h = source.height
      },
      free() {
        gl.deleteTexture(tex)
      },
    }
  }
  /** A texture that can be drawn into: target.bind(), then draw. */
  function target(w: number, h: number, options?: TextureOptions) {
    const t = texture(w, h, options),
      fbo = gl.createFramebuffer()
    own.buffers.push(fbo)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return {
      ...t,
      fbo,
      bind() {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
        gl.viewport(0, 0, w, h)
      },
      free() {
        gl.deleteFramebuffer(fbo)
        t.free()
      },
    }
  }
  const empty = gl.createVertexArray()
  return {
    gl,
    program,
    texture,
    target,
    /** Back to the canvas itself. */
    bind() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, canvas.width, canvas.height)
    },
    /** One triangle over everything. */
    fill() {
      gl.bindVertexArray(empty)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    get lost() {
      return gl.isContextLost()
    },
    close() {
      own.programs.forEach((p) => gl.deleteProgram(p))
      own.textures.forEach((t) => gl.deleteTexture(t))
      own.buffers.forEach((b) => gl.deleteFramebuffer(b))
    },
  }
}
