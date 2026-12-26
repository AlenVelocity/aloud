// Three papers for a song, taken from its cover: the colours that are really
// there, set at the strength where each one looks its best.
const wrap = h => (h % 360 + 360) % 360
const apart = (a, b) => Math.abs((a - b + 540) % 360 - 180)

// Pixels in, [lightness, chroma, hue] out. OKLCH, because equal steps in it look equal.
function lch(r, g, b) {
  const [x, y, z] = [r, g, b].map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  const l = Math.cbrt(.4122 * x + .5363 * y + .0515 * z), m = Math.cbrt(.2119 * x + .6807 * y + .1074 * z), s = Math.cbrt(.0883 * x + .2817 * y + .63 * z)
  const p = 1.978 * l - 2.4286 * m + .4506 * s, q = .026 * l + .7828 * m - .8087 * s
  return [.2105 * l + .7936 * m - .0041 * s, Math.hypot(p, q), wrap(Math.atan2(q, p) * 180 / Math.PI)]
}

/** What a cover is made of: up to three hues, strongest first, how light it is and how much colour it has. */
export function read(pixels) {
  const bins = new Float32Array(36)
  let light = 0, colour = 0, n = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue
    const [l, c, h] = lch(pixels[i], pixels[i + 1], pixels[i + 2])
    light += l
    n++
    if (c < .035) continue
    // One bright speck shouldn't outvote an entire sleeve.
    bins[Math.floor(h / 10) % 36] += Math.min(c, .2) * Math.min(1, l * 2)
    colour += c
  }
  if (!n) return null
  const votes = bins.map((v, i) => 2 * v + bins[(i + 35) % 36] + bins[(i + 1) % 36])
  const all = votes.reduce((a, b) => a + b, 0), hues = []
  while (all && hues.length < 3) {
    let best = -1
    votes.forEach((v, i) => { if (v > (votes[best] ?? 0) && hues.every(h => apart(h, i * 10 + 5) > 45)) best = i })
    if (best < 0 || votes[best] < all * .018) break
    hues.push(best * 10 + 5)
  }
  return { hues, light: light / n, colour: colour / n }
}

export function sample(img) {
  if (!img) return null
  try {
    const c = new OffscreenCanvas(48, 48).getContext('2d')
    c.drawImage(img, 0, 0, 48, 48)
    return read(c.getImageData(0, 0, 48, 48).data)
  } catch { return null }
}

const CREAM = '#fff9e9', COAL = '#17151c'
// The strongest colour a screen can show at that lightness without the hue sliding off.
function fits(l, c, h) {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180)
  const x = (l + .3963 * a + .2158 * b) ** 3, y = (l - .1056 * a - .0639 * b) ** 3, z = (l - .0895 * a - 1.2915 * b) ** 3
  return [4.0767 * x - 3.3077 * y + .231 * z, -1.2685 * x + 2.6098 * y - .3413 * z, -.0042 * x - .7034 * y + 1.7076 * z].every(v => v > -.002 && v < 1.002)
}
function paint(l, c, h, type) {
  while (c > .01 && !fits(l, c, h)) c -= .004
  return { ground: `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${wrap(h).toFixed(0)})`, type }
}
// Yellow and lime only work bright. Blue and violet only work deep.
const near = (h, centre, width) => Math.max(0, 1 - apart(h, centre) / width)
// Deep yellow is brown and deep sky is grey, so those two lean on their neighbours.
const lean = h => h > 48 && h < 95 ? 36 + (h - 48) * .1 : h >= 95 && h < 135 ? 146 : h + 15 * near(h, 232, 32)
function deep(h, l = .49) {
  h = lean(wrap(h))
  return paint(l - .07 * near(h, 285, 70) + .04 * near(h, 22, 40), (.19 + .04 * near(h, 285, 70) - .07 * near(h, 190, 60)) * (l < .4 ? .76 : 1), h, CREAM)
}
const bright = h => paint(.845 + .035 * near(h, 100, 45) - .1 * near(h, 45, 32), .165 + .02 * near(h, 120, 50) - .035 * near(h, 215, 50) - .02 * near(h, 300, 50), h, COAL)

/** Verse, hook and turn. Each pair is a flat ground with type that reads on it. */
export function inks(seed, cover) {
  const { hues = [], light = .5, colour = 1 } = cover || {}
  const h = (hues[0] ?? (seed >>> 5) % 360) + (seed >>> 14) % 13 - 6
  const turn = seed & 8 ? 1 : -1
  const second = hues[1] ?? h + turn * 146, third = hues[2] ?? h - turn * (hues.length ? 34 : 68)
  // A sleeve with no colour stays black and white, with one loud ink.
  if (cover && (colour < .022 || !hues.length)) {
    const loud = hues[0] ?? [25, 264, 95, 150, 330, 48][(seed >>> 5) % 6]
    const black = paint(.2, .012, loud, CREAM), white = paint(.94, .012, loud, COAL)
    return light > .62 ? [white, near(loud, 100, 60) ? bright(loud) : deep(loud, .51), black] : [black, white, near(loud, 100, 60) ? bright(loud) : deep(loud, .51)]
  }
  // Mostly yellow, or a pale sleeve: the song opens on its light side.
  if (near(h, 100, 42) > .1 || (light > .74 && seed & 16)) return [bright(h), deep(second), deep(third, .37)]
  return [deep(h, light < .3 ? .43 : .495), bright(second), deep(third, .37)]
}
