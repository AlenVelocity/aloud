import { openPaint, PLAIN } from './stretch-paint.js'
import { sharesFor } from './stretch-shares.js'
import {
  lay,
  snap,
  sum,
  natural,
  settle,
  leavesOf,
  mirror,
  box,
  groups,
  cuts,
  swell,
} from './stretch-tree.js'
import type {
  Glyph,
  Leaf,
  Part,
  Node,
  CutNode,
  Cell,
  PaintCell,
  Hole,
  Plan,
  Speech,
  Effects,
  Pressed,
  Tones,
  Rect,
} from './stretch-tree.js'
import type { LookView, LookRecord, LookFrame, CanvasContext, Scene, Line, Vocal } from './types.js'
import {
  clamp,
  smooth,
  mix,
  rand,
  pieces,
  isSolid,
  isUnspaced,
  isRTL,
  isJoined,
  capitals,
  upright,
} from './kit.js'
import { FACE, TALL, faceFor } from '../faces.js'

export { lay, snap }
export type { Shape, Branch } from './stretch-tree.js'
// The window is one sheet of rubber cut into cells, and every word owns a cell.
// Letters fill their cell edge to edge, so room for one word is always taken
// from the others. Each cut is a tree of rows and columns whose shares add up
// to one, which is why the screen is exactly full in every frame, even while a
// spring is overshooting.

export const context = '2d'

const EM = 200
const tall = () => `400 ${EM}px ${TALL}`,
  wide = () => `1000 ${EM}px ${FACE}`
