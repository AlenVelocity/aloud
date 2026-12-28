import type { Texture, Target, Screen } from './gpu.js'
import type {
  LookView,
  LookRecord,
  LookFrame,
  CanvasContext,
  Box,
  Scene,
  Vocal,
  LeadPiece,
  Layout,
  Ink,
  Piece,
} from './types.js'
import { screen, place, ink, rgb, shine, sorted, rand, mix, clamp, smooth, sustain, isJoined } from './kit.js'

const fieldPixelBudget = 1_100_000

type MetalPiece = LeadPiece & { tip?: number[] }
interface MetalLayout extends Layout {
  pieces: MetalPiece[]
}
type Plan = ReturnType<typeof score>[number]
interface Slot {
  mask: Texture
  field: Target
  set?: MetalLayout
  plan?: Plan
  ready?: boolean
  work?: Generator<void>
}

// Surface tension. The only moving parts are the type and its reflection.
// The second voice is another metal: it wells up out of the ground, bulges and
// settles, and the ground carries the ripples away.

export const context = 'webgl2'

// Keep offsets relative to this texel so half floats retain subpixel
// precision even on a 4K display. Carry each edge's onset with it.
const seeds = `
in vec2 uv;
uniform sampler2D mask;
uniform vec2 stepUV;
uniform float span;
out vec4 edge;
void main() {
  vec4 a = texture(mask, uv);
  vec4 l = texture(mask, uv - vec2(stepUV.x,0));
  vec4 r = texture(mask, uv + vec2(stepUV.x,0));
  vec4 b = texture(mask, uv - vec2(0,stepUV.y));
  vec4 t = texture(mask, uv + vec2(0,stepUV.y));
  vec2 n = vec2(r.a-l.a, t.a-b.a);
  float m = length(n);
  if (m < .01 || (abs(a.a-.5) >= .499 && m < .49)) {
    edge = vec4(20000.,20000.,0.,0.);
    return;
  }
  vec4 sampleInk = a + l + r + b + t;
  edge = vec4(n * ((.5-a.a)/m), sampleInk.r * span / max(.001,sampleInk.a),0.);
}`

const jump = `
in vec2 uv;
uniform sampler2D source;
uniform vec2 stepUV;
uniform float stride;
out vec4 edge;
void main() {
  float best = 1.e10;
  edge = vec4(20000.,20000.,0.,0.);
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++) {
    vec2 offset = vec2(i,j)*stride;
    vec2 p = uv+offset*stepUV;
    vec4 s = texture(source,p);
    s.xy += offset;
    float d = dot(s.xy,s.xy);
    if (d < best && all(lessThan(abs(p-.5),vec2(.5)))) {
      best = d;
      edge = s;
    }
  }
}`

const signed = `
in vec2 uv;
uniform sampler2D source, mask;
uniform float scale;
out vec4 field;
void main() {
  vec4 s = texture(source,uv);
  float a = texture(mask,uv).a;
  float d = a > 0. && a < 1. ? .5-a : min(512.,length(s.xy))*sign(.5-a);
  field = vec4(d*scale,s.z,d*scale,0.);
}`

// Blur only the height used for normals. Never filter the coverage or clock.
const soften = `
in vec2 uv;
uniform sampler2D source;
uniform vec2 axis;
out vec4 field;
void main() {
  vec4 s = texture(source,uv);
  float d = s.z*.16;
  for (int i=1;i<=4;i++) {
    float k = float(i)*2.-.5;
    float weight = i==1 ? .264 : i==2 ? .121 : i==3 ? .031 : .004;
    d += weight*(texture(source,uv+k*axis).z+texture(source,uv-k*axis).z);
  }
  field = vec4(s.xy,d,0.);
}`

const polish = `
in vec2 uv;
uniform sampler2D source;
uniform vec2 stepUV;
out vec4 field;
void main() {
  vec4 s = texture(source,uv);
  // A small, symmetric filter keeps the bevel smooth at diagonal edges.
  vec2 h = 1.4*stepUV;
  float l = texture(source,uv-vec2(h.x,0.)).z;
  float r = texture(source,uv+vec2(h.x,0.)).z;
  float b = texture(source,uv-vec2(0.,h.y)).z;
  float t = texture(source,uv+vec2(0.,h.y)).z;
  vec2 n = vec2(r-l,t-b);
  field = vec4(s.xy,n/max(1.4,length(n)));
}`

