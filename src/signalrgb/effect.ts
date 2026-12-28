// SignalRGB sets these from the sliders and switches in template.html.
declare const level: number | string
declare const depth: number | string
declare const prismLighting: boolean | number | string
declare const fans: string
declare const fanX: number | string
declare const fanY: number | string
declare const fanSize: number | string
declare const engine: { audio?: { level?: number } }

const frameIntervalMs = 15,
  lostSignalMs = 1600,
  fadeInMs = 155,
  fadeOutMs = 480,
  motionResponseMs = 150,
  kickFadeMs = 170,
  restlessMs = 6000
// Limit loudness accents to three per second.
const kickGapMs = 340
const width = 64,
  height = 40
var canvas = document.getElementById('room') as HTMLCanvasElement
var ctx = canvas.getContext('2d')!
var tile = document.createElement('canvas')
tile.width = width
tile.height = height
var tileCtx = tile.getContext('2d')!
ctx.imageSmoothingEnabled = false
var image = tileCtx.createImageData(width, height)

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const smooth = (x: number) => ((x = clamp(x)), x * x * (3 - 2 * x))
const wrap = (x: number) => x - Math.floor(x)
const bell = (x: number, sharp: number) => Math.exp(-sharp * x * x)
const setting = (x: unknown, fallback: number) => (x === '' || !isFinite(Number(x)) ? fallback : Number(x))

// ---- what Aloud sends
var seen = 0,
  last = 0,
  style = 0,
  quiet = 0
var paper = '',
  home = 0,
  line = 0,
  lineAt = -1e6,
  cutAt = -1e6
var cue = [0, 0, 0, 0.5],
  target = [0, 0, 0, 0.5]

function onCanvasApiEvent(data: { sender: string; event: string }) {
  if (!data || data.sender !== 'Aloud') return
  var event = data.event
  if (event === 'idle') {
    seen = 0
    return
  }
  if (!/^[a-f0-9]{26}[0-3]$/i.test(event)) return
  var now = Date.now()
  if (event.slice(0, 18) !== paper) {
    paper = event.slice(0, 18)
    // The three colours come in turns, so where one falls among them stays the same all song.
    var first = paper.slice(0, 6)
    home = [first, paper.slice(6, 12), paper.slice(12)].sort().indexOf(first)
    cutAt = now
    was = inks
    inks = []
  }
  var onset = parseInt(event.slice(18, 20), 16) / 255
  if (onset > 0.24 && target[0] <= 0.24) {
    line++
    lineAt = now
  }
  for (var i = 0; i < 4; i++) target[i] = parseInt(event.slice(18 + 2 * i, 20 + 2 * i), 16) / 255
  // Reduced motion sends this one value and nothing else. A moving song only passes through it.
  quiet = event.slice(18, 26) === '00000080' ? quiet + 1 : 0
  style = Number(event[26])
  seen = now
}

// ---- colour
type Ink = [number, number, number]
var inks: Ink[] = [],
  was: Ink[] = [],
  mixed = ''

// A screen bends its values and an LED doesn't, so a coral sent as it is lights up as pale peach.
// This undoes the bend, takes out some of the grey, and holds back the green that LED strips overdo
// (255, 176, 240 is FastLED's figure for a typical strip).
function solid(hex: string, drain: number) {
  var c = [0, 2, 4].map(function (i) {
    var v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  })
  var high = Math.max(c[0], c[1], c[2]),
    low = Math.min(c[0], c[1], c[2])
  // White and black paper have no hue to rescue, though a black always leans a little some way.
  var hue = high > 0.03 ? smooth(((high - low) / high - 0.2) / 0.3) : 0
  c = [c[0] - low * drain * hue, (c[1] - low * drain * hue) * 0.69, (c[2] - low * drain * hue) * 0.94]
  var top = Math.max(c[0], c[1], c[2]) || 1
  // Deep colours stay deeper than bright ones, but not so deep that a fan looks switched off.
  var strength = high + (0.5 + 0.5 * Math.sqrt(high) - high) * hue
  return { ink: c.map((v) => (v / top) * strength) as Ink, hue, high }
}
function mix() {
  var drain = clamp(setting(typeof depth === 'undefined' ? 60 : depth, 60) / 100)
  var key = paper + drain
  if (key === mixed) return
  mixed = key
  var all = [0, 6, 12].map((i) => solid(paper.slice(i, i + 6), drain))
  var loud = all.reduce((a, b) => (b.hue > a.hue ? b : a))
  // Black paper would put the lights out, so it borrows the song's own colour and keeps it low.
  inks = all.map((s) => (s.high <= 0.03 ? (loud.ink.map((v) => v * 0.3) as Ink) : s.ink))
  if (!was.length) was = inks
}

// ---- the room
// Every point is lit by one of the three colours at one brightness. They never add up, because
// coral plus mint plus blue is white.
var pick = 0,
  lit = 0
