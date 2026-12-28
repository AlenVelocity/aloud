import type { Box, LookRecord, Scene } from '../looks/types.js'
export interface Transform {
  x?: number
  y?: number
  sx?: number
  sy?: number
  ax?: number
  ay?: number
  r?: number
  skew?: number
  alpha?: number
  whole?: Transform
}
interface Motion {
  row: number
  dir: number
  amp: number
  bass: number
  box: Box
  far: number
  through: number
  s: number
  p: Box
  a: number
  b: number
}
interface Move {
  whole?: boolean
  letters?: boolean
  few?: boolean
  spread?: number
  from: (input: Motion & { k: number }) => Transform
  slip?: (input: { k: number }) => number
}
interface LightInput {
  angle: number
  s: number
  through: number
  bass: number
}
export interface Act {
  enter: string
  leave: string
  live: string
  light: string
  angle: number
  dir: number
  field: number
  build: boolean
}
// How type gets on, stays and gets off. Every move is a pure function of
// where one word (or letter) is in its arrival or exit, so a seek is exact.
import { clamp, smooth } from './score.js'

export const mix = (a: number, b: number, k: number) => a + (b - a) * k
const out = (x: number) => 1 - (1 - clamp(x)) ** 4
const swift = (x: number) => {
  x = clamp(x)
  return x < 0.5 ? 8 * x ** 4 : 1 - 8 * (1 - x) ** 4
}
// The knock after something heavy stops. s is seconds since it did.
const land = (s: number) => (s <= 0 ? 0 : Math.exp(-s * 9) * Math.sin(s * 27))

// Each arrival gets u = { k, s, p, row, dir, a, b, amp, box }: k runs from 0
// to 1 at the cue, s is the seconds after it, a and b are two fixed dice.
// It returns how far the piece is from its place: x, y, sx, sy, r (turn),
// skew, alpha, and the point it hangs from (ax, ay in its own box, y up).
export const arrivals: Record<string, Move> = {
  stretch: {
    from: (u) => ({
      sy: out(u.k) * (1 + 0.6 * u.amp * Math.sin(Math.PI * clamp(u.k))) - 0.1 * u.amp * land(u.s),
      sx: 1 + 0.05 * land(u.s),
      ay: u.row % 2,
    }),
  },
  track: {
    letters: true,
    from: (u) => ({
      x: (u.p.x + u.p.w / 2 - u.box.x - u.box.w / 2) * 1.5 * u.amp * (1 - swift(u.k)),
      sx: mix(0.35, 1, out(u.k)),
      alpha: clamp(u.k * 4),
    }),
  },
  hinge: {
    from: (u) => {
      const g = (1 - out(u.k)) * 1.55 - 0.2 * u.amp * land(u.s)
      return { sy: Math.cos(g), skew: Math.sin(g) * 0.7 * u.dir, ay: 1, alpha: clamp(u.k * 5) }
    },
  },
  drop: {
    spread: 0.5,
    from: (u) => ({
      y: -(1 - clamp(u.k) ** 2) * (u.p.y + u.p.h * 0.4),
      sy: 1 - 0.24 * u.amp * land(u.s),
      sx: 1 + 0.14 * u.amp * land(u.s),
      ay: 0,
    }),
  },
  slam: {
    whole: true,
    from: (u) => {
      const z = 1 + (1.1 + 2 * u.amp) * (1 - clamp(u.k) ** 3) - 0.05 * u.amp * land(u.s)
      return { sx: z, sy: z, r: (1 - clamp(u.k) ** 2) * 0.16 * u.dir * u.amp, alpha: clamp(u.k * 2.2) }
    },
  },
  swing: {
    from: (u) => ({
      r: -(1 - out(u.k)) * 1.45 * u.dir + 0.11 * u.amp * land(u.s * 0.7),
      ax: u.dir > 0 ? 0 : 1,
      ay: 1,
      alpha: clamp(u.k * 5),
    }),
  },
  whip: {
    from: (u) => ({
      x: u.dir * (1 - out(u.k)) * u.box.w * 1.1,
      skew: -u.dir * (0.8 * (1 - clamp(u.k)) - 0.16 * u.amp * land(u.s)),
      ay: 0,
    }),
  },
  scatter: {
    letters: true,
    few: true,
    from: (u) => {
      const q = 1 - swift(u.k)
      return {
        x: (u.a - 0.5) * u.box.w * 1.25 * q * u.amp,
        y: (u.b - 0.5) * u.box.h * 1.5 * q * u.amp,
        r: (u.a - 0.5) * 7 * q * u.amp,
        sx: 1 + (u.b * 2 - 0.8) * q,
        sy: 1 + (u.b * 2 - 0.8) * q,
        alpha: clamp(u.k * 6),
      }
    },
  },
  swell: {
    letters: true,
    spread: 0.6,
    from: (u) => {
      const z = Math.max(0, out(u.k) + 0.16 * u.amp * land(u.s))
      return { sx: z, sy: z }
    },
  },
  // The colours arrive one by one and the ink only shows once they line up.
  plates: {
    whole: true,
    slip: (u) => 1 - out(u.k),
    from: (u) => ({ alpha: u.k > 0.62 ? 1 : 0, sx: 1 - 0.02 * land(u.s), sy: 1 - 0.02 * land(u.s) }),
  },
  roll: {
    from: (u) => {
      const q = 1 - out(u.k)
      return { y: q * u.box.h * (0.7 + 0.3 * u.row), sy: 1 + 0.8 * q, skew: 0.25 * q * u.dir, ay: 0 }
    },
  },
}

