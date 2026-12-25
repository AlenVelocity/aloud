// The drawing: a cover seen from far too close, and lines that can be any amount out of focus.
import { ROW, PAD, FACE } from './lines.js'
import { isCJ } from '/shared/text.js'

const VERT = `#version 300 es
uniform vec4 box; uniform vec2 view; out vec2 p; void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);p=q;vec2 s=(box.xy+q*box.zw)/view*2.-1.;gl_Position=vec4(s.x,-s.y,0,1);}`
const HEAD = `#version 300 es
precision highp float; in vec2 p; out vec4 o;`
// two slow looks at the same cover, bent into each other
const LIGHT = HEAD + `uniform sampler2D a,b; uniform float k,time,aspect,low; uniform vec2 seed;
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
  float l=dot(c,vec3(.2126,.7152,.0722)); c=max(vec3(0),mix(vec3(l),c,1.4)); c*=.24/(l+.24)*1.05;
  // darker towards the floor and the far corners, so the words have somewhere to go
  c*=mix(1.,.42,smoothstep(.15,1.05,length((p-vec2(.42,.36))*vec2(1.,1.1)))); c*=low;
  c=sqrt(c); c+=(hash(gl_FragCoord.xy)+hash(gl_FragCoord.xy+71.7)-1.)*.011; o=vec4(c,1);}`
const BLUR = HEAD + `uniform sampler2D a; uniform vec2 dir; uniform float sig; uniform int first;
void main(){float s=0.,n=0.; int N=min(24,int(ceil(sig*1.6))); float h=max(1.,sig*2.7/float(max(N,1)));
  for(int i=-N;i<=N;i++){float d=float(i)*h,w=exp(-.5*d*d/(sig*sig));vec4 v=texture(a,p+dir*d);s+=w*(first==1?v.a:v.r);n+=w;} o=vec4(s/n);}`
const COPY = HEAD + `uniform sampler2D a; void main(){o=vec4(texture(a,p).a);}`
// r is sharp, g b a are further and further out of focus
const WORDS = HEAD + `uniform sampler2D a; uniform vec2 size; uniform vec3 edge; uniform vec3 tint; uniform float em,blur,rest,lit,show,held,heads[16],rowh,pad;
float cov(vec4 v){return blur<1.?mix(v.r,v.g,blur):blur<2.?mix(v.g,v.b,blur-1.):mix(v.b,v.a,min(1.,blur-2.));}
void main(){vec2 q=p*size; int r=clamp(int(floor((q.y-pad)/rowh)),0,15); float h=heads[r],x=q.x-pad;
  float sung=1.-smoothstep(h-em*.18,h+em*.32,x); if(h<-9e3)sung=0.;
  float up=1.-smoothstep(h-em*1.1,h+em*.5,x); if(h<-9e3)up=0.;
  vec4 v=texture(a,(q+vec2(0.,em*.045*up*lit))/size);
  float near=exp(-pow((x-h+em*.35)/(em*.95),2.));
  float k=cov(v)*mix(rest,1.,sung*lit)+(v.a*.55+v.b*.25)*near*held*lit;
  float y=gl_FragCoord.y; k*=smoothstep(edge.x,edge.y,y)*(1.-smoothstep(edge.z,edge.z*1.16,y));
  k=min(1.,k)*show; o=vec4(tint*k,k);}`
const DOT = HEAD + `uniform vec2 size; uniform float r,haze,show; uniform vec3 tint;
void main(){float d=length((p-.5)*size); float k=1.-smoothstep(r-haze,r+haze,d); k*=k*(3.-2.*k)*.35+.65; k*=show; o=vec4(tint*k,k);}`

