import type { Target } from './gpu.js'
import type { LookView, LookFrame } from './types.js'
import { screen, rand, rgb, mix, smooth } from './kit.js'

// No past samples exist on a seek. Rebuild 1.2 seconds of paint before applying the current hit.
const primingSteps = 36
const envelopeHz = 30
interface Movement {
  force: number[]
  scale: number
  angle: number
  bend: number
  drift: number
  thickness: number
  energy: number
  contour: number
}
// Two pigments ride the same current. One sets quickly, the other
// remembers the path the brush took through the paint.

export const context = 'webgl2'

// Each movement picks a sparse sum of forces. Keep the same two main
// terms throughout a record, turning the others on and off around them.
function preset(seed: number) {
  const r = (i: number) => rand(seed, i)
  const family = r(0)
  const folds = family < 0.36 ? 0 : family < 0.54 ? 1 : family < 0.89 ? 3 + Math.floor(7 * r(1)) : -1
  const span = 12 + r(6) * 8
  const cache = new Map<number, Movement>()
  function movement(index: number) {
    if (cache.has(index)) return cache.get(index)!
    const roll = (n: number) => r(100 + index * 30 + n)
    const force = Array(8).fill(0)
    for (let i = 0; i < 4; i++) {
      let k = Math.floor(8 * (i < 2 ? r(10 + i) : roll(i)))
      while (force[k]) k = (k + 1) % 8
      force[k] = (0.45 + 0.65 * roll(i + 4)) * ((i < 2 ? r(13 + i) : roll(i + 8)) < 0.5 ? -1 : 1)
    }
    const strong = (index + (seed & 1)) & 1
    const m = {
      force,
      scale: 0.6 + roll(12) * 0.8,
      angle: roll(13) * 3.4,
      bend: roll(14) * 3,
      drift: roll(15),
      thickness: roll(16),
      energy: 0.15 + 0.35 * roll(17) + 0.5 * strong,
      contour: strong,
    }
    if (cache.size > 4) cache.clear()
    cache.set(index, m)
    return m
  }
  return {
    folds,
    phase: r(5) * 31,
    brush: Math.floor(r(2) * 4),
    lobes: 3 + Math.floor(r(7) * 7),
    finish: r(3),
    reverse: r(4) > 0.5,
    scale: 0.8 + 0.45 * r(8),
    at(t: number) {
      const x = Math.max(0, t) / span + 0.19,
        n = Math.floor(x)
      const a = movement(n),
        b = movement(n + 1),
        f = smooth((x - n - 0.5) * 2)
      if (f === 0) return a
      const tween = (k: Exclude<keyof Movement, 'force'>) => mix(a[k], b[k], f)
      return {
        force: a.force.map((v, i) => mix(v, b.force[i], f)),
        scale: tween('scale'),
        angle: tween('angle'),
        bend: tween('bend'),
        drift: tween('drift'),
        thickness: tween('thickness'),
        energy: tween('energy'),
        contour: tween('contour'),
      }
    },
  }
}