// When the nearest word was sung, without a step halfway between two words.
// The ripples of one word run into those of the next.
const merge = `
in vec2 uv;
uniform sampler2D source;
uniform vec2 axis;
out vec4 field;
void main() {
  float onset = 0., total = 0.;
  for (int i=-7;i<=7;i++) {
    float weight = exp(-.06*float(i*i));
    onset += weight*texture(source,uv+float(i)*axis).y;
    total += weight;
  }
  field = vec4(0.,onset/total,0.,0.);
}`

function fields(g: Screen) {
  const start = g.program(seeds),
    flood = g.program(jump)
  const blur = g.program(soften),
    finish = g.program(signed),
    filter = g.program(polish),
    even = g.program(merge)
  const ctx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
  const gl = g.gl
  let targets: Texture[] = [],
    slots: Slot[] | null,
    stepUV: number[],
    scale: number,
    layout: number
  let second: { mask: Texture; field: Target; wake: Target } | null = null,
    company: { voices: Vocal[]; plan: Plan; from: number; tall: number } | null = null
  function clear() {
    for (const tex of targets) tex.free()
    targets = []
    slots = null
    second = company = null
  }
  function size(w: number, h: number, box: Box) {
    if (ctx.canvas.width === w && ctx.canvas.height === h && slots && layout === box.h) return
    layout = box.h
    clear()
    ctx.canvas.width = w
    ctx.canvas.height = h
    scale = Math.max(1, Math.ceil(Math.sqrt((w * h) / fieldPixelBudget)))
    const x = Math.ceil(w / scale),
      y = Math.ceil(h / scale)
    stepUV = [1 / x, 1 / y]
    const field = () => g.target(x, y, { format: 'rgba16f' })
    slots = Array.from({ length: 2 }, () => ({ mask: g.texture(w, h), field: field() }))
    targets = [field(), field(), ...slots.flatMap((s) => [s.mask, s.field])]
  }
  // How far every pixel is from the edge of the type on the canvas, and when
  // that edge was sung. Yields after each pass.
  function* measure(mask: Texture, field: Target, span: number, reach: number) {
    const unit = Math.min(ctx.canvas.width, ctx.canvas.height)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    mask.from(ctx.canvas)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    yield
    let [source, dest] = targets as Target[]
    source.bind()
    start({ mask, stepUV, span })
    g.fill()
    yield
    for (let stride = reach; stride >= 1; stride /= 2) {
      dest.bind()
      flood({ source, stepUV, stride })
      g.fill()
      const previous = source
      source = dest
      dest = previous
      yield
    }
    dest.bind()
    finish({ source, mask, scale })
    g.fill()
    yield
    const radius = Math.min(1.55, Math.max(0.45, unit / scale / 530))
    source.bind()
    blur({ source: dest, axis: [radius * stepUV[0], 0] })
    g.fill()
    yield
    dest.bind()
    blur({ source, axis: [0, radius * stepUV[1]] })
    g.fill()
    yield
    field.bind()
    filter({ source: dest, stepUV })
    g.fill()
  }
  // Only a cut or a resize ever needs all the passes at once. The two slots
  // trade places at the cue.
  function* bake(slot: Slot, plan: Plan, box: Box) {
    const { line, style, align } = plan
    const set: MetalLayout = place(ctx, line, box, { style, align, stretch: line.hook ? 1 : plan.zoom })
    const span = Math.max(0.1, (line.words?.at(-1)?.t ?? line.t) - line.t)
    const unit = Math.min(ctx.canvas.width, ctx.canvas.height)
    const all: (Piece & { onset?: number })[] = [...set.pieces, ...set.reading]
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    for (const p of all) {
      const onset = Math.round(clamp(((p.onset ?? line.t) - line.t) / span) * 255)
      const width = Math.round(clamp(p.h / unit) * 255)
      ctx.fillStyle = `rgb(${onset},${width},0)`
      ink(ctx, p)
    }
    // A pendant drop must be attached to an actual stroke. Find an inked
    // pixel along the lower edge once, while the mask is still on the CPU.
    for (const p of set.pieces) {
      if (!((p.release ?? 0) - p.onset > 0.58)) continue
      const w = Math.max(1, Math.ceil(p.w)),
        h = Math.max(1, Math.ceil(p.h * 0.26))
      const x = Math.floor(p.x),
        y = Math.floor(p.y + p.bottom * p.sy) - h
      const data = ctx.getImageData(x, y, w, h).data
      let best = -Infinity
      for (let j = h - 1; j >= 0; j--)
        for (let i = 0; i < w; i++) {
          if (data[4 * (j * w + i) + 3] < 160) continue
          const score = j - Math.abs(i - w * 0.68) * 0.07
          if (score > best) {
            best = score
            p.tip = [x + i, ctx.canvas.height - y - j]
          }
        }
    }
    slot.set = set
    slot.plan = plan
    yield
    yield* measure(slot.mask, slot.field, span, 128)
    slot.ready = true
  }
  function get(plan: Plan, box: Box, keep: Slot | null, now: boolean) {
    let slot = slots!.find((s) => s.plan === plan)
    if (!slot) {
      slot = slots!.find((s) => s !== keep && !s.ready) ?? slots!.find((s) => s !== keep)!
      slot.ready = false
      slot.work = bake(slot, plan, box)
    }
    if (!slot.ready) {
      do {
        slot.work!.next()
      } while (now && !slot.ready)
    }
    return slot as Slot & { set: MetalLayout }
  }
  /**
   * The other singers, all in one field. from is the time its clock starts at,
   * and tall the height of the smallest word.
   */
  function replies(voices: Vocal[], plan: Plan, zone: Box) {
    if (!voices.length) return null
    const same =
      company?.plan === plan &&
      company.voices.length === voices.length &&
      voices.every((v, i) => v === company!.voices[i])
    if (second && same) return { ...second, ...company! }
    // The canvas and the passes are shared. Let the next line finish first.
    for (const slot of slots!) while (slot.work && !slot.ready) slot.work.next()
    if (!second) {
      const { w, h } = targets[0]
      second = {
        mask: g.texture(ctx.canvas.width, ctx.canvas.height),
        field: g.target(w, h, { format: 'rgba16f' }),
        wake: g.target(Math.ceil(w / 6), Math.ceil(h / 6), { format: 'rgba16f' }),
      }
      targets.push(second.mask, second.field, second.wake)
    }
    const sets = voices.map((v, i) =>
      place(
        ctx,
        v,
        { ...zone, y: zone.y + (i * zone.h) / voices.length, h: (zone.h / voices.length) * 0.88 },
        { voice: 2, style: plan.style, align: 0.5 },
      ),
    )
    const from = Math.min(...voices.map((v) => v.t)),
      onsets = sets.flatMap((s) => s.pieces.map((p) => p.onset)),
      span = Math.max(0.1, Math.max(...onsets) - from),
      unit = Math.min(ctx.canvas.width, ctx.canvas.height)
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    sets.forEach((s, i) => {
      for (const p of [...s.pieces, ...s.reading] as (Piece & { onset?: number })[]) {
        const onset = Math.round(clamp(((p.onset ?? voices[i].t) - from) / span) * 255)
        ctx.fillStyle = `rgb(${onset},${Math.round(clamp(p.h / unit) * 255)},0)`
        ink(ctx, p)
      }
    })
    for (const _ of measure(second.mask, second.field, span, 64));
    const step = (0.015 * unit) / scale,
      across = targets[0] as Target
    across.bind()
    even({ source: second.field, axis: [step * stepUV[0], 0] })
    g.fill()
    second.wake.bind()
    even({ source: across, axis: [0, step * stepUV[1]] })
    g.fill()
    const tall = Math.min(...sets.flatMap((s) => s.pieces.map((p) => p.h))) / unit
    company = { voices, plan, from, tall }
    return { ...second, ...company }
  }
  return { size, clear, get, replies }
}