export function makeGL(canvas) {
  const g = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' }); if (!g) throw new Error('no webgl')
  const prog = src => {
    const P = g.createProgram(); for (const [k, s] of [[g.VERTEX_SHADER, VERT], [g.FRAGMENT_SHADER, src]]) { const h = g.createShader(k); g.shaderSource(h, s); g.compileShader(h); if (!g.getShaderParameter(h, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(h)); g.attachShader(P, h) } g.linkProgram(P)
    const u = {}; return { P, at: n => (n in u ? u[n] : (u[n] = g.getUniformLocation(P, n))) }
  }
  const [light, blur, copy, words, dot] = [LIGHT, BLUR, COPY, WORDS, DOT].map(prog); g.bindVertexArray(g.createVertexArray()); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  const tex = (w, h, src) => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); src ? g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, src) : g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null); for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v); return t }
  const fb = g.createFramebuffer(), pen = new OffscreenCanvas(4, 4), c = pen.getContext('2d'), arr = new Float32Array(16)
  const quad = () => g.drawArrays(g.TRIANGLE_STRIP, 0, 4), bind = (n, t) => { g.activeTexture(g.TEXTURE0 + n); g.bindTexture(g.TEXTURE_2D, t) }
  let W = 1, H = 1
  return {
    lost: () => g.isContextLost(), drop: t => g.deleteTexture(t), heads: arr,
    // a cover, small and already out of focus
    cover(img) { const o = new OffscreenCanvas(96, 96), x = o.getContext('2d'); x.filter = 'blur(7px) saturate(1.35)'; x.drawImage(img, -10, -10, 116, 116); return tex(0, 0, o) },
    begin(w, h) { W = w; H = h; g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, W, H); g.disable(g.BLEND) },
    light(a, b, k, time, low) { const { P, at } = light; g.useProgram(P); bind(0, a); bind(1, b); g.uniform1i(at('a'), 0); g.uniform1i(at('b'), 1); g.uniform4f(at('box'), 0, 0, W, H); g.uniform2f(at('view'), W, H); g.uniform1f(at('k'), k); g.uniform1f(at('time'), time); g.uniform1f(at('aspect'), W / H); g.uniform1f(at('low'), low); quad(); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA) },
    // one line of the song, written once and kept with three softer copies of itself
    line(it, em) {
      const pad = Math.ceil(em * PAD), w = Math.min(4096, Math.ceil(it.w + pad * 2)), h = Math.min(4096, Math.ceil(it.h + pad * 2))
      pen.width = w; pen.height = h; c.fillStyle = '#fff'; c.textBaseline = 'alphabetic'
      const put = (s, z, y) => { c.font = `${z}px ${FACE}`; c.letterSpacing = isCJ(s) ? '0px' : `${-0.018 * z}px`; c.fillText(s, pad, y) }
      it.rows.forEach((r, i) => put(r.text, em, pad + (i * ROW + 0.93) * em)); c.globalAlpha = 0.62; it.under?.forEach((s, i) => put(s, em * 0.46, pad + (it.rows.length * ROW + i * 0.62 + 0.36) * em)); c.globalAlpha = 1
      g.disable(g.BLEND); const raw = tex(0, 0, pen), mid = tex(w, h), out = tex(w, h); g.bindFramebuffer(g.FRAMEBUFFER, fb); g.viewport(0, 0, w, h)
      const to = t => g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0), full = at => { g.uniform4f(at('box'), 0, h, w, -h); g.uniform2f(at('view'), w, h); g.uniform1i(at('a'), 0) }
      to(out); g.colorMask(true, false, false, false); g.useProgram(copy.P); full(copy.at); bind(0, raw); quad()
      g.useProgram(blur.P); full(blur.at)
      ;[0.022, 0.066, 0.17].forEach((s, i) => { g.uniform1f(blur.at('sig'), s * em); to(mid); g.colorMask(true, true, true, true); bind(0, raw); g.uniform1i(blur.at('first'), 1); g.uniform2f(blur.at('dir'), 1 / w, 0); quad(); to(out); g.colorMask(false, i === 0, i === 1, i === 2); bind(0, mid); g.uniform1i(blur.at('first'), 0); g.uniform2f(blur.at('dir'), 0, 1 / h); quad() })
      g.colorMask(true, true, true, true); g.deleteTexture(raw); g.deleteTexture(mid); g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, W, H); g.enable(g.BLEND); return { t: out, w, h, pad }
    },
    words(pic, em, x, y, z, v) { const { P, at } = words; g.useProgram(P); bind(0, pic.t); g.uniform1i(at('a'), 0); g.uniform4f(at('box'), x - pic.pad * z, y - pic.pad * z, pic.w * z, pic.h * z); g.uniform2f(at('view'), W, H); g.uniform2f(at('size'), pic.w, pic.h); g.uniform3f(at('edge'), v.floor[0], v.floor[1], H * 0.86); g.uniform3fv(at('tint'), v.tint); for (const k of ['blur', 'rest', 'lit', 'show', 'held']) g.uniform1f(at(k), v[k]); g.uniform1f(at('em'), em); g.uniform1f(at('rowh'), em * ROW); g.uniform1f(at('pad'), pic.pad); g.uniform1fv(at('heads'), arr); quad() },
    dot(x, y, r, haze, show, tint) { const { P, at } = dot, s = (r + haze) * 2 + 4; g.useProgram(P); g.uniform4f(at('box'), x - s / 2, y - s / 2, s, s); g.uniform2f(at('view'), W, H); g.uniform2f(at('size'), s, s); g.uniform1f(at('r'), r); g.uniform1f(at('haze'), haze); g.uniform1f(at('show'), show); g.uniform3fv(at('tint'), tint); quad() },
  }
}
