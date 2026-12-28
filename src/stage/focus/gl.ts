import type { Item, Picture } from './lines.js'
// The cover supplies the colour. Keep the type at the display's native resolution.
import { ROW, PAD, READING, READING_ROW, setType } from './lines.js'

const VERT = `#version 300 es
uniform vec4 box; uniform vec2 view; out vec2 p; void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);p=q;vec2 s=(box.xy+q*box.zw)/view*2.-1.;gl_Position=vec4(s.x,-s.y,0,1);}`
const HEAD = `#version 300 es
precision highp float; in vec2 p; out vec4 o;`
// two slow looks at the same cover, bent into each other
const LIGHT =
  HEAD +
  `uniform sampler2D a,b; uniform float k,time,aspect;
float hash(vec2 q){vec3 v=fract(vec3(q.xyx)*.1031);v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);}
vec2 fold(vec2 q){return abs(mod(q-1.,2.)-1.);}
vec3 look(sampler2D s,vec2 q){
  float t=time*.06; vec2 w=q;
  w+=.22*vec2(sin(q.y*2.3+t*1.7),cos(q.x*2.1-t*1.3)); w+=.11*vec2(sin(w.y*4.1-t*2.1+1.),cos(w.x*3.7+t*1.9));
  float c=cos(t*.7),d=sin(t*.7); vec2 u=mat2(c,d,-d,c)*w*.42+.5; vec2 v=mat2(d,-c,c,d)*w*.3+vec2(.35,.6);
  vec3 x=texture(s,fold(u)).rgb,y=texture(s,fold(v)).rgb; float m=.5+.5*sin(w.x*1.9+w.y*1.3+t*1.1);
  return mix(x,y,m*.75);}
void main(){vec2 q=(p-.5)*vec2(aspect,1.);
  vec3 c=mix(look(a,q),look(b,q),k); c*=c;
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=sqrt(max(vec3(.001),mix(vec3(l),c,1.28)) * .32/(l+.32));
  // More light above the sleeve, a quieter field under the words and transport.
  float shade=smoothstep(.0,.84,length((p-vec2(.24,.18))*vec2(1.12,.94)));
  c=mix(c*.95,c*.42,shade) + vec3(.025,.023,.035);
  c*=1.-.33*smoothstep(.56,1.,p.y);
  c+=(hash(gl_FragCoord.xy)+hash(gl_FragCoord.xy+71.7)-1.)*.021;
  o=vec4(c,1);}`
const WORDS =
  HEAD +
  `uniform sampler2D a;
uniform vec2 size;
uniform vec3 edge;
uniform vec4 note;
uniform float em,rest,lit,show,heads[16],rowh,pad,back;
void main(){
  vec2 q=p*size;
  int row=clamp(int(floor((q.y-pad)/rowh)),0,15);
  float h=heads[row], x=back>0.?back-q.x+pad:q.x-pad;
  float sung=1.-smoothstep(h-em*.16,h+em*.25,x);
  float intensity=0.;
  if(note.w>0. && row==int(note.z)){
    float left=smoothstep(note.x-.06*em,note.x+.04*em,x);
    float right=1.-smoothstep(note.y-.04*em,note.y+.06*em,x);
    intensity=left*right*note.w;
    float baseline=pad+note.z*rowh+.94*em;
    q.y+=intensity*(.065*em+.064*(baseline-q.y));
  }
  float coverage=texture(a,q/size).a;
  if(intensity>0.) {
    float rim=texture(a,(q+vec2(.014*em,0.))/size).a;
    coverage=mix(coverage,max(coverage,rim),intensity);
  }
  float y=gl_FragCoord.y;
  float mask=smoothstep(edge.x,edge.y,y)*smoothstep(0.,edge.y-edge.x,edge.z-y);
  float alpha=coverage*show*mask*mix(rest,mix(.57,1.,sung),lit);
  o=vec4(alpha);}`
const DOT =
  HEAD +
  `uniform vec2 size; uniform float r,haze,show; uniform vec3 tint;
void main(){float d=length((p-.5)*size); float k=1.-smoothstep(r-haze,r+haze,d); k*=k*(3.-2.*k)*.35+.65; k*=show; o=vec4(tint*k,k);}`

