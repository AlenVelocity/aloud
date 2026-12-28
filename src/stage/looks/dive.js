// The whole song is one camera move through its own letters. Every line sits
// inside the ink of the one before it, so the type of one is the ground of
// the next and there is no outside. Where nobody sings, it falls through the
// signs that sheet music has for a silence.
//
// plan() cuts the song into shots and decides how the camera gets from each
// to the next. geometry() sets a shot's type and finds where in it the camera
// can pass. Both are fixed for a song, so draw() only follows the clock.
import { place, pieces, rand, shine, sorted, clamp, smooth, mix, out, isUnspaced } from './kit.js'
import { SIGNS, pathOf } from './signs.js'
export const context = '2d'

// Turning, scaling and moving a plane: p -> a * p + b, on complex numbers.
const times = (p, q) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]]
const over = (p, q) => { const d = q[0] ** 2 + q[1] ** 2; return [(p[0] * q[0] + p[1] * q[1]) / d, (p[1] * q[0] - p[0] * q[1]) / d] }
const SAME = { a: [1, 0], b: [0, 0] }
const after = (m, n) => { const b = times(m.a, n.b); return { a: times(m.a, n.a), b: [b[0] + m.b[0], b[1] + m.b[1]] } }
const inverse = m => { const a = over([1, 0], m.a), b = times(a, m.b); return { a, b: [-b[0], -b[1]] } }
const about = (x, y, z, turn = 0) => {
  const a = [z * Math.cos(turn), z * Math.sin(turn)], c = times(a, [x, y])
  return { a, b: [x - c[0], y - c[1]] }
}
const sizeOf = m => Math.hypot(m.a[0], m.a[1])

// The way from one shot to the next: an even spiral about the one point that
// both of them share, so the zoom never drifts sideways.
export function spiral(nest, turn) {
  const end = inverse(nest), depth = Math.log(sizeOf(end))
  const still = over(end.b, [1 - end.a[0], -end.a[1]])
  return { x: still[0], y: still[1], depth, turn: -turn, at: u => about(still[0], still[1], Math.exp(depth * u), -turn * u) }
}

// One fall from start to finish, 0 to 1: it only gets faster until it is well
// past the middle, and then it settles. unfall() is the way back.
const slope = v => 1 / (1 + Math.exp(-9 * (v - .56))), foot = slope(0)
export const fall = x => (slope(x) - foot) / (1 - foot)
export const unfall = k => .56 - Math.log(1 / (foot + (1 - foot) * k) - 1) / 9

const LIGHT = [0, 1, 5], DARK = [2, 3, 4], isLight = c => LIGHT.includes(c)
const HOLES = /[abdegopqrABDOPQR04689&@口日目田国回中四西白百間聞面夜電車音言話語者春昔]/
const LEANS = /^(a|an|the|to|of|in|on|at|and|or|but|my|your|his|her|our|for|with|is|i|i'm|you're|that|so|no)$/i

// Takes a timed line a word at a time, or a long one a phrase at a time. Two
// words a moment apart share a stop, since the camera needs time to land.
function stops(line) {
  const spans = pieces(line)
  if (line.romaji || isUnspaced(line.text) || spans.length < 2 || !spans[0].word) return null
  const long = spans.length > 7, least = long ? .62 : .36, groups = []
  for (const p of spans) {
    const g = groups.at(-1), last = g?.spans.at(-1)
    const fits = g && p.word && p.space && p.word.t - g.t >= least && line.end - p.word.t >= (long ? .45 : .3)
    if (!g || fits && !(long && (g.spans.length < 2 || LEANS.test(last.text) && p.word.t - g.t < 1.3))) groups.push({ t: p.word?.t ?? line.t, spans: [p] })
    else g.spans.push(p)
  }
  if (groups.length < 2 || !long && groups.length > 5) return null
  return groups.map((g, i) => ({
    t: g.t, end: groups[i + 1]?.t ?? line.end,
    text: g.spans.map((p, k) => (k && p.space ? ' ' : '') + p.text).join(''),
    words: g.spans.map(p => p.word).filter(Boolean),
  }))
}

// The signs for a silence. Each stands for a shorter one, so they count down to
// the voice. After the last line they get longer instead, and end on the hold.
function silence(long, last) {
  const all = SIGNS.length, n = Math.max(1, Math.round(long / (last ? 4.5 : 3.4)))
  const row = Array.from({ length: n }, (_, i) => n < all ? i + (last ? 0 : 1) : Math.floor(i * all / n))
  return last ? row.reverse() : row
}