// Exits get k from 0 to 1. The last word has been sung by then. far is how
// much further it is to the edge for a line that has already stepped back.
export const exits: Record<string, Move> = {
  fall: {
    letters: true,
    from: (u) => {
      const k = clamp(u.k * 1.5 - u.a * 0.5)
      return {
        y: k * k * u.box.h * 1.5 * u.far,
        r: (u.b - 0.5) * 2.4 * k * u.amp,
        x: (u.a - 0.5) * k * u.box.w * 0.15,
      }
    },
  },
  crush: {
    whole: true,
    from: (u) => ({ sy: 1 - swift(u.k) * 0.995, sx: 1 + 0.5 * u.k * u.k, ay: 0, alpha: u.k < 0.97 ? 1 : 0 }),
  },
  through: {
    whole: true,
    from: (u) => {
      const z = 1 + 11 * clamp(u.k) ** 3
      return {
        sx: z,
        sy: z,
        ax: 0.2 + 0.6 * u.a,
        ay: 0.3 + 0.4 * u.b,
        r: 0.3 * u.dir * u.k * u.k * u.amp,
        alpha: 1 - clamp(u.k * 6 - 5),
      }
    },
  },
  split: { from: (u) => ({ x: u.dir * u.k ** 3 * u.box.w * 1.25 * u.far, skew: u.dir * u.k * 0.6 }) },
  plates: { whole: true, slip: (u) => u.k ** 2, from: (u) => ({ alpha: u.k < 0.45 ? 1 : 0 }) },
  drain: {
    letters: true,
    few: true,
    from: (u) => {
      const k = clamp(u.k * 1.6 - 0.6 * u.a) ** 2
      return {
        x: (u.box.x + u.box.w * 0.5 - u.p.x - u.p.w / 2) * k,
        y: (u.box.y + u.box.h * 0.55 - u.p.y) * k,
        r: u.dir * 3 * k,
        sx: 1 - k,
        sy: 1 - k,
      }
    },
  },
  blow: {
    letters: true,
    from: (u) => {
      const k =
        clamp(
          u.k * 1.7 - 0.7 * (u.dir > 0 ? 1 - (u.p.x - u.box.x) / u.box.w : (u.p.x - u.box.x) / u.box.w),
        ) ** 2
      return {
        x: u.dir * k * u.box.w * 1.45 * u.far,
        y: (u.b - 0.65) * k * u.box.h * 1.1,
        r: (u.a - 0.3) * 4 * k * u.dir,
      }
    },
  },
  lift: {
    from: (u) => {
      const k = clamp(u.k * 1.5 - u.row * 0.16) ** 3
      return { y: -k * u.box.h * 1.4 * u.far, sy: 1 + k * 1.6, ay: 0 }
    },
  },
  shut: {
    from: (u) => {
      const g = clamp(u.k * 1.25 - u.row * 0.08) ** 2 * 1.57
      return { sy: Math.cos(g), skew: Math.sin(g) * 0.7 * u.dir, ay: 0 }
    },
  },
}

