import type { Box, Scene, Vocal } from './types.js'
import { rand, clamp, mix } from './kit.js'
import type { Word } from './types.js'

export type Axis = 'x' | 'y'
export type Rect = [x: number, y: number, w: number, h: number]
export interface Glyph {
  ch: string
  font: string
  l: number
  up: number
  w: number
  h: number
  a: number
  turn?: boolean
  slab?: boolean
}
export interface Part {
  from: number
  word?: Word
}
export interface Leaf {
  leaf: true
  axis?: never
  giant?: never
  glyphs: Glyph[]
  letter?: number
  text: string
  cj: boolean
  chars: string[]
  parts: Part[]
  a: number
  stack?: boolean
  on?: number
  off?: number
  measured?: boolean
  tone: number
  pull: number[]
  plan?: Plan
}
export interface CutNode {
  leaf?: false
  axis: Axis
  kids: Node[]
  lean?: number
  giant?: number
  a?: number
  rest?: number[]
  heads?: number[]
  cues?: number[][]
  /** The rows are one word bouncing, each lower than the one before. */
  bounce?: boolean
}
export type Node = Leaf | CutNode
export interface Cell extends Box {
  leaf: Leaf
  turn?: [number, number]
  from?: number
  to?: number
}
export type PaintCell = Cell | { slab: Rect; fit: Rect; cells: Cell[] }
export type Transform = [number, number, number, number, number, number, [number, number]?]
export interface Cut {
  kind: string
  root: Node
  upright?: boolean
  score?: number
}
export interface Insertion {
  node: Shape
  at: number
  k: number
  put: (...r: Rect) => void
}
export interface Hole extends Insertion {
  node: Node
}
export interface Plan {
  scene: Scene
  root: Node
  words: Leaf[]
  kind: string
  older?: string
  cap: number
  timed: boolean
  spell: boolean
  seed: number
  aspect: number
  cues: { at: number; state: number; slow: number }[]
  lead: number
  start: number
  voice?: Vocal
  way: string
  way2?: string
  goes: string
  side: number
}
export interface Speech {
  v: Vocal
  cj: boolean
  cuts: Map<number, Node>
  seed: number
}
export interface Effects {
  deal?: (n: Node) => number
  funnel?: number
  cascade?: (n: Node) => number
}
export interface Pressed {
  colour: number
  list: { g: Glyph; x: number; w: number }[]
}
export type Tones = (string[][] & { deep: string[] })[] & { id?: string; voice: string[][] }
export const sum = (a: number[]) => {
  let n = 0
  for (const v of a) n += v
  return n
}

// Rubber: leaves with no speed, passes the mark, comes back.
export function snap(s: number, bounce = 0.5) {
  if (s <= 0) return 0
  const a = mix(22, 8.5, bounce),
    w = 20
  return 1 - Math.exp(-a * s) * (Math.cos(w * s) + (a / w) * Math.sin(w * s))
}

// ---- the tree -------------------------------------------------------------

// How wide a node wants to be for its height. Sharing by this gives every
// letter in the tree the same amount of stretch.
export function natural(n: Node): number {
  if (n.leaf)
    return (n.a = n.stack
      ? 1 / sum(n.glyphs.map((g) => 1 / g.a))
      : sum(n.glyphs.map((g) => g.a)) + 0.04 * (n.glyphs.length - 1))
  const kids = n.kids.map(natural)
  return (n.a = n.axis === 'x' ? sum(kids) : 1 / sum(kids.map((a) => 1 / a)))
}
export function settle(n: Node, seed: number, uneven: number) {
  if (n.leaf) return
  const v = n.kids.map(
    (k, i) =>
      (n.axis === 'x' ? k.a! : 1 / k.a!) *
      Math.exp(
        uneven *
          ((n.lean ?? 0) * (i - (n.kids.length - 1) / 2) + (rand(seed, i * 7 + n.kids.length) - 0.5) * 1.4),
      ),
  )
  const all = sum(v)
  n.rest = v.map((x) => x / all)
  n.cues = []
  n.heads = []
  n.kids.forEach((k, i) => settle(k, seed + 31 * (i + 1), uneven))
}
export const leavesOf = (n: Node): Leaf[] => (n.leaf ? [n] : n.kids.flatMap(leavesOf))
// For writing that runs from the right: the same cuts, seen in a mirror.
export function mirror(n: Node) {
  if (n.leaf) return n
  n.kids.forEach(mirror)
  if (n.axis === 'x') {
    n.kids = [...n.kids].reverse()
    if (n.lean) n.lean = -n.lean
    if (n.giant != null) n.giant = n.kids.length - 1 - n.giant
  }
  return n
}
export const box = (axis: Axis, kids: Node[], lean?: number): Node =>
  kids.length === 1 ? kids[0] : { axis, kids, lean }

// Cut a run into n neighbouring groups of about the same length.
export function groups(leaves: Leaf[], n: number) {
  const out = []
  let from = 0,
    left = sum(leaves.map((l) => l.a))
  for (; n > 1; n--) {
    let to = from,
      w = 0
    while (to < leaves.length - n + 1 && (to === from || w + leaves[to].a / 2 < left / n)) w += leaves[to++].a
    out.push(leaves.slice(from, to))
    left -= w
    from = to
  }
  out.push(leaves.slice(from))
  return out
}