const metal = `
in vec2 uv;
out vec4 result;
uniform sampler2D current, upcoming, mask, backing, alloy, wake;
uniform vec2 size, tilt, anchor;
uniform vec3 ground, pearl, tint, dark, alloyLight, alloyDark;
uniform vec4 activeWord, thread;
uniform vec2 reserve;
uniform float readingY, nextPreview, span;
uniform float unit, time, elapsed, hold, film;
uniform float progress, stretch, turn, preview;
uniform int entry, exitMode, life, count, finish;
uniform vec4 drops[16];
uniform bool voice;
uniform float sung, leaving, tall;

float weld(float a, float b, float k) {
  float h = max(k-abs(a-b),0.)/k;
  return min(a,b)-h*h*k*.25;
}
float beads(vec2 p, float d) {
  for (int i=0;i<count;i++) {
    vec4 drop = drops[i];
    vec2 q = p-drop.xy;
    q.y /= drop.w;
    d = weld(d,length(q)-drop.z,.55*drop.z);
  }
  return d;
}

float morph(vec2 p, float u, out float relief, out vec2 normal) {
  float bow = sin(3.141593*u);
  vec2 curl = sin(p.yx*vec2(9.,11.)/unit + vec2(turn+4.*u,turn-3.*u));
  curl += .17*sin(p.yx*vec2(24.,28.)/unit + turn);
  vec2 a = p, b = p;
  vec2 centre = anchor*size;
  float gather = smoothstep(0.,.68,u);
  float rise = 1.-smoothstep(.32,1.,u);
  if (exitMode==0) a.y += unit*gather*(.064+.096*curl.y);
  if (exitMode==1) a += (p-centre)*gather*1.5;
  if (exitMode==2) a.x += unit*gather*(.16+.08*curl.x)*stretch;
  if (exitMode==3) a.y += (p.y-centre.y)*gather*2.;
  if (entry==0) b.y -= unit*rise*(.44+.13*curl.y);
  if (entry==1) b.x -= unit*rise*(.48+.13*curl.x)*tanh((p.x-.5*size.x)*6./unit);
  if (entry==2) b.y += (p.y-centre.y+.21*unit*rise)*rise*4.;
  if (entry==3) b.x += (p.x-centre.x)*rise*.9;
  b -= .03*unit*bow*curl;
  a += .034*unit*bow*curl;
  vec4 from = texture(current,a/size);
  vec4 to = texture(upcoming,b/size);
  float d = from.x;
  float late = smoothstep(.025,.085,to.y);
  float f = to.x + late*step(nextPreview,.01)*.16*unit;
  relief = 1.-late*(1.-nextPreview)*smoothstep(.64,.96,u)*(1.-film);
  // Limit the reach of distant contours so thin strokes don't simply
  // vanish halfway between two very different silhouettes.
  float limit = unit*(entry==3 ? .055 : .095);
  float t = smoothstep(.12,.88,u);
  // Transform the filtered normals by the warp's Jacobian. Differentiating
  // a sampled distance directly makes highlights crawl on curved strokes.
  vec2 na = from.zw*mat2(dFdx(a),dFdy(a));
  vec2 nb = to.zw*mat2(dFdx(b),dFdy(b));
  normal = mix(na*step(d,limit),nb*step(f,limit),t);
  d = mix(min(d,limit),min(f,limit),t);
  d -= unit*bow*(.023+.009*curl.x);
  if (entry==2) d += unit*.035*smoothstep(.0,.48,u)*(1.-smoothstep(.51,.72,u));
  float joined = beads(p,d);
  // Leave a rounded meniscus above the reply, even at full stretch.
  joined = -weld(-joined,min(p.y-reserve.y,reserve.x-p.x),.04*unit);
  normal = mix(normal,vec2(dFdx(joined),dFdy(joined)),smoothstep(.0,1.5,abs(d-joined)));
  normal /= max(.6,length(normal));
  return joined;
}

// A flat face meeting a circular shoulder. Reflect across a studio horizon,
// with a broad overhead strip and a narrow return on the opposite side.
vec3 reflectInk(vec2 p, vec2 slope, float depth, float small, vec3 tint, vec3 pearl) {
  vec2 q = (p-.5*size)/unit;
  vec2 v = q + tilt;
  float sway = sin(time*.92+3.1*v.x+2.*v.y);
  float arc = sin(time*.61-4.2*v.y+1.8*v.x);
  vec2 drift = vec2(.14*arc,.12*sway);
  if (life==1) drift = vec2(.19*sway,.16*arc+.065*sin(time*2.+7.*q.x));
  if (life==2) drift += .22*vec2(v.y,-v.x)*sin(time*1.3);
  vec3 n = normalize(vec3(slope+drift + .24*q*hold,1.));
  vec3 r = reflect(vec3(0.,0.,-1.),n);
  float y = r.y + .29*r.x*tilt.x + q.y*.66 + .07*sway;
  float x = r.x + .48*q.x;
  float horizon = smoothstep(-.04,.013,y+.025);
  float strip = 1.-smoothstep(.09,.19,abs(y-.39-.08*x));
  float rim = 1.-smoothstep(.015,.07,abs(y+.32));
  float side = smoothstep(.56,.86,abs(x+.25*y));
  float value = .39+.45*horizon-.23*smoothstep(.02,.37,y);
  value += .34*strip+.35*rim+.25*side-.29*smoothstep(-.5,-.04,y)*(1.-horizon);
  if (finish==0) value = .74+.27*strip+.12*side-.29*rim-.22*(1.-horizon);
  if (finish==2 && film==0.) value = .96-.19*strip-.2*side-.44*rim-.16*horizon;
  if (finish==3) value = .36+.38*horizon+.34*rim+.29*strip-.13*side;
  value = mix(value,.88,small*.86);
  vec3 base = mix(tint,pearl,clamp(value,0.,1.));
  base = mix(base,pearl,clamp((value-.76)*3.,0.,1.));
  return mix(base,mix(tint,pearl,.86),.52*film*smoothstep(.8,2.,depth));
}
void main() {
  vec2 p = gl_FragCoord.xy;
  vec4 s = texture(current,uv);
  vec4 face = texture(mask,uv);
  float height = face.g/max(face.a,.01);
  float bevel = max(1.7,unit*min(.074,height*.058));
  float small = 1.-smoothstep(.048,.14,height);
  if (film>0.) {
    float fine = 1.-smoothstep(readingY,readingY+.015*unit,p.y);
    bevel = unit*mix(.018,.0035,fine);
    small = fine*(1.-smoothstep(.004,.028,abs(s.x)/unit));
  }
  float dt = elapsed-mix(s.y, face.r/max(.01,face.a)*span,step(.5,face.a));
  float well = smoothstep(-.19,.0,dt);
  float d = s.x;
  float crisp = face.a;
  float relief = mix(preview,1.,well);
  vec2 normal = s.zw;
  if (progress>0.) {
    d = morph(p,progress,relief,normal);
    crisp = mix(crisp,clamp(.5-d,0.,1.),smoothstep(0.,.11,progress));
    small *= 1.-smoothstep(0.,.14,progress);
    bevel = mix(bevel,.031*unit,smoothstep(0.,.22,progress));
  } else {
    vec2 w = (p-activeWord.xy)/activeWord.zw;
    float dome = hold*(1.-smoothstep(.8,1.1,max(abs(w.x),abs(w.y))));
    bevel *= 1.+.55*dome;
    normal += w*.18*dome;
    if (film>0.) {
      float depth = mix(.46,1.,well);
      crisp *= depth;
      relief = 1.;
      bevel *= depth;
    }
    float erosion = (1.-well)*bevel*1.3;
    if (preview<.1 && film==0.) {
      d += erosion;
      crisp = mix(clamp(.5-d,0.,1.)*well,crisp,smoothstep(.78,1.,well));
    }
    if (count>0) {
      float joined = beads(p,d);
      if (thread.w>0.) {
        vec2 q = p-thread.xy;
        q.y += clamp(-q.y,0.,thread.z);
        joined = weld(joined,length(q)-thread.w,3.*thread.w);
      }
      vec2 gradient = vec2(dFdx(joined),dFdy(joined));
      float k = smoothstep(0.,1.,d-joined);
      normal = mix(normal,gradient/max(.45,length(gradient)),k);
      crisp = mix(crisp,clamp(.5-joined,0.,1.),k);
      bevel = mix(bevel,.025*unit,k);
      small *= 1.-k;
      d = joined;
      relief = mix(relief,1.,k);
    }
  }
  d = mix(d,-d,film);
  normal *= 1.-2.*film;
  float body = mix(crisp,1.-crisp,film);
  float shadow = exp2(-max(0.,d)*155./unit)*(.22-.14*normal.y);
  vec3 colour = mix(ground,dark,shadow*relief);
  if (body>.001) {
    float depth = max(0.,-d)/bevel;
    float ny = max(.0,1.-depth);
    vec2 slope = normal*ny/sqrt(max(.09,1.-ny*ny));
    vec3 lit = reflectInk(p,slope,depth,small,tint,pearl);
    colour = mix(colour,lit,body*relief);
  }
  if (voice) {
    vec4 v = texture(backing,uv);
    vec4 type = texture(alloy,uv);
    float tiny = type.a>.01 ? 1.-smoothstep(.03,.07,type.g/max(type.a,.01)) : 0.;
    float age = sung-v.y;
    float far = v.x/unit;
    // It comes up as a bead, swells past its shape and settles.
    float rise = smoothstep(-.05,.035,age);
    // Thin strokes may grow, but would vanish if they shrank as much.
    float swell = age>0. ? min(.011,.09*tall)*exp(-5.5*age)*cos(19.*age) : 0.;
    swell *= swell<0. ? .3 : 1.;
    float e = v.x + unit*((1.-rise)*.03 - swell*(1.-tiny) + .02*leaving*leaving);
    float there = mix(clamp(.5-e,0.,1.),type.a,smoothstep(.5,1.,age)*(1.-leaving))*rise;
    // Rings on the ground, a word at a time. They pass under the lead.
    float ripple = 0., passed = sung-texture(wake,uv).y;
    for (int k=0;k<3;k++) {
      float t = passed-.05-.13*float(k);
      float front = .3*t;
      float wide = .0035+.006*t;
      if (t>0.) ripple += (1.-.25*float(k))*exp(-pow((far-front)/wide,2.))*exp(-4.2*t);
    }
    ripple *= step(0.,far)*(1.-smoothstep(.1,.19,far));
    vec3 crest = mix(alloyLight,mix(ground,dark,.7),film);
    colour = mix(colour,crest,clamp(ripple,0.,1.)*.75*(1.-body*(1.-film)));
    colour = mix(colour,dark,.42*exp2(-max(0.,e)*190./unit)*rise*(1.-leaving)*(1.-film));
    float round_ = unit*.0085;
    float depth = max(0.,-e)/round_;
    float ny = max(0.,1.-depth);
    vec2 slope = v.zw*ny/sqrt(max(.09,1.-ny*ny));
    vec3 lit = reflectInk(p,slope,depth,tiny,alloyDark,alloyLight);
    colour = mix(colour,lit,there*(1.-leaving));
  }
  result = vec4(colour,1.);
}`

