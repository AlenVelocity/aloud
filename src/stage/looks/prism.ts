import type { LookView, Ink, Piece } from './types.js'
import { openCast } from '../kinetic/cast.js'
import { ink, rgb, screen, shine, mix } from './kit.js'

// Prism: the type is printed in separate plates, and light pulls them apart.
// The 2D canvas under it holds masks, not a picture: the lead in red, small
// type in green, and in blue the second voice, which gets one plate of its own.

export const context = 'webgl2'

const fragment = `
in vec2 uv;
out vec4 result;
uniform sampler2D plate;
uniform vec3 paper,type,edge,foil,accent,night,solo,under;
uniform vec2 size,depth,slip,loose;
uniform vec3 vanish;
uniform vec4 cue;
uniform float light,wild,turn,clear;
uniform int field;
float noise(vec2 p){
  vec3 v=fract(p.xyx*.1031);
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float face(vec2 p){return texture(plate,p).r;}
// Hard edges that stay one pixel soft at any size.
float cut(float x){float w=fwidth(x);return smoothstep(-w,w,x);}
mat2 rot(float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c);}

// Five prints for the paper. Each one is flat and has the same two inks.
float print_(vec2 p,float t,float hold,float hit,float reply){
  float push=.35+hold+.5*hit;
  if(field==1){
    // Rays from a point that wanders.
    vec2 q=p-vec2(.62*cos(turn),.34*sin(turn));
    float a=atan(q.y,q.x)*8./3.14159+t*.35+push*.35*sin(length(q)*9.-t*2.);
    return cut(abs(fract(a)-.5)-.25);
  }
  if(field==2){
    // Halftone that swells towards one side.
    vec2 g=rot(.6+turn)*p*17.;
    float far=.5+.5*dot(p,vec2(cos(turn+t*.2),sin(turn+t*.2)));
    float r=.12+.5*far*(.45+.5*push)+.07*sin(t*1.7+g.x*.3);
    return cut(r-length(fract(g)-.5)*1.02);
  }
  if(field==3){
    // Stripes with a bend running through them.
    vec2 q=rot(turn)*p;
    q.y+=(.05+.1*push)*sin(q.x*5.-t*1.6);
    return cut(abs(fract(q.y*6.-t*.22)-.5)-.24);
  }
  if(field==4){
    // Checks on a bulge.
    vec2 q=rot(turn*.5)*p;
    q*=1.-.34*push*exp(-3.*dot(q,q));
    q=q*4.6+vec2(t*.23,0.);
    vec2 c=fract(q)-.5;
    return cut(c.x*c.y);
  }
  float v=length((p+.3*vec2(cos(turn),.5*sin(turn)))*(1.+.12*sin(p.y*7.+t)))+.05*sin(12.*length(p)-t*2.)*push;
  return cut(abs(fract(5.*v-t*.5)-.5)-.25);
}

void main(){
  vec2 at=vec2(uv.x,uv.y),aspect=vec2(size.x/size.y,1.),p=(uv-.5)*aspect;
  float t=cue.x,hit=cue.y,hold=cue.z,reply=cue.w;
  float edgeways=smoothstep(.1,.9,length(p));
  float pattern=print_(p,t,hold,hit,reply);
  vec3 c=paper*(1.-.16*edgeways);
  c=mix(c,mix(night,paper,.45),pattern*(.17+.2*wild+.3*hold+.16*hit)*(.45+.55*edgeways));
  // The other singers light up the edge of the room.
  c=mix(c,foil,pattern*reply*.42*edgeways);

  // Every plate slides along the depth of the lettering, or towards a point.
  vec2 e=depth+(uv-vanish.xy)*vanish.z;
  // A refracted copy of the words far behind, in dots.
  float echo=face(uv-e*3.4-slip*.6),echo2=face(uv-e*2.5+slip*.4);
  vec2 grid=rot(.64)*gl_FragCoord.xy/(size.y*.0105);
  float dots=1.-smoothstep(.24,.36,length(fract(grid)-.5));
  c=mix(c,mix(accent,foil,.5),abs(echo-echo2)*dots*(.22+.4*hold+.3*hit));

  float jitter=noise(gl_FragCoord.xy)/14.;
  float shade=0.;
  for(int i=1;i<=14;i++) shade=max(shade,face(uv-e*(float(i)/14.-jitter*.4)));
  float far=face(uv-e-slip),mid=face(uv-e*.62+slip*vec2(-.7,.9)),near=face(uv-e*.26+slip*vec2(.4,-1.)),rim=face(uv+e*.2+slip*vec2(-.9,-.3));
  c=mix(c,night,.93*shade*(1.-min(1.,length(slip)*6.)));
  c=mix(c,accent,far*.96);
  c=mix(c,foil,mid*.96);
  c=mix(c,night,near*.97);
  c=mix(c,edge,rim*.97);
  // The second voice is one flat colour, printed as a screen of dots over a
  // darker plate. The two come in from either side and slide into register.
  vec4 now=texture(plate,uv);
  float drop=0.;
  for(int i=1;i<=6;i++) drop=max(drop,texture(plate,uv-loose*float(i)/6.).b);
  c=mix(c,under,drop);
  c=mix(c,type,texture(plate,uv+loose*.55).b*(1.-now.b)*clear);
  vec2 cell=rot(.42)*gl_FragCoord.xy/(size.y*.0092);
  float tint=.5+.5*sin(dot(p,vec2(cos(turn),sin(turn)))*5.+t*1.1);
  float screen_=smoothstep(.08,-.08,length(fract(cell)-.5)-mix(.0,.4,tint));
  c=mix(c,mix(solo,mix(solo,under,.34),screen_),now.b);
  c=mix(c,type,now.g);
  c=mix(c,type,now.r);
  result=vec4(c+(noise(gl_FragCoord.xy+17.)-.5)*.022,1.);
}`

