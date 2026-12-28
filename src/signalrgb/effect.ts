declare const level: number | string
declare const prismLighting: boolean | string
type Field = (brightness: number, hit: number, hold: number, reply: number, phase: number) => boolean

const frameIntervalMs = 40,
  lostSignalMs = 1600,
  fadeOutMs = 480,
  colourResponseMs = 155,
  motionResponseMs = 150
var canvas = document.getElementById('room') as HTMLCanvasElement
var ctx = canvas.getContext('2d')!
var seen = 0,
  last = 0,
  style = 0
var current: number[] = [],
  target: number[] = []
for (var i = 0; i < 13; i++) current[i] = target[i] = 0

function onCanvasApiEvent(data: { sender: string; event: string }) {
  if (!data || data.sender !== 'Aloud') return
  var event = data.event
  if (event === 'idle') {
    seen = 0
    return
  }
  if (!/^[a-f0-9]{26}[0-3]$/i.test(event)) return
  for (var i = 0; i < 13; i++) target[i] = parseInt(event.slice(2 * i, 2 * i + 2), 16)
  style = Number(event[26])
  seen = Date.now()
}

// One field across the device layout. A phrase sends a front from the left,
// a hold opens the centre, and a backing voice sends a counter-wave.
var renderField: Field | null | undefined
function makeField(): Field | null {
  var surface = document.createElement('canvas')
  surface.width = 320
  surface.height = 200
  const context = surface.getContext('webgl', { alpha: false, antialias: false })
  if (!context) return null
  const gl = context
  var program = gl.createProgram()
  function attach(kind: number, code: string) {
    var shader = gl.createShader(kind)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed')
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  attach(gl.VERTEX_SHADER, 'attribute vec2 pos; void main(){gl_Position=vec4(pos,0.,1.);}')
  attach(
    gl.FRAGMENT_SHADER,
    `
    precision mediump float;
    uniform vec3 base, flare, answer;
    uniform vec4 cue;
    uniform float direction;
    void main(){
      vec2 p=gl_FragCoord.xy/vec2(320.,200.);
      if(direction>1.5) p=p.yx;
      if(mod(direction,2.)>.5) p.x=1.-p.x;
      float hit=cue.x, hold=cue.y, reply=cue.z, phase=cue.w;
      vec2 q=p-.5;
      float radius=length(q);
      float arm=sin(8.*radius-phase*9.+q.y*4.);
      float x=p.x+.14*arm+.09*cos(6.*p.y+phase*6.);
      float flow=sin(5.*x-phase*9.);
      float beam=exp(-15.*pow(abs(x-phase),2.));
      float wave=exp(-18.*pow(abs(x-(1.-hit)),2.))*smoothstep(0.,.22,hit);
      float back=exp(-22.*pow(abs(p.x+phase-1.-.14*arm),2.))*reply;
      float ring=.5+.5*cos(radius*17.-phase*13.-hold*5.);
      vec3 rgb=base*(.37+.17*flow+.64*beam);
      rgb=mix(rgb,flare,.68*wave);
      rgb+=flare*(.38*hold*ring+.15*beam);
      rgb=mix(rgb,answer*1.35,.9*back);
      gl_FragColor=vec4(rgb,1.);
    }`,
  )
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  var pos = gl.getAttribLocation(program, 'pos')
  gl.enableVertexAttribArray(pos)
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0)
  var names = ['base', 'flare', 'answer', 'cue', 'direction']
  var u = names.map(function (name) {
    return gl.getUniformLocation(program, name)
  })
  return function (brightness, hit, hold, reply, phase) {
    if (gl.isContextLost()) return false
    var scale = brightness / 255
    for (var j = 0; j < 3; j++) {
      var i = j * 3
      gl.uniform3f(u[j], current[i] * scale, current[i + 1] * scale, current[i + 2] * scale)
    }
    gl.uniform4f(u[3], hit, hold, reply, phase)
    gl.uniform1f(u[4], style)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    ctx.drawImage(surface, 0, 0)
    return true
  }
}

