import type { Texture, Screen } from './gpu.js'
import type { LookView, LookRecord, Box, Line, Vocal } from './types.js'
import { clamp, ink, letters, mix, place, rand, rgb, screen, smooth } from './kit.js'

const maxGrains = 327_680

interface DustLine extends Line {
  colour: number
  kind?: Vocal['kind']
  lanes?: number
  style?: string
  leave?: number
}
interface Reply extends DustLine {
  lane: number
  lanes: number
  room: number
}
interface Cue extends DustLine {
  until: number
  voices: Reply[]
  room: number
  arrive: number
  leave: number
  life: number
  turn: number
  flight: number
}
interface Stamp {
  mask: Texture
  rect: number[]
  nozzle: number[]
  tick: number
  quietY: number
  total: number
  step: number
  radius: number[]
  map?: Texture
}

// The lead is pressed until it is solid. The second voice never is: it stays a
// heap of loose grains in the shape of its letters, blown apart on every word.
//
// One plate of pigment. Each grain keeps its rank in the ink, even on a seek.

export const context = 'webgl2'

const faceVertex = `
uniform vec4 rect;
out vec2 uv;
void main(){
  uv=vec2(gl_VertexID&1,gl_VertexID>>1);
  gl_Position=vec4((rect.xy+uv*rect.zw)*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  uv.y=1.-uv.y;
}`
const faceFragment = `
uniform sampler2D mask;
uniform vec3 dye;
uniform float alpha, time, tick;
// Loose grains: their size in pixels (0 for solid ink), how far they lie from
// their place, how far a word throws them, and the clock they shift by.
uniform vec4 loose;
uniform vec3 second;
uniform vec2 span;
// When the latest word came. The ones before it lie still again.
uniform float fresh;
in vec2 uv;
out vec4 result;
vec4 randoms(uvec2 c,uint n){
  uvec4 h=(c.x*2654435761u+c.y*1597334677u+n*2246822519u)*uvec4(1u,3266489917u,668265263u,374761393u);
  h=(h^(h>>16u))*0x7feb352du;
  return vec4(h^(h>>15u))/4294967296.;
}
// Is there large type here, of a word that has been sung, and is it the latest?
float written(vec2 at,bool latest){
  vec4 p=texture(mask,at);
  float onset=round(p.r*255.)*tick;
  bool same=abs(onset-fresh)<tick*.6;
  return p.g<.5 && p.a>.5 && same==latest ? smoothstep(onset-.05,onset,time) : 0.;
}
void main(){
  if(loose.x>0.){
    // Each cell holds one grain and asks what is written where it came from.
    // Three layers that don't line up, or the grid would show.
    vec4 small=texture(mask,uv);
    vec3 paint=dye;
    float full=small.a*small.g, thrown=loose.z*exp(-7.*max(0.,time-fresh));
    for(int k=0;k<3;k++){
      float a=.5+1.1*float(k);
      vec2 at=mat2(cos(a),sin(a),-sin(a),cos(a))*gl_FragCoord.xy/loose.x+.37*float(k)+4000.;
      vec4 s=randoms(uvec2(at),uint(k)+7u);
      vec4 r=randoms(uvec2(at),uint(k)+11u*uint(floor(loose.w+s.y+float(k))));
      float turn=6.2832*r.x;
      vec2 way=vec2(cos(turn),sin(turn))/span, rest=way*loose.y*r.z*r.z;
      // Most grains stay close, so the word can be read as soon as it is sung.
      float far=r.y*r.y*r.y*r.y;
      float here=max(written(uv+rest,false),written(uv+rest+way*thrown*far,true));
      float grain=smoothstep(.56,.36,length(fract(at)-.5-.3*(s.xz-.5)))*here;
      paint=mix(paint,mix(dye,second,step(.7,r.w))*(.86+.14*s.w),grain);
      full=max(full,grain);
    }
    result=vec4(paint,full*alpha);
    return;
  }
  vec4 p=texture(mask,uv);
  float onset=round(p.r*255.)*tick;
  result=vec4(dye,p.a*alpha*smoothstep(onset-.105,onset,time));
}`

