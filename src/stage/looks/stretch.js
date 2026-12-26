// The window is one sheet of rubber cut into cells, and every word owns a cell.
// Letters fill their cell edge to edge, so room for one word is always taken
// from the others. Each cut is a tree of rows and columns whose shares add up
// to one, which is why the screen is exactly full in every frame, even while a
// spring is overshooting.
import { clamp, smooth, mix, rand, rgb, pieces, isSolid, isUnspaced, isRTL, isJoined, capitals, upright } from './kit.js'
import { FACE, TALL, faceFor } from '../faces.js'

export const context = '2d'

const EM = 200
const tall = () => `400 ${EM}px ${TALL}`, wide = () => `1000 ${EM}px ${FACE}`
const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' })
// Joined letters are pulled as one, like a rubber stamp of the word.
const whole = s => isJoined(s) || isRTL(s)
const graphemes = s => Array.from(segmenter.segment(s), g => g.segment)
const SMALL = /[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/
const sum = a => { let n = 0; for (const v of a) n += v; return n }

// Rubber: leaves with no speed, passes the mark, comes back.
export function snap(s, bounce = .5) {
  if (s <= 0) return 0
  const a = mix(22, 8.5, bounce), w = 20
  return 1 - Math.exp(-a * s) * (Math.cos(w * s) + a / w * Math.sin(w * s))
}

// ---- the tree -------------------------------------------------------------

// How wide a node wants to be for its height. Sharing by this gives every
// letter in the tree the same amount of stretch.
function natural(n) {
  if (n.leaf) return n.a = n.stack ? 1 / sum(n.glyphs.map(g => 1 / g.a)) : sum(n.glyphs.map(g => g.a)) + .04 * (n.glyphs.length - 1)
  const kids = n.kids.map(natural)
  return n.a = n.axis === 'x' ? sum(kids) : 1 / sum(kids.map(a => 1 / a))
}
function settle(n, seed, uneven) {
  if (n.leaf) return
  const v = n.kids.map((k, i) => (n.axis === 'x' ? k.a : 1 / k.a) * Math.exp(uneven * ((n.lean ?? 0) * (i - (n.kids.length - 1) / 2) + (rand(seed, i * 7 + n.kids.length) - .5) * 1.4)))
  const all = sum(v)
  n.rest = v.map(x => x / all)
  n.cues = []
  n.heads = []
  n.kids.forEach((k, i) => settle(k, seed + 31 * (i + 1), uneven))
}
const leavesOf = n => n.leaf ? [n] : n.kids.flatMap(leavesOf)
// For writing that runs from the right: the same cuts, seen in a mirror.
function mirror(n) {
  if (n.leaf) return n
  n.kids.forEach(mirror)
  if (n.axis === 'x') {
    n.kids = [...n.kids].reverse()
    if (n.lean) n.lean = -n.lean
    if (n.giant != null) n.giant = n.kids.length - 1 - n.giant
  }
  return n
}
const box = (axis, kids, lean) => kids.length === 1 ? kids[0] : { axis, kids, lean }

// Cut a run into n neighbouring groups of about the same length.
function groups(leaves, n) {
  const out = []
  let from = 0, left = sum(leaves.map(l => l.a))
  for (; n > 1; n--) {
    let to = from, w = 0
    while (to < leaves.length - n + 1 && (to === from || w + leaves[to].a / 2 < left / n)) w += leaves[to++].a
    out.push(leaves.slice(from, to))
    left -= w
    from = to
  }
  out.push(leaves.slice(from))
  return out
}

// Every way there is to cut one line.
function cuts(leaves, held) {
  const n = leaves.length, all = []
  const add = (kind, root) => all.push({ kind, root })
  if (n === 1) return [{ kind: 'one', root: leaves[0] }]
  if (n <= 6) add('rows', box('y', leaves))
  if (n <= 8) add('columns', box('x', leaves))
  if (n >= 3 && n <= 8) {
    add('stairs', box('x', leaves, .55))
    if (n <= 5) add('steps', box('y', leaves, .5))
  }
  for (let k = 2; k <= 6 && k < n; k++) add('bands', box('y', groups(leaves, k).map(g => box('x', g))))
  for (let k = 2; k <= 4 && k < n; k++) add('stacks', box('x', groups(leaves, k).map(g => box('y', g))))
  if (n >= 3 && n <= 7) for (const first of ['x', 'y']) {
    const turn = (list, axis) => list.length === 1 ? list[0] : { axis, kids: [list[0], turn(list.slice(1), axis === 'x' ? 'y' : 'x')] }
    add('spiral', turn(leaves, first))
  }
  if (n >= 3 && n <= 10) {
    const sides = held > 0 && held < n - 1 ? [held] : [0, n - 1]
    for (const at of sides) for (const [a, b] of [['x', 'y'], ['y', 'x']]) {
      const before = leaves.slice(0, at), after = leaves.slice(at + 1)
      const root = { axis: a, kids: [before.length && box(b, before), leaves[at], after.length && box(b, after)].filter(Boolean) }
      root.giant = root.kids.indexOf(leaves[at])
      add('giant', root)
    }
  }
  return all
}

// inserts: [{ node, at, k, put }] opens a hole of share k inside a node.
export function lay(n, x, y, w, h, shares, out, inserts) {
  const holes = inserts?.filter(i => i.node === n && i.k > .0005) ?? []
  if (n.leaf) {
    if (!holes.length) { out.push({ leaf: n, x, y, w, h }); return }
    const { at, k, put } = holes[0], m = n.glyphs.length, side = w * (1 - k)
    const cut = m > 1 ? clamp(at / m) : .5, a = side * cut
    if (m > 1) out.push({ leaf: n, x, y, w: a, h, from: 0, to: at })
    else out.push({ leaf: n, x, y, w: a, h })
    put(x + a, y, w * k, h)
    out.push({ leaf: n, x: x + a + w * k, y, w: side - a, h, from: m > 1 ? at : 0, to: m })
    return
  }
  const v = shares(n), hole = sum(holes.map(i => i.k)), left = Math.max(0, 1 - hole), across = n.axis === 'x'
  let p = 0
  const step = (s, f) => { across ? f(x + p * w, y, s * w, h) : f(x, y + p * h, w, s * h); p += s }
  for (let i = 0; i <= n.kids.length; i++) {
    for (const o of holes) if (o.at === i) step(o.k, o.put)
    if (i < n.kids.length) step(v[i] * left, (...b) => lay(n.kids[i], ...b, shares, out, inserts))
  }
}

function pathTo(root, leaf) {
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
function swell(root, leaf, cue, aspect, area, lean) {
  const path = pathTo(root, leaf), nx = path.filter(([n]) => n.axis === 'x').length, ny = path.length - nx
  let best = Infinity, at = [1, 1], off = 0
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
    const fx = nx ? .28 + i * .075 : 1, fy = ny ? .28 + j * .075 : 1
    const pull = Math.log(aspect * fx / fy / leaf.a)
    const cost = 3 * Math.max(0, Math.abs(pull - lean) - .3) + 6 * Math.max(0, Math.abs(pull) - 1.05) + 1.1 * Math.abs(Math.log(fx * fy / area))
    if (cost < best) { best = cost; at = [fx, fy]; off = Math.abs(pull) }
  }
  for (const [node, i] of path) {
    const share = node.axis === 'x' ? at[0] ** (1 / nx) : at[1] ** (1 / ny), others = 1 - node.rest[i]
    node.heads[cue] = i
    node.cues[cue] = node.rest.map((r, k) => k === i ? share : (1 - share) * r / others)
  }
  return off
}

// ---- letters --------------------------------------------------------------

// A plain I pulled wide is only a block, so on its own it gets its serifs.
const SLAB = { ch: 'I', font: '', slab: true, l: 0, up: 1, w: 1, h: 1, a: .62 }

function makeFonts(c) {
  const known = new Map(), refs = new Map()
  const measure = (font, ch) => {
    c.font = font
    const m = c.measureText(ch)
    return { l: m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight, up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent, adv: m.width }
  }
  return (font, ch) => {
    const id = font + ch
    let g = known.get(id)
    if (g) return g
    const cj = isSolid(ch) || /[〜～]/.test(ch), like = whole(ch) ? ch : /\p{Script=Hangul}/u.test(ch) ? '를' : /\p{Script=Thai}/u.test(ch) ? 'ก' : cj ? '国' : 'H', base = font + like
    if (!refs.has(base)) refs.set(base, measure(font, like))
    const ref = refs.get(base), m = measure(font, ch)
    let { l, r, up, down } = m
    // Marks, small kana and flat strokes keep their height in the line. Pulled
    // to the full height they would turn into other letters.
    if (SMALL.test(ch) || up + down < .62 * (ref.up + ref.down) || !/[\p{L}\p{N}!?&]/u.test(ch)) {
      up = Math.max(ref.up, up > ref.up * 1.3 ? 0 : up)
      down = ref.down
    }
    if (l + r < 1) { l = 0; r = m.adv || EM * .3 }
    g = { ch, font, l, up, w: l + r, h: Math.max(1, up + down), turn: /[ー〜～…]/.test(ch) }
    g.a = Math.max(.12, g.w / g.h)
    known.set(id, g)
    return g
  }
}

// ---- the look -------------------------------------------------------------

export function open(canvas) {
  const c = canvas.getContext('2d', { alpha: false })
  const glyph = makeFonts(c)
  let record, plans = [], spoken = new Map(), flat = new Map(), size = '', W, H, G, floor, bounce, still, tones, nowFont

  // -- setting a line --

  const lettering = (leaf, font) => leaf.chars.length === 1 && leaf.chars[0] === 'I' && leaf.letter == null ? [SLAB] : leaf.chars.map(ch => glyph(font, ch))

  function leafOf(text, cj, extra) {
    const shown = cj ? text.replace(/^["“”「『]+(?=.)|(?<=.)["“”「」『』、。]+$/gu, '') : capitals(text).replace(/^["“”(]+(?=.)|(?<=[\p{L}\p{N}!?'])[,.;:"”)]+$/gu, '')
    const chars = whole(shown) ? [upright(shown)] : graphemes(shown).filter(ch => ch.trim())
    const leaf = { leaf: true, text: shown, cj, chars, ...extra }
    leaf.glyphs = lettering(leaf, cj ? wide() : tall())
    natural(leaf)
    return leaf
  }

  function wordsOf(line) {
    const out = []
    for (const p of pieces(line)) {
      const cj = isSolid(p.text), last = out.at(-1)
      // Timed syllables of one word stay in one cell.
      if (last && !p.space && !isUnspaced(p.text) && !isUnspaced(last.text)) {
        last.parts.push({ from: last.text.length, word: p.word })
        last.text += p.text
      } else if (!/[\p{L}\p{N}]/u.test(p.text) && last) last.text += p.text
      else out.push({ text: p.text, cj, parts: [{ from: 0, word: p.word }] })
    }
    return out.map(w => {
      const leaf = leafOf(w.text, w.cj, { parts: w.parts })
      const timed = w.parts.filter(p => p.word)
      if (timed.length) {
        leaf.on = timed[0].word.t
        leaf.off = timed.at(-1).word.release ?? timed.at(-1).word.end
        leaf.measured = timed.at(-1).word.release != null
      }
      return leaf
    })
  }

  // Letters that carry a long note. A stretched I is only a bar and a last E
  // is mostly silent, so those words grow all over or on the vowel before.
  function vowels(leaf) {
    const n = leaf.chars.length, all = leaf.chars.map((_, i) => leaf.cj ? (i === n - 1 ? .8 : 0) : .3)
    const sung = leaf.chars.map(ch => /[AEIOUYÀ-ÖØ-Ý]/.test(ch)), last = sung.lastIndexOf(true)
    if (leaf.cj || last < 0) return all
    const quiet = leaf.chars[last] === 'E' && last === n - 1 && !sung[last - 1] && sung.indexOf(true) < last
    const at = quiet ? sung.lastIndexOf(true, last - 1) : last
    if (leaf.chars[at] === 'I') return all
    return leaf.chars.map((ch, i) => i === at ? (ch === 'E' ? .6 : 1.1) : i === at - 1 && sung[i] && ch !== 'I' ? .6 : 0)
  }

  function planAll() {
    plans = []
    spoken = new Map()
    flat = new Map()
    const seed = record.seed, favour = ['rows', 'columns', 'stairs', 'steps', 'bands', 'stacks', 'spiral', 'giant'].map((k, i) => [k, rand(seed, 900 + i) * .9])
    const liking = Object.fromEntries(favour)
    let before = {}
    for (const s of record.scenes) before = plans[s.index] = planOne(s, before, liking)
  }

  function favourGiant(root) {
    const v = root.rest.map((x, i) => i === root.giant ? x * 1.4 : x), all = sum(v)
    root.rest = v.map(x => x / all)
  }

  function planOne(s, before, liking) {
    const seed = record.seed ^ Math.imul(s.index + 3, 0x9e3779b1), r = n => rand(seed, n)
    let words = wordsOf(s)
    if (!words.length) words = [leafOf('♪', false, { parts: [{ from: 0 }] })]
    const timed = words.some(w => w.on != null)
    const cap = s.romaji?.trim() ? Math.round(floor * (floor < 300 ? .15 : .1)) : 0
    const aspect = W / (floor - cap), held = words.findIndex(w => w.measured && w.off - w.on > .7)
    // One short word is cut into its letters, each with a column of its own.
    const single = words.length === 1 && words[0].chars.length > 1 && words[0].chars.length <= 12
    const spell = single && (s.title || !timed || r(1) < .75)
    if (spell) words = words[0].chars.map((ch, i) => leafOf(ch, words[0].cj, { parts: [{ from: 0 }], letter: i }))
    const uneven = spell ? .25 : mix(.25, .6, rand(record.seed, 77))
    let options = cuts(words, held).filter(o => !spell || ['columns', 'stairs'].includes(o.kind))
    if (spell && !options.length) options = [{ kind: 'columns', root: box('x', words) }]
    // Vertical writing: columns of stacked letters, read from the right.
    if (!spell && words.length > 1 && words.every(w => w.cj && /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{P}ー]+$/u.test(w.text))) options.push({ kind: 'tategaki', upright: true, root: box('x', [...words].reverse()) })
    if (isRTL(s.text)) options.forEach(o => mirror(o.root))
    const area = s.hook ? .66 : words.length > 9 ? .38 : .52
    let best = null
    for (const [i, o] of options.entries()) {
      for (const w of words) w.stack = !!o.upright && w.chars.length > 1
      natural(o.root)
      const pull = Math.abs(Math.log(aspect / o.root.a))
      settle(o.root, seed, 0)
      let worst = pull * .7, small = 0
      if (!timed) {
        // The whole line is sung at once here, so no word may end up tiny.
        const list = []
        if (o.root.giant != null) favourGiant(o.root)
        lay(o.root, 0, 0, aspect, 1, n => n.rest, list)
        small = Math.max(0, .14 - Math.min(...list.map(q => Math.min(q.h, q.w / q.leaf.a)))) * 40
        const star = o.root.giant != null && o.root.kids[o.root.giant]
        if (star && (words.length > 5 || /^[ぁ-ん]{1,2}$/.test(star.text))) small += 3
      }
      if (timed && !spell) worst = Math.max(...words.map((w, k) => swell(o.root, w, k, aspect, area, 0)))
      o.score = small + (timed && !spell ? 3 * Math.max(0, worst - .75) + .5 * Math.max(0, pull - 1) : 3 * Math.max(0, pull - .5) + .2 * pull) -
        (liking[o.kind] ?? .4) - .5 * r(20 + i) + (o.kind === before.kind ? (!timed && words.length > 5 ? .8 : 3) : 0) + (o.kind === before.older ? .6 : 0) +
        // With nothing to follow, only cuts that read left to right will do.
        (!timed && (o.kind === 'stacks' || (o.kind === 'spiral' && words.length > 4)) ? 4 : 0)
      if (!best || o.score < best.score) best = o
    }
    const root = best.root
    for (const w of words) w.stack = !!best.upright && w.chars.length > 1
    natural(root)
    settle(root, seed, uneven)
    if (root.giant != null && !timed) favourGiant(root)
    // Swap to the broad face where the tall one would have to be pulled too far.
    const rects = []
    lay(root, 0, 0, aspect, 1, n => n.rest, rects)
    for (const q of rects) {
      const w = q.leaf
      if (!w.cj && Math.log(q.w / q.h / w.a) > (timed ? .75 : .55)) {
        w.glyphs = lettering(w, wide())
        natural(w)
      }
    }
    const plan = { scene: s, root, words, kind: best.kind, older: before.kind, cap, timed: timed && !spell, spell, seed, aspect }
    if (plan.timed) {
      words.forEach((w, i) => { if (w.on != null) swell(root, w, i, aspect, area, (r(40 + i) - .5) * 1.3) })
      plan.cues = []
      const told = words.map((w, i) => ({ w, i })).filter(x => x.w.on != null).sort((a, b) => a.w.on - b.w.on)
      told.forEach(({ w, i }, k) => {
        const gap = k ? w.on - told[k - 1].w.on : 1, after = told[k + 1]?.w.on ?? s.until
        // Slow lines get a slower, heavier spring. It starts earlier to land on the cue.
        const slow = mix(1, 2, clamp((Math.min(gap, after - w.on) - .3) / .6)), early = Math.min(.115 * slow, gap * .5, k ? 9 : .16)
        plan.cues.push({ at: w.on - early, state: i, slow: Math.min(slow, early / .1) })
        // Let go between phrases, so the whole line can be seen at rest.
        const off = Math.max(w.off, w.on + .3)
        if (after - off > .42) plan.cues.push({ at: off + .03, state: -1, slow: 1.7 })
      })
    }
    for (const w of words) w.pull = vowels(w)
    paint(plan, rects, before)
    // How it comes in, and how the line before it goes.
    const gone = record.scenes[s.index - 1]
    if (gone) {
      const mark = before.words.reduce((t, w) => Math.max(t, w.on ?? 0), gone.t)
      const quiet = gone.title ? s.t - .7 : record.vocals.reduce((t, v) => v.of === gone.index && v.kind !== 'before' ? Math.max(t, v.end) : t, gone.end)
      plan.lead = Math.max(.1, Math.min(clamp((s.t - quiet + .06) / .55) * .55, (s.t - mark) * .6, .55))
      plan.lead = Math.max(plan.lead, Math.min(.17, (s.t - mark) * .5))
    } else plan.lead = 0
    plan.start = s.t - plan.lead
    plan.voice = record.vocals.find(v => v.kind === 'before' && v.of === s.index && v.t < s.t)
    const ways = plan.lead > .3 ? ['deal', 'inflate', 'flood', 'middle', 'burst', 'pistons', 'shutters', 'edge'] : ['edge', 'middle', 'burst', 'pistons', 'shutters']
    const fits = ways.filter(k => k !== before.way && k !== before.way2 && (!/pistons|shutters/.test(k) || (!root.leaf && root.kids.length > 1 && root.kids.length < 9)) &&
      (k !== 'inflate' || words.length < 5) && (k !== 'deal' || words.length > 1))
    plan.way = plan.voice ? 'voice' : fits[Math.floor(r(3) * fits.length)] ?? 'edge'
    plan.way2 = before.way
    const goes = ['flat', 'funnel', 'cascade'].filter(k => k !== before.goes)
    plan.goes = /burst|flood/.test(plan.way) ? 'funnel' : goes[Math.floor(r(4) * goes.length)]
    plan.side = Math.floor(r(5) * 4)
    if (plan.side === before.side) plan.side = (plan.side + 1) % 4
    return plan
  }

  // Three flat colours a line. Neighbours differ, and quick words keep to the
  // same side of light and dark so a hopping cell never strobes.
  function paint(plan, rects, before) {
    const at = new Map(rects.map(q => [q.leaf, q])), done = []
    const order = [...plan.words].sort((a, b) => (a.on ?? 0) - (b.on ?? 0))
    order.forEach((w, i) => {
      const q = at.get(w), near = done.filter(d => {
        const p = at.get(d)
        return q.x < p.x + p.w + .01 && p.x < q.x + q.w + .01 && q.y < p.y + p.h + .01 && p.y < q.y + q.h + .01
      })
      const cost = [0, 1, 2].map(tone => {
        const light = tone === 2
        return near.filter(d => d.tone === tone).length * 2 + (i && order[i - 1].tone === tone ? 7 : 0) + (!i && before.words?.at(-1).tone === tone && before.scene.colour === plan.scene.colour ? 5 : 0) + rand(plan.seed, 60 + i * 3 + tone) + (tone === 2 ? .35 : 0) +
          (plan.timed && light && !(Math.min(w.on - (order[i - 1]?.on ?? -9), (order[i + 1]?.on ?? 1e9) - w.on) > .42) ? 20 : 0)
      })
      w.tone = cost.indexOf(Math.min(...cost))
      done.push(w)
    })
  }

  function speech(v, i) {
    let p = spoken.get(i)
    if (p) return p
    const cj = isUnspaced(v.text)
    p = { v, cj, cuts: new Map(), seed: record.seed + 577 * i }
    spoken.set(i, p)
    return p
  }
  // A second voice is set for the shape of the hole it gets.
  function voiceTree(p, aspect) {
    const id = Math.round(Math.log(aspect) * 3)
    let root = p.cuts.get(id)
    if (root) return root
    const words = wordsOf(p.v)
    let best = Infinity
    for (let k = 1; k <= Math.min(5, words.length); k++) for (const up of p.cj ? [false, true] : [false]) {
      const list = wordsOf(p.v)
      for (const w of list) w.stack = up && w.chars.length > 1
      const o = up ? box('y', list) : box('y', groups(list, k).map(g => box('x', g)))
      if (isRTL(p.v.text)) mirror(o)
      const off = Math.abs(Math.log(aspect / natural(o)))
      if (off < best) { best = off; root = o }
    }
    leavesOf(root).forEach((w, i) => { w.hollow = true; w.tone = i % 2 })
    settle(root, p.seed, .15)
    p.cuts.set(id, root)
    return root
  }

  // -- laying it out --

  // Which keyframes are pulling right now. The weights always add up to one.
  function pulls(plan, t) {
    const cues = plan.cues ?? []
    const u = cues.map(q => still ? +(t >= q.at + .05) : snap((t - q.at) / q.slow, bounce))
    const a = [[-1, 1 - (u[0] ?? 0)]]
    cues.forEach((q, i) => {
      const k = u[i] - (u[i + 1] ?? 0)
      if (k) a.push([q.state, k])
    })
    return a.filter(p => Math.abs(p[1]) > .0004)
  }

  // A held note: 0 at the attack, 1 when it lets go, then a snap back.
  function holding(w, t) {
    if (!w.measured || w.off - w.on < .55 || t < w.on) return 0
    const long = w.off - w.on, p = Math.min(1, .45 + long * .35) * smooth((Math.min(t, w.off) - w.on - .16) / Math.max(.3, long * .85 - .16))
    return still ? (t < w.off ? p : 0) : t < w.off ? p : p * (1 - snap(t - w.off, bounce))
  }

  // With no word times to follow, the sheet cuts itself again now and then.
  // A line stays easy to read. A title has nothing to lose and goes further.
  function recut(plan, t) {
    const s = plan.scene, since = t - s.t
    if (still || plan.timed || since < 0) return () => 1
    const beat = s.title ? 1.5 + rand(record.seed, 8) * .7 : Math.max(.9, Math.min(2.2, (s.end - s.t) * .46))
    const amount = s.title ? 1.26 : plan.spell ? .81 : .45, n = Math.floor(since / beat), swing = snap(since - n * beat, bounce)
    const to = (k, id, i) => k < 0 ? 0 : (rand(plan.seed + 97 * id, k * 13 + i) - .5) * 2
    return (id, i, part = 1) => Math.exp(amount * part * mix(to(n - 1, id, i), to(n, id, i), swing))
  }

  function sharesFor(plan, t, { deal, funnel = 0, cascade } = {}) {
    const on = pulls(plan, t), cache = new Map()
    let hold = 0, holder = null
    if (plan.timed) for (const w of plan.words) { const h = holding(w, t); if (Math.abs(h) > Math.abs(hold)) { hold = h; holder = w } }
    const held = holder && new Map(pathTo(plan.root, holder)), out = funnel > 0 && new Map(pathTo(plan.root, plan.words.at(-1)))
    const creep = state => still ? 0 : .425 * smooth((t - plan.words[state].on) / 1.1)
    const cut = recut(plan, t)
    return node => {
      let v = cache.get(node)
      if (v) return v
      const id = cache.size + 1
      v = node.rest.map((r, i) => {
        let x = 0
        for (const [state, k] of on) {
          const cut = state >= 0 && node.cues[state]
          if (!cut) { x += k * r; continue }
          // The word being sung keeps leaning on its neighbours.
          const big = node.heads[state] === i
          x += k * (big ? 1 - (1 - cut[i]) * (1 - creep(state)) : cut[i] * (1 - creep(state)))
        }
        if (!still) x *= Math.exp((plan.timed ? .07 : .1) * Math.sin(t * 1.3 + id * 1.7 + i * 2.1))
        x *= cut(id, i)
        if (held?.has(node) && held.get(node) !== i) x *= Math.max(.02, 1 - .744 * hold)
        if (deal) x *= deal(node.kids[i])
        if (cascade) x *= cascade(node.kids[i])
        if (out && out.has(node) && out.get(node) !== i) x *= 1 - funnel
        return Math.max(.0022, x)
      })
      const all = sum(v)
      v = v.map(x => x / all)
      cache.set(node, v)
      return v
    }
  }

  const firstLeaf = n => n.leaf ? n : firstLeaf(n.kids[0])

  // Arrival, 0 to 1. A gap lets it open a crack first, then it bangs.
  function entered(plan, t) {
    if (still) return +(t >= plan.scene.t)
    const s = t - plan.start, slow = mix(1, 1.7, clamp((plan.lead - .2) / .3)), main = Math.min(plan.lead, .19 * slow)
    if (s <= 0) return 0
    if (/deal|inflate|flood/.test(plan.way)) return s > .157 * 1.5 ? 1 : clamp(snap(s / 1.5, .6))
    const late = t - (plan.scene.t - main)
    if (late > .157 * slow) return 1
    const crack = plan.lead > .3 ? .07 * clamp(snap(s, .1)) : 0
    return clamp(crack + (1 - crack) * snap(late / slow, .6))
  }

  function build(t, f) {
    const s = f.line, out = []
    let N = plans[s.index], P = plans[s.index - 1]
    const ahead = plans[s.index + 1]
    if (!still && ahead && t > ahead.start) { P = N; N = ahead }
    const k = entered(N, t)
    if (k >= 1 || !P) P = null
    const E = P ? k : 1
    const cap = mix(P?.cap ?? N.cap, N.cap, E), bottom = floor - cap

    const enter = {}
    if (!still && t < N.scene.t + .6 && /deal|inflate/.test(N.way)) {
      const order = new Map(N.words.map((w, i) => [w, i])), span = Math.max(.05, N.lead - .24)
      if (N.way === 'deal') enter.deal = node => { const i = order.get(firstLeaf(node)); return i ? Math.max(0, snap(t - N.start - .05 - span * i / N.words.length, .7)) : 1 }
    }
    const shN = sharesFor(N, t, enter), voices = still ? f.voices : record.vocals
    const holesIn = (plan, sink) => {
      const holes = []
      record.vocals.forEach((v, i) => {
        if (still ? !voices.includes(v) : t < v.t - .13 || t > v.end + .2) return
        const mine = v.kind === 'before' ? plans[v.of - 1] === plan : v.of === plan.scene.index
        if (!mine) return
        const over = v.kind === 'before' ? t > plan.scene.end || plan.scene.title : v.kind === 'answer'
        const open = still ? 1 : clamp(snap(t - v.t + .125, bounce * .6)) * (1 - smooth((t - v.end) / .16))
        const root = plan.root, across = root.leaf || root.axis === 'x'
        const kids = root.leaf ? root.glyphs.length : root.kids.length
        const want = over ? (v.kind === 'before' ? .5 : .62) : across ? .24 : .27
        const at = Math.max(kids > 1 ? 1 : 0, Math.min(kids - 1, Math.round(kids * (.5 + (rand(record.seed, 300 + i) - .5) * .4))))
        const p = speech(v, i)
        const room = across ? [W * want, bottom] : [W, bottom * want]
        const turned = !p.cj && room[0] < room[1] * .62
        const tree = voiceTree(p, turned ? room[1] / room[0] : room[0] / room[1])
        let share = open * want
        const breaks = P && N.voice === v
        if (breaks) share = mix(share, 1, E)
        holes.push({ node: root, at, k: share, put: (x, y, w, h) => {
          const mark = sink.length, burst = breaks ? [{ node: tree, at: tree.leaf ? Math.ceil(tree.glyphs.length / 2) : Math.ceil(tree.kids.length / 2), k: E, put: (a, b, c, d) => {
            if (turned) lay(N.root, x + b, y + h - a - c, d, c, shN, sink, holesIn(N, sink))
            else lay(N.root, a, b, c, d, shN, sink, holesIn(N, sink))
          } }] : null
          if (turned) {
            const cells = []
            lay(tree, 0, 0, h, w, n => n.rest, cells, burst)
            for (const q of cells) sink.push({ ...q, turn: [x, y + h], x: x + q.y, y: y + h - q.x - q.w, w: q.h, h: q.w, })
          } else lay(tree, x, y, w, h, n => n.rest, sink, burst)
          return mark
        } })
      })
      return holes
    }

    if (!P) lay(N.root, 0, 0, W, bottom, shN, out, holesIn(N, out))
    else {
      const exit = {}, age = t - N.start
      if (N.goes === 'funnel') exit.funnel = N.way === 'flood' ? clamp(snap(age, .1)) : smooth(E * 1.8)
      if (N.goes === 'cascade') {
        const order = new Map(P.words.map((w, i) => [w, i])), each = N.lead * .6 / P.words.length
        exit.cascade = node => { const l = leavesOf(node).at(-1), i = order.get(l); return i === P.words.length - 1 ? 1 : 1 - clamp(snap(age - i * each, 0)) }
      }
      const shP = sharesFor(P, t, exit)
      const put = (...b) => lay(N.root, ...b, shN, out, holesIn(N, out))
      const open = N.way === 'flood' ? clamp(snap(age - .1, .6)) : E
      if (N.way === 'voice') lay(P.root, 0, 0, W, bottom, shP, out, holesIn(P, out))
      else if (N.way === 'middle' || N.way === 'burst') {
        // Tear the line open between two of its cells, or inside its last word.
        const node = N.way === 'burst' ? P.words.at(-1) : P.root
        const count = node.leaf ? node.glyphs.length : node.kids.length
        lay(P.root, 0, 0, W, bottom, shP, out, [...holesIn(P, out), { node, at: Math.max(1, Math.round(count / 2)), k: open, put }])
      } else if (N.way === 'pistons' || N.way === 'shutters') {
        const old = []
        lay(P.root, 0, 0, W, bottom, shP, old, holesIn(P, old))
        const across = N.root.axis === 'x', v = shN(N.root), many = v.length
        let p = 0
        v.forEach((share, i) => {
          const order = N.side % 2 ? i : many - 1 - i, late = N.way === 'pistons' ? order / many : (order % 2) * .6
          const e = still ? 1 : clamp(snap(t - (N.scene.t - Math.min(N.lead, .24)) - late * .09, .5))
          const full = t - N.scene.t > .16 ? 1 : e, far = N.way === 'pistons' ? N.side > 1 : (i + N.side) % 2 === 1
          const [a, b] = across ? [p * W, share * W] : [p * bottom, share * bottom], len = across ? bottom : W
          const mine = [far ? len * (1 - full) : 0, len * full], theirs = [far ? 0 : len * full, len * (1 - full)]
          if (theirs[1] > .5) out.push({ slab: across ? [a, theirs[0], b, theirs[1]] : [theirs[0], a, theirs[1], b], fit: across ? [1, 1 - full, 0, theirs[0]] : [1 - full, 1, theirs[0], 0], cells: old })
          if (mine[1] > .5) lay(N.root.kids[i], ...(across ? [a, mine[0], b, mine[1]] : [mine[0], a, mine[1], b]), shN, out)
          p += share
        })
      } else {
        const side = N.way === 'flood' ? (P.root.axis === 'x' ? 0 : 1) + (N.side > 1 ? 2 : 0) : N.side
        const across = side % 2 === 1, first = side < 2, a = (across ? W : bottom) * open, b = (across ? W : bottom) - a
        const old = (...q) => lay(P.root, ...q, shP, out, holesIn(P, out))
        if (across) { first ? put(0, 0, a, bottom) : put(b, 0, a, bottom); if (b > .3) old(first ? a : 0, 0, b, bottom) }
        else { first ? put(0, 0, W, a) : put(0, b, W, a); if (b > .3) old(0, first ? a : 0, W, b) }
      }
    }
    return { out, N, P, E, cap, bottom }
  }

  // -- painting --

  function face(font) { if (nowFont !== font) { c.font = font; nowFont = font } }

  function stamp(g, x, y, w, h, m, spin) {
    if (w < .6 || h < 1) return
    // Small letters keep to whole pixels, so a slow squeeze can reuse them
    // instead of cutting a new size every frame.
    if (h < 170 && w > 8) { w = Math.round(w); h = Math.round(h) }
    face(g.font)
    if (spin) {
      // Long marks stand up in vertical writing.
      const sx = h / g.w, sy = w / g.h
      c.setTransform(0, m[3] * sx, -m[0] * sy, 0, m[0] * (x + w - g.up * sy) + m[4], m[3] * (y + g.l * sx) + m[5])
    } else if (m[6]) {
      const sx = w / g.w, sy = h / g.h, u = x + g.l * sx, v = y + g.up * sy
      c.setTransform(0, -m[3] * sx, m[0] * sy, 0, m[0] * (m[6][0] + v) + m[4], m[3] * (m[6][1] - u) + m[5])
    } else {
      const sx = w / g.w, sy = h / g.h
      c.setTransform(m[0] * sx, 0, 0, m[3] * sy, m[0] * (x + g.l * sx) + m[4], m[3] * (y + g.up * sy) + m[5])
    }
    if (g.slab) {
      c.fillRect(0, -1, 1, .2)
      c.fillRect(.29, -.81, .42, .62)
      c.fillRect(0, -.2, 1, .2)
    } else c.fillText(g.ch, 0, 0)
  }

  const RING = [[.85, .85], [-.85, .85], [.85, -.85], [-.85, -.85]]

  function drawCell(q, colours, t, m, hollow, plan) {
    const { leaf } = q
    let { x, y, w, h } = q
    const tone = colours[leaf.tone] ?? colours[0]
    c.setTransform(m[0], 0, 0, m[3], m[4], m[5])
    c.fillStyle = tone[0]
    // A pixel over the far edges closes the seam. The next cell covers it.
    c.fillRect(x, y, w + 1 / Math.max(.05, m[0]), h + 1 / Math.max(.05, m[3]))
    if (w * m[0] < 2 || h * m[3] < 2) return
    if (q.turn) { x = q.turn[1] - q.y - q.h; y = q.x - q.turn[0]; w = q.h; h = q.w; m = [...m.slice(0, 6), q.turn] }
    const list = q.from == null ? leaf.glyphs : leaf.glyphs.slice(q.from, q.to), n = list.length
    if (!n) return
    const px = Math.min(G * .85, w * .16), py = Math.min(G * .85, h * .16)
    x += px; y += py; w -= 2 * px; h -= 2 * py
    const long = leaf.stack ? h : w, gap = Math.min(G * .8, long * .22 / n), room = long - gap * (n - 1)
    // Inside the word: a held note pulls its vowel, syllables take their turn.
    const hold = !still && plan?.timed ? holding(leaf, t) : 0
    const cut = plan && !plan.timed && n > 1 ? recut(plan, t) : null, word = plan ? plan.words.indexOf(leaf) : 0
    const pull = i => {
      let k = cut ? cut(50 + word, i, plan.scene.title ? .6 : .35) : 1
      if (hold) k += hold * (leaf.pull[i] * 2.4 + .12 * Math.sin(t * 9 - i * 1.3)) * .9
      if (leaf.parts.length > 1 && !still) {
        const part = leaf.parts.findLast(p => p.from <= i)
        if (part.word) k += .75 * Math.max(0, snap(t - part.word.t + .1, .4)) * (1 - smooth((t - (part.word.release ?? part.word.end)) / .2))
      }
      if (plan?.way === 'inflate' && !still && t < plan.scene.t + .5) {
        const all = plan.words.reduce((s, w) => s + w.glyphs.length, 0), base = plan.words.slice(0, plan.words.indexOf(leaf)).reduce((s, w) => s + w.glyphs.length, 0)
        k *= Math.max(.02, base + i ? snap(t - plan.start - .05 - Math.max(.05, plan.lead - .24) * (base + i) / all, .7) : 1)
      }
      return Math.max(.02, k)
    }
    const from = q.from ?? 0, v = list.map((g, i) => (leaf.stack ? 1 / g.a : g.a) * pull(i + from)), all = sum(v)
    let p = 0
    const line = hollow || leaf.hollow ? Math.max(1.5, Math.min(W, H) * .0085) : 0
    const spots = list.map((g, i) => {
      const s = room * v[i] / all, r = leaf.stack ? [x, y + p, w, s] : [x + p, y, s, h]
      p += s + gap
      return r
    })
    if (!line) {
      c.fillStyle = tone[1]
      list.forEach((g, i) => stamp(g, ...spots[i], m, leaf.stack && g.turn))
      return
    }
    // Hollow: the letter a little larger all round, then cut back out. Moving
    // copies keeps the line the same width however far the letter is pulled.
    c.fillStyle = tone[1]
    const l = i => Math.min(line, spots[i][2] * .09, spots[i][3] * .09)
    list.forEach((g, i) => { const [a, b, d, e] = spots[i], z = l(i); for (const [ox, oy] of RING) stamp(g, a + z + ox * z, b + z + oy * z, d - 2 * z, e - 2 * z, m, leaf.stack && g.turn) })
    c.fillStyle = tone[0]
    list.forEach((g, i) => { const [a, b, d, e] = spots[i], z = l(i); stamp(g, a + z, b + z, d - 2 * z, e - 2 * z, m, leaf.stack && g.turn) })
  }

  const PLAIN = [1, 0, 0, 1, 0, 0]
  function drawCells(list, t, m = PLAIN, clip) {
    for (const q of list) {
      if (q.slab) {
        const [x, y, w, h] = q.slab, [kx, ky, dx, dy] = q.fit
        c.save()
        c.setTransform(1, 0, 0, 1, 0, 0)
        c.beginPath()
        // Whole pixels, or the soft edge of the cut shows through the letters.
        const x0 = Math.round(x), y0 = Math.round(y)
        c.rect(x0, y0, Math.round(x + w) - x0, Math.round(y + h) - y0)
        c.clip()
        nowFont = null
        drawCells(q.cells, t, [kx, 0, 0, ky, dx, dy], q.slab)
        c.restore()
        nowFont = null
        continue
      }
      if (clip) {
        const x = q.x * m[0] + m[4], y = q.y * m[3] + m[5]
        if (x > clip[0] + clip[2] || y > clip[1] + clip[3] || x + q.w * m[0] < clip[0] || y + q.h * m[3] < clip[1]) continue
      }
      const plan = q.leaf.plan
      drawCell(q, plan ? tones[plan.scene.colour] : tones.voice, t, m, plan?.scene.aside, plan)
    }
  }

  // Lines that have been sung lie pressed at the bottom, the latest on top.
  // Drawn as type every frame: copying from a second canvas costs far more.
  function pressed(i, y, h) {
    let s = flat.get(i)
    if (!s) {
      const plan = plans[i], text = plan ? plan.scene.text : [record.name, record.artist, record.note][-1 - i] || record.name || 'Aloud'
      const words = wordsOf({ text }), list = (isRTL(text) ? words.reverse() : words).flatMap((w, k) => w.glyphs.map((g, j) => ({ g, open: j ? 0 : k ? 2 : 0 })))
      const gap = G * .7, room = W - G - gap * (list.length - 1) - sum(list.map(q => q.open)) * gap, all = sum(list.map(q => q.g.a))
      let x = G / 2
      s = { colour: plan?.scene.colour ?? 0, list: list.map(({ g, open }) => {
        const w = Math.max(1, room * g.a / all), left = x + open * gap
        x = left + w + gap
        return { g, x: left, w }
      }) }
      flat.set(i, s)
    }
    const tone = tones[s.colour].deep, pad = Math.min(G * .4, h * .1)
    c.setTransform(...PLAIN)
    c.fillStyle = tone[i & 1]
    c.fillRect(0, y, W, h + 1)
    if (h < 3) return
    c.fillStyle = tone[2]
    for (const q of s.list) stamp(q.g, q.x, y + pad, q.w, h - pad * 2, PLAIN)
  }

  function strata(N, P, E) {
    const deep = H - floor, i = N.scene.index, count = 1 + Math.floor(rand(record.seed, 12) * 2.99)
    if (deep < 2) return
    const sizes = [[1], [.64, .36], [.52, .3, .18]][count - 1]
    // Layer j holds line i-1-j. While the next line is coming in they all move down one.
    let y = floor
    for (let j = 0; j <= count; j++) {
      const now = sizes[j] ?? 0, was = j ? sizes[j - 1] : 0, h = deep * mix(was, now, P ? E : 1)
      if (h < .5) continue
      pressed(i - 1 - j, y, h)
      y += h
    }
  }

  const readings = new Map()
  function caption(plan, y, h, full) {
    if (h < 1) return
    const tone = tones[plan.scene.colour][plan.scene.colour === 1 ? 1 : 0], text = plan.scene.romaji.trim(), font = `640 100px ${faceFor(text)}`
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.fillStyle = tone[0]
    c.fillRect(0, y, W, h + 1)
    face(font)
    let m = readings.get(text)
    if (m == null) readings.set(text, m = c.measureText(text).width)
    const s = Math.min(full * .0056, (W - G * 4) / m), k = h / full
    c.setTransform(s, 0, 0, s * k, (W - m * s) / 2, y + h / 2 + 36 * s * k)
    c.fillStyle = tone[1]
    c.fillText(text, 0, 0)
  }

  const shades = new Map()
  function blendOf(ground) {
    if (!shades.has(ground)) shades.set(ground, `rgb(${rgb(ground).map(x => Math.round(x * 208)).join(' ')})`)
    return shades.get(ground)
  }

  function dye(ink) {
    const id = ink.map(p => p.ground + p.type).join()
    if (tones?.id === id) return
    const css = v => `rgb(${v.map(x => Math.round(x * 255)).join(' ')})`, blend = (a, b, k) => css(rgb(a).map((v, i) => mix(v, rgb(b)[i], k)))
    const light = v => { const [r, g, b] = rgb(v).map(x => x <= .04 ? x / 12.9 : ((x + .055) / 1.055) ** 2.4); return .213 * r + .715 * g + .072 * b }
    const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
    const apart = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]))
    // The second block colour comes from the other pairs, as long as this
    // line's letters read on it and it can be told from the first.
    tones = ink.map((p, i) => {
      const others = [i === 1 ? '' : ink[2 - i].ground, ink[0].type, ink[2].type, ink[1].ground].filter(Boolean)
      const dark = light(p.type) < light(p.ground)
      const second = others.find(x => contrast(x, p.type) >= 4 && apart(x, p.ground) > .2) ?? blend(p.ground, dark ? '#000' : '#fff', dark ? .16 : .14)
      return Object.assign([[p.ground, p.type], [second, p.type], [p.type, p.ground]], {
        deep: [blend(p.ground, '#000', .42), blend(p.ground, '#000', .52), dark ? blend(p.ground, '#000', .27) : blend(p.ground, p.type, .1)],
      })
    })
    tones.id = id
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
      nowFont = null
      c.textBaseline = 'alphabetic'
      c.letterSpacing = '0px'
      dye(f.ink)
      if (!record || !f.line) {
        c.fillStyle = f.ink[0].ground
        c.fillRect(0, 0, f.w, f.h)
        return
      }
      still = f.still
      bounce = still ? 0 : .475
      const now = [f.w, f.h, f.dpr].join()
      if (size !== now) {
        size = now
        W = f.w
        H = f.h
        floor = Math.round(f.box.y + f.box.h)
        G = Math.min(W, H) * .013
        planAll()
        for (const p of plans) for (const w of p.words) w.plan = p
      }
      const { out, N, P, E, cap, bottom } = build(f.t, f)
      // The second voice wears the pair the lead is not wearing.
      const v = tones[(P && E < .5 ? P : N).scene.colour === 1 ? 0 : 1][0]
      tones.voice = [v, [blendOf(v[0]), v[1]]]
      drawCells(out, f.t)
      if (cap >= 1) {
        const gone = P?.cap ? cap * (1 - E) : 0
        if (gone >= 1) caption(P, bottom, gone, P.cap)
        if (N.cap) caption(N, bottom + gone, cap - gone, N.cap)
        else if (cap - gone >= 1) { c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = tones[N.scene.colour][0][0]; c.fillRect(0, bottom + gone, W, cap - gone + 1) }
      }
      strata(N, P, E)
    },
    close() { flat.clear(); plans = []; record = null },
  }
}