export function makeGL(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    powerPreference: 'high-performance',
  })
  if (!g) throw new Error('no webgl')
  const prog = (src: string) => {
    const P = g.createProgram()
    for (const [k, s] of [
      [g.VERTEX_SHADER, VERT],
      [g.FRAGMENT_SHADER, src],
    ] as const) {
      const h = g.createShader(k)!
      g.shaderSource(h, s)
      g.compileShader(h)
      if (!g.getShaderParameter(h, g.COMPILE_STATUS) && !g.isContextLost())
        throw new Error(g.getShaderInfoLog(h) ?? 'Shader failed')
      g.attachShader(P, h)
    }
    g.linkProgram(P)
    const u: Record<string, WebGLUniformLocation | null> = {}
    return { P, at: (n: string) => (n in u ? u[n] : (u[n] = g.getUniformLocation(P, n))) }
  }
  const [light, words, dot] = [LIGHT, WORDS, DOT].map(prog)
  g.bindVertexArray(g.createVertexArray())
  g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  const tex = (w: number, h: number, src: TexImageSource) => {
    const t = g.createTexture()
    g.bindTexture(g.TEXTURE_2D, t)
    src
      ? g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, src)
      : g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null)
    for (const [k, v] of [
      [g.TEXTURE_MIN_FILTER, g.LINEAR],
      [g.TEXTURE_MAG_FILTER, g.LINEAR],
      [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE],
      [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE],
    ])
      g.texParameteri(g.TEXTURE_2D, k, v)
    return t
  }
  const pen = new OffscreenCanvas(4, 4),
    c = pen.getContext('2d')!,
    arr = new Float32Array(16)
  const quad = () => g.drawArrays(g.TRIANGLE_STRIP, 0, 4),
    bind = (n: number, t: WebGLTexture) => {
      g.activeTexture(g.TEXTURE0 + n)
      g.bindTexture(g.TEXTURE_2D, t)
    }
  let W = 1,
    H = 1
  return {
    lost: () => g.isContextLost(),
    close: () => g.getExtension('WEBGL_lose_context')?.loseContext(),
    drop: (t: WebGLTexture) => g.deleteTexture(t),
    heads: arr,
    // a cover, small and already out of focus
    cover(img: CanvasImageSource) {
      const o = new OffscreenCanvas(96, 96),
        x = o.getContext('2d')!
      x.filter = 'blur(7px) saturate(1.35)'
      x.drawImage(img, -10, -10, 116, 116)
      return tex(0, 0, o)
    },
    begin(w: number, h: number) {
      W = w
      H = h
      g.bindFramebuffer(g.FRAMEBUFFER, null)
      g.viewport(0, 0, W, H)
      g.disable(g.BLEND)
    },
    light(a: WebGLTexture, b: WebGLTexture, k: number, time: number) {
      const { P, at } = light
      g.useProgram(P)
      bind(0, a)
      bind(1, b)
      g.uniform1i(at('a'), 0)
      g.uniform1i(at('b'), 1)
      g.uniform4f(at('box'), 0, 0, W, H)
      g.uniform2f(at('view'), W, H)
      g.uniform1f(at('k'), k)
      g.uniform1f(at('time'), time)
      g.uniform1f(at('aspect'), W / H)
      quad()
      g.enable(g.BLEND)
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA)
    },
    // One alpha mask per visible line, including its optional reading.
    line(it: Item, em: number) {
      const pad = Math.ceil(em * PAD),
        w = Math.min(4096, Math.ceil(it.w + pad * 2)),
        h = Math.min(4096, Math.ceil(it.h + pad * 2))
      pen.width = w
      pen.height = h
      c.fillStyle = '#fff'
      c.textBaseline = 'alphabetic'
      function put(s: string, size: number, y: number, weight?: number) {
        setType(c, s, size, weight)
        c.direction = it.back ? 'rtl' : 'ltr'
        c.textAlign = it.back ? 'right' : 'left'
        c.fillText(s, it.back ? pad + it.w : pad, Math.round(y))
      }
      it.rows.forEach((r, i) => put(r.text, em, pad + (i * ROW + 0.94) * em))
      c.globalAlpha = 0.8
      it.under?.forEach((s, i) =>
        put(s, em * READING, pad + (it.rows.length * ROW + i * READING_ROW + 0.56) * em, 560),
      )
      return { t: tex(0, 0, pen), w, h, pad, back: it.back ? it.w : 0 }
    },
    words(
      pic: Picture,
      em: number,
      x: number,
      y: number,
      v: { floor: number; rest: number; lit: number; show: number; note: number[] | null },
    ) {
      const { P, at } = words
      g.useProgram(P)
      bind(0, pic.t)
      g.uniform1i(at('a'), 0)
      g.uniform4f(at('box'), Math.round(x) - pic.pad, Math.round(y) - pic.pad, pic.w, pic.h)
      g.uniform2f(at('view'), W, H)
      g.uniform2f(at('size'), pic.w, pic.h)
      g.uniform3f(at('edge'), v.floor, v.floor + (H - v.floor) * 0.18, H)
      for (const k of ['rest', 'lit', 'show'] as const) g.uniform1f(at(k), v[k])
      g.uniform1f(at('rowh'), em * ROW)
      g.uniform1f(at('em'), em)
      g.uniform1f(at('pad'), pic.pad)
      g.uniform1f(at('back'), pic.back)
      if (v.note) g.uniform4fv(at('note'), v.note)
      else g.uniform4f(at('note'), 0, 0, 0, 0)
      g.uniform1fv(at('heads'), arr)
      quad()
    },
    dot(x: number, y: number, r: number, haze: number, show: number, tint: number[]) {
      const { P, at } = dot,
        s = (r + haze) * 2 + 4
      g.useProgram(P)
      g.uniform4f(at('box'), x - s / 2, y - s / 2, s, s)
      g.uniform2f(at('view'), W, H)
      g.uniform2f(at('size'), s, s)
      g.uniform1f(at('r'), r)
      g.uniform1f(at('haze'), haze)
      g.uniform1f(at('show'), show)
      g.uniform3fv(at('tint'), tint)
      quad()
    },
  }
}