/** Cuts a song into shots. Each has a cue, by which the camera has landed on it. */
export function plan(record) {
  const { seed, scenes, vocals } = record, shots = []
  const r = (n, k = 0) => rand(seed + k * 7919, n)
  // What this song's camera likes to do.
  const taste = { dive: .7 + r(1), roll: .35 + 1.5 * r(2) ** 2, hole: .5 + 1.4 * r(3), pull: .5 + 1.4 * r(4),
    plunge: .2 + .45 * r(5), tilt: .24 * r(6), hand: r(7) < .5 ? 1 : -1, style: ['orbit', 'press', 'rush', 'fold', 'orbit'][Math.floor(r(8) * 5)],
    live: [r(9), r(10), r(11)] }
  const sung = new Map()
  let plunged = -9
  for (const s of scenes) {
    const mine = vocals.filter(v => v.of === s.index)
    const add = (line, more) => shots.push({ line, cue: line.t, end: line.end, scene: s, under: [], ...more })
    if (s.title) {
      const only = scenes.length === 1, long = s.until - s.t, last = s === scenes.at(-1)
      // The name is there once, when the song starts. Without any words it is
      // all there is, so the camera falls from the name into the singer and back.
      const named = s.index ? 0 : only || long < 9.5 ? long : 4.5, n = only ? Math.max(1, Math.round(long / 6)) : 1
      for (let i = 0; i < n && named; i++) {
        const each = named / n, t = s.t + i * each, other = i % 2 && record.artist
        add({ ...s, t, end: t + Math.min(each * .5, 3), text: other ? record.artist : s.text, romaji: other ? record.name : s.romaji }, { title: true })
      }
      if (named < long) {
        // The hold at the end of a song is held.
        const from = s.t + (named || .65), until = last ? s.until - Math.min(5, .35 * (s.until - from)) : s.until
        silence(until - from, last).forEach((sign, i, row) => {
          const t = from + (until - from) * (i + 1) / (row.length + (last ? 0 : 1))
          add({ t, end: t, text: '' }, { sign })
        })
      }
      // Inside the hold there is only its colour.
      if (last && !only) add({ t: s.until + .6, end: s.until + .6, text: '' }, { blank: true })
      continue
    }
    const under = mine.filter(v => v.kind === 'under')
    let cue = s.t
    for (const v of mine.filter(v => v.kind === 'before')) {
      if (s.t - v.t >= .5) add({ ...v, end: Math.min(v.end, s.t), id: s.id }, { hollow: true, kind: 'before' })
      else { cue = Math.min(cue, v.t); under.push(v) }
    }
    const count = sung.get(s.id) ?? 0
    sung.set(s.id, count + 1)
    const final = s.words?.at(-1)?.t ?? s.t + (s.end - s.t) * .6
    const apart = [], replies = mine.filter(v => v.kind === 'answer')
    replies.forEach((v, i) => {
      const next = replies[i + 1]?.t ?? s.until, from = apart.at(-1)?.t ?? final
      if (v.t - from >= .3 && next - v.t >= .45) apart.push(v)
      else under.push(v)
    })
    const end = Math.min(s.end, apart[0]?.t ?? s.until), line = { ...s, end }
    const cut = !under.length && !s.aside && !count && (s.words?.length > 7 ? r(s.index, 1) < .75 : s.index - plunged > 2 && r(s.index, 1) < taste.plunge * (s.hook ? 1.8 : 1)) && stops(line)
    if (cut) {
      plunged = s.index
      cut.forEach((g, i) => add({ ...g, id: s.id, hook: s.hook }, { step: i, count }))
    } else add(line, { cue, under, hollow: !!s.aside, count, end: Math.min(apart[0]?.t ?? s.until, Math.max(end, ...under.map(v => v.end))) })
    apart.forEach((v, i) => add({ ...v, end: Math.min(v.end, apart[i + 1]?.t ?? s.until), id: s.id }, { hollow: true, kind: 'answer' }))
  }
  if (!shots.length) return shots
  // Before the first line there is only its colour.
  const first = shots[0], late = first.cue < .25
  shots.unshift({ blank: true, cue: -1, end: -1, under: [], line: { text: '', t: -1 }, ground: 0, type: 2, scene: first.scene, live: 'kick' })
  if (late) first.land = .75

  let lastKind = 'pull', lastLive = '', turns = 0
  shots.forEach((s, i) => {
    s.i = i
    if (!i) return
    const p = shots[i - 1], next = shots[i + 1]
    const wants = x => x?.title ? 2 : x ? [2, 1, 3][x.scene.colour] ?? 2 : 2
    const gap = s.cue - p.end, long = gap > 1.3
    const pick = (table, n) => {
      const all = Object.entries(table).filter(([, w]) => w > 0), sum = all.reduce((x, [, w]) => x + w, 0)
      let at = r(i, n) * sum
      for (const [k, w] of all) if ((at -= w) <= 0) return k
      return all.at(-1)[0]
    }
    const tone = (from, not, wish, n) => {
      const all = isLight(from) ? DARK : LIGHT
      if (all.includes(wish) && wish !== not && r(i, n) < .7) return wish
      const rest = all.filter(c => c !== not)
      return rest[Math.floor(r(i, n + 1) * rest.length)]
    }
    // How the camera gets here.
    let kind
    if (p.blank) kind = 'pull'
    else if (s.sign != null) kind = 'sign'
    else if (p.sign != null) kind = r(i, 20) < .5 ? 'roll' : 'dive'
    else if (s.step > 0) kind = lastKind === 'dive' ? 'roll' : 'dive'
    else if (s.scene.hook && !s.hollow && s.count > 0 && !long) kind = 'echo'
    else {
      const table = { dive: taste.dive, roll: taste.roll, hole: HOLES.test(p.line.text) || p.hollow ? taste.hole : 0, pull: long ? 0 : taste.pull * (p.end - p.cue > 3.5 ? .35 : 1) }
      if (s.kind === 'answer') table.pull = 0
      if (Object.values(table).filter(Boolean).length > 1) table[lastKind] = 0
      kind = pick(table, 20)
    }
    const way = s.way = { kind, copies: [], pull: kind === 'pull', region: kind !== 'hole' ? 'ink' : p.hollow ? 'face' : 'hole' }
    // A hollow line floods with ink as the camera goes in, and is ground like any other.
    if (p.hollow && !way.pull && way.region === 'ink') p.floods = true
    if (s.sign != null) way.turn = (i % 2 ? 1 : -1) * (.12 + .2 * r(i, 23))
    else if (kind === 'roll') way.turn = Math.PI / 2 * (turns++ % 2 ? -1 : 1) * taste.hand
    else way.turn = (r(i, 23) - .5) * 2 * taste.tilt * (kind === 'hole' ? 1.8 : 1)
    if (kind === 'pull') {
      // What it pulls out of is a letter's ink, or the empty middle of a hollow one.
      s.type = s.hollow ? tone(p.ground, p.type, -1, 30) : p.ground
      s.ground = s.hollow ? p.ground : tone(s.type, p.type, wants(s), 30)
    } else {
      s.ground = way.region === 'ink' ? p.type : p.ground
      if (kind === 'echo') {
        // Come through copies of the line itself, one more each time it returns.
        const room = clamp((s.cue - p.end + .1) / .5)
        let n = Math.max(1, Math.min(3, Math.round(room * Math.min(3, 1 + s.count))))
        // A chorus lands on the light ground whenever a copy more or less can do it.
        if (isLight(s.ground) === !!(n % 2)) n = n > 1 ? n - 1 : room > .3 ? 2 : 1
        for (let k = 0; k < n; k++) {
          const type = tone(s.ground, p.ground, k === n - 1 ? wants(s) : -1, 40 + k * 2)
          way.copies.push({ ground: s.ground, type, turn: k === 1 ? Math.PI / 2 * taste.hand : 0 })
          s.ground = type
        }
      }
      s.type = tone(s.ground, way.region === 'ink' ? p.ground : p.type, next && wants(next), 32)
    }
    lastKind = kind
    // How it lives while it is sung.
    if (kind === 'pull' || kind === 'echo' || s.step != null || !s.line.words || s.title) s.live = 'kick'
    // After a wait the camera has been looking at it for a while, so its words are there already.
    else if (long || p.sign != null) s.live = r(i, 25) < .5 ? 'tone' : 'kick'
    else {
      const table = { tone: .4 + taste.live[0], seeds: .4 + taste.live[1], stroke: s.hollow ? 0 : .3 + taste.live[2] }
      table[lastLive] = 0
      s.live = pick(table, 25)
    }
    lastLive = s.live
    s.style = s.title || s.scene.hook ? 'orbit' : taste.style
    s.align = s.title || s.step != null ? .5 : [0, .5, 1][Math.floor(r(s.line.id ?? i, 3) * 3)]
    s.high = r(i, 26) < .5
    s.inhale = r(i, 27) < .5
  })
  // When it leaves. Never before its last word has been heard.
  shots.forEach((s, i) => {
    const next = shots[i + 1]
    if (!next) return
    const land = next.land ?? next.cue, gap = Math.max(0, land - s.end)
    // Between two lines it is a quick move. With time to spare it is one long
    // fall, from when the voice stops until the next line.
    const most = mix(next.way.copies.length ? .62 : .5, Math.min(gap, 3.4), clamp((gap - .7) / .8))
    const heard = s.line.words?.at(-1)?.t ?? s.cue + (s.end - s.cue) * .5
    s.go = Math.min(land - .1, Math.max(land - Math.min(most, Math.max(.22, gap + .14)), heard + .14, s.cue + .12))
    if (s.blank) s.go = Math.max(0, land - 1.4)
    s.land = land
  })
  // Through a silence it is one even fall, from the last line to the next. The
  // times in between are only a guess until draw() knows how deep each sign is.
  shots.forEach((s, i) => {
    const before = shots[i - 1]
    if (s.sign == null || before.run) return
    let to = i
    while (shots[to + 1].sign != null) to++
    if (shots[to + 1].blank) to--
    const run = { from: i - 1, to, start: Math.max(before.end, before.line.words?.at(-1)?.t ?? 0, before.cue) + .14, end: shots[to + 1].cue }
    for (let n = run.from; n <= to; n++) Object.assign(shots[n], { run, go: n < i ? run.start : shots[n].cue })
  })
  return shots
}