const pointVertex = `
uniform vec2 size, modes, nozzle;
uniform float clock, wild, seed, count, beat, treble, scale, turn;
uniform vec3 dye, accent, ground;
uniform sampler2D oldInk, newInk;
uniform vec4 src, dst;
uniform int leave, arrive, life, nextLife, waiting;
uniform bool chorus, echo, unpressed;
uniform float quietY, nextTurn;
out vec3 pigment;

vec4 randoms(uint x){
  uvec4 h=x*uvec4(2654435761u,1597334677u,2246822519u,3266489917u);
  h=(h^(h>>16u))*0x7feb352du;
  return vec4(h^(h>>15u))/4294967296.;
}

// Project grains onto the nodes of two coupled standing waves.
vec2 plate(vec4 r){
  vec2 aspect=size/min(size.x,size.y);
  vec2 q=(r.xy-.5)*aspect;
  float phase=clock*(.22+.47*wild)+seed;
  float angle=.48*sin(phase*.53)*wild;
  mat2 rotate=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
  q=rotate*q;
  float k=.95+(.24+.46*wild)*sin(phase);
  vec2 a=modes*3.141593;
  vec2 b=a.yx;
  for(int i=0;i<4;i++){
    vec2 u=a*q+vec2(phase*.27,0.);
    vec2 v=b*q+vec2(0.,phase*.32);
    vec2 c=cos(u), d=cos(v);
    float f=c.x*c.y-k*d.x*d.y;
    vec2 g=k*b*sin(v)*d.yx-a*sin(u)*c.yx;
    q-=g*f/(dot(g,g)+.7);
  }
  q+=(r.zw-.5)*(.005+.062*r.w*r.w*r.w)*(1.+beat*wild);
  return .5+(q*rotate)/aspect;
}

// Perpendicular gradient of a sum of plane waves.
vec2 curl(vec2 p){
  vec2 a=vec2(6.+seed,9.), b=vec2(14.,-5.-seed);
  vec2 g=a*cos(dot(a,p)+clock*1.2)+b*cos(dot(b,p)-clock*.82);
  return vec2(g.y,-g.x)*.055;
}

vec4 targetAt(sampler2D map,vec4 info,float rank,vec4 r){
  if(info.x<0.) return vec4(plate(r),0.,0.);
  int i=int(floor(rank*info.x));
  vec4 p=texelFetch(map,ivec2(i&511,i>>9),0);
  p.xy+=(r.xy-.5)*info.y/size;
  return p;
}

vec2 settle(vec4 p,vec4 r,float age,int mode,int dock,float edge,float wind){
  if(age<0.){
    float loose=smoothstep(0.,.23+.24*r.w,-age);
    vec2 drift=.082*(r.xy-.5);
    if(dock==0) drift=vec2(wind*(.08+.28*r.z),.002*r.x);
    if(dock==1) drift=vec2(.006*r.x,.16*r.z);
    if(dock==2) drift=vec2(.09*r.x,round(p.y*32.)/32.-p.y);
    if(dock==3) drift=(p.xy-.5)*(.38*r.z)+.03*(r.xy-.5);
    if(dock==4) return mix(p.xy,plate(r),loose);
    return p.xy+loose*(drift+.024*curl(p.xy));
  }
  float lift=sqrt(beat)*(.45+.55*r.y)*1.54*wild*smoothstep(0.,.07,age);
  float shake=treble*abs(sin(clock*26.+r.y*40.));
  vec2 d=vec2(0.);
  if(edge>.5 && p.z<0.) d.y-=shake*.123*wild*r.x;
  if(r.z<(.12+.19*edge)*(.5+wild)){
    d+=lift*vec2(.14*(r.x-.5),-.154*r.w*r.w);
    if(mode==1) d+=lift*.18*normalize(p.xy-.5+vec2(.0001))*r.w;
    if(mode==2) d.x+=.068*wind*r.y*sin(39.*p.y+clock*4.);
    if(mode==0 && edge>.5) d+=.024*curl(p.xy)*wild*r.w;
  }
  float span=fract(p.w)*64.;
  if(span>.58 && r.z<.36){
    float hold=smoothstep(.06,min(.63,span*.5),age)*smoothstep(0.,.18,span-age);
    float stream=sin(134.*p.y+seed)*.24+.76;
    float stride=wind*.52*r.y*stream;
    float groove=(round(p.y*123.)/123.-p.y)*.85+.005*sin(18.*stride+p.y*23.);
    d+=vec2(stride*(.5+wild),groove)*hold;
  }
  return p.xy+d;
}

void main(){
  float rank=(float(gl_VertexID)+.5)/count;
  vec4 r=randoms(uint(gl_VertexID)+137u);
  float edge=step(.82,rank);
  vec2 pos;
  float tone=.42+.5*r.w;
  vec3 paint=mix(accent,dye,step(.59,r.x));
  if(rank<.012 && !echo){
    pos=fract(r.xy+clock*vec2(.011,-.008)*(.4+r.z)+.016*curl(r.xy));
    tone*=.5;
  } else {
    rank=echo?rank:(rank-.012)/.988;
    vec4 a=targetAt(oldInk,src,rank,r);
    float age=src.z-abs(a.z)+1.;
    pos=src.x<0.?a.xy:settle(a,r,age,life,waiting,edge,turn);
    float loose=smoothstep(0.,.3,-age);
    float scatter=length((pos-a.xy)*size);
    if(src.x<0.){
      vec2 dist=(pos-.5)/src.zw;
      tone*=smoothstep(.73,1.23,length(dist));
      paint=mix(accent,dye,smoothstep(.33,.72,r.y+.24*sin(18.*pos.y+clock)));
    } else {
      tone*=mix(1.,.56,loose);
    }
    if(dst.w>0.){
      vec4 b=targetAt(newInk,dst,rank,r);
      float order=leave==0?floor(a.w)/255.:r.y;
      float u=smoothstep(.29*order+.08*r.x,.8+.19*r.z,dst.w);
      float ageB=dst.z-abs(b.z)+1.;
      vec2 end=dst.x<0.?b.xy:settle(b,r,ageB,nextLife,arrive,edge,nextTurn);
      vec2 outflow=vec2(.34*turn,-.04)*(.4+.6*r.z);
      if(leave==1) outflow=vec2(.035*(r.x-.5),.45*r.z);
      if(leave==2) outflow=(a.xy-.5)*1.9*r.z;
      if(leave==3) outflow=nozzle-a.xy;
      vec2 dock=end+vec2(.36*turn*(.33+.67*r.y),.006*(r.x-.5));
      if(arrive==1) dock=vec2(end.x,.77+.024*r.y);
      if(arrive==2) dock=vec2(end.x+.2*turn*(r.z-.5),round(end.y*39.)/39.);
      if(arrive==3) dock=nozzle+.05*(r.xy-.5);
      if(arrive==4) dock=src.x<0.?a.xy:plate(r);
      if(arrive==5) dock=end+.17*(r.xy-.5);
      float arc=4.*u*(1.-u);
      vec2 flow=pos+outflow*smoothstep(0.,.46,u);
      vec2 catchment=mix(dock,end,smoothstep(.51,1.,u));
      pos=mix(flow,catchment,smoothstep(.05,.53,u));
      float bend=arrive==2?.34:(chorus?1.65:1.);
      pos+=arc*(.043+.093*wild)*bend*curl(pos+.012*r.zw);
      float vein=sin(21.*pos.y+9.*pos.x+seed);
      paint=mix(paint,mix(accent,dye,step(.57,r.w+.34*vein)),arc);
      float landing=(.42+.5*r.w)*mix(1.,.56,smoothstep(0.,.3,-ageB));
      tone=mix(mix(tone,landing,u),.91+.09*r.x,arc);
      scatter=mix(scatter+arc*50.,99.,u);
    }
    // Stationary pigment is already in the sharp print.
    if(src.x>0. && scatter<1.55*src.y) pos=vec2(-2.);
    if(echo || unpressed) tone*=mix(.22,.94,smoothstep(.26,.62,dst.w));
    if(echo) tone*=1.-.7*smoothstep(quietY-.1,quietY,pos.y);
    else tone*=1.-.92*smoothstep(quietY-.16,quietY,pos.y);
  }
  pigment=mix(ground,paint,tone);
  gl_Position=vec4(pos*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  gl_PointSize=clamp(scale*(.65+1.2*r.w),1.,3.);
}`
const pointFragment = `
in vec3 pigment;
out vec4 result;
void main(){result=vec4(pigment,1.);}`