function score(record: LookRecord) {
  const { seed, scenes, vocals, pace } = record
  const style = ['orbit', 'rush', 'press', 'fold'][seed % 4]
  let previous: { before?: Vocal; entry: number; exit: number; life: number } | undefined
  return scenes.map((line, i) => {
    const voices = vocals.filter((v) => v.t < line.until && v.end > line.t)
    const before = voices.find((v) => v.kind === 'before' && v.of === i + 1)
    const held = line.words?.some((w) => (w.release ?? 0) - w.t > 0.72)
    const roll = (n: number) => rand(seed ^ line.id, i * 23 + n)
    const gap = line.until - line.end
    const length = line.until - line.t
    const last = line.words?.at(-1)
    const tail = last ? (line.until - last.t - 0.083) / 1.2 : length * 0.6
    const lead = Math.min(Math.max(0.001, tail), length * 0.47, (line.title ? 0.7 : 0.23) + clamp(gap) * 0.4)
    // Pour, race from both sides, well up, or stretch like taffy.
    const entry = previous?.before
      ? 2
      : line.hook
        ? line.repeat
          ? 3
          : 0
        : length < pace * 0.8
          ? 1
          : Math.floor(roll(0) * 4)
    const exit = before ? 3 : Math.floor(roll(1) * 4)
    let life = held ? 1 : Math.floor(roll(2) * 3)
    if (entry === previous?.entry && exit === previous.exit && life === previous.life) life = (life + 1) % 3
    const decision = {
      line,
      voices,
      before,
      lead,
      entry,
      exit,
      life,
      zoom: 0.82 + 0.17 * roll(3),
      style: line.hook || roll(4) < 0.32 ? 'orbit' : style,
      align: line.hook ? 0.5 : line.singer === 1 ? 1 : undefined,
      stretch: roll(6) < 0.5 ? -1 : 1,
      turn: roll(7) * 6.28,
    }
    previous = decision
    return decision
  })
}