function choose(a: number, b: number, c: number) {
  pick = a >= b && a >= c ? 0 : b >= c ? 1 : 2
  lit = pick === 0 ? a : pick === 1 ? b : c
  var next = pick === 0 ? Math.max(b, c) : pick === 1 ? Math.max(a, c) : Math.max(a, b)
  // Where two colours meet there is a dark seam.
  lit *= smooth((lit - next) / (0.35 * lit + 0.001))
}

const ROOM = 0,
  EDGE = 1,
  CENTRE = 2
var part = new Uint8Array(width * height),
  around = new Float32Array(width * height),
  delay = new Float32Array(width * height),
  laid = ''
var matching = false

/** Works out what each point is: a place in the room, or a place on the fan that all the fans copy. */
function layOut() {
  var kind = typeof fans === 'undefined' ? 'Off' : String(fans)
  var x0 = setting(typeof fanX === 'undefined' ? 212 : fanX, 212),
    y0 = setting(typeof fanY === 'undefined' ? 114 : fanY, 114),
    half = Math.max(5, setting(typeof fanSize === 'undefined' ? 62 : fanSize, 62) / 2)
  var key = [kind, x0, y0, half].join()
  if (key === laid) return
  laid = key
  matching = kind === 'One ring' || kind === 'Two rings'
  for (var j = 0, p = 0; j < height; j++) {
    for (var n = 0; n < width; n++, p++) {
      var x = ((n + 0.5) * 320) / width - x0,
        y = ((j + 0.5) * 200) / height - y0
      part[p] = ROOM
      if (Math.max(Math.abs(x), Math.abs(y)) <= half + 1) {
        // Clockwise from the top. The split leans half an LED so none of twelve sits on it.
        var turn = wrap(Math.atan2(x, -y) / (2 * Math.PI) + 0.037)
        part[p] = kind === 'Two rings' && turn >= 0.5 ? CENTRE : EDGE
        around[p] = kind === 'Two rings' ? wrap(turn * 2) : turn
        delay[p] = part[p] === CENTRE ? 0 : 90 + 120 * around[p]
      } else {
        // Outside the fan the edge is unrolled, so what circles there runs on along the strips and keys.
        var away = Math.max(0, Math.abs(x) - half) / (2 * half) + Math.max(0, Math.abs(y) - half) / (6 * half)
        around[p] = away * 0.8
        delay[p] = 220 + 130 * away
      }
      if (!matching) delay[p] = 0
    }
  }
}

var spin = 0,
  way = 1,
  danced = 0,
  move = 0,
  kick = 0
// Bright at the head, fading behind it, with one LED's worth of lead so it glides between them.
function comet(behind: number, length: number) {
  behind = wrap(behind)
  if (behind < length) return Math.pow(1 - behind / length, 1.3)
  return smooth((behind - 0.84) / 0.16)
}

/** The fans are wired together and always match, so they dance in step: each paper has two moves of its own. */
function dance(p: number, now: number) {
  var a = around[p],
    where = part[p]
  var behind = way * (spin - a)
  var age = now - lineAt,
    hold = cue[1],
    reply = cue[2]
  var A = 0,
    B = 0,
    C = 0
  if (where === CENTRE) {
    // The centre lights the whole disc through frosted plastic, where two hues would blur to white.
    A = 0.76 + 0.24 * kick
    if (move === 3) A = 0.66 + 0.34 * Math.cos(2 * Math.PI * spin)
    if (move === 4) A = 0.5 + 0.4 * smooth(age / 2200)
  } else {
    var floor = where === ROOM ? 0.34 : 0.12
    if (move === 0) A = Math.max(floor, comet(behind, 0.75))
    else if (move === 1) {
      // Two colours chase each other and never touch.
      A = comet(behind, 0.4)
      B = comet(behind + 0.5, 0.4)
    } else if (move === 2) {
      // Half and half, turning, with a dark LED at each end so none of them has to show both.
      var side = 1.8 * Math.sin(2 * Math.PI * (a - spin * 0.6))
      A = smooth(side - 0.3)
      B = smooth(-side - 0.3)
    } else if (move === 3) {
      // The edge breathes in the next colour while the centre rests.
      B = 0.5 - 0.42 * Math.cos(2 * Math.PI * spin)
    } else if (move === 4) {
      // The ring fills as the line is sung, with the next colour at the front.
      var full = age / 2200,
        at = wrap(a)
      A = Math.max(floor * 0.6, 0.9 * smooth((full - at) * 8))
      B = full < 1.05 ? 1.2 * bell(at - full, 60) : 0
    } else {
      // Three blades, each step a snap to the next LED.
      var step = Math.floor(spin * 4) + smooth(wrap(spin * 4) * 3)
      A = Math.max(floor, smooth(0.5 + 1.4 * Math.cos(2 * Math.PI * (3 * a - step / 2))))
    }
    // A held word closes the circle. A second voice runs the other way round it.
    A = Math.max(A, hold)
    B *= 1 - hold
    C = 1.3 * reply * comet(way * (1.3 * spin + a), 0.45)
  }
  // Every line starts in the centre and bursts outward.
  A = Math.max(A, 1.25 * bell((age - delay[p] - 60) / 1000, 60))
  choose(A, B, C)
}