function sequence({ scenes, vocals, seed, pace }: LookRecord) {
  const list: (DustLine & { until?: number })[] = scenes.map((line) => ({ ...line }))
  const backing: Reply[] = []
  for (const v of vocals) {
    const lead = v.of === null ? undefined : list[v.of]
    if (
      v.kind === 'before' &&
      lead &&
      v.t < lead.t &&
      v.end >= lead.t &&
      (!v.of || v.t > scenes[v.of! - 1].t)
    ) {
      list.push({ ...v, aside: true, colour: scenes[v.of! - 1]?.colour ?? lead.colour })
    } else {
      backing.push({ ...v, colour: 0, lane: 0, lanes: 1, room: 0 })
    }
  }
  // Keep overlapping replies in fixed lanes, including across a scene cut.
  let group: Reply[] = []
  for (const v of backing) {
    if (group.every((g) => g.end <= v.t)) group = []
    v.lane = 0
    while (group.some((g) => g.end > v.t && g.lane === v.lane)) v.lane++
    group.push(v)
    const lanes = Math.max(...group.map((g) => g.lane)) + 1
    for (const g of group) {
      g.lanes = lanes
      g.room = Math.min(0.52, 0.2 + lanes * 0.092)
    }
  }
  list.sort((a, b) => a.t - b.t)
  const cues: Cue[] = []
  for (const [i, source] of list.entries()) {
    const l: Cue = {
      ...source,
      until: source.until!,
      voices: [],
      room: 0,
      arrive: 0,
      leave: 0,
      life: 0,
      turn: 0,
      flight: 0,
    }
    cues.push(l)
    const last = cues[i - 1],
      next = list[i + 1]
    const pick = (n: number) => rand(seed, i * 17 + n)
    l.until = next?.t ?? l.until
    l.voices = backing.filter((v) => v.t < l.until && v.end > l.t)
    l.room = Math.max(0, ...l.voices.map((v) => v.room))
    // Wind, pile, comb, throw, standing wave, or condensation.
    l.arrive = last?.title
      ? 4
      : l.hook
        ? 3
        : (l.words?.length ?? 0) > 4 && pick(7) < 0.6
          ? 5
          : Math.floor(pick(0) * 6)
    if (l.arrive === last?.arrive) l.arrive = (l.arrive + 1 + Math.floor(pick(8) * 4)) % 6
    // Peel, drop, burst, or draw into the next initial.
    l.leave = l.kind === 'before' ? 3 : l.hook ? 2 : Math.floor(pick(1) * 4)
    l.life = l.words?.some((w) => (w.release ?? 0) - w.t > 0.58) ? 2 : Math.floor(pick(2) * 3)
    l.style = pick(3) < 0.38 || l.hook ? 'orbit' : pick(4) < 0.5 ? 'rush' : 'press'
    for (const v of l.voices) v.style ??= l.style
    l.turn = pick(5) < 0.5 ? -1 : 1
    const lastWord = l.words?.at(-1)?.t ?? l.t
    l.flight = Math.min(
      (l.until - l.t) * 0.46,
      Math.max(0.06, l.until - lastWord - 0.1),
      0.32 +
        0.12 * clamp(pace / 3) +
        (l.title ? 0.52 : l.hook ? 0.23 : 0.24 * pick(6)) +
        0.3 * clamp(l.until - l.end),
    )
  }
  return cues
}

