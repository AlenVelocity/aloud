// Two printing plates. Each carries coverage and the age of the ink, never
// colour. The last pass cuts the still-wet print into flat bands.
import { screen, place, ink, rgb, rand, smooth, sustain, mix } from './kit.js'

export const context = 'webgl2'

const press = `
in vec2 uv;
out vec4 result;
uniform sampler2D page, past;
uniform vec2 pivot, aspect, stretch, waves, feed;
uniform float held, launch;
uniform float dt, spin, ripple, petals, shear, t, split, decay;
uniform bool duet;

vec2 pull(vec2 p, float turn) {
  float r = length(p);
  float angle = spin + ripple*sin(8.*r-t) + shear*log(.12+r);
  float a = angle*dt*turn;
  vec2 q = mat2(cos(a),sin(a),-sin(a),cos(a))*p;
  q -= dt*(waves*sin(p.yx*vec2(6.,8.)+vec2(t,-t)) + vec2(shear*p.y,0.));
  q -= dt*split*vec2(tanh(18.*p.x),sin(p.x*12.));
  float lobe = petals*sin(atan(p.y,p.x+.00001)*4.+t);
  q *= exp(-dt*(stretch+lobe));
  return pivot+q/aspect;
}

vec2 stamp(vec2 memory, vec2 at, float strength, int channel) {
  memory.y = max(0.,memory.y-decay*memory.x);
  memory *= smoothstep(0.,.06*memory.x+.00001,memory.y);
  // Sweep the space between impressions. A sharp corner travelling dozens
  // of pixels per frame would otherwise leave a staircase in the print.
  if(strength>0.) {
    for(int i=7;i>=0;i--) {
      float u = float(i)*.125;
      vec2 sampleAt = mix(uv,at,u);
      vec4 face = texture(page,sampleAt);
      float mask = face[channel];
      if(channel==0 && held>0.) mask = max(face.b,mask*(1.-held));
      memory = mix(memory,vec2(1.,1.-decay*u),smoothstep(.22,.78,mask));
    }
  }
  return memory;
}

void main() {
  vec2 p = (uv-pivot)*aspect;
  vec2 s = pull(p,1.);
  vec2 v = duet ? pull(p,-1.25) : s;
  vec2 old = stamp(texture(past,s).rg,s,feed.x,0);
  vec2 echo = stamp(texture(past,v).ba,v,feed.y,1);
  if (launch>0.) {
    float impression = texture(page,pivot+(uv-pivot)/(1.+launch)).r;
    old = mix(old,vec2(1.,.86),smoothstep(.25,.75,impression));
  }
  result = vec4(old,echo);
}`

const print = `
in vec2 uv;
out vec4 result;
uniform sampler2D page, history;
uniform vec3 paper, type, first, second, third;
uniform vec2 pivot, aspect;
uniform float facets, turn;
uniform float scale, passes, density, fold, clock, tunnel;

float edge(float x, float a, float w) {
  return smoothstep(a-w,a+w,x);
}

void main() {
  vec2 warped = pivot+(uv-pivot)*(1.+tunnel);
  vec2 edgeDistance = abs(warped-.5);
  vec2 crease = vec2(.51,.53)-vec2(.16,.21)*fold;
  vec2 pos = warped-2.*sign(warped-.5)*max(vec2(0.),edgeDistance-crease);
  if(facets>0.) {
    vec2 p = (uv-.5)*aspect;
    float sector = 6.2831853/facets;
    float angle = abs(mod(atan(p.y,p.x+.00001)+turn,sector)-sector*.5);
    angle += .32*sin(turn*2.)-.33;
    pos = pivot+length(p)*vec2(cos(angle),sin(angle))/aspect;
  }
  vec4 m = texture(history,pos);
  vec2 hit = m.b>.44 ? m.ba : m.rg;
  // Spread the colour changes over the plate as an entire line releases.
  float age = (1.-hit.y/max(hit.x,.001))*density;
  age += .36*length((pos-pivot)*aspect);
  float band = fract(age-clock);
  float w = clamp(.6*fwidth(age),.008,.09);
  vec3 dye = mix(first,second,edge(band,.40,w));
  dye = mix(dye,third,edge(band,.58,w));
  dye = mix(dye,paper,edge(band,.79,w));
  dye = mix(dye,first,edge(band,.96,min(.04,w)));
  float aa = clamp(.55*fwidth(hit.x),.02,.44);
  vec3 c = mix(paper,dye,edge(hit.x,.46,aa));
  vec2 at = pivot+(uv-pivot)/scale;
  vec4 glyph = texture(page,at);
  if (passes>0.) {
    vec2 shift = vec2(.037,.022)*passes;
    c = mix(c,first,texture(page,at+shift).r);
    c = mix(c,second,texture(page,at-shift).r);
  }
  c = mix(c,paper,glyph.a);
  c = mix(c,type,max(glyph.r,glyph.g));
  result = vec4(c,1.);
}`