/** Fans that each have their own place in the layout: one field across all of them. */
function drift(p: number) {
  var u = ((p % width) + 0.5) / width,
    v = 1 - (Math.floor(p / width) + 0.5) / height
  var x = style > 1 ? v : u,
    y = style > 1 ? u : v
  if (style % 2) x = 1 - x
  var hit = cue[0],
    hold = cue[1],
    reply = cue[2],
    phase = cue[3]
  if (!prism) {
    var band = 0.12 + phase * 0.76
    choose(
      0.76 + 0.16 * bell(x - band, 18) + 0.12 * hit + 0.12 * hold,
      0,
      1.5 * reply * bell(x - 1 + band, 25),
    )
    return
  }
  var radius = Math.sqrt((x - 0.5) * (x - 0.5) + (y - 0.5) * (y - 0.5))
  var arm = Math.sin(8 * radius - phase * 9 + (y - 0.5) * 4)
  var bent = x + 0.14 * arm + 0.09 * Math.cos(6 * y + phase * 6)
  var ring = 0.5 + 0.5 * Math.cos(radius * 17 - phase * 13 - hold * 5)
  choose(
    0.56 + 0.16 * Math.sin(5 * bent - phase * 9) + 0.42 * bell(bent - phase, 15) + 0.12 * kick,
    1.25 * bell(bent - 1 + hit, 18) * smooth(hit / 0.22) + 0.95 * hold * ring,
    1.4 * bell(x + phase - 1 - 0.14 * arm, 22) * reply,
  )
}

// ---- time
var heard = 0,
  usual = 0,
  spread = 0.03,
  ready = true,
  kickAt = 0,
  glow = 0,
  prism = false
/** SignalRGB hears how loud the PC is and nothing finer. A jump above the usual gives the lights a push. */
function listen(elapsed: number, now: number) {
  kick *= Math.exp(-elapsed / kickFadeMs)
  var loud = typeof engine === 'undefined' || !engine.audio ? NaN : Number(engine.audio.level)
  if (!isFinite(loud)) return
  loud = Math.pow(10, Math.min(0, loud) / 20)
  heard += (loud - heard) * (1 - Math.exp(-elapsed / 25))
  usual += (loud - usual) * (1 - Math.exp(-elapsed / 200))
  var jump = heard - usual
  if (ready && jump > 0.012 && jump > 2.2 * spread && now - kickAt > kickGapMs) {
    kick = 1
    kickAt = now
    ready = false
  }
  if (jump < 0.66 * spread) ready = true
  spread += (Math.abs(jump) - spread) * (1 - Math.exp(-elapsed / 2500))
}

function paint() {
  window.requestAnimationFrame(paint)
  var now = Date.now(),
    elapsed = Math.max(0, now - last)
  if (elapsed < frameIntervalMs) return
  last = now
  var live = seen !== 0 && now - seen < lostSignalMs
  glow += ((live ? 1 : 0) - glow) * (1 - Math.exp(-elapsed / (live ? fadeInMs : fadeOutMs)))
  if (glow < 0.001) glow = 0
  for (var i = 0; i < 4; i++) cue[i] += (target[i] - cue[i]) * (1 - Math.exp(-elapsed / motionResponseMs))
  prism = typeof prismLighting !== 'undefined' && /^(1|true)$/i.test(String(prismLighting))
  var still = quiet > 3
  layOut()
  if (paper) mix()
  listen(elapsed, now)
  if (still) kick = 0

  // Nobody singing is no reason to stand still: the moves go on changing by themselves.
  if (now - lineAt > restlessMs) {
    line++
    lineAt = now
  }
  if (danced !== line) {
    danced = line
    way = -way
  }
  move = [0, 4, 1, 3, 2, 5][2 * home + (line & 1)]
  // Kept to a second of motion per frame at most, in case SignalRGB was asleep.
  spin += (way * Math.min(elapsed, 1000) * (0.75 + 0.9 * kick) * (1 - 0.75 * cue[1])) / 1000

  var bright = clamp(setting(typeof level === 'undefined' ? 65 : level, 65) / 100) * glow
  var data = image.data
  for (var p = 0, o = 0; p < width * height; p++, o += 4) {
    var since = now - cutAt - delay[p]
    if (still) {
      pick = 0
      lit = 0.8
      since = now - cutAt
    } else if (matching) dance(p, now)
    else drift(p)
    // A new paper arrives through a blink of dark, so two colours never cross over grey.
    var ink = (since < 0 ? was : inks)[pick] || [0, 0, 0]
    lit = Math.min(1, lit) * smooth(0.12 + Math.abs(since) / 80)
    // Eyes read half the light as three quarters of it, so this keeps the dark parts dark.
    var light = 255 * bright * Math.pow(lit, 2.2)
    data[o] = light * ink[0]
    data[o + 1] = light * ink[1]
    data[o + 2] = light * ink[2]
    data[o + 3] = 255
  }
  tileCtx.putImageData(image, 0, 0)
  ctx.drawImage(tile, 0, 0, 320, 200)
}
window.requestAnimationFrame(paint)