// What a line does while it is sung. Small enough to read through.
export const lives: Record<string, (u: Motion) => Transform | null> = {
  still: () => null,
  creep: (u) => ({ whole: { sx: 1 + 0.055 * u.amp * u.through, sy: 1 + 0.055 * u.amp * u.through } }),
  lean: (u) => ({
    whole: {
      r: u.dir * 0.042 * u.amp * smooth(u.through),
      sx: 1 + 0.02 * u.through,
      sy: 1 + 0.02 * u.through,
    },
  }),
  shelves: (u) => ({ x: (u.row % 2 ? 1 : -1) * u.dir * (0.5 - u.through) * u.box.w * 0.035 * u.amp }),
  wave: (u) => ({ y: Math.sin(u.s * 3.2 + (u.p.x / u.box.w) * 7) * u.p.h * 0.035 * u.amp }),
  beat: (u) => ({ sy: 1 + 0.07 * u.amp * u.bass, ay: 0 }),
  slant: (u) => ({ skew: 0.12 * u.amp * Math.sin(u.s * 1.1 + u.row) }),
}

// Where the light comes from. Gives the depth of the lettering as [x, y]
// and how strongly it runs to a vanishing point.
export const lights: Record<string, (u: LightInput) => [number, number, number]> = {
  orbit: (u) => [Math.cos(u.angle + u.s * 1.7), Math.sin(u.angle + u.s * 1.7), 0],
  sun: (u) => [
    Math.cos(u.angle + u.through * 1.4) * (0.6 + 1.3 * u.through),
    Math.sin(u.angle + u.through * 1.4) * (0.6 + 1.3 * u.through),
    0,
  ],
  pulse: (u) => [Math.cos(u.angle) * (0.45 + 1.5 * u.bass), Math.sin(u.angle) * (0.45 + 1.5 * u.bass), 0],
  swing: (u) => [Math.sin(u.s * 2.1 + u.angle) * 1.3, 0.75, 0],
  deep: (u) => [0.12 * Math.cos(u.angle), 0.12 * Math.sin(u.angle), 0.9 + 0.6 * u.bass],
  long: (u) => [Math.cos(u.angle) * 2.3 * smooth(u.s * 1.8), Math.sin(u.angle) * 2.3 * smooth(u.s * 1.8), 0],
}

const CALM = ['stretch', 'track', 'plates', 'hinge', 'roll'],
  FAST = ['stretch', 'whip', 'swell', 'slam', 'hinge']
const HOOK = ['slam', 'plates', 'scatter', 'swell', 'track'],
  HOOK_OUT = ['through', 'split', 'blow', 'plates']
// A bag of names, shuffled by the song. Nothing comes twice in a row.
function draw(names: string[], dice: (i: number) => number, index: number, last?: string) {
  let at = Math.floor(dice(index) * names.length)
  if (names[at] === last) at = (at + 1 + Math.floor(dice(index + 0.5) * (names.length - 1))) % names.length
  return names[at]
}

/** Gives every scene of a song its own way in, through and out. */
export function direct(record: LookRecord, rand: (seed: number, i: number) => number) {
  const { seed, scenes } = record,
    dice = (salt: number) => (i: number) => rand(seed + salt, i)
  let last: Act | undefined
  return scenes.map((line, i) => {
    const long = line.until - line.t,
      size = line.text.length
    const few = (names: string[]) => names.filter((n) => size < 34 || !(arrivals[n] ?? exits[n]).few)
    // A line that comes back does what it did the last time.
    const key = line.hook ? line.id % 997 : i
    const enter = line.hook ? HOOK : line.title ? CALM : long < 1.1 ? FAST : Object.keys(arrivals)
    const leave = line.hook ? HOOK_OUT : long < 1.1 ? ['crush', 'split', 'lift', 'shut'] : Object.keys(exits)
    last = {
      enter: draw(few(enter), dice(11), key, last?.enter),
      leave: draw(few(leave), dice(23), key, last?.leave),
      live: long < 1.1 ? 'still' : draw(Object.keys(lives).slice(1), dice(31), key, last?.live),
      light: draw(Object.keys(lights), dice(41), key, last?.light),
      angle: rand(seed + 53, key) * 6.283,
      dir: rand(seed + 59, key) < 0.5 ? 1 : -1,
      field: Math.floor(rand(seed + 61, line.section) * 5),
      // Built up word by word, with the camera pulling back to make room.
      build: !!line.words && !line.hook && rand(seed + 67, key) < 0.65,
    }
    return last
  })
}

/** When a scene hands over. The last voice gets to finish, then the gap belongs to the movement. */
export function handover(
  line: Pick<Scene, 't'>,
  next: Pick<Scene, 't' | 'until'> | undefined,
  spoken: number,
) {
  if (!next) return 0
  const quiet = next.t - spoken
  return Math.max(0.07, Math.min(0.46, quiet + 0.05, (next.t - line.t) * 0.34, (next.until - next.t) * 0.5))
}
