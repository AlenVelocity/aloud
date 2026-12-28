import type { Target } from './gpu.js'
import type { LookView, LookRecord } from './types.js'
import { rgb, screen, clamp } from './kit.js'

// Neon: Iris, Slipstream and Silk. Lines of light over black, each frame drawn
// through the one before it.

export const context = 'webgl2'
const SCENES = ['iris', 'slipstream', 'silk']

const field = `
in vec2 uv;
out vec4 result;
uniform sampler2D trail, levels;
uniform vec3 a, b, c, weights;
uniform vec2 size;
uniform float t, amp, hit, drive, stepTime, symmetry;

mat2 turn(float x){float s=sin(x),c=cos(x);return mat2(c,s,-s,c);}
float hash(vec2 p){
  vec3 v=fract(p.xyx*.1031);
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
vec3 tint(float x){
  vec3 m=.5+.5*cos(x+vec3(0.,2.094,4.189));
  return (a*m.x+b*m.y+c*m.z)/1.5;
}
float level(float x){return texture(levels,vec2(clamp(x,0.,1.),.5)).r;}
float laser(float x,float w) {x/=w;return 1./(1.+x*x);}
void main(){
  vec2 ratio=size/min(size.x,size.y);
  vec2 p=(uv-.5)*ratio;
  float r=length(p);
  float theta=atan(p.y,p.x);
  float phase=theta*symmetry+t*.52+drive*sin(7.*r-1.3*t);
  vec3 light=vec3(0.);
  float memory=level(abs(sin(2.*theta+.12*t))*.9);
  float breath=.28*amp+.13*hit;
  // Radial filaments. A ring of the peak history folds in and out of itself.
  if(weights.x>.0){
    float petals=cos(phase);
    float ring=.26+.056*sin(.73*t)+drive*(.046*memory+.089*breath);
    float bend=(.35+.65*drive)*(.1*sin(phase+sin(t*.64))+.052*cos(phase*2.-.43*t));
    float arc=r-ring-bend*(.65+.35*petals);
    float veins=sin(phase*3.+t*.73+r*15.);
    float dye=theta*3.+sin(phase)+t*.41+veins*.38;
    vec3 core=tint(dye);
    vec3 halo=tint(dye+2.4);
    vec3 iris=core*(1.25*laser(arc,.007)+.29*laser(arc,.055));
    iris+=halo*(.81*laser(arc+.049*veins,.003)+.32*laser(arc-.066*petals,.008));
    iris+=.64*laser(arc,.0018)*vec3(1.);
    iris+=core*.28*laser(r-.15-.027*veins-.054*breath,.003);
    light+=iris*weights.x;
  }
  // Polar space becomes a deep, twisting tunnel with inlaid light rails.
  if(weights.y>.0){
    vec2 q=p+vec2(.105*sin(t*.57),.078*cos(t*.7))*exp(-2.*r);
    float d=max(.008,length(q));
    float z=-log(d)*1.95+t*.83;
    float angle=atan(q.y,q.x);
    float spin=angle+z*.35+.42*drive*sin(.82*z-t*.71);
    float facet=cos(6.*spin);
    float grid=z+facet*.18+drive*(.15*sin(3.*angle+z*2.+t)+level(min(1.,d))*.23);
    float rim=abs(fract(grid)-.5);
    float rail=abs(sin(6.*spin+.45*sin(z*3.)));
    float fog=smoothstep(.022,.16,d);
    vec3 tunnel=tint(spin*2.+t*.65+z)*(.22*laser(rim,.15)+1.38*laser(rim,.022+breath*.028));
    tunnel+=tint(1.7*grid)*(.53*laser(rail,.066)+.12*laser(rail,.31));
    tunnel+=.65*laser(rim,.008)*laser(rail,.47);
    light+=tunnel*fog*weights.y;
  }
  // A bundle of caustic ribbons swept through a rotating saddle.
  if(weights.z>.0){
    vec2 q=turn(.28*sin(.4*t)-.23)*p;
    float x=q.x;
    float k=level(abs(sin(x*2.2+.25*t)));
    float centre=(.3+.7*drive)*(.154*sin(4.2*x+t*.77)+.11*sin(2.7*x-t*.7))+.08*drive*(k-.4);
    float width=(.17+.13*amp)*(.35+.65*drive)*sin(x*4.7-.76*t);
    vec3 silk=vec3(0.);
    for(int i=0;i<11;i++){
      float f=float(i)*.2-1.;
      float y=centre+f*width+.064*sin(7.*x+f*3.+t)+.037*f*cos(t*1.3+x*12.);
      float delta=q.y-y;
      vec3 ink=tint(f*2.65-x*3.+t*.85);
      silk+=ink*(.44*laser(delta,.003)+.067*laser(delta,.037));
    }
    light+=silk*weights.z;
  }
  // Pull the last frame through a different flow for each scene.
  float dt=clamp(stepTime,0.,.06);
  float twist=.24*sin(8.*r-t)+.21*weights.y+.075*cos(phase);
  vec2 prev=turn(twist*dt)*p*(1.-dt*(.27+breath+.34*weights.y));
  prev.y+=dt*.066*sin(p.x*9.+t);
  vec2 coord=prev/ratio+.5;
  vec2 split=p*dt*.11;
  vec3 old=vec3(texture(trail,coord+split).r,texture(trail,coord).g,texture(trail,coord-split).b);
  old*=step(.00001,dt)*exp(-dt*2.65);
  vec3 radiance=1.-exp(-light*(1.6+amp+.43*hit));
  vec3 col=max(radiance,old)+.1*radiance*old;
  col+=.018*tint(theta+2.*r)*exp(-r*2.);
  col+=.012*(hash(gl_FragCoord.xy)-.5);
  result=vec4(col,1.);
}`