function machine(seed) {
  const r = n => rand(seed, n)
  const turn = r(0) < .5 ? -1 : 1
  return {
    zoom: .68 + r(1) * .48, stretch: r(2) * 1.3 - .65,
    spin: turn * (.12 + r(3) * 1.05), ripple: r(4) ** 2 * .95,
    waves: [.18 * r(5) ** 2, .22 * r(6) ** 2],
    petals: .56 * r(7) ** 2, shear: turn * (r(8) - .5) * 1.2,
    drift: .04 + r(9) * .15, phase: r(10) * 6.28,
    density: 2.6 + r(11) * .8, facets: 3 + Math.floor(r(12) * 5),
  }
}

function plan(record) {
  const { seed, scenes, vocals, pace } = record
  const normal = machine(seed), refrain = machine(seed ^ 0x317ac)
  let previous
  return scenes.map((line, i) => {
    const r = n => rand(seed ^ line.id, i * 8 + n)
    const gap = line.t - (scenes[i - 1]?.end ?? 0)
    const fast = line.until - line.t < Math.min(1.4, pace * .7)
    const held = line.words?.some(w => w.release - w.t > .72)
    let entry = line.words?.length > 6 ? 'stamp' : gap > .32 ? 'reverse' : line.hook ? 'tunnel' : fast ? 'print' : null
    entry ??= ['tunnel', 'reverse', 'print', 'stamp'][Math.floor(r(0) * (line.words?.length ? 4 : 3))]
    const mode = line.title || line.hook && line.repeat ? 'fold' : held ? 'extrude' : ['extrude', 'echo', 'fold'][Math.floor(r(1) * 3)]
    const exits = ['zoom', 'spin', 'tear']
    let exit = Math.floor(r(2) * 3)
    if (previous && entry === previous.entry && mode === previous.mode && exits[exit] === previous.exit) exit = (exit + 1) % 3
    const backing = vocals.some(v => v.end > line.t && v.t < line.until && (v.kind === 'under' || v.t < line.end))
    const answer = vocals.find(v => v.of === i && v.kind === 'answer' && v.t >= line.end)
    previous = {
      entry, mode, exit: exits[exit], backing, answer, rig: line.hook ? refrain : normal,
      style: line.title || line.aside || r(3) < .45 ? 'orbit' : r(4) < .5 ? 'rush' : 'press',
      shift: rand(seed, line.section + 250) - .5,
      size: line.title || line.hook ? .97 : .76 + .18 * r(5),
    }
    return previous
  })
}

// Knock the paper out around the actual outlines, including their counters.
function margin(c, p, width) {
  c.save()
  c.translate(p.x, p.y)
  c.scale(p.sx, p.sy)
  c.font = p.font
  c.letterSpacing = p.tracking + 'px'
  c.lineWidth = 2 * width / Math.sqrt(p.sx * p.sy)
  c.strokeText(p.text, p.left, 0)
  c.fillText(p.text, p.left, 0)
  c.restore()
}

