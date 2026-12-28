import type { CoverImage } from './types.js'
import type { LookView, LookRecord, LookFrame, Ink } from './types.js'
import { screen, rand, rgb, mix, smooth, clamp } from './kit.js'

// A stack of prints. All seven cuts meet on the same flat sheet.

export const context = 'webgl2'

const vertex = `
uniform sampler2D art;
uniform int cut, count;
uniform float amount, phase, time, axis, energy, bass, high, strike, zoom, roll;
uniform vec2 aspect, pan, tilt;
uniform bool shadow;
out vec3 projected;
out vec3 lightPos;
out float shade;
flat out int face;

const float PI = 3.14159265;
mat2 turn(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
const vec3 normals[6] = vec3[6](
  vec3(0,0,1),vec3(0,0,-1),vec3(-1,0,0),vec3(1,0,0),vec3(0,-1,0),vec3(0,1,0)
);
const vec2 corners[6] = vec2[6](vec2(0,0),vec2(1,0),vec2(1,1),vec2(0,0),vec2(1,1),vec2(0,1));
float spring(float x) {
  x = clamp(x,0.,1.);
  return smoothstep(0.,.64,x) - .08*sin(2.*PI*x)*sin(PI*x);
}

void main() {
  int i = gl_InstanceID;
  float n = float(count), k = float(i);
  vec2 corner = corners[gl_VertexID%6];
  face = gl_VertexID/6;
  // Front, back, and the four cut edges. Local z=0 is the printed side.
  vec3 q = vec3(corner,0);
  if (face==1) q = vec3(1.-corner.x,corner.y,-1.);
  if (face==2) q = vec3(0.,corner.y,corner.x-1.);
  if (face==3) q = vec3(1.,corner.y,-corner.x);
  if (face==4) q = vec3(corner.x,0.,corner.y-1.);
  if (face==5) q = vec3(corner.x,1.,-corner.y);
  mat2 orient = turn(axis);
  vec2 uv;
  float a = amount, weight = 1.;
  vec3 p, normal = normals[face];
  float occlusion = 1.;
  if (cut < 0) {
    // The next print down catches the shadows of the loose pieces.
    p = vec3((corner-.5)*aspect*3.,-.2-length(tilt)*.42-amount*.085);
    uv = p.xy/(1.+a*1.42)+.5;
  } else if (cut<=2) {
    float x = (k+q.x)/n-.5, y = q.y-.5, side = 1.-2.*mod(k,2.);
    uv = orient*vec2(x,y)+.5;
    p = vec3(x,y,.003*q.z);
    if (cut==0) {
      // Both leaves compute the very same ridge position.
      float angle = a*(.94+.06*bass+.12*sin(phase*13.));
      float ridge = side*(q.x-.5);
      p.x *= cos(angle);
      p.z += ridge*sin(angle)/n;
      normal.xz = turn(side*angle)*normal.xz;
      occlusion -= a*.34*(.5-ridge);
    } else if (cut==1) {
      // Wind around a moving spindle with the printed side facing out.
      float bend = max(.00001,a*6.12);
      float travel = (phase-.5)*a*1.24;
      float arc = (x+travel)*bend;
      float r = 1./bend + .003*q.z;
      p.x = r*sin(arc)-travel*(1.-a);
      float halfSine = sin(arc*.5);
      p.z = .12*a-2.*r*halfSine*halfSine + .003*q.z;
      normal.xz = turn(-arc)*normal.xz;
    } else {
      float band = (k+.5)/n;
      float wave = band*9. - phase*(9.+energy*13.);
      float snap = spring(.5+.5*sin(wave));
      p.y += a*(side*(.038+.13*snap+.032*strike)+.126*sin(wave*.74));
      p.z += a*(.048*side+.05*cos(wave)+.015*bass);
      mat2 hinge = turn(a*side*(.24+.42*snap+.11*high*sin(3.*k+time*9.)));
      vec2 pivot = vec2(band-.5,p.z-.003*q.z);
      p.xz = pivot + hinge*(p.xz-pivot);
      normal.xz = hinge*normal.xz;
    }
    p.xy = orient*p.xy;
    normal.xy = orient*normal.xy;
  } else if (cut<=4) {
    vec2 cell = vec2(i%count,i/count);
    vec2 centre = (cell+.5)/n-.5;
    vec2 pos = (cell+q.xy)/n-.5;
    uv = orient*pos+.5;
    p = vec3(pos,q.z*.003);
    if (cut==3) {
      // Offset adjacent teeth of the board a little along the wave.
      float teeth = mod(cell.x+cell.y,2.)-.5;
      float wave = (centre.x+centre.y*.58)*.67 + .2*teeth;
      float turns = 2.+floor(energy*1.5);
      float cycle = clamp(phase*(turns+1.3) - .65 - wave + .032*a*strike,0.,turns);
      float wobble = sin(13.*centre.y+time*5.);
      float angle = 2.*PI*spring((fract(cycle)-.09)/.82);
      angle += a*(.15*strike+.16*high*wobble)*cos(wave*14.);
      mat2 hinge = turn(angle);
      vec2 radius = vec2((q.x-.5)/n,p.z+.0015);
      p.xz = vec2(centre.x,-.0015)+hinge*radius;
      p.z += a*(.038+.016*bass)*sin(2.*PI*cycle);
      normal.xz = hinge*normal.xz;
    } else {
      // Sample the mip whose footprint is the top of this block.
      vec2 at = orient*centre+.5;
      float lod = log2(float(textureSize(art,0).x)/n);
      float value = dot(textureLod(art,at,lod).rgb,vec3(.24,.65,.11));
      float ripple = sin(22.*length(centre)-phase*17.);
      float height = a*((value-.34)*(.21+.075*bass)+.044*ripple);
      p.z += mix(-.13*a,height,1.+q.z);
      occlusion -= .18*a*(1.-value);
    }
    p.xy = orient*p.xy;
    normal.xy = orient*normal.xy;
  } else {
    // Four mitred boards per step. Adjacent mitres share a diagonal.
    float row = floor(k*.25);
    mat2 wall = turn(mod(k,4.)*.5*PI);
    float depth = row+1.-q.y;
    float radius = cut==6 ? .5*q.y : .5*exp2(-depth*.77);
    vec2 ray = wall*vec2(q.x*2.-1.,1.);
    p = vec3(ray*radius,0.);
    uv = p.xy+.5;
    if (cut==5) {
      float travel = a*(4.4+energy*3.8+.035*bass);
      float dist = depth-travel;
      p.xy *= exp2(.77*travel);
      float inset = exp2(-abs(dist)*.52);
      p.z = a*.19*inset;
      // Projective texture coordinates keep the print square on a trapezoid.
      weight = exp2((q.y-1.)*.77*a);
      uv = mix(uv,wall*(corner-.5)+.5,a);
      occlusion = 1.-a*(.55-.5*inset);
    }
  }
  projected = vec3(uv*weight,weight);
  if (cut>=0) {
    p.xz = turn(tilt.x)*p.xz;
    p.yz = turn(tilt.y)*p.yz;
    normal.xz = turn(tilt.x)*normal.xz;
    normal.yz = turn(tilt.y)*normal.yz;
    p.xy = turn(roll)*p.xy;
    normal.xy = turn(roll)*normal.xy;
  }
  shade = occlusion*(.51+.49*max(0.,dot(normal,vec3(-.49,.65,1.))));
  if (face>=2) shade *= .79+.38*q.z;
  lightPos = vec3((p.xy-p.z*vec2(-.49,.65))*.68+.5,.5-.6*p.z);
  float w = 1.-p.z*.88;
  gl_Position = shadow ? vec4(lightPos*2.-1.,1.) :
    vec4((p.xy-pan)*zoom*2./aspect,-.5*p.z,w);
}`