const RW = 640
let pad
/**
 * Finds where the camera can pass through a set line. ink is the letters,
 * hole what they close in. A spot { x, y, s } is where the screen's middle
 * goes, s times its size, with all of need clear of any edge.
 */
function chart(set, w, h) {
  const k = RW / Math.max(w, h), cw = Math.max(8, Math.round(w * k)), ch = Math.max(8, Math.round(h * k))
  pad ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
  pad.canvas.width = cw
  pad.canvas.height = ch
  pad.scale(k, k)
  for (const p of set.pieces) paint(pad, p)
  const px = pad.getImageData(0, 0, cw, ch).data, ink = new Uint8Array(cw * ch)
  for (let i = 0; i < ink.length; i++) ink[i] = px[i * 4 + 3] === 255 ? 1 : 0
  const table = test => {
    const sum = new Int32Array((cw + 1) * (ch + 1))
    for (let y = 0; y < ch; y++) for (let x = 0, line = 0; x < cw; x++) {
      line += test(y * cw + x)
      sum[(y + 1) * (cw + 1) + x + 1] = sum[y * (cw + 1) + x + 1] + line
    }
    return sum
  }
  let solid, enclosed, open
  // Anything the outside can't reach is a hole.
  function holes() {
    const seen = new Uint8Array(cw * ch), todo = [0]
    for (let x = 0; x < cw; x++) todo.push(x, (ch - 1) * cw + x)
    for (let y = 0; y < ch; y++) todo.push(y * cw, y * cw + cw - 1)
    while (todo.length) {
      const i = todo.pop()
      if (seen[i] || px[i * 4 + 3] > 60) continue
      seen[i] = 1
      const x = i % cw
      if (x) todo.push(i - 1)
      if (x < cw - 1) todo.push(i + 1)
      if (i >= cw) todo.push(i - cw)
      if (i < (ch - 1) * cw) todo.push(i + cw)
    }
    return table(i => !px[i * 4 + 3] && !seen[i])
  }
  return function find(region, turn, pick, { most = .19, avoid = [], favour, box, rough, least = .008, need = { x: 0, y: 0, w, h } } = {}) {
    const sum = region === 'hole' ? enclosed ??= holes() : region === 'open' ? open ??= table(i => !px[i * 4 + 3]) : solid ??= table(i => ink[i])
    const c = Math.cos(turn), s = Math.sin(turn)
    // What has to be clear, turned, in cells around the middle of the screen.
    const corners = [[need.x, need.y], [need.x + need.w, need.y], [need.x, need.y + need.h], [need.x + need.w, need.y + need.h]]
      .map(([x, y]) => [((x - w / 2) * c - (y - h / 2) * s) * k, ((x - w / 2) * s + (y - h / 2) * c) * k])
    const x0 = Math.min(...corners.map(p => p[0])), xn = Math.max(...corners.map(p => p[0]))
    const y0 = Math.min(...corners.map(p => p[1])), yn = Math.max(...corners.map(p => p[1]))
    const fits = (x, y, z) => {
      const l = Math.floor(x + x0 * z), r = Math.ceil(x + xn * z) + 1, t = Math.floor(y + y0 * z), b = Math.ceil(y + yn * z) + 1
      if (l < 0 || t < 0 || r > cw || b > ch) return false
      const n = cw + 1
      return sum[b * n + r] - sum[t * n + r] - sum[b * n + l] + sum[t * n + l] === (r - l) * (b - t)
    }
    const cells = new Map()
    let best = 0
    const from = box ?? { x: 0, y: 0, w, h }, x1 = Math.min(cw, (from.x + from.w) * k), y1 = Math.min(ch, (from.y + from.h) * k)
    for (let y = Math.max(1, Math.round(from.y * k)); y < y1; y += 2) for (let x = Math.max(1, Math.round(from.x * k)); x < x1; x += 2) {
      const cell = Math.floor(x / cw * 14) + 20 * Math.floor(y / ch * 8), known = cells.get(cell)
      if (!fits(x, y, Math.max(least, known ? known.s * 1.03 : 0, best * .5))) continue
      let lo = least, hi = most * 1.4
      for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; fits(x, y, m) ? lo = m : hi = m }
      best = Math.max(best, lo)
      cells.set(cell, { x: x / k, y: y / k, s: lo })
    }
    const all = []
    for (const q of cells.values()) {
      if (q.s < best * .62 || avoid.some(a => Math.hypot(a.x - q.x, a.y - q.y) < Math.hypot(w, h) * .62 * (a.s + Math.min(q.s, most)))) continue
      const near = favour && q.x > favour.x && q.x < favour.x + favour.w && q.y > favour.y - favour.top && q.y < favour.y - favour.top + favour.h
      all.push({ ...q, s: Math.min(most, q.s * .84), weight: (q.s / best) ** 2 * (near ? 3 : 1) })
    }
    // The map is coarse and an N has notches finer than a cell, so look
    // again at the chosen place from as close as the camera will get.
    const near = q => {
      const z = 150 / (Math.max(need.w, need.h) * q.s)
      pad.canvas.width = Math.ceil(need.w * q.s * z)
      pad.canvas.height = Math.ceil(need.h * q.s * z)
      pad.scale(q.s * z, q.s * z)
      pad.translate(-need.x, -need.y)
      pad.translate(w / 2, h / 2)
      pad.rotate(-turn)
      pad.scale(1 / q.s, 1 / q.s)
      pad.translate(-q.x, -q.y)
      for (const p of set.pieces) if (Math.abs(p.x + p.w / 2 - q.x) < p.w && Math.abs(p.y - p.top / 2 - q.y) < p.h * 1.5) paint(pad, p)
      const d = pad.getImageData(0, 0, pad.canvas.width, pad.canvas.height).data, want = solid === sum ? 255 : 0
      for (let i = 3; i < d.length; i += 4) if (d[i] !== want) return false
      return true
    }
    for (let tries = 0; all.length && tries < 8; tries++) {
      let at = pick * all.reduce((x, q) => x + q.weight, 0)
      const q = all.find(q => (at -= q.weight) <= 0) ?? all.at(-1)
      if (rough || near(q)) return q
      // Smaller once, then somewhere else.
      if (near({ ...q, s: q.s * .7 })) return { ...q, s: q.s * .7 }
      all.splice(all.indexOf(q), 1)
    }
    return null
  }
}