const advect = `
in vec2 uv;
out vec4 result;
uniform sampler2D field;
uniform vec2 extent;
uniform bool start;
uniform vec4 force, wave;
uniform float t, dt, tempo, vigor, scale, thrust, twist, treble, strike, angle, bend, lobes;
uniform int brush;
uniform float contour, peaks[32], offset;

vec2 perp(vec2 p){ return vec2(-p.y,p.x); }
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }

float imprint(int kind, vec2 b, float r){
  if(kind==0) return r-.24-.067*sin(.87*t);
  if(kind==1) return max(abs(b.x),abs(b.y))-.21-.058*sin(.75*t);
  if(kind==2) return length(abs(b)-vec2(.23,.12))-.104;
  return r-.28-.07*sin(lobes*atan(b.y,b.x+1e-7)+.83*t);
}

void main(){
  vec2 p=(uv-.5)*extent;
  vec2 c=.14*vec2(cos(.71*t),sin(.58*t));
  vec2 q=p-c;
  float r=length(q);
  vec2 u=rot(angle)*q;
  vec2 k=u*scale;
  vec2 h=sin(k.yx*6.+vec2(.6,-.76)*t);
  vec2 z=sin(k*10.+h*.9+vec2(-.55,.64)*t);
  // Zoom, spin, a vortex with a sliding core, and a folding wave.
  vec2 v=force.x*.28*q + force.y*.46*perp(q);
  v+=force.z*.31*perp(q)/(r*r+.072);
  v+=force.w*.24*perp(h)*cos(k*5.-t*.5);
  // Paired eddies, spiral, shear and standing waves.
  v+=wave.x*.25*perp(z)*cos(k*10.+.3*t);
  v+=wave.y*.30*perp(q)*sin(6.*log(.04+r)+t);
  v+=wave.z*.25*vec2(sin(u.y*7.+.6*t),.35);
  v+=wave.w*.23*vec2(h.x*z.y,h.y*z.x);
  v+=.085*vec2(z.y,-z.x)+.05*vec2(sin(.43*t),cos(.53*t));
  vec2 curl=cos(21.*k.yx+2.2*z.yx+vec2(.74,-.87)*t);
  v+=.083*perp(curl)+(.014+.014*treble)*perp(sin(46.*k.yx+2.*curl.yx-.6*t));
  vec2 memory=texture(field,uv).ba;
  vec2 current=start ? v : mix(v,memory,.62);
  current+=thrust*q/(.16+r) + twist*perp(q)*sin(11.*r+.7*t);
  vec4 old=texture(field,uv-current*(tempo*dt)/extent);

  // Lay down the broad ground, then pull a much narrower stroke through it.
  vec2 d=k*5.6+(1.23*h+.45*z)*min(1.,vigor);
  d+=.82*sin(d.yx*1.47+vec2(.41,-.55)*t);
  vec2 dye=sin(d+vec2(.72,-.63)*t+1.21*cos(d.yx-.43*t));
  dye=.73*dye+.34*cos(d.yx*.73+vec2(.5,.35)*t);
  dye+=(.12*curl+.06*sin(32.*k+2.*d+.9*t))*min(1.,vigor);
  float x=u.x*9.;
  float y=u.y+.22*sin(.78*t);
  float trace=y-(.094+bend*.046)*sin(x+t+.82*sin(x*1.4-.65*t));
  trace-=.033*sin(2.7*x-2.*t)+treble*.006*sin(7.*x+3.*t);
  // The peak envelope travels down both sides of the wave.
  float age=clamp(abs(u.x)*39.-offset,0.,30.99);
  int i=int(age);
  trace-=.16*mix(peaks[i],peaks[i+1],fract(age));
  float ribbon=exp(-620.*trace*trace);
  vec2 b=rot(.46*t)*q;
  float shape=mix(imprint(brush,b,r),imprint((brush+1)%4,b,r),contour);
  float mark=exp(-930.*shape*shape);
  vec2 paint=start ? dye : mix(old.rg,dye,1.-exp(-dt*vec2(.92,.63)*vigor));
  paint=mix(paint,vec2(.78,-.78)*cos(.91*t+vec2(.0,1.9)),1.-exp(-dt*5.*vigor*ribbon));
  paint=mix(paint,vec2(-.88,.93),1.-exp(-dt*mark*(vigor+strike)));
  vec2 flow=start ? v : mix(old.ba,v,1.-exp(-dt*3.9));
  result=vec4(paint,flow);
}`