const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' })
// Joined letters are pulled as one, like a rubber stamp of the word.
const whole = (s: string) => isJoined(s) || isRTL(s)
const graphemes = (s: string) => Array.from(segmenter.segment(s), (g) => g.segment)
const SMALL = /[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/
// ---- letters --------------------------------------------------------------

// A plain I pulled wide is only a block, so on its own it gets its serifs.
const SLAB = { ch: 'I', font: '', slab: true, l: 0, up: 1, w: 1, h: 1, a: 0.62 }

function makeFonts(c: CanvasContext) {
  const known = new Map<string, Glyph>(),
    refs = new Map<string, ReturnType<typeof measure>>()
  const measure = (font: string, ch: string) => {
    c.font = font
    const m = c.measureText(ch)
    return {
      l: m.actualBoundingBoxLeft,
      r: m.actualBoundingBoxRight,
      up: m.actualBoundingBoxAscent,
      down: m.actualBoundingBoxDescent,
      adv: m.width,
    }
  }
  return (font: string, ch: string) => {
    const id = font + ch
    let g = known.get(id)
    if (g) return g
    const cj = isSolid(ch) || /[〜～]/.test(ch),
      like = whole(ch)
        ? ch
        : /\p{Script=Hangul}/u.test(ch)
          ? '를'
          : /\p{Script=Thai}/u.test(ch)
            ? 'ก'
            : cj
              ? '国'
              : 'H',
      base = font + like
    if (!refs.has(base)) refs.set(base, measure(font, like))
    const ref = refs.get(base)!,
      m = measure(font, ch)
    let { l, r, up, down } = m
    // Marks, small kana and flat strokes keep their height in the line. Pulled
    // to the full height they would turn into other letters.
    if (SMALL.test(ch) || up + down < 0.62 * (ref.up + ref.down) || !/[\p{L}\p{N}!?&]/u.test(ch)) {
      up = Math.max(ref.up, up > ref.up * 1.3 ? 0 : up)
      down = ref.down
    }
    if (l + r < 1) {
      l = 0
      r = m.adv || EM * 0.3
    }
    g = { ch, font, l, up, a: 0, w: l + r, h: Math.max(1, up + down), turn: /[ー〜～…]/.test(ch) }
    g.a = Math.max(0.12, g.w / g.h)
    known.set(id, g)
    return g
  }
}

// ---- the look -------------------------------------------------------------

export function open(canvas: HTMLCanvasElement): LookView {
  const c = canvas.getContext('2d', { alpha: false })!
  const glyph = makeFonts(c)
  let record: LookRecord | null,
    plans: Plan[] = [],
    spoken = new Map<number, Speech>(),
    flat = new Map<number, Pressed>(),
    size = '',
    W: number,
    H: number,
    G: number,
    floor: number,
    bounce: number,
    still: boolean,
    tones: Tones
  const { stamp, face, drawCells, others, begin } = openPaint(c)

  // -- setting a line --

  const lettering = (leaf: Leaf, font: string) =>
    leaf.chars.length === 1 && leaf.chars[0] === 'I' && leaf.letter == null
      ? [SLAB]
      : leaf.chars.map((ch) => glyph(font, ch))

  function leafOf(text: string, cj: boolean, extra: { parts: Part[]; letter?: number }) {
    const shown = cj
      ? text.replace(/^["“”「『]+(?=.)|(?<=.)["“”「」『』、。]+$/gu, '')
      : capitals(text).replace(/^["“”(]+(?=.)|(?<=[\p{L}\p{N}!?'])[,.;:"”)]+$/gu, '')
    const chars = whole(shown) ? [upright(shown)] : graphemes(shown).filter((ch) => ch.trim())
    const leaf = { leaf: true, text: shown, cj, chars, ...extra } as Leaf
    leaf.glyphs = lettering(leaf, cj ? wide() : tall())
    natural(leaf)
    return leaf
  }

  function wordsOf(line: Pick<Line, 'text' | 'words'>) {
    const out: { text: string; cj: boolean; parts: Part[] }[] = []
    for (const p of pieces(line)) {
      const cj = isSolid(p.text),
        last = out.at(-1)
      // Timed syllables of one word stay in one cell.
      if (last && !p.space && !isUnspaced(p.text) && !isUnspaced(last.text)) {
        last.parts.push({ from: last.text.length, word: p.word })
        last.text += p.text
      } else if (!/[\p{L}\p{N}]/u.test(p.text) && last) last.text += p.text
      else out.push({ text: p.text, cj, parts: [{ from: 0, word: p.word }] })
    }
    return out.map((w) => {
      const leaf = leafOf(w.text, w.cj, { parts: w.parts })
      const timed = w.parts.filter((p) => p.word)
      if (timed.length) {
        leaf.on = timed[0].word!.t
        leaf.off = timed.at(-1)!.word!.release ?? timed.at(-1)!.word!.end
        leaf.measured = timed.at(-1)!.word!.release != null
      }
      return leaf
    })
  }

  // Letters that carry a long note. A stretched I is only a bar and a last E
  // is mostly silent, so those words grow all over or on the vowel before.
  function vowels(leaf: Leaf) {
    const n = leaf.chars.length,
      all = leaf.chars.map((_, i) => (leaf.cj ? (i === n - 1 ? 0.8 : 0) : 0.3))
    const sung = leaf.chars.map((ch) => /[AEIOUYÀ-ÖØ-Ý]/.test(ch)),
      last = sung.lastIndexOf(true)
    if (leaf.cj || last < 0) return all
    const quiet = leaf.chars[last] === 'E' && last === n - 1 && !sung[last - 1] && sung.indexOf(true) < last
    const at = quiet ? sung.lastIndexOf(true, last - 1) : last
    if (leaf.chars[at] === 'I') return all
    return leaf.chars.map((ch, i) =>
      i === at ? (ch === 'E' ? 0.6 : 1.1) : i === at - 1 && sung[i] && ch !== 'I' ? 0.6 : 0,
    )
  }

  function planAll() {
    plans = []
    spoken = new Map()
    flat = new Map()
    const seed = record!.seed,
      favour = ['rows', 'columns', 'stairs', 'steps', 'bands', 'stacks', 'spiral', 'giant'].map((k, i) => [
        k,
        rand(seed, 900 + i) * 0.9,
      ])
    const liking = Object.fromEntries(favour)
    let before = {}
    for (const s of record!.scenes) before = plans[s.index] = planOne(s, before, liking)
  }

  function favourGiant(root: CutNode) {
    const v = root.rest!.map((x, i) => (i === root.giant ? x * 1.4 : x)),
      all = sum(v)
    root.rest = v.map((x) => x / all)
  }

  function planOne(s: Scene, before: Partial<Plan>, liking: Record<string, number>) {
    const seed = record!.seed ^ Math.imul(s.index + 3, 0x9e3779b1),
      r = (n: number) => rand(seed, n)
    let words = wordsOf(s)
    if (!words.length) words = [leafOf('♪', false, { parts: [{ from: 0 }] })]
    const timed = words.some((w) => w.on != null)
    const cap = s.romaji?.trim() ? Math.round(floor * (floor < 300 ? 0.15 : 0.1)) : 0
    const aspect = W / (floor - cap),
      held = words.findIndex((w) => w.measured && w.off! - w.on! > 0.7)
    // One short word is cut into its letters, each with a column of its own.
    const single = words.length === 1 && words[0].chars.length > 1 && words[0].chars.length <= 12
    const spell = single && (s.title || !timed || r(1) < 0.75)
    if (spell)
      words = words[0].chars.map((ch, i) => leafOf(ch, words[0].cj, { parts: [{ from: 0 }], letter: i }))
    const uneven = spell ? 0.25 : mix(0.25, 0.6, rand(record!.seed, 77))
    let options = cuts(words, held).filter((o) => !spell || ['columns', 'stairs'].includes(o.kind))
    if (spell && !options.length) options = [{ kind: 'columns', root: box('x', words) }]
    // Vertical writing: columns of stacked letters, read from the right.
    if (
      !spell &&
      words.length > 1 &&
      words.every(
        (w) =>
          w.cj &&
          /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{P}ー]+$/u.test(w.text),
      )
    )
      options.push({ kind: 'tategaki', upright: true, root: box('x', [...words].reverse()) })
    if (isRTL(s.text)) options.forEach((o) => mirror(o.root))
    const area = s.hook ? 0.66 : words.length > 9 ? 0.38 : 0.52
    let best = null
    for (const [i, o] of options.entries()) {
      for (const w of words) w.stack = !!o.upright && w.chars.length > 1
      natural(o.root)
      const pull = Math.abs(Math.log(aspect / o.root.a!))
      settle(o.root, seed, 0)
      let worst = pull * 0.7,
        small = 0
      if (!timed) {
        // The whole line is sung at once here, so no word may end up tiny.
        const list: Cell[] = []
        if (o.root.giant != null) favourGiant(o.root)
        lay(o.root, 0, 0, aspect, 1, (n) => n.rest!, list)
        small = Math.max(0, 0.14 - Math.min(...list.map((q) => Math.min(q.h, q.w / q.leaf.a)))) * 40
        const star = o.root.giant != null && o.root.kids[o.root.giant]
        if (star && star.leaf && (words.length > 5 || /^[ぁ-ん]{1,2}$/.test(star.text))) small += 3
      }
      if (timed && !spell) worst = Math.max(...words.map((w, k) => swell(o.root, w, k, aspect, area, 0)))
      o.score =
        small +
        (timed && !spell
          ? 3 * Math.max(0, worst - 0.75) + 0.5 * Math.max(0, pull - 1)
          : 3 * Math.max(0, pull - 0.5) + 0.2 * pull) -
        (liking[o.kind] ?? 0.4) -
        0.5 * r(20 + i) +
        (o.kind === before.kind ? (!timed && words.length > 5 ? 0.8 : 3) : 0) +
        (o.kind === before.older ? 0.6 : 0) +
        // With nothing to follow, only cuts that read left to right will do.
        (!timed && (o.kind === 'stacks' || (o.kind === 'spiral' && words.length > 4)) ? 4 : 0)
      if (!best || o.score < best.score!) best = o
    }
    const root = best!.root
    for (const w of words) w.stack = !!best!.upright && w.chars.length > 1
    natural(root)
    settle(root, seed, uneven)
    if (root.giant != null && !timed) favourGiant(root)
    // Swap to the broad face where the tall one would have to be pulled too far.
    const rects: Cell[] = []
    lay(root, 0, 0, aspect, 1, (n) => n.rest!, rects)
    for (const q of rects) {
      const w = q.leaf
      if (!w.cj && Math.log(q.w / q.h / w.a) > (timed ? 0.75 : 0.55)) {
        w.glyphs = lettering(w, wide())
        natural(w)
      }
    }
    const plan = {
      scene: s,
      root,
      words,
      kind: best!.kind,
      older: before.kind,
      cap,
      timed: timed && !spell,
      spell,
      seed,
      aspect,
    } as Plan
    if (plan.timed) {
      words.forEach((w, i) => {
        if (w.on != null) swell(root, w, i, aspect, area, (r(40 + i) - 0.5) * 1.3)
      })
      plan.cues = []
      const told = words
        .map((w, i) => ({ w, i }))
        .filter((x) => x.w.on != null)
        .sort((a, b) => a.w.on! - b.w.on!)
      told.forEach(({ w, i }, k) => {
        const gap = k ? w.on! - told[k - 1].w.on! : 1,
          after = told[k + 1]?.w.on ?? s.until
        // Slow lines get a slower, heavier spring. It starts earlier to land on the cue.
        const slow = mix(1, 2, clamp((Math.min(gap, after - w.on!) - 0.3) / 0.6)),
          early = Math.min(0.115 * slow, gap * 0.5, k ? 9 : 0.16)
        plan.cues.push({ at: w.on! - early, state: i, slow: Math.min(slow, early / 0.1) })
        // Let go between phrases, so the whole line can be seen at rest.
        const off = Math.max(w.off!, w.on! + 0.3)
        if (after - off > 0.42) plan.cues.push({ at: off + 0.03, state: -1, slow: 1.7 })
      })
    }
    for (const w of words) w.pull = vowels(w)
    paint(plan, rects, before)
    // How it comes in, and how the line before it goes.
    const gone = record!.scenes[s.index - 1]
    if (gone) {
      const mark = before.words!.reduce((t, w) => Math.max(t, w.on ?? 0), gone.t)
      const quiet = gone.title
        ? s.t - 0.7
        : record!.vocals.reduce(
            (t, v) => (v.of === gone.index && v.kind !== 'before' ? Math.max(t, v.end) : t),
            gone.end,
          )
      plan.lead = Math.max(0.1, Math.min(clamp((s.t - quiet + 0.06) / 0.55) * 0.55, (s.t - mark) * 0.6, 0.55))
      plan.lead = Math.max(plan.lead, Math.min(0.17, (s.t - mark) * 0.5))
    } else plan.lead = 0
    plan.start = s.t - plan.lead
    plan.voice = record!.vocals.find((v) => v.kind === 'before' && v.of === s.index && v.t < s.t)
    const ways =
      plan.lead > 0.3
        ? ['deal', 'inflate', 'flood', 'middle', 'burst', 'pistons', 'shutters', 'edge']
        : ['edge', 'middle', 'burst', 'pistons', 'shutters']
    const fits = ways.filter(
      (k) =>
        k !== before.way &&
        k !== before.way2 &&
        (!/pistons|shutters/.test(k) || (!root.leaf && root.kids.length > 1 && root.kids.length < 9)) &&
        (k !== 'inflate' || words.length < 5) &&
        (k !== 'deal' || words.length > 1),
    )
    plan.way = plan.voice ? 'voice' : (fits[Math.floor(r(3) * fits.length)] ?? 'edge')
    plan.way2 = before.way
    const goes = ['flat', 'funnel', 'cascade'].filter((k) => k !== before.goes)
    plan.goes = /burst|flood/.test(plan.way) ? 'funnel' : goes[Math.floor(r(4) * goes.length)]
    plan.side = Math.floor(r(5) * 4)
    if (plan.side === before.side) plan.side = (plan.side + 1) % 4
    return plan
  }

  // Three flat colours a line. Neighbours differ, and quick words keep to the
  // same side of light and dark so a hopping cell never strobes.
  function paint(plan: Plan, rects: Cell[], before: Partial<Plan>) {
    const at = new Map(rects.map((q) => [q.leaf, q])),
      done: Leaf[] = []
    const order = [...plan.words].sort((a, b) => (a.on ?? 0) - (b.on ?? 0))
    order.forEach((w, i) => {
      const q = at.get(w)!,
        near = done.filter((d) => {
          const p = at.get(d)!
          return (
            q.x < p.x + p.w + 0.01 &&
            p.x < q.x + q.w + 0.01 &&
            q.y < p.y + p.h + 0.01 &&
            p.y < q.y + q.h + 0.01
          )
        })
      const cost = [0, 1, 2].map((tone) => {
        const light = tone === 2
        return (
          near.filter((d) => d.tone === tone).length * 2 +
          (i && order[i - 1].tone === tone ? 7 : 0) +
          (!i && before.words?.at(-1)?.tone === tone && before.scene!.colour === plan.scene.colour ? 5 : 0) +
          rand(plan.seed, 60 + i * 3 + tone) +
          (tone === 2 ? 0.35 : 0) +
          (plan.timed &&
          light &&
          !(Math.min(w.on! - (order[i - 1]?.on ?? -9), (order[i + 1]?.on ?? 1e9) - w.on!) > 0.42)
            ? 20
            : 0)
        )
      })
      w.tone = cost.indexOf(Math.min(...cost))
      done.push(w)
    })
  }

  function speech(v: Vocal, i: number) {
    let p = spoken.get(i)
    if (p) return p
    const cj = isUnspaced(v.text)
    p = { v, cj, cuts: new Map(), seed: record!.seed + 577 * i }
    spoken.set(i, p)
    return p
  }
  // How high the word stands and how high it comes back up, twice.
  const BOUNCE = [0.6, 0.26, 0.14]
  const spokenShares =
    (v: Vocal, t: number) =>
    (n: CutNode): number[] => {
      if (!n.bounce) return n.rest!
      const now = BOUNCE.map((x, i) =>
        i && !still ? Math.max(0.0022, x * snap(t - v.t - 0.02 - 0.12 * i, bounce)) : x,
      )
      const all = sum(now)
      return now.map((x) => x / all)
    }
  // A second voice is set for the shape of the hole it gets. A short one bounces
  // in it: the same words again, squashed flatter each time.
  function voiceTree(p: Speech, aspect: number) {
    const id = Math.round(Math.log(aspect) * 3)
    let root = p.cuts.get(id)
    if (root) return root
    const words = wordsOf(p.v)
    let best = Infinity
    for (let k = 1; k <= Math.min(5, words.length); k++)
      for (const up of p.cj ? [false, true] : [false]) {
        const list = wordsOf(p.v)
        for (const w of list) w.stack = up && w.chars.length > 1
        const o = up
          ? box('y', list)
          : box(
              'y',
              groups(list, k).map((g) => box('x', g)),
            )
        if (isRTL(p.v.text)) mirror(o)
        const off = Math.abs(Math.log(aspect / natural(o)))
        if (off < best) {
          best = off
          root = o
        }
      }
    if (!root) throw new Error('Empty second voice')
    const short = leavesOf(root).length < 3 && Array.from(p.v.text).length < 13
    if (short && aspect < 4.5) {
      const rows = BOUNCE.map((_, i): Node => {
        const list = wordsOf(p.v)
        list.forEach((w, k) => (w.tone = (i + k) % 3))
        const row = box('x', list)
        if (isRTL(p.v.text)) mirror(row)
        // Flat letters come from the broad face, or they would be all sideways.
        if (i)
          for (const w of list)
            if (!w.cj) {
              w.glyphs = lettering(w, wide())
              natural(w)
            }
        return row
      })
      root = { axis: 'y', kids: rows, bounce: true }
      natural(root)
    } else leavesOf(root).forEach((w, i) => (w.tone = i % 2))
    settle(root, p.seed, 0.15)
    p.cuts.set(id, root)
    return root
  }

  // -- laying it out --

  const firstLeaf = (n: Node): Leaf => (n.leaf ? n : firstLeaf(n.kids[0]))

  // Arrival, 0 to 1. A gap lets it open a crack first, then it bangs.
  function entered(plan: Plan, t: number) {
    if (still) return +(t >= plan.scene.t)
    const s = t - plan.start,
      slow = mix(1, 1.7, clamp((plan.lead - 0.2) / 0.3)),
      main = Math.min(plan.lead, 0.19 * slow)
    if (s <= 0) return 0
    if (/deal|inflate|flood/.test(plan.way)) return s > 0.157 * 1.5 ? 1 : clamp(snap(s / 1.5, 0.6))
    const late = t - (plan.scene.t - main)
    if (late > 0.157 * slow) return 1
    const crack = plan.lead > 0.3 ? 0.07 * clamp(snap(s, 0.1)) : 0
    return clamp(crack + (1 - crack) * snap(late / slow, 0.6))
  }

  function build(t: number, f: LookFrame) {
    const s = f.line!,
      out: PaintCell[] = []
    let N = plans[s.index],
      P: Plan | null = plans[s.index - 1]
    const ahead = plans[s.index + 1]
    if (!still && ahead && t > ahead.start) {
      P = N
      N = ahead
    }
    const k = entered(N, t)
    if (k >= 1 || !P) P = null
    const E = P ? k : 1
    const cap = mix(P?.cap ?? N.cap, N.cap, E),
      bottom = floor - cap

    const enter: Effects = {}
    if (!still && t < N.scene.t + 0.6 && /deal|inflate/.test(N.way)) {
      const order = new Map(N.words.map((w, i) => [w, i])),
        span = Math.max(0.05, N.lead - 0.24)
      if (N.way === 'deal')
        enter.deal = (node) => {
          const i = order.get(firstLeaf(node))
          return i ? Math.max(0, snap(t - N.start - 0.05 - (span * i) / N.words.length, 0.7)) : 1
        }
    }
    const shN = sharesFor(N, t, enter, still, bounce, record!.seed),
      voices = still ? f.voices : record!.vocals
    const holesIn = (plan: Plan, sink: PaintCell[]): Hole[] => {
      const holes: Hole[] = []
      record!.vocals.forEach((v, i) => {
        if (still ? !voices.includes(v) : t < v.t - 0.13 || t > v.end + 0.2) return
        const mine = v.kind === 'before' ? plans[v.of! - 1] === plan : v.of === plan.scene.index
        if (!mine) return
        const over = v.kind === 'before' ? t > plan.scene.end || plan.scene.title : v.kind === 'answer'
        const open = still ? 1 : clamp(snap(t - v.t + 0.125, bounce * 0.6)) * (1 - smooth((t - v.end) / 0.16))
        const root = plan.root,
          across = root.leaf || root.axis === 'x'
        const kids = root.leaf ? root.glyphs.length : root.kids.length
        const want = over ? (v.kind === 'before' ? 0.5 : 0.62) : across ? 0.24 : 0.27
        const at = Math.max(
          kids > 1 ? 1 : 0,
          Math.min(kids - 1, Math.round(kids * (0.5 + (rand(record!.seed, 300 + i) - 0.5) * 0.4))),
        )
        const p = speech(v, i)
        const room = across ? [W * want, bottom] : [W, bottom * want]
        const turned = !p.cj && room[0] < room[1] * 0.62
        const tree = voiceTree(p, turned ? room[1] / room[0] : room[0] / room[1])
        const shares = spokenShares(v, t)
        let share = open * want
        const breaks = P && N.voice === v
        if (breaks) share = mix(share, 1, E)
        holes.push({
          node: root,
          at,
          k: share,
          put: (x, y, w, h) => {
            const mark = sink.length,
              burst: Hole[] | null = breaks
                ? [
                    {
                      node: tree,
                      at: tree.leaf ? Math.ceil(tree.glyphs.length / 2) : Math.ceil(tree.kids.length / 2),
                      k: E,
                      put: (a, b, c, d) => {
                        if (turned) lay(N.root, x + b, y + h - a - c, d, c, shN, sink, holesIn(N, sink))
                        else lay(N.root, a, b, c, d, shN, sink, holesIn(N, sink))
                      },
                    },
                  ]
                : null
            if (turned) {
              const cells: Cell[] = []
              lay(tree, 0, 0, h, w, shares, cells, burst)
              for (const q of cells)
                sink.push({ ...q, turn: [x, y + h], x: x + q.y, y: y + h - q.x - q.w, w: q.h, h: q.w })
            } else lay(tree, x, y, w, h, shares, sink, burst)
            return mark
          },
        })
      })
      return holes
    }

    if (!P) lay(N.root, 0, 0, W, bottom, shN, out, holesIn(N, out))
    else {
      const exit: Effects = {},
        age = t - N.start
      if (N.goes === 'funnel') exit.funnel = N.way === 'flood' ? clamp(snap(age, 0.1)) : smooth(E * 1.8)
      if (N.goes === 'cascade') {
        const order = new Map(P.words.map((w, i) => [w, i])),
          each = (N.lead * 0.6) / P.words.length
        exit.cascade = (node) => {
          const l = leavesOf(node).at(-1)!,
            i = order.get(l)!
          return i === P.words.length - 1 ? 1 : 1 - clamp(snap(age - i * each, 0))
        }
      }
      const shP = sharesFor(P, t, exit, still, bounce, record!.seed)
      const put = (...b: Rect) => lay(N.root, ...b, shN, out, holesIn(N, out))
      const open = N.way === 'flood' ? clamp(snap(age - 0.1, 0.6)) : E
      if (N.way === 'voice') lay(P.root, 0, 0, W, bottom, shP, out, holesIn(P, out))
      else if (N.way === 'middle' || N.way === 'burst') {
        // Tear the line open between two of its cells, or inside its last word.
        const node = N.way === 'burst' ? P.words.at(-1)! : P.root
        const count = node.leaf ? node.glyphs.length : node.kids.length
        lay(P.root, 0, 0, W, bottom, shP, out, [
          ...holesIn(P, out),
          { node, at: Math.max(1, Math.round(count / 2)), k: open, put },
        ])
      } else if (N.way === 'pistons' || N.way === 'shutters') {
        const old: Cell[] = []
        lay(P.root, 0, 0, W, bottom, shP, old, holesIn(P, old))
        const branches = N.root as CutNode
        const across = branches.axis === 'x',
          v = shN(branches),
          many = v.length
        let p = 0
        v.forEach((share, i) => {
          const order = N.side % 2 ? i : many - 1 - i,
            late = N.way === 'pistons' ? order / many : (order % 2) * 0.6
          const e = still ? 1 : clamp(snap(t - (N.scene.t - Math.min(N.lead, 0.24)) - late * 0.09, 0.5))
          const full = t - N.scene.t > 0.16 ? 1 : e,
            far = N.way === 'pistons' ? N.side > 1 : (i + N.side) % 2 === 1
          const [a, b] = across ? [p * W, share * W] : [p * bottom, share * bottom],
            len = across ? bottom : W
          const mine = [far ? len * (1 - full) : 0, len * full],
            theirs = [far ? 0 : len * full, len * (1 - full)]
          if (theirs[1] > 0.5)
            out.push({
              slab: across ? [a, theirs[0], b, theirs[1]] : [theirs[0], a, theirs[1], b],
              fit: across ? [1, 1 - full, 0, theirs[0]] : [1 - full, 1, theirs[0], 0],
              cells: old,
            })
          if (mine[1] > 0.5)
            lay(
              branches.kids[i],
              ...((across ? [a, mine[0], b, mine[1]] : [mine[0], a, mine[1], b]) as Rect),
              shN,
              out,
            )
          p += share
        })
      } else {
        const side = N.way === 'flood' ? (P.root.axis === 'x' ? 0 : 1) + (N.side > 1 ? 2 : 0) : N.side
        const across = side % 2 === 1,
          first = side < 2,
          a = (across ? W : bottom) * open,
          b = (across ? W : bottom) - a
        const old = (...q: Rect) => lay(P.root, ...q, shP, out, holesIn(P, out))
        if (across) {
          first ? put(0, 0, a, bottom) : put(b, 0, a, bottom)
          if (b > 0.3) old(first ? a : 0, 0, b, bottom)
        } else {
          first ? put(0, 0, W, a) : put(0, b, W, a)
          if (b > 0.3) old(0, first ? a : 0, W, b)
        }
      }
    }
    return { out, N, P, E, cap, bottom }
  }

  // Lines that have been sung lie pressed at the bottom, the latest on top.
  // Drawn as type every frame: copying from a second canvas costs far more.
  function pressed(i: number, y: number, h: number) {
    let s = flat.get(i)
    if (!s) {
      const plan = plans[i],
        text = plan
          ? plan.scene.text
          : [record!.name, record!.artist, record!.note][-1 - i] || record!.name || 'Aloud'
      const words = wordsOf({ text }),
        list = (isRTL(text) ? words.reverse() : words).flatMap((w, k) =>
          w.glyphs.map((g, j) => ({ g, open: j ? 0 : k ? 2 : 0 })),
        )
      const gap = G * 0.7,
        room = W - G - gap * (list.length - 1) - sum(list.map((q) => q.open)) * gap,
        all = sum(list.map((q) => q.g.a))
      let x = G / 2
      s = {
        colour: plan?.scene.colour ?? 0,
        list: list.map(({ g, open }) => {
          const w = Math.max(1, (room * g.a) / all),
            left = x + open * gap
          x = left + w + gap
          return { g, x: left, w }
        }),
      }
      flat.set(i, s)
    }
    const tone = tones[s.colour].deep,
      pad = Math.min(G * 0.4, h * 0.1)
    c.setTransform(...PLAIN)
    c.fillStyle = tone[i & 1]
    c.fillRect(0, y, W, h + 1)
    if (h < 3) return
    c.fillStyle = tone[2]
    for (const q of s.list) stamp(q.g, q.x, y + pad, q.w, h - pad * 2, PLAIN)
  }

  function strata(N: Plan, P: Plan | null, E: number) {
    const deep = H - floor,
      i = N.scene.index,
      count = 1 + Math.floor(rand(record!.seed, 12) * 2.99)
    if (deep < 2) return
    const sizes = [[1], [0.64, 0.36], [0.52, 0.3, 0.18]][count - 1]
    // Layer j holds line i-1-j. While the next line is coming in they all move down one.
    let y = floor
    for (let j = 0; j <= count; j++) {
      const now = sizes[j] ?? 0,
        was = j ? sizes[j - 1] : 0,
        h = deep * mix(was, now, P ? E : 1)
      if (h < 0.5) continue
      pressed(i - 1 - j, y, h)
      y += h
    }
  }

  const readings = new Map<string, number>()
  function caption(plan: Plan, y: number, h: number, full: number) {
    if (h < 1) return
    const tone = tones[plan.scene.colour][plan.scene.colour === 1 ? 1 : 0],
      text = plan.scene.romaji!.trim(),
      font = `640 100px ${faceFor(text)}`
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.fillStyle = tone[0]
    c.fillRect(0, y, W, h + 1)
    face(font)
    let m = readings.get(text)
    if (m == null) readings.set(text, (m = c.measureText(text).width))
    const s = Math.min(full * 0.0056, (W - G * 4) / m),
      k = h / full
    c.setTransform(s, 0, 0, s * k, (W - m * s) / 2, y + h / 2 + 36 * s * k)
    c.fillStyle = tone[1]
    c.fillText(text, 0, 0)
  }

  return {
    song(r) {
      record = r
      size = ''
      plans = []
      readings.clear()
    },
    draw(f) {
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.textBaseline = 'alphabetic'
      c.letterSpacing = '0px'
      if (!record || !f.line) {
        c.fillStyle = f.ink[0].ground
        c.fillRect(0, 0, f.w, f.h)
        return
      }
      still = f.still
      bounce = still ? 0 : 0.475
      const now = [f.w, f.h, f.dpr].join()
      if (size !== now) {
        size = now
        W = f.w
        H = f.h
        floor = Math.round(f.box.y + f.box.h)
        G = Math.min(W, H) * 0.013
        planAll()
        for (const p of plans) for (const w of p.words) w.plan = p
      }
      tones = begin(f.ink, W, H, G, still, bounce, record.seed)
      const { out, N, P, E, cap, bottom } = build(f.t, f)
      tones.voice = others((P && E < 0.5 ? P : N).scene.colour)
      drawCells(out, f.t)
      if (cap >= 1) {
        const gone = P?.cap ? cap * (1 - E) : 0
        if (gone >= 1) caption(P!, bottom, gone, P!.cap)
        if (N.cap) caption(N, bottom + gone, cap - gone, N.cap)
        else if (cap - gone >= 1) {
          c.setTransform(1, 0, 0, 1, 0, 0)
          c.fillStyle = tones[N.scene.colour][0][0]
          c.fillRect(0, bottom + gone, W, cap - gone + 1)
        }
      }
      strata(N, P, E)
    },
    close() {
      flat.clear()
      plans = []
      record = null
    },
  }
}
