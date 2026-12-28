import type { Target } from './gpu.js'
import type {
  LookView,
  LookRecord,
  LookFrame,
  CanvasContext,
  Box,
  Scene,
  Line,
  Layout,
  Piece,
} from './types.js'
import { screen, place, ink, rgb, rand, smooth, sustain, mix } from './kit.js'

const maxHistorySide = 1280
interface Impression {
  p: Piece & { onset?: number }
  other?: boolean
  reading?: boolean
}
type Cue = ReturnType<typeof plan>[number]
// The second voice drags a trail of its own: the word again and again behind
// itself, a dye for each step. It shoots out when they come in and swings round.
//
// Two printing plates. Each carries coverage and the age of the ink, never
// colour. The last pass cuts the still-wet print into flat bands.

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
uniform vec3 paper, type, first, second, third, loud;
uniform vec2 pivot, aspect;
uniform float facets, turn;
uniform float scale, passes, density, fold, clock, tunnel;
uniform vec2 drag;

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
  for (int i=7;i>=1;i--) {
    float there = texture(page,at-drag*float(i)).g;
    c = mix(c, i>5 ? first : i>3 ? third : i>1 ? loud : paper, there);
  }
  c = mix(c,type,max(glyph.r,glyph.g));
  result = vec4(c,1.);
}`

function machine(seed: number) {
  const r = (n: number) => rand(seed, n)
  const turn = r(0) < 0.5 ? -1 : 1
  return {
    zoom: 0.68 + r(1) * 0.48,
    stretch: r(2) * 1.3 - 0.65,
    spin: turn * (0.12 + r(3) * 1.05),
    ripple: r(4) ** 2 * 0.95,
    waves: [0.18 * r(5) ** 2, 0.22 * r(6) ** 2],
    petals: 0.56 * r(7) ** 2,
    shear: turn * (r(8) - 0.5) * 1.2,
    drift: 0.04 + r(9) * 0.15,
    phase: r(10) * 6.28,
    density: 2.6 + r(11) * 0.8,
    facets: 3 + Math.floor(r(12) * 5),
  }
}

function plan(record: LookRecord) {
  const { seed, scenes, vocals, pace } = record
  const normal = machine(seed),
    refrain = machine(seed ^ 0x317ac)
  let previous: { entry: string; mode: string; exit: string } | undefined
  return scenes.map((line, i) => {
    const r = (n: number) => rand(seed ^ line.id, i * 8 + n)
    const gap = line.t - (scenes[i - 1]?.end ?? 0)
    const fast = line.until - line.t < Math.min(1.4, pace * 0.7)
    const held = line.words?.some((w) => (w.release ?? 0) - w.t > 0.72)
    let entry =
      (line.words?.length ?? 0) > 6
        ? 'stamp'
        : gap > 0.32
          ? 'reverse'
          : line.hook
            ? 'tunnel'
            : fast
              ? 'print'
              : null
    entry ??= ['tunnel', 'reverse', 'print', 'stamp'][Math.floor(r(0) * (line.words?.length ? 4 : 3))]
    const mode =
      line.title || (line.hook && line.repeat)
        ? 'fold'
        : held
          ? 'extrude'
          : ['extrude', 'echo', 'fold'][Math.floor(r(1) * 3)]
    const exits = ['zoom', 'spin', 'tear']
    let exit = Math.floor(r(2) * 3)
    if (previous && entry === previous.entry && mode === previous.mode && exits[exit] === previous.exit)
      exit = (exit + 1) % 3
    const backing = vocals.some(
      (v) => v.end > line.t && v.t < line.until && (v.kind === 'under' || v.t < line.end),
    )
    const answer = vocals.find((v) => v.of === i && v.kind === 'answer' && v.t >= line.end)
    const decision = {
      entry,
      mode,
      exit: exits[exit],
      backing,
      answer,
      rig: line.hook ? refrain : normal,
      style: line.title || line.aside || r(3) < 0.45 ? 'orbit' : r(4) < 0.5 ? 'rush' : 'press',
      shift: rand(seed, line.section + 250) - 0.5,
      size: line.title || line.hook ? 0.97 : 0.76 + 0.18 * r(5),
    }
    previous = decision
    return decision
  })
}

// Knock the paper out around the actual outlines, including their counters.
function margin(c: CanvasContext, p: Piece, width: number) {
  c.save()
  c.translate(p.x, p.y)
  c.scale(p.sx, p.sy)
  c.font = p.font
  c.letterSpacing = p.tracking + 'px'
  c.lineWidth = (2 * width) / Math.sqrt(p.sx * p.sy)
  c.strokeText(p.text, p.left, 0)
  c.fillText(p.text, p.left, 0)
  c.restore()
}

function plate(
  c: CanvasContext,
  f: LookFrame,
  line: Scene,
  cue: Cue,
  solo: boolean,
  cache: Map<string, Layout>,
) {
  const { box, voices, still, t } = f
  const items: Impression[] = []
  function add(part: Line, area: Box, options: NonNullable<Parameters<typeof place>[3]>, other?: boolean) {
    const key = [part.text, part.t, area.y, area.h, options.voice, options.style, options.stretch].join('|')
    if (!cache.has(key)) cache.set(key, place(c, part, area, options))
    const set = cache.get(key)!
    for (const p of set.pieces) {
      if (still || !p.word || t >= p.onset || (t < part.t && p.onset === set.pieces[0].onset))
        items.push({ p, other })
    }
    for (const p of set.reading) items.push({ p, reading: true })
  }
  const share = !solo && (cue.backing || voices.length)
  if (!solo)
    add(line, { ...box, h: box.h * (share ? 0.66 : 1) }, { style: cue.style, stretch: cue.size }, line.aside)
  const top = share ? 0.73 : 0.05
  const height = (box.h * (share ? 0.27 : 0.9)) / Math.max(1, voices.length)
  voices.forEach((v, i) =>
    add(
      v,
      { ...box, y: box.y + top * box.h + height * i, h: height * 0.96 },
      { voice: share ? 2 : 1, style: share ? cue.style : 'orbit', align: 0.5, stretch: share ? 0.9 : 0.8 },
      true,
    ),
  )
  return items
}

// Red and green separate the singers. Blue marks the newest word, and
// alpha gives the whole lockup its clear margin. Upload only on a change.
function paint(c: CanvasContext, items: Impression[], w: number, h: number) {
  const onset = Math.max(...items.map(({ p, other }) => (!other && p.word ? p.onset! : -Infinity)))
  const unit = Math.min(w, h)
  c.clearRect(0, 0, w, h)
  c.lineJoin = 'round'
  c.strokeStyle = c.fillStyle = '#000'
  for (const { p, other, reading } of items) {
    margin(c, p, Math.max(2, Math.min(unit * 0.03, p.h * (other ? 0.18 : reading ? 0.28 : 0.125))))
  }
  for (const { p, other } of items) {
    c.fillStyle = other ? '#0f0' : p.onset === onset ? '#f0f' : '#f00'
    ink(c, p)
  }
}

export function open(canvas: HTMLCanvasElement): LookView {
  const gpu = screen(canvas),
    { gl } = gpu
  const warp = gpu.program(press),
    show = gpu.program(print)
  const page = gpu.texture(1, 1)
  const c = new OffscreenCanvas(1, 1).getContext('2d')!
  const cache = new Map<string, Layout>()
  let cues: Cue[] | null,
    past: Target,
    next: Target,
    last: Scene | null,
    printed: Impression[] | null,
    frozen: boolean
  function song(record: LookRecord | null) {
    cues = record && plan(record)
    cache.clear()
    last = printed = null
  }
  function draw(f: LookFrame) {
    if (gpu.lost) return
    const { t, w, h, ink: inks, still, wild, voices } = f
    let line = f.line
    if (!line || !cues) {
      gpu.bind()
      gl.clearColor(...rgb(inks[0].ground), 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      return
    }
    const solo =
      voices.length > 0 &&
      voices.every((v) => v.kind !== 'under') &&
      (line.title || t < line.t || (t >= line.end && voices.every((v) => v.t >= line!.end)))
    // A reply can finish just before the next cue. Don’t flash the old lead
    // back into that gap after handing over to the other singer.
    const answered = t >= (cues[line.index].answer?.end ?? Infinity)
    const early = !voices.length && f.next && t >= line.end && (answered || (!still && f.next.t - t < 0.28))
    if (early) line = f.next!
    const cue = cues[line.index],
      { entry, mode } = cue
    const before = voices.find((v) => v.kind === 'before')
    const rig = ((before && before.of !== null && cues[before.of]) || cue).rig
    const resize = c.canvas.width !== w || c.canvas.height !== h
    const reset = resize || !last || f.cut || frozen !== still
    if (resize || !past) {
      c.canvas.width = w
      c.canvas.height = h
      past?.free()
      next?.free()
      const k = Math.min(1, maxHistorySide / Math.max(w, h))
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
    const changed =
      !printed || items.length !== printed.length || items.some(({ p }, i) => p !== printed![i].p)
    if (changed) {
      paint(c, items, w, h)
      page.from(c.canvas)
      printed = items
    }
    const build = reset || (still && changed)
    last = line
    frozen = still
    const age = t - line.t
    const phase = rig.phase + (still ? line.t : t) * 0.68
    const active = !still && items.find(({ p, other }) => !other && sustain(p.word, t))?.p
    const hold = active ? sustain(active.word, t) : 0
    const power = (0.42 + 1.12 * wild) * (line.title ? 1.45 : line.hook ? 1.2 : 1)
    const release = Math.min(line.until, cue.answer?.t ?? Infinity)
    const lift = still || solo ? 0 : smooth((t - (release - 0.32)) / 0.32)
    const start = still || solo ? 0 : 1 - smooth((age + 0.28) / 0.28)
    const impact = still || solo ? 0 : 1 - smooth(Math.abs(age) / 0.25)
    const zoom = (rig.zoom + 0.4 * hold) * (0.65 + 0.4 * power) + (cue.exit === 'zoom' ? 3 * lift : 0)
    const axis = rig.stretch + cue.shift * 0.55
    const pivot = [
      0.5 + rig.drift * Math.sin(phase) * 0.65,
      1 - (f.box.y + f.box.h / 2) / h + rig.drift * Math.cos(phase * 1.37),
    ]
    // A sustained word becomes the vanishing point of its own tunnel.
    if (active && hold) {
      pivot[0] = mix(pivot[0], (active.x + active.w / 2) / w, hold * 0.9)
      pivot[1] = mix(pivot[1], 1 - (active.y - active.top / 2) / h, hold * 0.9)
    }
    const aspect = [w / Math.min(w, h), h / Math.min(w, h)]
    const echo = !before && (mode === 'echo' || voices.some((v) => v.kind === 'answer'))
    const fold = mode === 'fold' ? Math.min(1, (0.63 + 0.28 * Math.sin(phase)) * power) : 0
    const period = echo ? 0.31 : 0.17
    const pulse = (t: number) => Math.floor(t / period)
    if (build) {
      past.bind()
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    // A seek gets a second of impressions immediately. Subdivide slow
    // frames so even a fast spiral has essentially the same path.
    const steps = build ? 14 : still ? 0 : Math.ceil(f.dt / 0.021)
    const dt = build ? 0.074 : f.dt / Math.max(steps, 1)
    for (let i = 0; i < steps; i++) {
      const now = (still ? line.t : t) - (steps - 1 - i) * dt
      const beat = pulse(now) !== pulse(now - dt)
      const feed = (i === steps - 1 && changed) || beat || !echo || hold
      const d = dt * (entry === 'reverse' ? 1 - impact * 2.5 : 1)
      next.bind()
      warp({
        page,
        past,
        t: phase,
        dt: d,
        decay: dt * 0.87,
        held: beat ? 0 : hold,
        launch: entry === 'reverse' ? 0.8 * impact : 0,
        aspect,
        pivot,
        spin: rig.spin * power + 0.23 * Math.sin(phase) + (cue.exit === 'spin' ? lift * 3 : 0),
        stretch: [zoom + axis, zoom - axis],
        ripple: rig.ripple * power,
        waves: rig.waves.map((x) => x * power),
        shear: rig.shear * power,
        petals: rig.petals * power,
        split: cue.exit === 'tear' ? lift * 0.96 : 0,
        feed: [feed && (build || lift < 0.85) ? 1 : 0, feed && (voices.length || line.aside) ? 1 : 0],
        duet: !!voices.length || !!line.aside,
      })
      gpu.fill()
      const swap = past
      past = next
      next = swap
    }
    // Out in one go, back to half, and always down, away from the lead.
    const since = still
      ? 9
      : t -
        Math.max(
          line.aside ? line.t : -9,
          ...voices.map((v) => v.t),
          ...voices.flatMap((v) => (v.words ?? []).filter((x) => x.t <= t).map((x) => x.t)),
        )
    const reach =
      0.0078 * (0.6 + 0.8 * wild) * (1 - Math.exp(-14 * since)) * (1 + 1.1 * Math.exp(-4.5 * since))
    const lean = still ? 0.6 : 1.15 * Math.sin(phase * 1.9)
    const drag = [(reach * Math.sin(lean)) / aspect[0], (-reach * Math.cos(lean)) / aspect[1]]
    const index = line.colour
    const paper = rgb(inks[index].ground),
      type = rgb(inks[index].type)
    const shade = (dye: number[], amount: number) => dye.map((v, j) => mix(paper[j], v, amount))
    const opposite = inks.find((pair) => pair.type !== inks[index].type) ?? inks[(index + 1) % 3]
    const density = echo ? rig.density * 0.72 : rig.density
    gpu.bind()
    show({
      history: past,
      page,
      paper,
      type,
      pivot,
      density,
      fold,
      aspect,
      facets: line.title && wild > 0.32 && !solo ? rig.facets : 0,
      turn: phase * 0.38,
      clock: echo ? ((still ? line.t : t) * 0.87 * density) % 1 : 0,
      tunnel: entry === 'tunnel' ? impact * 0.78 : 0,
      first: shade(rgb(opposite.type), 0.42),
      second: shade(rgb(opposite.ground), 0.78),
      third: shade(type, 0.28),
      loud: rgb(opposite.ground),
      scale: entry === 'tunnel' ? 1 - 0.21 * start : entry === 'reverse' ? 1 - 0.35 * start : 1,
      drag,
      passes: entry === 'print' ? 1.4 * impact : 0,
    })
    gpu.fill()
  }
  return { song, draw, close: gpu.close }
}