// Every way there is to cut one line.
export function cuts(leaves: Leaf[], held: number) {
  const n = leaves.length,
    all: Cut[] = []
  const add = (kind: string, root: Node) => all.push({ kind, root })
  if (n === 1) return [{ kind: 'one', root: leaves[0] }] as Cut[]
  if (n <= 6) add('rows', box('y', leaves))
  if (n <= 8) add('columns', box('x', leaves))
  if (n >= 3 && n <= 8) {
    add('stairs', box('x', leaves, 0.55))
    if (n <= 5) add('steps', box('y', leaves, 0.5))
  }
  for (let k = 2; k <= 6 && k < n; k++)
    add(
      'bands',
      box(
        'y',
        groups(leaves, k).map((g) => box('x', g)),
      ),
    )
  for (let k = 2; k <= 4 && k < n; k++)
    add(
      'stacks',
      box(
        'x',
        groups(leaves, k).map((g) => box('y', g)),
      ),
    )
  if (n >= 3 && n <= 7)
    for (const first of ['x', 'y'] as const) {
      const turn = (list: Leaf[], axis: Axis): Node =>
        list.length === 1 ? list[0] : { axis, kids: [list[0], turn(list.slice(1), axis === 'x' ? 'y' : 'x')] }
      add('spiral', turn(leaves, first))
    }
  if (n >= 3 && n <= 10) {
    const sides = held > 0 && held < n - 1 ? [held] : [0, n - 1]
    for (const at of sides)
      for (const [a, b] of [
        ['x', 'y'],
        ['y', 'x'],
      ] as const) {
        const before = leaves.slice(0, at),
          after = leaves.slice(at + 1)
        const root: CutNode = {
          axis: a,
          kids: [before.length && box(b, before), leaves[at], after.length && box(b, after)].filter(
            (n): n is Node => !!n,
          ),
        }
        root.giant = root.kids.indexOf(leaves[at])
        add('giant', root)
      }
  }
  return all
}

// inserts: [{ node, at, k, put }] opens a hole of share k inside a node.
export interface ShapeLeaf {
  leaf: true
  glyphs: unknown[]
}
export interface Branch {
  leaf?: false
  axis: Axis
  kids: Shape[]
}
export type Shape = ShapeLeaf | Branch
export const lay: {
  (
    n: Node,
    x: number,
    y: number,
    w: number,
    h: number,
    shares: (n: CutNode) => number[],
    out: PaintCell[],
    inserts?: Hole[] | null,
  ): void
  (
    n: Shape,
    x: number,
    y: number,
    w: number,
    h: number,
    shares: (n: Branch) => number[],
    out: Box[],
    inserts?: Insertion[] | null,
  ): void
} = placeCells
export function placeCells<L extends ShapeLeaf, B extends { leaf?: false; axis: Axis; kids: (L | B)[] }>(
  n: L | B,
  x: number,
  y: number,
  w: number,
  h: number,
  shares: (n: B) => number[],
  out: ((Box & { leaf?: L; from?: number; to?: number }) | { slab: Rect })[],
  inserts?: Insertion[] | null,
) {
  const holes = inserts?.filter((i) => i.node === n && i.k > 0.0005) ?? []
  if (n.leaf) {
    if (!holes.length) {
      out.push({ leaf: n, x, y, w, h })
      return
    }
    const { at, k, put } = holes[0],
      m = n.glyphs.length,
      side = w * (1 - k)
    const cut = m > 1 ? clamp(at / m) : 0.5,
      a = side * cut
    if (m > 1) out.push({ leaf: n, x, y, w: a, h, from: 0, to: at })
    else out.push({ leaf: n, x, y, w: a, h })
    put(x + a, y, w * k, h)
    out.push({ leaf: n, x: x + a + w * k, y, w: side - a, h, from: m > 1 ? at : 0, to: m })
    return
  }
  const v = shares(n),
    hole = sum(holes.map((i) => i.k)),
    left = Math.max(0, 1 - hole),
    across = n.axis === 'x'
  let p = 0
  const step = (s: number, f: (...b: Rect) => void) => {
    across ? f(x + p * w, y, s * w, h) : f(x, y + p * h, w, s * h)
    p += s
  }
  for (let i = 0; i <= n.kids.length; i++) {
    for (const o of holes) if (o.at === i) step(o.k, o.put)
    if (i < n.kids.length)
      step(v[i] * left, (...b) => placeCells<L, B>(n.kids[i], ...b, shares, out, inserts))
  }
}

export function pathTo(root: Node, leaf: Leaf): [CutNode, number][] | null {
  if (root === leaf) return []
  if (root.leaf) return null
  for (const [i, k] of root.kids.entries()) {
    const p = pathTo(k, leaf)
    if (p) return [[root, i], ...p]
  }
  return null
}

// The cut that gives one word the room to be read: a big part of the sheet,
// close enough to its own shape.
export function swell(root: Node, leaf: Leaf, cue: number, aspect: number, area: number, lean: number) {
  const path = pathTo(root, leaf)!,
    nx = path.filter(([n]) => n.axis === 'x').length,
    ny = path.length - nx
  let best = Infinity,
    at = [1, 1],
    off = 0
  for (let i = 0; i < 9; i++)
    for (let j = 0; j < 9; j++) {
      const fx = nx ? 0.28 + i * 0.075 : 1,
        fy = ny ? 0.28 + j * 0.075 : 1
      const pull = Math.log((aspect * fx) / fy / leaf.a)
      const cost =
        3 * Math.max(0, Math.abs(pull - lean) - 0.3) +
        6 * Math.max(0, Math.abs(pull) - 1.05) +
        1.1 * Math.abs(Math.log((fx * fy) / area))
      if (cost < best) {
        best = cost
        at = [fx, fy]
        off = Math.abs(pull)
      }
    }
  for (const [node, i] of path) {
    const share = node.axis === 'x' ? at[0] ** (1 / nx) : at[1] ** (1 / ny),
      others = 1 - node.rest![i]
    node.heads![cue] = i
    node.cues![cue] = node.rest!.map((r, k) => (k === i ? share : ((1 - share) * r) / others))
  }
  return off
}