export function open(canvas: HTMLCanvasElement, scene = 'iris'): LookView {
  const view = screen(canvas),
    { gl } = view,
    paint = view.program(field)
  const show = view.program(
    'in vec2 uv;out vec4 c;uniform sampler2D from;void main(){c=vec4(texture(from,uv).rgb,1.);}',
  )
  const history = new Uint8Array(64),
    levels = view.texture(64, 1, { format: 'r8' })
  let pair: Target[] | undefined, record: LookRecord | null
  return {
    song(r) {
      record = r
      history.fill(0)
    },
    draw({ t, dt, cut, w, h, ink, still, levels: sound, wild }) {
      if (view.lost) return
      if (pair?.[0].w !== w || pair[0].h !== h) {
        pair?.forEach((p) => p.free())
        pair = [view.target(w, h), view.target(w, h)]
        cut = true
      }
      if (cut) history.fill(0)
      if (dt || cut) {
        history.copyWithin(1, 0, -1)
        history[0] = 255 * clamp(sound.level)
      }
      const seed = record?.seed ?? 0
      gl.activeTexture(gl.TEXTURE15)
      gl.bindTexture(gl.TEXTURE_2D, levels.tex)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 1, gl.RED, gl.UNSIGNED_BYTE, history)
      const [a, b, c] = ink.map(({ ground }) => {
        const v = rgb(ground),
          low = Math.min(...v),
          span = Math.max(...v) - low
        // A colourless paper still has to give off light.
        return v.map((x) => 0.018 + (span < 0.06 ? x * 0.8 + 0.1 : ((x - low) / span) ** 1.55))
      })
      const [trail, next] = pair
      next.bind()
      paint({
        trail,
        levels,
        a,
        b,
        c,
        size: [w, h],
        weights: SCENES.map((s) => Number(s === scene)),
        symmetry: 5 + (seed % 6),
        t: (still ? 0 : t) + (seed % 73),
        stepTime: cut || still ? 0 : dt || 0.0001,
        amp: sound.level * (0.6 + 0.8 * wild),
        hit: sound.hit * (0.5 + wild),
        drive: 2 * wild,
      })
      view.fill()
      view.bind()
      show({ from: next })
      view.fill()
      if (dt || cut) pair.reverse()
    },
    close() {
      view.close()
    },
  }
}