const fragment = `
uniform sampler2D art;
uniform highp sampler2DShadow map;
uniform vec3 back, stock;
uniform int cut, count;
uniform float amount, phase, axis, direction;
in vec3 projected;
uniform vec2 focus;
in vec3 lightPos;
in float shade;
flat in int face;
out vec4 result;
const float PI = 3.14159265;
mat2 turn(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
void main() {
  vec2 uv = projected.xy/projected.z;
  vec2 at = uv;
  if (cut==6) {
    // Slide the apex of a mirrored wedge onto the sheet.
    float arc = PI/float(count);
    float angle = axis+direction*phase*2.;
    vec2 origin = vec2(-.92/tan(.5*arc)*(1.-amount)*(1.-amount),0);
    vec2 d = turn(-angle)*(uv-.5)-origin;
    float theta = atan(d.y,d.x);
    float fold = arc*.5-abs(mod(theta+arc*.5,2.*arc)-arc);
    vec2 local = length(d)*vec2(cos(fold),sin(fold));
    at = turn(angle)*(local+origin)+.5+amount*(focus+.105*vec2(sin(phase*7.),cos(phase*5.)));
  }
  vec3 colour = face==0 ? texture(art,at).rgb : back;
  if (cut<0) colour = any(greaterThan(abs(uv-.5),vec2(.5))) ? stock : colour*.56;
  if (face>=2) colour = mix(colour,vec3(.99,.94,.82),.6);
  float light = texture(map,lightPos-vec3(0,0,.00028));
  if (cut<0 && any(greaterThan(abs(lightPos.xy-.5),vec2(.5)))) light = 1.;
  result = vec4(colour*shade*(.57+.43*light),1.);
}`