function inset(box: Box, w: number, h: number) {
  return { x: box.x + (box.w * (1 - w)) / 2, y: box.y + (box.h * (1 - h)) / 2, w: box.w * w, h: box.h * h }
}

function stamp(
  s: Screen,
  scratch: OffscreenCanvasRenderingContext2D,
  line: DustLine,
  box: Box,
  w: number,
  h: number,
) {
  const small = line.title
  const area = small ? inset({ ...box, y: (h - box.h) / 2 }, 0.52, 0.32) : inset(box, 0.98, 0.98)
  const layout = line.lanes
    ? { voice: 2, align: 0.5, style: line.style }
    : { style: small ? 'orbit' : line.style }
  const { pieces, reading } = place(scratch, line, area, layout)
  const other = !!(line.aside || line.kind)
  // Loose grains land well outside the letters.
  const rim = 6 + Math.ceil(h * (other ? 0.075 : 0.022))
  const x = Math.floor(area.x) - rim,
    y = Math.floor(area.y) - rim
  const width = Math.ceil(area.w) + rim * 2,
    height = Math.ceil(area.h) + rim * 2
  const c = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  c.translate(-x, -y)
  const tick = Math.max(0.01, ((line.words?.at(-1)?.t ?? line.t) - line.t) / 255)
  const durations = new Float32Array(256)
  const onsets = new Float32Array(256)
  // Red stores word time independently of the print's coverage.
  const order = []
  for (const p of pieces) {
    if (line.leave === 0 && !small) order.push(...letters(scratch, p))
    const delay = Math.min(255, Math.floor(Math.max(0, p.onset - line.t) / tick))
    onsets[delay] = p.onset - line.t
    durations[delay] = Math.min(63, (p.release ?? p.onset) - p.onset) / 64
    c.fillStyle = 'rgb(' + delay + ',0,0)'
    ink(c, p)
  }
  // Green marks small type, which stays solid.
  c.fillStyle = '#0f0'
  for (const p of reading) ink(c, p)
  const readTop = reading.length ? Math.min(...reading.map((p) => p.y - p.top)) : h * 2
  const mask = s.texture(1, 1)
  mask.from(c.canvas)
  const rect = [x / w, y / h, width / w, height / h]
  const first = pieces[0]
  const nozzle = [(first.x + first.w * 0.15) / w, (first.y - first.top * 0.5) / h]
  const result: Stamp = {
    mask,
    rect,
    nozzle,
    tick,
    quietY: readTop / h,
    total: -1,
    step: 0,
    radius: [(area.w * 0.59) / w, (area.h * 0.68) / h],
  }
  if (small) return result

  // Scan a reduced print once. A second stratum puts pigment on the cut edges.
  const k = Math.min(1, 630 / width, 420 / height)
  const nx = Math.ceil(width * k),
    ny = Math.ceil(height * k)
  scratch.canvas.width = nx
  scratch.canvas.height = ny
  scratch.drawImage(c.canvas, 0, 0, nx, ny)
  const data = scratch.getImageData(0, 0, nx, ny).data
  const cuts = new Uint8Array(nx * ny)
  // Letter order is only needed for the wind that peels a line off in sequence.
  for (const [j, p] of order.entries()) {
    const x0 = Math.max(0, Math.floor((p.x - x - 2) * k))
    const x1 = Math.min(nx, Math.ceil((p.x + p.w - x + 2) * k))
    const y1 = Math.min(ny, Math.ceil((p.y + p.bottom * p.sy - y + 2) * k))
    for (let row = Math.max(0, Math.floor((p.y - p.top - y - 2) * k)); row < y1; row++) {
      cuts.fill((j * 255) / order.length, row * nx + x0, row * nx + x1)
    }
  }
  const cells = new Uint32Array(nx * ny)
  let n = 0,
    edges = cells.length
  const cut = new Uint32Array(nx * ny)
  const limit = Math.min(ny, Math.floor((readTop - y) * k)) * nx
  for (let i = 0; i < limit; i++) {
    if (data[i * 4 + 3] < 72) continue
    cells[n++] = i
    if (
      data[(i - nx) * 4 + 3] < 72 ||
      data[(i + nx) * 4 + 3] < 72 ||
      data[(i - 1) * 4 + 3] < 72 ||
      data[(i + 1) * 4 + 3] < 72
    )
      cut[--edges] = i
  }
  const total = Math.max(1, Math.ceil(n / 0.82))
  const rows = Math.ceil(total / 512)
  // xy position, signed onset (negative on top edges), letter index + hold.
  const buf = new Float32Array(512 * rows * 4)
  for (let j = 0; j < total; j++) {
    const i =
      j < n ? cells[j] : (cut[edges + Math.floor(((j - n) * (cells.length - edges)) / (total - n))] ?? 0)
    const delay = data[4 * i]
    buf[j * 4] = (x + (((i % nx) + 0.5) * width) / nx) / w
    buf[j * 4 + 1] = (y + ((Math.floor(i / nx) + 0.5) * height) / ny) / h
    buf[j * 4 + 2] = (1 + onsets[delay]) * (data[4 * (i - nx) + 3] < 72 ? -1 : 1)
    buf[j * 4 + 3] = cuts[i] + durations[delay]
  }
  result.map = s.texture(512, rows, { format: 'rgba32f', data: buf, filter: 'nearest' })
  result.total = total
  result.step = 1 / k
  return result
}