function region(plan: Plan, box: Box) {
  if (!plan.voices.length) return box
  if (plan.voices.every((v) => v.kind === 'under') && box.w > 1.45 * box.h)
    return { ...box, w: box.w * (plan.voices.some((v) => v.text.length > 16) ? 0.57 : 0.64) }
  return { ...box, h: box.h * 0.66 }
}

// Beside the lead if there is room, or under it.
function second(plan: Plan, box: Box) {
  const side = region(plan, box).w
  return side < box.w
    ? { x: box.x + side + box.w * 0.05, y: box.y + box.h * 0.25, w: box.w * 0.95 - side, h: box.h * 0.5 }
    : { ...box, y: box.y + box.h * 0.72, h: box.h * 0.28 }
}

function focus(set: MetalLayout, f: LookFrame) {
  const { t } = f
  let word = set.pieces[0]
  for (const p of set.pieces) if (p.word && p.onset <= t) word = p
  return word
}

function exposure(line: Scene) {
  if (!line.words?.length || line.hook) return 1
  return line.words.length > 6 || line.words[0].t > line.t + 0.14 ? 0.36 : 0
}

const blend = (a: number[], b: number[], k: number) => a.map((v, i) => mix(v, b[i], k))

function colour(ink: Ink[], plan: Plan, seed: number) {
  const { line } = plan
  // The score holds a colour through rapid alternations to prevent flashes.
  const pair = ink[line.colour],
    { pale, dark, bright } = sorted(ink),
    invert = shine(rgb(pair.ground)) > 0.36
  const hue = rgb(pair.ground),
    accent = rgb(ink[(line.colour + 1) % 3].ground)
  const finish = (seed >>> 7) % 4
  // The other metal takes its colour from the third pair on the cover, pulled
  // away from the ground until it reads.
  const alloy = (ground: number[], least: number) => {
    const up = shine(ground) < 0.3
    let c: number[] = rgb(ink[(line.colour + 2) % 3].ground)
    if (Math.hypot(...c.map((v, i) => v - ground[i])) < 0.35) c = accent
    for (let n = 0; n < 24; n++) {
      const [x, y] = [shine(c), shine(ground)]
      if ((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) >= least) break
      c = blend(c, up ? pale : dark, 0.12)
    }
    return { alloyLight: up ? blend(c, pale, 0.3) : c, alloyDark: blend(c, dark, 0.34) }
  }
  const ground = blend(hue, dark, invert ? 0.86 : 0.62)
  const tint = blend(hue, accent, 0.28 + rand(seed) * 0.53)
  if (finish === 2 && !invert)
    return {
      dark,
      ground: blend(bright, pale, 0.67),
      tint: blend(hue, pale, 0.34),
      pearl: blend(dark, hue, 0.18),
      film: 0,
      finish,
      ...alloy(blend(bright, pale, 0.67), 4.5),
    }
  return {
    dark,
    ground,
    tint: blend(finish === 3 ? hue : tint, dark, 0.34),
    pearl: pale,
    film: +invert,
    finish,
    ...alloy(invert ? pale : ground, 4.5),
  }
}

