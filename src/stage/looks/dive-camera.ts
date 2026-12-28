export interface Transform {
  a: number[]
  b: number[]
}
// Turning, scaling and moving a plane: p -> a * p + b, on complex numbers.
export const times = (p: number[], q: number[]) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]]
const over = (p: number[], q: number[]) => {
  const d = q[0] ** 2 + q[1] ** 2
  return [(p[0] * q[0] + p[1] * q[1]) / d, (p[1] * q[0] - p[0] * q[1]) / d]
}
export const SAME = { a: [1, 0], b: [0, 0] }
export const after = (m: Transform, n: Transform) => {
  const b = times(m.a, n.b)
  return { a: times(m.a, n.a), b: [b[0] + m.b[0], b[1] + m.b[1]] }
}
export const inverse = (m: Transform) => {
  const a = over([1, 0], m.a),
    b = times(a, m.b)
  return { a, b: [-b[0], -b[1]] }
}
export const about = (x: number, y: number, z: number, turn = 0) => {
  const a = [z * Math.cos(turn), z * Math.sin(turn)],
    c = times(a, [x, y])
  return { a, b: [x - c[0], y - c[1]] }
}
export const sizeOf = (m: Transform) => Math.hypot(m.a[0], m.a[1])

// The way from one shot to the next: an even spiral about the one point that
// both of them share, so the zoom never drifts sideways.
export function spiral(nest: Transform, turn: number) {
  const end = inverse(nest),
    depth = Math.log(sizeOf(end))
  const still = over(end.b, [1 - end.a[0], -end.a[1]])
  return {
    x: still[0],
    y: still[1],
    depth,
    turn: -turn,
    at: (u: number) => about(still[0], still[1], Math.exp(depth * u), -turn * u),
  }
}

// One fall from start to finish, 0 to 1: it only gets faster until it is well
// past the middle, and then it settles. unfall() is the way back.
const slope = (v: number) => 1 / (1 + Math.exp(-9 * (v - 0.56))),
  foot = slope(0)
export const fall = (x: number) => (slope(x) - foot) / (1 - foot)
export const unfall = (k: number) => 0.56 - Math.log(1 / (foot + (1 - foot) * k) - 1) / 9