function substitute(seed: number, ink: Ink[]) {
  const c = new OffscreenCanvas(1536, 1536).getContext('2d')!
  c.scale(1536, 1536)
  c.translate(0.5, 0.5)
  c.rotate((Math.floor(rand(seed, 101) * 4) * Math.PI) / 2)
  c.fillStyle = ink[1].ground
  c.fillRect(-0.5, -0.5, 1, 1)
  const inks = [ink[0].ground, ink[0].type, ink[2].ground, ink[1].type]
  const steps = 4 + Math.floor(rand(seed, 102) * 5)
  for (let i = 0; i < steps; i++) {
    c.fillStyle = inks[i % 4]
    c.beginPath()
    c.arc(-0.32 + (i * 0.62) / steps, 0, 0.58 - (i * 0.36) / steps, 0, Math.PI * 2)
    c.fill()
  }
  c.fillStyle = ink[0].ground
  c.fillRect(-0.5, 0, 1, 0.5)
  c.rotate(Math.PI / 4)
  for (let i = 0; i < steps; i++) {
    c.fillStyle = inks[(i + 2) % 4]
    c.fillRect(-0.03, -0.39, 0.58, 0.78)
    c.scale(0.86, 0.86)
    c.rotate(-0.15)
  }
  return c.canvas
}

// A crease through empty sky makes a blank kaleidoscope. Aim its axis at
// a patch of high local contrast, with a preference for the centre.
function focalPoint(image: CoverImage) {
  const n = 24
  const c = new OffscreenCanvas(n, n).getContext('2d')!
  c.drawImage(image, 0, 0, n, n)
  const { data } = c.getImageData(0, 0, n, n)
  let best = 0,
    focus = [0, 0]
  for (let y = 2; y < n - 2; y++) {
    for (let x = 2; x < n - 2; x++) {
      const dx = (x + 0.5) / n - 0.5,
        dy = 0.5 - (y + 0.5) / n
      let contrast = 0
      for (let channel = 0; channel < 3; channel++) {
        const i = (y * n + x) * 4 + channel
        contrast += Math.abs(data[i - 4] - data[i + 4]) + Math.abs(data[i - 4 * n] - data[i + 4 * n])
      }
      const score = contrast / (1 + 22 * (dx * dx + dy * dy))
      if (score > best) {
        best = score
        focus = [dx, dy]
      }
    }
  }
  return focus
}

function motion({ t, w, h, wild, still, levels }: LookFrame, { seed, pace }: LookRecord) {
  const cycle = Math.floor(t / 60)
  const rest = 1.25 + 2.25 * (1 - wild) ** 2
  const slots = 4 + Math.floor(2 * wild + 8 * wild * wild)
  const at = clamp(((t % 60) - rest) / (60 - rest)) * slots
  const slot = Math.min(slots - 1, Math.floor(at))
  const index = slots * cycle + slot
  const pick = (j: number) => rand(seed, 40 * index + j)
  const order = [0, 1, 2, 3, 4, 5, 6]
  const group = Math.floor(index / 7)
  order.sort((a, b) => rand(seed, -group * 8 - a - 1) - rand(seed, -group * 8 - b - 1))
  const cut = order[index % 7]
  const direction = pick(1) < 0.5 ? -1 : 1
  const axis = (Math.floor(pick(2) * 4) * Math.PI) / 2
  const phase = still ? 0 : at - slot
  const away = Math.min(phase, 1 - phase)
  const amount = smooth(away * (cut === 6 ? 3.9 : cut === 5 ? 2 : 2.4))
  const beat = t / Math.max(0.4, Math.min(0.85, pace / 5))
  const pulse = (x: number) => Math.cos(Math.PI * x) ** 12
  const { bass, mid, high, hit } = levels.live
    ? levels
    : {
        bass: 0.2 + 0.6 * pulse(beat),
        mid: 0.4 + 0.25 * Math.sin(beat * 2),
        high: 0.15 + 0.5 * pulse(beat + 0.5),
        hit: pulse(beat),
      }
  // The falling side of a hit drives the recoil without storing beat history.
  const strike = Math.sqrt(hit) * Math.sin(hit * 4.3 - 1.35)
  const energy = wild * wild
  const rhythm = (0.24 + 0.76 * wild) * amount
  // Concertina, spindle, strips, flip board, relief, corridor, mirrors.
  const count = [
    4 + Math.floor(4 * pick(3) + 12 * energy),
    96,
    6 + Math.floor(6 * pick(3) + 27 * energy),
    5 + Math.floor(4 * pick(3) + 28 * energy),
    10 + Math.floor(9 * pick(3) + 27 * energy),
    32,
    3 + Math.floor(4 * pick(3) + 3 * energy),
  ][cut]
  // The two sides of a cut share exactly one camera keyframe.
  const ramp = smooth(phase)
  const joint = (j: number) => mix(pick(j), pick(j + 40), ramp) - 0.5
  const close = still ? 0 : smooth(Math.min(at, slots - at) * 2.6)
  const aspect = [w / Math.min(w, h), h / Math.min(w, h)]
  const base = Math.max(...aspect)
  const zoom = mix(0.93, base * (1.05 + joint(4) * 0.28), close)
  const tilt = [0.13, 0.05, 0.19, 0.16, 0.47, 0, 0.04][cut] * amount
  return {
    cut,
    phase,
    count,
    amount,
    axis,
    direction,
    aspect,
    time: t,
    energy,
    bass: bass * (0.3 + wild),
    high,
    strike: strike * (0.25 + wild),
    zoom: zoom * (1 + amount * [0.24, 0.22, -0.08, -0.1, 0.04, 0, 0.12][cut] + 0.019 * rhythm * bass),
    roll: close * joint(5) * 0.34 + direction * amount * (0.22 + mid * 0.16 + 0.18 * wild),
    tilt: [direction * tilt, tilt * Math.sin(phase * 5 + pick(6) * 6)],
    pan: [close * joint(7) * 0.13, close * joint(8) * 0.19],
  }
}