export function open(canvas: HTMLCanvasElement): LookView {
  const g = screen(canvas),
    render = g.program(metal)
  const cache = fields(g),
    drops = new Float32Array(64)
  let plans: Plan[] | null, seed: number, tilt: number[]
  function clear() {
    cache.clear()
    plans = null
  }
  return {
    song(record) {
      clear()
      if (!record) return
      plans = score(record)
      seed = record.seed
      tilt = [rand(seed, 27) * 2 - 1, rand(seed, 32)]
    },
    draw(f) {
      if (g.lost) return
      const { w, h, t, box, line, still } = f
      if (!plans || !line) {
        g.bind()
        g.gl.clearColor(...rgb(f.ink[0].ground), 1)
        g.gl.clear(g.gl.COLOR_BUFFER_BIT)
        return
      }
      const plan = plans[line.index],
        next = plans[line.index + 1]
      const { life, exit, stretch, turn, before, lead } = plan
      const unit = Math.min(w, h)
      let progress = !still && next && lead > 0 ? clamp(1 - (line.until - t) / lead) : 0
      if (!still && before && t >= before.t && next)
        progress =
          0.5 * smooth((t - before.t) / Math.min(0.25, line.until - before.t)) + 0.5 * smooth(progress)
      progress = smooth(progress)
      cache.size(w, h, box)
      const a = cache.get(plan, region(plan, box), null, true)
      const b = next ? cache.get(next, region(next, box), a, progress > 0) : a
      const backing = cache.replies(f.voices, plan, second(plan, box))
      const word = focus(a.set, f)
      const activeWord = [
        word.x + word.w / 2,
        h - word.y + word.top - word.h / 2,
        word.w / 2 + 1,
        word.h / 2 + 1,
      ]
      const hold = still ? 0 : sustain(word.word, t)
      let thread = [0, 0, 0, 0]
      let count = 0
      function drop(x: number, y: number, r: number, aspect = 1) {
        if (r > 0.1 && count < 16) drops.set([x, y, r, aspect], 4 * count++)
      }
      const first = progress ? b.set.pieces[0] : a.set.pieces[0]
      const anchor =
        exit === 1 ? [(first.x + first.w * 0.12) / w, (h - first.y + first.top * 0.5) / h] : [0.5, 0.55]
      const zone = region(plan, box)
      const reserve = [
        zone.w < box.w && backing ? zone.x + zone.w + 0.02 * box.w : w + unit,
        zone.h < box.h && backing ? h - zone.y - zone.h - 0.025 * box.h : -unit,
      ]
      const readingY = a.set.reading.length ? h - a.set.reading[0].y + a.set.reading[0].top + unit * 0.013 : 0
      const span = Math.max(0.1, (line.words?.at(-1)?.t ?? line.t) - line.t)
      if (!still && !progress && word.tip && word.release !== undefined && t < word.release + 0.17) {
        const [x, y] = word.tip
        const age = t - word.release
        const amount = smooth((t - word.onset - 0.12) / 0.37) * (1 - smooth(age / 0.17))
        const lower = a.set.pieces.find((p) => p.row > word.row && p.onset < t + 0.2)
        const floor = lower ? h - lower.y + lower.top : Math.max(readingY, reserve[1], 0.08 * h)
        const reach = Math.min(unit * 0.084, (y - floor) * 0.65)
        if (reach > 6 && amount > 0) {
          const length = amount * reach
          thread = [x, y + 1, length + 1, 0.06 * length * smooth(-age / 0.09)]
          drop(x, y - length - smooth(age / 0.17) * reach, 0.18 * length, 1.18)
        }
      }
      const answer = f.voices.find((v) => v.kind === 'answer')
      if (!still && !progress && answer && answer.of === line.index) {
        const phase = clamp((t - answer.t) / 0.32)
        for (let i = 0; i < 5; i++) {
          const x = a.set.x + a.set.w * (0.22 + i * 0.14)
          const bottom = a.set.reading.length ? h - zone.y - zone.h : h - a.set.y - a.set.h
          const y = mix(bottom, reserve[1] - unit * 0.012, smooth(phase))
          const r = unit * (0.005 + 0.014 * rand(line.id, i)) * Math.sin(phase * Math.PI)
          drop(x, y, a.set.reading.length ? Math.min(r, (bottom - y) * 0.52) : r, 1.6)
        }
      }
      if (progress && next) {
        const bow = Math.sin(progress * Math.PI)
        for (let i = 0; i < 12; i++) {
          const z = rand(seed ^ line.id, i),
            v = rand(line.id, i + 32)
          const p = a.set.pieces[i % a.set.pieces.length]
          const q = next.line.words ? first : b.set.pieces[i % b.set.pieces.length]
          let x = mix(p.x + p.w * z, q.x + q.w * v, progress)
          let y = h - mix(p.y - p.top * v, q.y - q.top * z, progress)
          if (next.entry === 0) y += bow * unit * z * 0.58
          if (next.entry === 1) x += bow * unit * (i % 2 ? 0.55 : -0.55) * v
          if (next.entry === 2) {
            x = mix(x, w * (0.17 + 0.06 * i), bow)
            y = mix(y, Math.max(h * 0.4, reserve[1] + unit * (0.04 + 0.014 * v)), bow)
          }
          if (next.entry === 3) x += bow * unit * (0.5 - v) * 0.46
          const pool = next.entry === 2
          const r = pool ? w * (0.034 + 0.019 * z) : unit * (0.018 + 0.055 * v * v)
          drop(x, y, r * bow, 1 + bow * (pool ? -0.68 : next.entry === 0 ? 1.75 : -0.17))
        }
      }
      const palette = colour(f.ink, plan, seed)
      // A line that only the others sing is cast in their metal. Where the metal
      // is the sheet around the letters, it is the letters that take the colour.
      const theirs = mix(+!!line.aside, +!!(next ?? plan).line.aside, progress)
      if (palette.film) palette.ground = blend(palette.ground, palette.alloyLight, theirs)
      else {
        palette.pearl = blend(palette.pearl, palette.alloyLight, theirs)
        palette.tint = blend(palette.tint, palette.alloyDark, theirs)
      }
      const preview = still ? 1 : exposure(line)
      const nextPreview = next ? exposure(next.line) : 1
      g.bind()
      render({
        ...palette,
        current: a.field,
        upcoming: b.field,
        mask: a.mask,
        backing: backing?.field ?? a.mask,
        alloy: backing?.mask ?? a.mask,
        wake: backing?.wake ?? a.mask,
        sung: still ? 1e4 : backing ? t - backing.from : 0,
        tall: backing?.tall ?? 1,
        leaving: still || !backing ? 0 : smooth(1 - (Math.max(...f.voices.map((v) => v.end)) - t) / 0.12),
        size: [w, h],
        unit,
        time: still ? 0 : t,
        elapsed: still ? 1e4 : Math.max(0, t - line.t),
        tilt,
        activeWord,
        hold,
        thread,
        life,
        progress,
        stretch,
        turn,
        anchor,
        preview,
        entry: next?.entry ?? 0,
        exitMode: exit,
        voice: !!backing,
        reserve,
        readingY,
        nextPreview,
        span,
        drops,
        count,
      })
      g.fill()
    },
    close() {
      clear()
      g.close()
    },
  }
}