// Some SignalRGB renderers expose only Canvas 2D. Sample the same equations
// at LED scale, then interpolate across the full layout with one draw.
function makeSoftwareField(): Field | null {
  var tile = document.createElement('canvas')
  var w = (tile.width = 64),
    h = (tile.height = 40)
  var c = tile.getContext('2d')!
  if (!c || !c.createImageData || !ctx.drawImage) return null
  var image = c.createImageData(w, h),
    data = image.data
  function sq(x: number) {
    return x * x
  }
  return function (brightness, hit, hold, reply, phase) {
    var k = Math.min(1, hit / 0.22)
    var attack = k * k * (3 - 2 * k)
    for (var j = 0, i = 0; j < h; j++) {
      for (var n = 0; n < w; n++) {
        var u = (n + 0.5) / w,
          v = 1 - (j + 0.5) / h
        var px = style > 1 ? v : u,
          py = style > 1 ? u : v
        if (style % 2) px = 1 - px
        var radius = Math.sqrt(sq(px - 0.5) + sq(py - 0.5))
        var arm = Math.sin(8 * radius - phase * 9 + (py - 0.5) * 4)
        var x = px + 0.14 * arm + 0.09 * Math.cos(6 * py + phase * 6)
        var flow = Math.sin(5 * x - phase * 9)
        var beam = Math.exp(-15 * sq(x - phase))
        var wave = 0.68 * Math.exp(-18 * sq(x - 1 + hit)) * attack
        var back = 0.9 * Math.exp(-22 * sq(px + phase - 1 - 0.14 * arm)) * reply
        var ring = 0.5 + 0.5 * Math.cos(radius * 17 - phase * 13 - hold * 5)
        var base = (0.37 + 0.17 * flow + 0.64 * beam) * (1 - wave) * (1 - back)
        var flare = (wave + 0.38 * hold * ring + 0.15 * beam) * (1 - back)
        for (var ch = 0; ch < 3; ch++) {
          data[i++] =
            brightness * (base * current[ch] + flare * current[ch + 3] + back * 1.35 * current[ch + 6])
        }
        data[i++] = 255
      }
    }
    c.putImageData(image, 0, 0)
    ctx.drawImage(tile, 0, 0, 320, 200)
    return true
  }
}

var softwareField: Field | null | undefined
// Draw a continuous field in layout space. Phrase attacks push a band
// across the room. A second voice answers it from the other side.
function paint() {
  window.requestAnimationFrame(paint)
  var now = Date.now(),
    elapsed = now - last
  if (elapsed < frameIntervalMs) return
  last = now
  var live = now - seen < lostSignalMs && seen !== 0
  for (var i = 0; i < current.length; i++) {
    var tau = !live ? fadeOutMs : i < 9 ? colourResponseMs : motionResponseMs
    current[i] += ((live ? target[i] : 0) - current[i]) * (1 - Math.exp(-elapsed / tau))
  }
  var brightness = (typeof level === 'undefined' ? 65 : Number(level)) / 100
  var pulse = current[9] / 255,
    hold = current[10] / 255,
    echo = current[11] / 255,
    phase = current[12] / 255
  if (typeof prismLighting !== 'undefined' && /^(1|true)$/i.test(String(prismLighting))) {
    try {
      if (renderField === undefined) renderField = makeField()
      if (renderField && renderField(brightness, pulse, hold, echo, phase)) return
    } catch (error) {
      renderField = null
    }
    try {
      if (softwareField === undefined) softwareField = makeSoftwareField()
      if (softwareField && softwareField(brightness, pulse, hold, echo, phase)) return
    } catch (error) {
      softwareField = null
    }
  }
  var band = 0.12 + phase * 0.76
  var washes = [
    [0, 200, 320, 0],
    [320, 200, 0, 0],
    [0, 100, 320, 100],
    [160, 200, 160, 0],
  ]
  var a = washes[style]
  var g = ctx.createLinearGradient(a[0], a[1], a[2], a[3])
  for (var j = 0; j <= 20; j++) {
    var x = j / 20,
      rgb = []
    var near = Math.exp(-18 * Math.pow(x - band, 2))
    var reply = echo * Math.exp(-25 * Math.pow(x - (1 - band), 2))
    for (var k = 0; k < 3; k++) {
      var light = (0.72 + 0.38 * near) * current[k] + 0.09 * near * current[k + 3]
      light += (0.32 * pulse + 0.26 * hold + 0.32 * reply) * current[k + 6]
      rgb.push(Math.min(255, Math.round(brightness * light)))
    }
    g.addColorStop(x, 'rgb(' + rgb.join(',') + ')')
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, canvas.width, canvas.height)
}
window.requestAnimationFrame(paint)