export function open(canvas: HTMLCanvasElement): LookView {
  const kit = screen(canvas, { antialias: true })
  const { gl } = kit
  const depth = kit.program('void main(){}', vertex)
  const print = kit.program(fragment, vertex)
  const art = kit.texture(1, 1, { wrap: 'mirror' })
  gl.bindTexture(gl.TEXTURE_2D, art.tex)
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
  if (aniso)
    gl.texParameterf(
      gl.TEXTURE_2D,
      aniso.TEXTURE_MAX_ANISOTROPY_EXT,
      Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
    )
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)

  // A depth-only view looking down the light. Use hardware PCF on the paper.
  const size = 1536
  const map = gl.createTexture(),
    target = gl.createFramebuffer()
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, map)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
  for (const mode of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, mode, gl.LINEAR)
  for (const mode of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, mode, gl.CLAMP_TO_EDGE)
  gl.bindFramebuffer(gl.FRAMEBUFFER, target)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0)
  gl.drawBuffers([gl.NONE])
  gl.readBuffer(gl.NONE)
  print({})
  gl.uniform1i(gl.getUniformLocation(gl.getParameter(gl.CURRENT_PROGRAM), 'map'), 1)
  gl.enable(gl.DEPTH_TEST)
  gl.enable(gl.CULL_FACE)
  gl.polygonOffset(1.5, 5)

  let record: LookRecord | null,
    focus: number[],
    photo = false,
    pending = false,
    ready = false
  function upload(image: CoverImage) {
    focus = focalPoint(image)
    art.from(image)
    gl.generateMipmap(gl.TEXTURE_2D)
    ready = true
  }
  function draw(f: LookFrame) {
    if (!record || kit.lost || !f.w || !f.h) return
    pending = false
    if (!ready) upload(substitute(record.seed, f.ink))
    const pose = motion(f, record)
    // One uncut face even for a song that starts on the flip board.
    if (!pose.amount) Object.assign(pose, { cut: 2, count: 1, axis: 0 })
    const { cut, count } = pose
    const copies = cut <= 2 ? count : cut <= 4 ? count * count : cut === 5 ? 4 * count : 4
    const mesh = () => gl.drawArraysInstanced(gl.TRIANGLES, 0, cut >= 5 ? 6 : 36, copies)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.viewport(0, 0, size, size)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.POLYGON_OFFSET_FILL)
    depth({ ...pose, art, shadow: true })
    mesh()
    gl.disable(gl.POLYGON_OFFSET_FILL)
    kit.bind()
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT)
    const stock = rgb(f.ink[2].ground).map((c) => 0.05 + 0.25 * c)
    print({ ...pose, art, focus, back: rgb(f.ink[1].ground), stock, shadow: false })
    mesh()
    print({ cut: -1 })
    gl.drawArrays(gl.TRIANGLES, 0, 6)
  }
  return {
    song(next) {
      // cover() can precede song() or arrive after the first frame.
      if (!next || (!pending && next.seed !== record?.seed)) photo = false
      record = next
      pending = false
      ready = photo
    },
    cover(image) {
      pending = true
      photo = !!image
      if (image) upload(image)
      else ready = false
    },
    draw,
    close() {
      gl.deleteTexture(map)
      gl.deleteFramebuffer(target)
      kit.close()
    },
  }
}