function paint(c, p) {
  c.save()
  c.translate(p.x, p.y)
  c.scale(p.sx, p.sy)
  c.font = p.font
  c.letterSpacing = p.tracking + 'px'
  c.fillText(p.text, p.left, 0)
  c.restore()
}

// Every light tone reads on every dark one, whatever the cover is.
const css = c => `rgb(${c.map(v => Math.round(clamp(v) * 255)).join(' ')})`
function tones(ink) {
  const { bright, pale, dark: black, deep: [first, third] } = sorted(ink)
  const top = Math.max(...third)
  // A light tint of the third colour, so lights are more than cream and one hue.
  const tint = third.map(v => mix(v / top, 1, .42))
  const light = [pale, bright, tint].map(c => { let n = 0; while (shine(c) < .5 && n++ < 20) c = c.map(v => mix(v, 1, .1)); return c })
  const least = Math.min(...light.map(shine))
  const dark = [first, third, black].map(c => { let n = 0; while ((least + .05) / (shine(c) + .05) < 5 && n++ < 40) c = c.map(v => v * .94); return c })
  return [light[0], light[1], dark[0], dark[1], dark[2], light[2]]
}

export function open(canvas) {
  const c = canvas.getContext('2d', { alpha: false })
  let shots = [], record = null, known = new Map(), size = '', inks = '', palette = [], shades = new Map()

  const shade = (from, to, k) => {
    k = Math.round(clamp(k) * 16)
    const id = from * 1000 + to * 100 + k
    if (!shades.has(id)) shades.set(id, css(palette[from].map((v, i) => mix(v, palette[to][i], k / 16))))
    return shades.get(id)
  }

  // The type of a shot, where it goes and how much of the screen it takes.
  const laid = new Map()
  function layout(i, f) {
    if (laid.has(i)) return laid.get(i)
    const s = shots[i], next = shots[i + 1], { w, h, box } = f
    let g = { set: { pieces: [], reading: [] }, copies: [], x: 0, y: 0, w, h }
    if (s.sign != null) {
      const { w: a, h: b } = SIGNS[s.sign], z = Math.min(w * .84 / a, h * .94 / b), x = (w - a * z) / 2, y = (h - b * z) / 2
      g = { set: { pieces: [{ path: pathOf(s.sign), x, y: y + b * z, top: b * z, w: a * z, h: b * z, sx: z, sy: z }], reading: [] }, copies: [], x, y, w: a * z, h: b * z }
    } else if (!s.blank) {
      // Leave the camera room to creep in, and more of it for a long note.
      const held = Math.max(0, ...(s.line.words ?? []).map(v => (v.release ?? v.end) - v.t))
      const shy = next?.way.pull ? .01 : Math.min(.09, .02 + .016 * (s.end - s.cue) + (held > .7 ? .03 : 0))
      let area = { x: box.x + box.w * shy, y: box.y + box.h * shy, w: box.w * (1 - 2 * shy), h: box.h * (1 - 2 * shy) }, strip
      if (s.under.length) {
        const part = h > w ? .2 : .25
        strip = { ...area, h: area.h * part, y: s.high ? area.y : area.y + area.h * (1 - part) }
        area = { ...area, h: area.h * (.91 - part), y: s.high ? area.y + area.h * (part + .09) : area.y }
      }
      const set = place(c, s.line, area, { style: s.style, align: s.align })
      const all = [...set.pieces, ...set.reading, ...(strip ? [{ ...strip, top: 0 }] : [])]
      const x = Math.min(...all.map(p => p.x)), y = Math.min(...all.map(p => p.y - p.top))
      g = { set, strip, copies: [], x, y, w: Math.max(...all.map(p => p.x + p.w)) - x, h: Math.max(...all.map(p => p.y - p.top + p.h)) - y }
    }
    laid.set(i, g)
    return g
  }

  // What must fit inside the letter it sits in. Just the type is enough, and
  // then the edges of that letter stay in sight around it. Some fill the screen.
  function clear(i, f) {
    const g = layout(i, f), k = shots[i + 1]?.way.pull ? 1 : shots[i].sign != null ? 0 : rand(record.seed + i * 17, 6) ** 3 * .6, m = .035 * Math.min(f.w, f.h)
    const x = mix(g.x - m, 0, k), y = mix(g.y - m, 0, k)
    return { x, y, w: mix(g.x + g.w + m, f.w, k) - x, h: mix(g.y + g.h + m, f.h, k) - y }
  }

  /** The spots in a shot: door for what comes next, seat for what it pulled out of. */
  function geometry(i, f) {
    if (known.has(i)) return known.get(i)
    const s = shots[i], next = shots[i + 1], { w, h } = f, g = layout(i, f), { set } = g
    if (s.sign != null) {
      // Its widest spots are known. What comes next goes in one of them, as big as a circle there allows.
      const { spots } = SIGNS[s.sign], [x, y, r] = spots[Math.floor(rand(record.seed + i * 131, 2) * spots.length)]
      const p = set.pieces[0], need = clear(i + 1, f), { turn } = next.way, z = .94 * r * p.sx / (Math.hypot(need.w, need.h) / 2)
      const off = times([z * Math.cos(turn), z * Math.sin(turn)], [need.x + (need.w - w) / 2, need.y + (need.h - h) / 2])
      g.door = { x: p.x + x * p.sx - off[0], y: p.y - p.top + y * p.sy - off[1], s: z, turn }
    } else if (!s.blank) {
      const find = chart(set, w, h)
      const r = n => rand(record.seed + i * 131, n)
      const seek = (way, turn, n, options) => {
        const got = find(way, turn, r(n), options) ?? (way === 'hole' ? find('open', turn, r(n), { ...options, most: .1, box: g }) : find(way, 0, r(n), { ...options, least: .002 }))
        return got ?? { x: g.x + g.w / 2, y: g.y + g.h / 2, s: .02 }
      }
      const doors = []
      if (s.way.pull) doors.push(g.seat = { ...seek(s.hollow ? 'face' : 'ink', s.way.turn, 1), turn: s.way.turn })
      s.way.copies.forEach((copy, k) => {
        const turn = s.way.copies[k + 1]?.turn ?? 0
        g.copies.push({ ...seek('ink', turn, 5 + k, { avoid: g.copies, need: clear(i, f) }), turn })
      })
      if (next && !next.way.pull) {
        const quick = s.land - s.go < .4
        g.door = { ...seek(next.way.region, next.way.turn, 2, { avoid: doors, need: clear(i + 1, f), favour: quick ? set.pieces.at(-1) : null, ...(next.sign != null && { most: .26 }) }), turn: next.way.turn }
      }
      // Each word grows from the middle of its own fattest stroke.
      for (const p of set.pieces) {
        const at = find('ink', 0, .5, { most: 1, least: .001, rough: true, box: { x: p.x, y: p.y - p.top, w: p.w, h: p.h } })
        const held = [g.door, g.seat].find(d => d && d.x >= p.x && d.x <= p.x + p.w && d.y >= p.y - p.top && d.y <= p.y - p.top + p.h)
        const q = held ?? at ?? { x: p.x + p.w / 2, y: p.y - p.top / 2 }
        p.ox = q.x
        p.oy = q.y
        if (held && held === g.door) g.host = p
        const tight = !p.space && p.i || set.pieces[p.i + 1]?.space === false
        p.give = Math.min((tight ? 3 : 30) * p.sx / Math.max(p.w, 1), 22 * p.sy / Math.max(p.h, 1))
      }
    }
    known.set(i, g)
    return g
  }

  const nest = (spot, f) => {
    const a = [spot.s * Math.cos(spot.turn), spot.s * Math.sin(spot.turn)], m = times(a, [f.w / 2, f.h / 2])
    return { a, b: [spot.x - m[0], spot.y - m[1]] }
  }
  const ways = new Map()
  /** From shot i to the one after it. to puts its plane in this one's, steps does so for the copies between. */
  function way(i, f) {
    if (ways.has(i)) return ways.get(i)
    const next = shots[i + 1]
    if (!next) return null
    const a = geometry(i, f), b = geometry(i + 1, f), steps = []
    let to, turn
    if (next.way.pull) {
      to = inverse(nest(b.seat, f))
      turn = -b.seat.turn
    } else {
      to = nest(a.door, f)
      turn = a.door.turn
      for (const q of b.copies) {
        steps.push(to)
        to = after(to, nest(q, f))
        turn += q.turn
      }
    }
    const path = { to, steps, ...spiral(to, turn) }
    path.most = room(a, f, .4, v => path.at(v / path.depth))
    ways.set(i, path)
    return path
  }

  // The most of something, up to max, that still leaves every letter of a shot on the screen.
  function room(g, f, max, at) {
    const pad = .016 * f.w, ok = v => {
      const m = at(v)
      return [[g.x, g.y], [g.x + g.w, g.y], [g.x, g.y + g.h], [g.x + g.w, g.y + g.h]].every(q => {
        const p = times(m.a, q), x = p[0] + m.b[0], y = p[1] + m.b[1]
        return x > pad && y > pad && x < f.w - pad && y < f.h - pad
      })
    }
    if (ok(max)) return max
    let lo = 0, hi = max
    for (let i = 0; i < 9; i++) { const v = (lo + hi) / 2; ok(v) ? lo = v : hi = v }
    return lo
  }

  // An even fall of depth in long seconds: it gets going, keeps its speed and settles.
  function sunk(depth, long, x) {
    const a = Math.min(1.1, long * .3), b = Math.min(1.5, long * .35), speed = depth / (long - a / 2 - b / 2), ease = x => x ** 3 - x ** 4 / 2
    if (x >= long) return depth
    return x < a ? speed * a * ease(Math.max(0, x) / a) : x > long - b ? depth - speed * b * ease((long - x) / b) : speed * (a / 2 + x - a)
  }
  const sinking = (run, t) => sunk(run.depths.at(-1), run.end - run.start, t - run.start)
  /** Shares out a silence by how deep each sign in it is, so that the speed never changes on the way. */
  function pace(run, f) {
    if (run.size === size) return run
    run.size = size
    // The line has crept a little of the way by itself.
    run.crept = along(run.from, run.start, f)
    run.depths = [0]
    for (let i = run.from; i <= run.to; i++) run.depths.push(run.depths.at(-1) + way(i, f).depth * (i === run.from ? 1 - run.crept : 1))
    for (let i = run.from + 1; i <= run.to; i++) {
      let lo = run.start, hi = run.end
      for (let n = 0; n < 30; n++) { const m = (lo + hi) / 2; sinking(run, m) < run.depths[i - run.from] ? lo = m : hi = m }
      shots[i].cue = shots[i].go = shots[i - 1].land = lo
    }
    return run
  }

  // How far along the way to the next shot, 0 to 1.
  function along(i, t, f, creeping = false) {
    const s = shots[i], path = way(i, f)
    if (!path || s.blank && t < s.go) return 0
    if (s.run && (i > s.run.from || t > s.run.start && !creeping)) {
      const { depths, from, crept } = pace(s.run, f), n = i - from, u = clamp((sinking(s.run, t) - depths[n]) / (depths[n + 1] - depths[n]))
      return n ? u : mix(crept, 1, u)
    }
    // It is never quite still, and it is still moving when it lets go.
    const life = Math.max(.2, s.go - s.cue), lived = Math.max(0, t - s.cue) / life
    const wish = 1.04 + .04 * Math.min(4.5, life)
    const far = path.depth < 0 ? -Math.log(wish) : Math.min(Math.log(wish), s.under.length ? .04 : 9, path.most / 1.15)
    const creep = far / path.depth * (lived < 1 ? lived : 1.15 - .15 * Math.exp((1 - lived) / .15))
    if (t <= s.go || creeping) return creep
    return 1 - (1 - creep) * (1 - fall((t - s.go) / (s.land - s.go)))
  }

  // A note held is a breath: the camera leans in, or back, and lets go on the release.
  function breath(i, t, f) {
    const s = shots[i], g = geometry(i, f)
    let m = SAME, now
    for (const p of g.set.pieces) {
      const w = p.word, end = w && (w.release ?? w.end), long = end - w?.t
      if (!w || !(long > .55) || t < w.t || p.i && g.set.pieces[p.i - 1].word === w) continue
      const last = p.i === g.set.pieces.length - 1, back = last && s.inhale
      const lung = v => 1 - Math.exp(-2.4 * Math.max(0, v - .08))
      // The last word of a line lets go on the way down. Springing back first would be a stumble.
      const left = s.land && w === g.set.pieces.at(-1).word ? 1 - fall(Math.max(0, t - s.go) / (s.land - s.go)) : 0
      const k = t < end || left ? lung(Math.min(long, t - w.t)) * (left || 1) : lung(long) * Math.exp(-11 * (t - end)) * Math.cos(9 * (t - end))
      // The creep has moved the type since it was set. Lean from where it is now.
      now ??= way(i, f)?.at(along(i, Math.min(t, s.go ?? t), f, true)) ?? SAME
      const q = times(now.a, [p.ox, p.oy]), turn = .04 * (i % 2 ? 1 : -1)
      const lean = v => about(q[0] + now.b[0], q[1] + now.b[1], 1 + v, back ? 0 : v * turn)
      const most = back ? -.1 : room(g, f, (last ? .22 : .15) * Math.min(1, .45 + long / 2.2), v => after(lean(v), now))
      m = after(lean(most * k), m)
    }
    return m
  }

  /** The shot being sung at t, or the one being flown to, and where its plane is. */
  function camera(t, f) {
    let k = 1
    while (k + 1 < shots.length && (f.still ? shots[k + 1].cue : shots[k].go) <= t) k++
    if (f.still) return { k, m: SAME }
    if (k === 1 && t < shots[0].go) k = 0
    const back = shots[k - 1]
    let m = SAME
    if (k) {
      let rest = SAME
      if (k > 1) {
        // What was left of the landing before this one fades as the camera goes.
        const left = 1 - along(k - 2, t, f), hush = 1 - smooth((t - back.go) / (back.land - back.go))
        if (left * hush > 1e-6) rest = after(way(k - 2, f).at(1 - left * hush), way(k - 2, f).to)
      }
      m = after(after(way(k - 1, f).at(along(k - 1, t, f)), rest), way(k - 1, f).to)
    }
    if (t > shots[k].cue || !k) m = after(way(k, f)?.at(along(k, t, f)) ?? SAME, m)
    return { k, m }
  }
  // Every sign has its own middle to fall towards. The mean of a moment before
  // and a moment after rounds the corner from one to the next.
  function steady(k, t, f, wide) {
    const mid = [f.w / 2, f.h / 2]
    let sum = 0, zoom = 0, turn = 0, x = 0, y = 0, first
    for (let n = -8; n <= 8; n++) {
      const one = camera(t + n / 9 * wide, f), share = (1 - (n / 9) ** 2) ** 2
      let { m } = one
      for (let i = one.k; i > k; i--) m = after(m, inverse(way(i - 1, f).to))
      for (let i = one.k; i < k; i++) m = after(m, way(i, f).to)
      const back = inverse(m), at = times(back.a, mid), angle = Math.atan2(m.a[1], m.a[0])
      first ??= angle
      sum += share
      zoom += share * Math.log(sizeOf(m))
      turn += share * (angle - 2 * Math.PI * Math.round((angle - first) / (2 * Math.PI)))
      x += share * (at[0] + back.b[0])
      y += share * (at[1] + back.b[1])
    }
    const z = Math.exp(zoom / sum), a = [z * Math.cos(turn / sum), z * Math.sin(turn / sum)], at = times(a, [x / sum, y / sum])
    return { a, b: [mid[0] - at[0], mid[1] - at[1]] }
  }

  const move = m => c.setTransform(m.a[0], m.a[1], -m.a[1], m.a[0], m.b[0], m.b[1])

  function word(p, m, z, { type, ground, hollow, width }) {
    move(z === 1 ? m : after(m, about(p.ox, p.oy, z)))
    if (p.path) {
      c.translate(p.x, p.y - p.top)
      c.scale(p.sx, p.sy)
      c.fillStyle = type
      c.fill(p.path)
      return
    }
    c.translate(p.x, p.y)
    c.scale(p.sx, p.sy)
    c.font = p.font
    c.letterSpacing = p.tracking + 'px'
    if (hollow) {
      // The letters are built from overlapping strokes. Filling the middle
      // back in leaves one clean edge that stays sharp at any depth.
      c.lineJoin = 'round'
      c.strokeStyle = type
      c.lineWidth = 2 * Math.min(width, p.h * .04) / Math.sqrt(p.sx * p.sy)
      c.strokeText(p.text, p.left, 0)
      c.fillStyle = ground
    } else c.fillStyle = type
    c.fillText(p.text, p.left, 0)
  }

  function lettering(i, m, t, f, { ground, type, settled = false, plain = false, past = false } = shots[i]) {
    const s = shots[i], g = geometry(i, f), scale = sizeOf(m)
    if (g.w * scale < 7) return
    c.globalAlpha = smooth((g.w * scale - 7) / 12)
    const width = Math.max(2 * f.dpr, Math.min(f.w, f.h) * .009)
    const look = { type: shade(ground, type, 1), ground: shade(ground, type, s.floods && !plain && !settled || s.floods && past ? smooth((t - s.go) / (s.land - s.go) * 2.6) : 0), hollow: s.hollow, width }
    for (const p of g.set.pieces) {
      const x = p.x * m.a[0] - p.y * m.a[1] + m.b[0], y = p.x * m.a[1] + p.y * m.a[0] + m.b[1], far = (p.w + p.h) * scale
      if (x < -far || y < -far || x > f.w + far || y > f.h + far) continue
      if (settled || plain || !p.word || past && s.live === 'stroke') { word(p, m, 1, look); continue }
      const since = t - p.onset, on = clamp((since + .03) / .06)
      const kick = 1 + Math.min(p.give, .095) * smooth((since + .045) / .045) * Math.exp(-8 * Math.max(0, since))
      // Once the camera lets go every word is there, whatever it came in by. Its
      // kick still has to fade by itself, or the last word jumps back into place.
      if (past || s.live === 'kick') word(p, m, kick, look)
      else if (s.live === 'tone') word(p, m, kick, { ...look, type: shade(ground, type, .3 + .7 * on) })
      else if (s.live === 'seeds') {
        const k = out((since + .05) / .14)
        word(p, m, mix(.13, 1, k) * (since > 0 ? kick : 1), { ...look, width: look.width * mix(3, 1, k) })
      } else {
        // Pull back out of the stroke until it is a word.
        const k = out((since + .05) / .13)
        if (k <= 0) continue
        c.save()
        move(m)
        c.beginPath()
        c.rect(p.x - 2, p.y - p.top - 2, p.w + 4, p.h + 4)
        c.clip()
        word(p, m, mix(7, 1, k), look)
        c.restore()
      }
    }
    c.fillStyle = look.type
    for (const p of g.set.reading) word(p, m, 1, { ...look, hollow: false })
    c.globalAlpha = 1
  }

  // The voice under the lead hangs at another depth, so it slides against it.
  const setting = new Map()
  function company(i, m, t, f) {
    const s = shots[i], g = geometry(i, f)
    s.under.forEach((v, n) => {
      if (t < v.t - .16 || t > v.end + .12 || f.still && (t < v.t || t > v.end)) return
      const id = i + ':' + n
      if (!setting.has(id)) setting.set(id, place(c, v, g.strip, { voice: 2 }))
      const set = setting.get(id), x = g.strip.x + g.strip.w / 2, y = g.strip.y + g.strip.h / 2
      const come = f.still ? 1 : out((t - v.t + .16) / .3), leave = f.still ? 0 : clamp((t - v.end + .04) / .16)
      let z = mix(.2, 1, come) * (1 - .8 * leave ** 2)
      const from = g.door ?? g.seat ?? { x: g.x + g.w / 2, y: g.y + g.h / 2 }, k = v.kind === 'answer' ? 1 - come : 0
      const own = after({ a: [1, 0], b: [(from.x - x) * k, (from.y - y) * k] }, about(x, y, z * (f.still ? 1 : 1 + .05 * clamp((t - v.t) / 2))))
      c.globalAlpha = Math.min(1, come * 1.6) * (1 - leave)
      const look = { type: shade(s.ground, s.type, 1), ground: shade(s.ground, s.type, 0), hollow: true, width: Math.max(1.4 * f.dpr, Math.min(f.w, f.h) * .0055) }
      for (const p of set.pieces) { p.ox = p.x + p.w / 2; p.oy = p.y - p.top / 2; word(p, after(m, own), 1, look) }
      for (const p of set.reading) word(p, after(m, own), 1, { ...look, hollow: false })
      c.globalAlpha = 1
    })
  }

  return {
    song(r) {
      record = r
      shots = r ? plan(r) : []
      known.clear(); laid.clear(); ways.clear(); setting.clear()
    },
    draw(f) {
      const { w, h, t } = f, now = [w, h, f.box.x, f.box.y, f.box.w, f.box.h].join()
      if (now !== size) { size = now; known.clear(); laid.clear(); ways.clear(); setting.clear() }
      const pairs = f.ink.map(p => p.ground + p.type).join()
      if (pairs !== inks) { inks = pairs; palette = tones(f.ink); shades.clear() }
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.globalAlpha = 1
      c.fillStyle = css(palette[2])
      if (!shots.length) { c.fillRect(0, 0, w, h); return }

      const run = shots.find(s => s.run && t < s.run.end)?.run
      if (run && t > run.start - .2) pace(run, f)
      let { k, m } = camera(t, f)
      const here = shots[k], back = shots[k - 1]
      if (!f.still) {
        const wide = run ? Math.min(.75, t - run.start, run.end - t) : 0
        if (wide > .02) m = steady(k, t, f, wide)
        // Nothing out here is level for long.
        const drift = .015 * Math.sin(t * 2 * Math.PI / (3 + 2.4 * Math.min(4, record.pace || 3)) + rand(record.seed, 12) * 6)
        let lean = after(about(w / 2, h * .45, 1, drift), breath(k, t, f))
        if (k && t < back.land + .5) lean = after(lean, breath(k - 1, t, f))
        m = after(lean, m)
      }

      // Everything in sight, outermost first.
      const seen = [{ i: k, m, depth: 0 }]
      let q = m, depth = 0
      // The walls of the letter it is in stand nearer than the line, so they part.
      const walls = i => {
        // Nothing comes after the last line, so it has no landing of its own.
        const since = Math.max(0, t - (shots[i + 1].land ?? t))
        return about(w / 2, h * .45, 1 + .45 * (1 - Math.exp(-since / 3.2)), .025 * (1 - Math.exp(-since / 4)) * (i % 2 ? 1 : -1))
      }
      for (let i = k - 1; i >= Math.max(0, k - 2); i--) {
        const path = way(i, f), out = shots[i + 1].way.pull
        const inner = q
        q = after(out || f.still ? q : after(q, walls(i)), inverse(path.to))
        depth += out ? 1 : -1
        // Pulling out put it in a new letter. The one it came in by is gone.
        if (i < k - 1 && !out && here.way.pull) break
        seen.push({ i, m: q, depth, past: true })
        if (!out) path.steps.forEach((step, n) => seen.push({ i: i + 1, m: after(q, step), depth: depth + (n + 1) / 9, copy: shots[i + 1].way.copies[n] }))
        if (f.still && !out) { seen.length = 1; break }
      }
      q = m
      depth = 0
      for (let i = k + 1; i < Math.min(shots.length, k + 3); i++) {
        if (shots[i].way.pull) break
        const host = geometry(i - 1, f).host, live = shots[i - 1].live
        if (!f.still && host?.word && t < host.onset + .06 && (live === 'seeds' || live === 'stroke')) break
        const path = way(i - 1, f)
        path.steps.forEach((step, n) => seen.push({ i, m: after(q, step), depth: depth + (n + 1) / 9, copy: shots[i].way.copies[n] }))
        q = after(q, path.to)
        if (sizeOf(q) < .004) break
        seen.push({ i, m: q, depth: ++depth })
      }
      seen.sort((a, b) => a.depth - b.depth)
      const outer = seen[0].copy ?? shots[seen[0].i]
      c.fillStyle = shade(outer.ground, outer.type, 0)
      c.fillRect(0, 0, w, h)
      for (const o of seen) {
        lettering(o.i, o.m, t, f, { ...(o.copy ?? shots[o.i]), settled: f.still, plain: !!o.copy, past: !!o.past })
        if (o.i === k && !o.copy && here.under.length) company(k, o.m, t, f)
        if (o.i === k - 1 && !o.copy && back.under.length) company(k - 1, o.m, t, f)
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      // Set the shots to come while nothing is moving, one a frame. Before a
      // silence that takes in the lines after it, since there is no stop on the way.
      if (!k || t > back.land) {
        const soon = [k + 1, k + 2, k + 3], next = shots.slice(k, k + 4).find(s => s.run && s.run.end > t)?.run
        if (next) soon.push(next.to + 1, next.to + 2, next.to + 3)
        const i = soon.find(i => i < shots.length && !known.has(i))
        if (i) geometry(i, f)
      }
    },
    close() { known.clear() },
  }
}