const relief = `
in vec2 uv;
out vec4 result;
uniform sampler2D field;
uniform vec2 ratio,extent;
uniform vec3 a,b,c;
uniform float folds,zoom,depth,veins,phase,finish,spin,warp,frenzy;
const float PI=3.14159265;

vec2 sampleAt(vec2 p){ return texture(field,p).rg; }
void main(){
  vec2 p=(uv-.5)*ratio;
  if(folds>1.){
    float wedge=PI/folds;
    float angle=atan(p.y,p.x+1e-7)+spin+warp*log(length(p)+.1);
    float theta=abs(mod(angle+wedge,2.*wedge)-wedge)-wedge*.5;
    p=length(p)*vec2(cos(theta),sin(theta));
    p.x-=.24*length(ratio);
    p.y*=sqrt(folds*.61);
  } else if(folds==1.) p.x=abs(p.x)-ratio.x*.25;
  else if(folds<0.) p=abs(mod(p+.48,.96)-.48)-.24;
  // The moving surface bends its own reflection at high intensities.
  vec2 st=.5+p*zoom/extent;
  st+=frenzy*texture(field,st).ba/extent;
  vec2 f=sampleAt(st);
  vec2 e=vec2(.003,0.);
  vec2 dx=sampleAt(st+e.xy)-sampleAt(st-e.xy);
  vec2 dy=sampleAt(st+e.yx)-sampleAt(st-e.yx);
  vec2 grad=vec2(dx.x,dy.x)+.24*vec2(dx.y,dy.y);
  float band=(f.x+.24*f.y)*veins+phase;
  float lacquer=smoothstep(.32,.85,finish);
  float stone=1.-smoothstep(.12,.53,finish);
  float w=cos(6.28318*band);
  float aa=min(.5,fwidth(band)*2.);
  float ledge=smoothstep(-.14-aa,.09+aa,w);
  float bevel=smoothstep(-.53,.1,w)*(1.-smoothstep(.1,.68,w));
  float ridge=1.-smoothstep(.04,.15+aa,abs(w+.24));
  float vein=sin(6.28318*(band*4.+f.y+.08*sin(band*42.)));
  float rind=smoothstep(-1.,-.35,w)*(1.-ledge);
  // Thread a seam through the dark side of each layer. Fade the
  // tightest contours where the current packs them inside one pixel.
  float fine=sin(6.28318*(band*11.+2.*f.y));
  float silk=(1.-smoothstep(.02,.1,aa))*fine;
  vec3 dark=.095*c+.026*a;
  vec3 base=mix(dark,a,smoothstep(-.62,.18,f.x));
  base=mix(base,b,smoothstep(.24,.87,f.x+.43*f.y));
  vec3 inlay=mix(c,b,smoothstep(-.23,.52,f.y));
  inlay=mix(inlay,mix(b,a,smoothstep(-.28,.16,f.y)),stone);
  base=mix(base,mix(dark,c,smoothstep(-.64,.47,f.x)),stone*.71);
  vec3 pigment=mix(base,inlay,ledge);
  pigment=mix(vec3(dot(pigment,vec3(.25,.58,.17))),pigment,1.17+.25*stone);
  pigment=mix(pigment,dark,(.96-.6*stone)*rind);
  pigment=mix(pigment,b,rind*smoothstep(.54,.92,vein)*.82);
  pigment=mix(pigment,vec3(1.,.91,.67),ridge*(.42+.45*finish));
  pigment*=1.+(.11+.12*stone)*vein+.065*silk;
  float slope=.64+.52*lacquer+vein*.36+silk*.13+sin(25.*f.y)*.16;
  slope-=(1.6+stone*4.)*bevel*sin(6.28318*band);
  vec3 n=normalize(vec3(-grad*depth*slope,1.));
  vec3 l=normalize(vec3(-.68,.71,.55));
  float shade=dot(n,l);
  float shine=max(0.,dot(n,normalize(l+vec3(0.,0.,1.))));
  vec2 ray=vec2(-.009,.012);
  vec2 neighbour=sampleAt(st+ray);
  float lip=cos(6.28318*((neighbour.x+.24*neighbour.y)*veins+phase));
  float shadow=neighbour.x-f.x+.18*(lip-w);
  shadow=max(shadow,.6*(sampleAt(st+ray*2.5).x-f.x));
  float ao=1.-.58*smoothstep(.0,.41,shadow);
  vec3 col=pigment*(.64+.64*shade)*ao;
  col+=mix(a,vec3(1.),.81)*(.16*pow(shine,10.)+(.21+.56*finish)*pow(shine,89.));
  col+=.26*b*pow(1.-n.z,2.);
  col+=lacquer*mix(b,vec3(1.),.65)*.34*smoothstep(.54,.9,-n.x)*smoothstep(.3,.7,n.y+.46);
  col=(col-.24)*1.08+.24;
  result=vec4(col,1.);
}`

function breath(t: number) {
  return {
    bass: 0.29 + 0.18 * Math.sin(t * 1.42),
    mid: 0.34 + 0.16 * Math.sin(t * 0.92),
    high: 0.24 + 0.13 * Math.cos(t * 1.73),
    hit: Math.max(0, Math.sin(t * 1.94)) ** 8 * 0.44,
  }
}