export function open(canvas: HTMLCanvasElement): LookView {
  const s = screen(canvas),
    { gl } = s
  const points = s.program(pointFragment, pointVertex),
    face = s.program(faceFragment, faceVertex)
  const scratch = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
  const empty = s.texture(1, 1)
  const cache = new Map<DustLine, Stamp>()
  let list: Cue[] = [],
    seed: number,
    modes: number[],
    dimensions: string
  function clear() {
    for (const item of cache.values()) {
      item.mask.free()
      item.map?.free()
    }
    cache.clear()
  }
  return {
    song(record) {
      clear()
      list = record ? sequence(record) : []
      seed = record?.seed ?? 0
      modes = [1 + Math.floor(rand(seed, 1) * 3), 4 + Math.floor(rand(seed, 2) * 3)]
    },
    draw({ w, h, box, ink, wild, levels, t, still }) {
      if (s.lost) return
      const index = Math.max(
        0,
        list.findLastIndex((l) => t >= l.t),
      )
      const l = list[index],
        next = list[index + 1]
      const pair = ink[l?.colour ?? 0]
      const ground = rgb(pair.ground),
        dye = rgb(pair.type)
      const contrast = ink.filter((i) => i.type !== pair.type)
      const accent = rgb(contrast[seed % contrast.length]?.ground ?? pair.type)
      const backing = accent.map((x, i) => mix(x, dye[i], 0.38))
      s.bind()
      gl.clearColor(...ground, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (!l) return
      const key = [w, h, box.y, box.h].join(',')
      if (dimensions !== key) {
        clear()
        dimensions = key
      }
      function get(line: DustLine, area: Box) {
        if (!cache.has(line)) cache.set(line, stamp(s, scratch, line, area, w, h))
        const item = cache.get(line)!
        cache.delete(line)
        cache.set(line, item)
        return item
      }
      function lead(line: Cue) {
        return get(line, line.room ? { ...box, h: box.h * (0.955 - line.room) } : box)
      }
      const flight = next && !still ? clamp(1 - (l.until - t) / l.flight) : 0
      const a = lead(l),
        b = flight ? lead(next) : a
      const count = Math.min(maxGrains, Math.ceil(w * h * 0.36))
      const voices = l.voices.filter((v) => v.t <= t && v.end > t)
      const common = {
        waiting: l.arrive,
        unpressed: !!l.aside,
        nextTurn: next?.turn ?? l.turn,
        quietY: Math.min(l.title ? 2 : a.quietY, voices.length ? (box.y + box.h * (1 - l.room)) / h : 2),
        size: [w, h],
        scale: Math.max(0.65, Math.min(w, h) / 1120),
        modes,
        seed: rand(seed) * 6,
        clock: still ? 0 : t,
        wild: wild + 8 * Math.max(0, wild - 0.5) ** 2,
        beat: levels.hit,
        treble: levels.high,
        turn: l.turn,
        dye,
        accent,
        ground,
        chorus: !!(l.hook || next?.hook),
        count,
      }
      function print(item: Stamp, line: DustLine, alpha: number, colour: number[]) {
        if (alpha <= 0) return
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
        const other = !!(line.aside || line.kind),
          unit = Math.min(w, h),
          fresh = (line.words ?? []).reduce((at, x) => (x.t <= t ? Math.max(at, x.t) : at), line.t) - line.t
        // They are blown off again as the voice stops.
        const gust = still || !line.kind ? 0 : smooth(1 - (line.end - t) / 0.16)
        face({
          loose: other
            ? [
                Math.max(1.7, unit * 0.0031),
                unit * (0.006 + 0.09 * gust),
                still ? 0 : unit * (0.1 + 0.16 * wild),
                still ? 0 : t * (0.7 + 1.6 * wild),
              ]
            : [0, 0, 0, 0],
          second: dye,
          span: [item.rect[2] * w, item.rect[3] * h],
          fresh,
          mask: item.mask,
          rect: item.rect,
          tick: item.tick,
          dye: colour,
          time: still ? 100 : t - line.t + 0.008,
          alpha: alpha * (1 - gust * gust),
        })
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        gl.disable(gl.BLEND)
      }
      if (!still || l.title) {
        points({
          ...common,
          oldInk: a.map ?? empty,
          newInk: b.map ?? empty,
          src: [a.total, a.step, ...(l.title ? a.radius : [t - l.t, 0])],
          dst: [b.total, b.step, next ? t - next.t : 0, flight],
          nozzle: b.nozzle,
          echo: false,
          leave: l.leave,
          arrive: next?.arrive ?? 0,
          life: l.life,
          nextLife: next?.life ?? 0,
        })
        gl.drawArrays(gl.POINTS, 0, count)
      }

      for (const v of voices) {
        const lane = (box.h * v.room) / v.lanes
        const area = { ...box, y: box.y + box.h * (1 - v.room) + lane * v.lane, h: lane }
        const e = get(v, inset(area, 0.96, 0.92))
        const answer = v.kind === 'answer'
        const u = answer ? clamp((t - v.t) / 0.29) : 1
        const grains = Math.floor(count * 0.15)
        if (!still) {
          points({
            ...common,
            oldInk: u < 1 ? (a.map ?? empty) : e.map!,
            newInk: e.map!,
            src: u < 1 ? [a.total, a.step, t - l.t, 0] : [e.total, e.step, t - v.t, 0],
            dst: [e.total, e.step, t - v.t, u < 1 ? u : 0],
            nozzle: e.nozzle,
            echo: true,
            count: grains,
            quietY: area.y / h,
            leave: 1,
            arrive: 5,
            life: 0,
            nextLife: 0,
          })
          gl.drawArrays(gl.POINTS, 0, grains)
        }
        print(e, v, 1, backing)
      }
      const singing = clamp((l.end - l.until + 0.26) / 0.26)
      print(
        a,
        l,
        1 - smooth((flight - 0.18 - 0.23 * singing) / (0.52 - 0.18 * singing)),
        l.aside ? backing : dye,
      )
      if (flight && !voices.length && next.kind !== 'before')
        print(b, next, smooth((flight - 0.71) / 0.29), next.aside ? backing : dye)
      while (cache.size > 4) {
        const [id, item] = cache.entries().next().value!
        item.mask.free()
        item.map?.free()
        cache.delete(id)
      }
    },
    close() {
      clear()
      s.close()
    },
  }
}