const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]))
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [shine(a), shine(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
const bright = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]

// A plate only shows if it differs from both the paper and the letters.
function inksFor(ink: Ink[], i: number) {
  const paper = rgb(ink[i].ground),
    type = rgb(ink[i].type),
    all = [1, 2].map((j) => rgb(ink[(i + j) % 3].ground))
  const night = paper.map((v, k) => 0.7 * [0.055, 0.04, 0.115][k] + 0.1 * v)
  const light = bright(paper) > 0.5,
    gold = light ? [1, 0.97, 0.89] : [1, 0.84, 0.42]
  const usable = (c: number[]) => apart(c, paper) > 0.3 && apart(c, type) > 0.3
  const pool = [
    ...all.filter(usable),
    light ? [0.22, 0.97, 0.89] : gold,
    light ? [1, 0.36, 0.2] : [0.2, 0.82, 0.86],
  ].filter(usable)
  // The second voice takes a colour of the cover that reads on this paper, or
  // the best there is, pushed towards the letters until it reads as well as they need to.
  const best = [...pool].sort((a, b) => contrast(b, paper) - contrast(a, paper))
  let solo = best.find((c) => all.some((a) => a === c) && contrast(c, paper) > 2.8) ?? best[0] ?? gold
  for (let n = 0; n < 12 && contrast(solo, paper) < 4; n++) solo = solo.map((v, k) => mix(v, type[k], 0.15))
  return {
    paper,
    type,
    night,
    light,
    solo,
    under: night,
    edge: usable(gold) || light ? gold : pool[0],
    foil: pool[0] ?? type,
    accent: pool[1] ?? night,
  }
}

export function open(canvas: HTMLCanvasElement): LookView {
  const view = screen(canvas),
    plates = new OffscreenCanvas(8, 8),
    ctx = plates.getContext('2d', { alpha: false })!
  const cast = openCast(ctx),
    print = view.program(fragment),
    plate = view.texture(1, 1)
  const pen = {
    lead(p: Piece) {
      ctx.fillStyle = '#f00'
      ink(ctx, p)
    },
    flat(p: Piece) {
      ctx.fillStyle = '#0f0'
      ink(ctx, p)
    },
    voice(p: Piece) {
      ctx.fillStyle = '#00f'
      ink(ctx, p)
    },
  }
  return {
    song: cast.song,
    draw(frame) {
      const { w, h, t, wild, still } = frame
      if (view.lost) return
      if (plates.width !== w || plates.height !== h) {
        plates.width = w
        plates.height = h
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'
      const state = cast.draw(frame, pen)
      plate.from(plates)
      const i = cast.colour(frame),
        {
          hit = 0,
          hold = 0,
          reply = 0,
          pop = 0,
          slip = 0,
          angle = 0,
          light = [0, 0, 0],
          field = 0,
          age = 0,
          rows = 1,
        } = state || {}
      // Tall lines stand closer together, so they get less depth.
      const tilt = still
          ? 0
          : Math.min(1, 1.9 / rows) *
            (0.004 + 0.018 * wild + 0.04 * wild * wild) *
            (1 + 1.5 * hold + 1.7 * hit),
        short = h / w
      const step = still ? [0.008, -0.012] : [light[0] * tilt * short, -light[1] * tilt]
      const c = inksFor(frame.ink, i)
      view.bind()
      print({
        plate,
        ...c,
        light: Number(c.light),
        size: [w, h],
        depth: step,
        // Which way the second plate is off by, and how far it still has to go.
        loose: [
          Math.cos(angle + 0.9) * (0.009 + 0.05 * (0.5 + wild) * pop) * short,
          -Math.abs(Math.sin(angle + 0.9) * 0.3 + 0.7) * (0.009 + 0.012 * pop),
        ].map((v) => (still ? Math.sign(v) * Math.min(Math.abs(v), 0.009) : v)),
        clear: still ? 0 : Math.min(1, pop * 4),
        wild,
        field,
        turn: angle,
        // Clamp the fan so a long note never throws the colours off the page.
        slip: [Math.cos(angle * 1.7) * slip * 0.16 * short, Math.sin(angle * 1.7) * slip * 0.16],
        vanish: [
          0.5 + 0.22 * Math.cos(angle),
          0.5 + 0.3 * Math.sin(angle),
          still ? 0 : Math.min(0.3, light[2] * tilt * 4.2 * Math.min(1, age * 5 + 0.25)),
        ],
        cue: [still ? 0 : t, hit, hold, reply],
      })
      view.fill()
    },
    close() {
      view.close()
    },
  }
}
