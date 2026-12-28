import { mix, rand, smooth } from './kit.js'
import { snap, pathTo, sum } from './stretch-tree.js'
import type { Leaf, Plan, Effects, CutNode } from './stretch-tree.js'

// Which keyframes are pulling right now. The weights always add up to one.
function pulls(plan: Plan, t: number, still: boolean, bounce: number) {
  const cues = plan.cues ?? []
  const u = cues.map((q) => (still ? +(t >= q.at + 0.05) : snap((t - q.at) / q.slow, bounce)))
  const a = [[-1, 1 - (u[0] ?? 0)]]
  cues.forEach((q, i) => {
    const k = u[i] - (u[i + 1] ?? 0)
    if (k) a.push([q.state, k])
  })
  return a.filter((p) => Math.abs(p[1]) > 0.0004)
}

// A held note: 0 at the attack, 1 when it lets go, then a snap back.
export function holding(w: Leaf, t: number, still: boolean, bounce: number) {
  if (!w.measured || w.off! - w.on! < 0.55 || t < w.on!) return 0
  const long = w.off! - w.on!,
    p =
      Math.min(1, 0.45 + long * 0.35) *
      smooth((Math.min(t, w.off!) - w.on! - 0.16) / Math.max(0.3, long * 0.85 - 0.16))
  return still ? (t < w.off! ? p : 0) : t < w.off! ? p : p * (1 - snap(t - w.off!, bounce))
}

// With no word times to follow, the sheet cuts itself again now and then.
// A line stays easy to read. A title has nothing to lose and goes further.
export function recut(plan: Plan, t: number, still: boolean, bounce: number, songSeed: number) {
  const s = plan.scene,
    since = t - s.t
  if (still || plan.timed || since < 0) return () => 1
  const beat = s.title ? 1.5 + rand(songSeed, 8) * 0.7 : Math.max(0.9, Math.min(2.2, (s.end - s.t) * 0.46))
  const amount = s.title ? 1.26 : plan.spell ? 0.81 : 0.45,
    n = Math.floor(since / beat),
    swing = snap(since - n * beat, bounce)
  const to = (k: number, id: number, i: number) =>
    k < 0 ? 0 : (rand(plan.seed + 97 * id, k * 13 + i) - 0.5) * 2
  return (id: number, i: number, part = 1) =>
    Math.exp(amount * part * mix(to(n - 1, id, i), to(n, id, i), swing))
}

export function sharesFor(
  plan: Plan,
  t: number,
  { deal, funnel = 0, cascade }: Effects,
  still: boolean,
  bounce: number,
  songSeed: number,
) {
  const on = pulls(plan, t, still, bounce),
    cache = new Map<CutNode, number[]>()
  let hold = 0,
    holder = null
  if (plan.timed)
    for (const w of plan.words) {
      const h = holding(w, t, still, bounce)
      if (Math.abs(h) > Math.abs(hold)) {
        hold = h
        holder = w
      }
    }
  const held = holder && new Map(pathTo(plan.root, holder)!),
    out = funnel > 0 && new Map(pathTo(plan.root, plan.words.at(-1)!)!)
  const creep = (state: number) => (still ? 0 : 0.425 * smooth((t - plan.words[state].on!) / 1.1))
  const cut = recut(plan, t, still, bounce, songSeed)
  return (node: CutNode) => {
    let v = cache.get(node)
    if (v) return v
    const id = cache.size + 1
    v = node.rest!.map((r, i) => {
      let x = 0
      for (const [state, k] of on) {
        const cut = state >= 0 && node.cues![state]
        if (!cut) {
          x += k * r
          continue
        }
        // The word being sung keeps leaning on its neighbours.
        const big = node.heads![state] === i
        x += k * (big ? 1 - (1 - cut[i]) * (1 - creep(state)) : cut[i] * (1 - creep(state)))
      }
      if (!still) x *= Math.exp((plan.timed ? 0.07 : 0.1) * Math.sin(t * 1.3 + id * 1.7 + i * 2.1))
      x *= cut(id, i)
      if (held?.has(node) && held.get(node) !== i) x *= Math.max(0.02, 1 - 0.744 * hold)
      if (deal) x *= deal(node.kids[i])
      if (cascade) x *= cascade(node.kids[i])
      if (out && out.has(node) && out.get(node) !== i) x *= 1 - funnel
      return Math.max(0.0022, x)
    })
    const all = sum(v)
    v = v.map((x) => x / all)
    cache.set(node, v)
    return v
  }
}