export function open(canvas: HTMLCanvasElement): LookView {
  // A frozen frame must survive presentation without another draw call.
  const gpu = screen(canvas, { preserveDrawingBuffer: true })
  const step = gpu.program(advect),
    paint = gpu.program(relief)
  const peaks = new Float32Array(32)
  let front: Target | null,
    back: Target | null,
    look: ReturnType<typeof preset> | null,
    frozen: boolean | null,
    width: number | null,
    height: number | null

  function draw({ w, h, cut, t, dt, ink, levels, wild, still }: LookFrame) {
    if (!look || !w || !h || gpu.lost) return
    const short = Math.min(w, h)
    const ratio = [w / short, h / short]
    const { folds, phase, brush, lobes, finish, reverse } = look
    // Leave paint beyond the frame so returning eddies don't drag in the edge.
    const extent = folds > 1 ? [Math.hypot(...ratio) * 0.65, 1.35] : ratio.map((x) => x + 0.22)
    const resize = width !== w || height !== h
    if (resize || !front || !back) {
      width = w
      height = h
      front?.free()
      back?.free()
      const res = Math.min(short, 680, 1400 / Math.max(...extent))
      const layer = () =>
        gpu.target(Math.ceil(extent[0] * res), Math.ceil(extent[1] * res), {
          format: 'rgba16f',
          wrap: 'mirror',
        })
      front = layer()
      back = layer()
    }
    const reset = resize || cut || frozen !== still
    if (still && frozen && !resize) return
    frozen = still

    // Keep a second of actual levels at a fixed sample rate, independent of FPS.
    const tick = t * envelopeHz
    const samples = Math.floor(tick) - Math.floor((t - dt) * envelopeHz)
    if (reset) peaks.fill(0)
    else if (samples > 0) {
      peaks.copyWithin(samples, 0)
      peaks.fill(levels.live ? levels.level - 0.4 : 0, 0, samples)
    }

    // On a cut there is no audio history. Prime the field on song time,
    // then land the current beat exactly once, on the last step.
    const current = look.at(t)
    const count = reset ? primingSteps : Math.ceil(dt * 60 - 1e-6)
    const delta = reset ? 1 / 30 : dt / Math.max(count, 1)
    for (let i = 0; i < count; i++) {
      const time = t - (count - i - 1) * delta
      const { force, scale, angle, bend, energy, contour } = i === count - 1 ? current : look.at(time)
      const live = levels.live && (!reset || i === count - 1)
      const { bass, mid, high, hit } = live ? levels : breath(time + phase)
      back.bind()
      step({
        field: front,
        extent,
        start: reset && !i,
        dt: delta,
        t: time + phase,
        force: force.slice(0, 4),
        wave: force.slice(4),
        tempo: (0.16 + 1.46 * wild) * (0.44 + energy * 0.94),
        scale: scale * look.scale * (0.68 + 0.64 * wild),
        angle,
        bend,
        lobes,
        brush,
        contour,
        peaks,
        offset: tick - Math.floor(tick),
        thrust: bass * 0.38,
        twist: mid * 0.76,
        treble: high * 3,
        vigor: 0.35 + wild * 1.3,
        strike: hit * (3 + 33 * wild),
      })
      gpu.fill()
      ;[front, back] = [back, front]
    }
    const { drift, thickness, energy } = current
    const [a, b, c] = ink.map(({ ground }) => rgb(ground))
    gpu.bind()
    paint({
      field: front,
      ratio,
      extent,
      folds,
      a: reverse ? c : a,
      b,
      c: reverse ? a : c,
      spin: 0.1 * (t + phase),
      zoom: 0.85 + 0.15 * drift,
      finish,
      depth: 5 + 7 * thickness,
      warp: (0.5 - thickness) * 1.8 * (0.44 + wild),
      frenzy: 0.095 * wild ** 3 * (0.34 + energy),
      phase: 0.2 * Math.sin((t + phase) * 0.34) + drift,
      veins: 0.78 + wild * 1.7 + energy * 0.52,
    })
    gpu.fill()
  }
  return {
    song(record) {
      look = record && preset(record.seed)
      front?.free()
      back?.free()
      front = back = width = height = frozen = null
      peaks.fill(0)
    },
    draw,
    close() {
      gpu.close()
    },
  }
}