function plate(c, f, line, cue, solo, cache) {
  const { box, voices, still, t } = f
  const items = []
  function add(part, area, options, hollow) {
    const key = [part.text, part.t, area.y, area.h, options.voice, options.style, options.stretch].join('|')
    if (!cache.has(key)) cache.set(key, place(c, part, area, options))
    const set = cache.get(key)
    for (const p of set.pieces) {
      if (still || !p.word || t >= p.onset || t < part.t && p.onset === set.pieces[0].onset) items.push({ p, hollow })
    }
    for (const p of set.reading) items.push({ p, reading: true })
  }
  const share = !solo && (cue.backing || voices.length)
  if (!solo) add(line, { ...box, h: box.h * (share ? .66 : 1) }, { style: cue.style, stretch: cue.size }, line.aside)
  const top = share ? .73 : .05
  const height = box.h * (share ? .27 : .9) / Math.max(1, voices.length)
  voices.forEach((v, i) => add(v, { ...box, y: box.y + top * box.h + height * i, h: height * .96 },
    { voice: share ? 2 : 1, style: 'orbit', stretch: share ? .94 : .84 }, true))
  return items
}

// Red and green separate the singers. Blue marks the newest word, and
// alpha gives the whole lockup its clear margin. Upload only on a change.
function paint(c, items, w, h) {
  const onset = Math.max(...items.map(({ p, hollow }) => !hollow && p.word ? p.onset : -Infinity))
  const unit = Math.min(w, h)
  c.clearRect(0, 0, w, h)
  c.lineJoin = 'round'
  c.strokeStyle = c.fillStyle = '#000'
  for (const { p, hollow, reading } of items) {
    margin(c, p, Math.max(2, Math.min(unit * .03, p.h * (hollow ? .18 : reading ? .28 : .125))))
  }
  for (const { p, hollow } of items) {
    c.fillStyle = c.strokeStyle = hollow ? '#0f0' : p.onset === onset ? '#f0f' : '#f00'
    ink(c, p, hollow ? Math.max(1.2, p.h * .047) : 0)
  }
}

export function open(canvas) {
  const gpu = screen(canvas), { gl } = gpu
  const warp = gpu.program(press), show = gpu.program(print)
  const page = gpu.texture(1, 1)
  const c = new OffscreenCanvas(1, 1).getContext('2d')
  const cache = new Map()
  let cues, past, next, last, printed, frozen
  function song(record) {
    cues = record && plan(record)
    cache.clear()
    last = printed = null
  }
  function draw(f) {
    if (gpu.lost) return
    const { t, w, h, ink: inks, still, wild, voices } = f
    let line = f.line
    if (!line || !cues) {
      gpu.bind()
      gl.clearColor(...rgb(inks[0].ground), 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      return
    }
    const solo = voices.length > 0 && voices.every(v => v.kind !== 'under') &&
      (line.title || t < line.t || t >= line.end && voices.every(v => v.t >= line.end))
    // A reply can finish just before the next cue. Don’t flash the old lead
    // back into that gap after handing over to the other singer.
    const answered = t >= cues[line.index].answer?.end
    const early = !voices.length && f.next && t >= line.end && (answered || !still && f.next.t - t < .28)
    if (early) line = f.next
    const cue = cues[line.index], { entry, mode } = cue
    const before = voices.find(v => v.kind === 'before')
    const rig = (before && cues[before.of] || cue).rig
    const resize = c.canvas.width !== w || c.canvas.height !== h
    const reset = resize || !last || f.cut || frozen !== still
    if (resize || !past) {
      c.canvas.width = w
      c.canvas.height = h
      past?.free()
      next?.free()
      const k = Math.min(1, 1280 / Math.max(w, h))
      const format = gl.getExtension('EXT_color_buffer_float') ? 'rgba16f' : 'rgba8'
      const target = () => gpu.target(Math.round(w * k), Math.round(h * k), { format, wrap: 'mirror' })
      past = target()
      next = target()
    }
    if (reset || last !== line) {
      cache.clear()
      printed = null
    }
    const items = plate(c, f, line, cue, solo, cache)
    const changed = !printed || items.length !== printed.length || items.some(({ p }, i) => p !== printed[i].p)
    if (changed) {
      paint(c, items, w, h)
      page.from(c.canvas)
      printed = items
    }
    const build = reset || (still && changed)
    last = line
    frozen = still
    const age = t - line.t
    const phase = rig.phase + (still ? line.t : t) * .68
    const active = !still && items.find(({ p, hollow }) => !hollow && sustain(p.word, t))?.p
    const hold = active ? sustain(active.word, t) : 0
    const power = (.42 + 1.12 * wild) * (line.title ? 1.45 : line.hook ? 1.2 : 1)
    const release = Math.min(line.until, cue.answer?.t ?? Infinity)
    const lift = still || solo ? 0 : smooth((t - (release - .32)) / .32)
    const start = still || solo ? 0 : 1 - smooth((age + .28) / .28)
    const impact = still || solo ? 0 : 1 - smooth(Math.abs(age) / .25)
    const zoom = (rig.zoom + .4 * hold) * (.65 + .4 * power) + (cue.exit === 'zoom' ? 3 * lift : 0)
    const axis = rig.stretch + cue.shift * .55
    const pivot = [.5 + rig.drift * Math.sin(phase) * .65,
      1 - (f.box.y + f.box.h / 2) / h + rig.drift * Math.cos(phase * 1.37)]
    // A sustained word becomes the vanishing point of its own tunnel.
    if (hold) {
      pivot[0] = mix(pivot[0], (active.x + active.w / 2) / w, hold * .9)
      pivot[1] = mix(pivot[1], 1 - (active.y - active.top / 2) / h, hold * .9)
    }
    const aspect = [w / Math.min(w, h), h / Math.min(w, h)]
    const echo = !before && (mode === 'echo' || voices.some(v => v.kind === 'answer'))
    const fold = mode === 'fold' ? Math.min(1, (.63 + .28 * Math.sin(phase)) * power) : 0
    const period = echo ? .31 : .17
    const pulse = t => Math.floor(t / period)
    if (build) {
      past.bind()
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    // A seek gets a second of impressions immediately. Subdivide slow
    // frames so even a fast spiral has essentially the same path.
    const steps = build ? 14 : still ? 0 : Math.ceil(f.dt / .021)
    const dt = build ? .074 : f.dt / Math.max(steps, 1)
    for (let i = 0; i < steps; i++) {
      const now = (still ? line.t : t) - (steps - 1 - i) * dt
      const beat = pulse(now) !== pulse(now - dt)
      const feed = i === steps - 1 && changed || beat || !echo || hold
      const d = dt * (entry === 'reverse' ? 1 - impact * 2.5 : 1)
      next.bind()
      warp({
        page, past, t: phase, dt: d, decay: dt * .87, held: beat ? 0 : hold,
        launch: entry === 'reverse' ? .8 * impact : 0,
        aspect, pivot,
        spin: rig.spin * power + .23 * Math.sin(phase) + (cue.exit === 'spin' ? lift * 3 : 0),
        stretch: [zoom + axis, zoom - axis], ripple: rig.ripple * power,
        waves: rig.waves.map(x => x * power), shear: rig.shear * power,
        petals: rig.petals * power, split: cue.exit === 'tear' ? lift * .96 : 0,
        feed: [feed && (build || lift < .85) ? 1 : 0, feed && (voices.length || line.aside) ? 1 : 0],
        duet: !!voices.length || !!line.aside,
      })
      gpu.fill()
      const swap = past
      past = next
      next = swap
    }
    const index = line.colour
    const paper = rgb(inks[index].ground), type = rgb(inks[index].type)
    const shade = (dye, amount) => dye.map((v, j) => mix(paper[j], v, amount))
    const opposite = inks.find(pair => pair.type !== inks[index].type) ?? inks[(index + 1) % 3]
    const density = echo ? rig.density * .72 : rig.density
    gpu.bind()
    show({
      history: past, page, paper, type, pivot, density, fold, aspect,
      facets: line.title && wild > .32 && !solo ? rig.facets : 0, turn: phase * .38,
      clock: echo ? ((still ? line.t : t) * .87 * density) % 1 : 0,
      tunnel: entry === 'tunnel' ? impact * .78 : 0,
      first: shade(rgb(opposite.type), .42), second: shade(rgb(opposite.ground), .78),
      third: shade(type, .28),
      scale: entry === 'tunnel' ? 1 - .21 * start : entry === 'reverse' ? 1 - .35 * start : 1,
      passes: entry === 'print' ? 1.4 * impact : 0,
    })
    gpu.fill()
  }
  return { song, draw, close: gpu.close }
}
