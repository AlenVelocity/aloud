// The fold. A song is a sheet of paper, folded small. Every line sung opens another part of it.
//
// make(song) returns a stage. song = {name, artist, dur, kind, lines, colours, seed, romaji}
//   lines: [{t, end, text, words?: [{t, end, text}], romaji?}] in seconds
//   colours: what palette() gives
// The picture depends on nothing but the song and the time, so any moment can be drawn at any time.
import { parts } from './sections.js'
import { layout, cuts, table } from './plan.js'
import { drawItem, forget } from './type.js'
import { schemes, blend } from '../../shared/colour.js'
import { hash, isCJ, median } from '../../shared/text.js'
import { cl, mix, lin, smooth, soft, out, inOut, dice } from './ease.js'

export { forget }
const EARLY = 0.07, LAND = 0.02, PI = Math.PI

// The voice of the type: quick songs get heavy capitals, slow ones a soft serif, the rest one of two plain faces.
export function voiceFor(song) {
  const L = (song.lines || []).filter(l => l.t != null && l.end > l.t); if (L.length < 6) return hash(song.name) % 2 ? 'plain' : 'round'
  // how densely it is sung, in letters a second. a Japanese character counts for about two
  const step = median(L.slice(1).map((l, i) => l.t - L[i].t)), pace = median(L.slice(1).map((l, i) => (L[i].text.replace(/\s/g, '').length * (isCJ(L[i].text) ? 2.1 : 1)) / Math.max(0.6, l.t - L[i].t)))
  if (pace >= 10 || (pace > 8.4 && step < 2.5)) return 'loud'
  if (pace <= 5.6 && step > 4) return 'slow'
  return hash(song.name + song.artist) % 2 ? 'plain' : 'round'
}

export function make(song) {
  const seed = hash(song.name + '|' + song.artist), roll = dice(seed), voice = song.voice || voiceFor(song), dur = song.dur || 240
  const kind = song.kind || 'timed', C = schemes(song.colours, seed), quiet = kind === 'none' || kind === 'instrumental'
  const title = [{ text: song.name.replace(/\s*[([](feat|ft|with)\b.*?[)\]]/i, '') || song.name, t: -2, end: 2, title: 1 }], who = (song.artist || '').split(/\s*[/,;]\s*/)[0]; if (who) title.push({ text: who, t: -1.2, end: 2, title: 2 })

  // ---- the lines, and which sheet each belongs to
  let lines, groups
  if (kind === 'waiting' || (kind === 'timed' && song.lines.length)) {
    // while the words are still on their way there is only the title, laid out just as it will be when they come
    const first = song.lines[0]?.t ?? dur, body = song.lines.length ? parts(song.lines) : [{ panels: [], visits: [[]] }]
    // the title is the middle of the first sheet. a song that starts at once has no time for the artist
    if (first < 2.2) title.length = 1
    title.forEach((l, i) => { l.t = first < 2.2 ? Math.min(0.42, first * 0.4) : i ? Math.min(1.5, first * 0.4) : 0.6; l.end = first < 2.2 ? l.t + 0.1 : l.t + 0.6 })
    const T = title.length; lines = [...title, ...song.lines]
    groups = body.map((s, si) => ({ panels: s.panels.map(p => p + T), visits: s.visits.map(v => v.map(x => ({ line: x.line + T, panel: x.panel }))) }))
    groups[0].panels.unshift(...title.map((_, i) => i)); groups[0].visits.forEach((v, vi) => { v.forEach(x => (x.panel += T)); if (!vi) v.unshift(...title.map((_, i) => ({ line: i, panel: i }))) })
  } else if (kind === 'untimed' && song.lines.length) {
    // no times, so none are claimed: whole sheets open one after another and stay readable
    lines = []; groups = []; const all = song.lines, per = 6, n = Math.ceil(all.length / per), each = (dur - 3) / n
    for (let g = 0; g < n; g++) { const chunk = all.slice(g * per, g * per + per), t0 = g ? 2 + g * each : 1.2, ps = []; if (!g) title.forEach((l, i) => { ps.push(lines.length); lines.push({ ...l, t: 0.5 + i * 0.4 }) }); chunk.forEach((l, i) => { ps.push(lines.length); lines.push({ text: l.text, romaji: l.romaji, t: t0 + i * 0.16, end: t0 + each - 0.6, sheet: 1 }) }); groups.push({ panels: ps, visits: [ps.map((line, panel) => ({ line, panel }))], hold: [t0, t0 + each] }) }
  } else {
    // no words: the title is all the type there is. it folds out around itself, every time larger, and then keeps turning over
    const w = song.name.replace(/\(.*?\)/g, '').trim() || song.name, ws = isCJ(w) ? [] : w.split(/\s+/).filter(x => /[\p{L}\p{N}]/u.test(x)).reduce((a, x) => { const q = a.at(-1); if (q && q.split(' ').at(-1).length < 4) a[a.length - 1] = q + ' ' + x; else a.push(x); return a }, []), by = title[1]?.text
    // (short words stay with the next one, so no 'of' ever fills a window)
    const bits = ws.length > 1 ? [...ws.slice(0, 5), w, ...ws.slice(0, 3), by, w] : [w, w, by, w, w, w, w, w], gap = cl((dur * 0.55) / (bits.length + 1), 2.6, 9), names = [...title, ...bits.filter(Boolean).map(text => ({ text, bit: 1 }))]
    names.forEach((l, i) => { l.t = i ? 1.6 + (i - 1) * gap : 0.6; l.end = l.t + gap }); lines = names
    groups = [{ panels: names.map((_, i) => i), visits: [names.map((_, i) => ({ line: i, panel: i }))] }]
  }

  // ---- lay out
  // sheets are shaped so that all of them together fill a window
  const N = groups.length, shape = [1, 2, 3, 4, 5, 6].map(R => (1.7 * R * R) / N).sort((a, b) => Math.abs(Math.log(a / 1.5)) - Math.abs(Math.log(b / 1.5)))[0]
  const sheets = groups.map((g, si) => ({ ...layout(g.panels.map(i => lines[i]), voice, { seed: seed + si * 97, romaji: song.romaji && !quiet, aspect: cl(shape, 1, 2.2) * (0.92 + roll() * 0.16) }), g, si }))
  const T = table(sheets), world = { x: 0, y: 0, w: T.w, h: T.h }
  const P = [], order = [] // every panel, and every time one is sung
  sheets.forEach((s, si) => {
    const sc = C[si % C.length]; s.sc = sc; let short = -1, min = 1e9
    s.panels.forEach((q, i) => { const l = lines[s.g.panels[i]], n = l.text.length; if (!l.title && n < min && i) { min = n; short = i } })
    s.at = s.panels.map((q, pi) => {
      const p = { si, pi, q, x: s.x + q.x * s.k, y: s.y + q.y * s.k, w: q.w * s.k, h: q.h * s.k, sc, small: pi === short, side: q.side || 'bottom', turns: [], line: s.g.panels[pi] }; P.push(p); return p
    })
    s.g.visits.forEach((v, vi) => v.forEach(x => order.push({ p: s.at[x.panel], line: x.line, vi, si })))
  })
  order.forEach(o => { const l = lines[o.line]; o.t = l.t; o.end = l.end; o.l = l }); order.sort((a, b) => a.t - b.t)

  // ---- when each panel opens, and when it turns over
  order.forEach((o, i) => {
    const before = i ? order[i - 1] : null, room = before ? o.t - before.t : 2, free = before ? o.t - before.end : 2, l = o.l
    o.quick = cl(room * 0.55, 0.2, 0.5)
    if (o.p.turns.length) { o.p.turns.push({ t: o.t, d: Math.max(0.24, o.quick), o, turn: 1 }); return }
    o.p.first = o; o.p.turns.push({ t: o.t, d: o.quick, o })
    if (o.p.pi === 0) { o.p.packet = { t: o.t, d: cl(room * 0.6, 0.3, 0.62) }; o.p.cuts = []; return }
    const style = o.quick < 0.24 && !l.words ? 'one' : 'rows', cs = cuts(o.p.q, style), chain = cs.length > 1 && (cs[0].hinge === 'bottom' ? cs[1].y > cs[0].y : cs[0].hinge === 'left' && cs[1].x < cs[0].x)
    const iw = o.p.q.w - 2 * o.p.q.m
    let last = -1e9
    o.p.cuts = cs.map((c, k) => {
      const idx = c.items.flatMap(it => (it.kind === 'h' ? it.words.map(w => w.i) : it.kind === 'v' ? it.glyphs.map(g => g.i) : [])).filter(x => x >= 0), sung = l.words && idx.length ? Math.min(...idx.map(x => l.words[x].t)) : null
      let t = sung != null && (chain || cs.length === 1) ? (k ? sung - 0.04 : o.t) : o.t + k * Math.min(0.09, (o.end - o.t) * 0.06); t = Math.max(t, last + 0.04); last = t
      return { ...c, k: o.p.sc, t, d: k ? Math.min(0.3, o.quick) : o.quick, from: !k && free > 0.6 && room > 0.9 ? 0 : PI / 2, peek: !k && free > 3.2 && i ? Math.min(2.6, free * 0.6) : 0, chain, iw, m: o.p.q.m }
    })
  })
  // long pauses with nobody singing: panels turn over one by one, in the order they were sung
  const ripple = (a, b, list, every) => { const n = Math.min(list.length, Math.floor((b - a) / every)); for (let i = 0; i < n; i++) { const p = list[Math.floor((i * list.length) / n)], t = a + (i + 0.6) * ((b - a) / n); if (p.turns.every(x => Math.abs(x.t - t) > 1.2)) p.turns.push({ t, d: 0.7, turn: 1, idle: 1, o: p.first }) } }
  const lastEnd = Math.max(...order.map(o => o.end)), opened = t => order.filter(o => o.p.first === o && o.t < t).map(o => o.p)
  if (kind === 'timed') order.forEach((o, i) => { const e = o.end, n = order[i + 1]?.t ?? dur; if (n - e > 7 && i > 2) ripple(e + 2.2, n - 2.4, opened(e), 0.55) })
  if (kind === 'timed' || kind === 'waiting') { const f = song.lines[0]?.t ?? dur, own = order.filter(o => o.l.title).map(o => o.p); let i = 0; for (let t = 4.2; own.length && t < f - 2.6; t += 2.8) own[i++ % own.length].turns.push({ t, d: 0.7, turn: 1, idle: 1, o: own[0].first }) }
  if (quiet) { let i = 0; for (let t = lastEnd + 2; t < dur - 2; t += 3.4 + roll() * 1.4) { const p = P[Math.floor(roll() * P.length)]; if (t - p.turns.at(-1).t > 6) p.turns.push({ t, d: 0.75, turn: 1, idle: 1, look: ++i % 3 === 0, o: p.first }) } }
  if (kind === 'untimed') sheets.forEach(s => { const [a, b] = s.g.hold; let i = Math.floor(roll() * s.at.length); for (let t = a + 4; t < b - 2; t += 3.6) { i = (i + 1 + Math.floor(roll() * (s.at.length - 1))) % s.at.length; const p = s.at[i]; if (t - p.turns.at(-1).t > 5) p.turns.push({ t, d: 0.75, turn: 1, idle: 1, o: p.first }) } })
  P.forEach(p => p.turns.sort((a, b) => a.t - b.t))

  // which paper each side shows. never the same as a neighbour's at that moment, and a new one every time it turns
  const touch = (a, b) => { const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y), e = (a.w + b.w) * 1e-4; return ox > -e && oy > -e ? Math.max(ox, oy, 0) : 0 }
  for (const s of sheets) {
    const ev = s.at.flatMap(p => p.turns.map(x => ({ p, x }))).sort((a, b) => a.x.t - b.x.t)
    for (const { p, x } of ev) {
      const cost = p.sc.papers.map((_, i) => (i === p.now ? 1e9 : 0) + (i === 3 ? 0.35 : 0) + (p.small && i === 2 ? -0.3 : i === 2 ? 0.15 : 0) + s.at.reduce((c, o) => c + (o !== p && o.now === i ? touch(p, o) / Math.min(p.w, p.h) : 0), 0) * 2 + s.at.filter(o => o.now === i).length * 0.04)
      p.now = x.paint = cost.indexOf(Math.min(...cost))
    }
  }

  // ---- the camera: a list of places to be, each arriving by easing out of wherever it was
  const keys = [], box = (r, o = {}) => ({ x: r.x, y: r.y, w: r.w, h: r.h, ...o }), sofar = (si, t) => { const a = order.filter(o => o.si === si && o.p.first.t <= t + 0.01).map(o => o.p); const x = Math.min(...a.map(p => p.x)), y = Math.min(...a.map(p => p.y)); return { x, y, w: Math.max(...a.map(p => p.x + p.w)) - x, h: Math.max(...a.map(p => p.y + p.h)) - y } }
  const all = t => { const b = sheets.filter(s => s.at.some(p => p.first && p.first.t <= t)).map(s => sofar(s.si, t)); const x = Math.min(...b.map(q => q.x)), y = Math.min(...b.map(q => q.y)); return { x, y, w: Math.max(...b.map(q => q.x + q.w)) - x, h: Math.max(...b.map(q => q.y + q.h)) - y } }
  // the sheet without the part of this panel that is still folded away
  const union = (sh, r, p) => { const x0 = p.side === 'left' ? r.x : sh.x, y0 = sh.y, x1 = p.side === 'left' ? sh.x + sh.w : sh.x + sh.w, y1 = p.side === 'bottom' ? r.y + r.h : sh.y + sh.h; return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } }
  if (kind === 'untimed') { sheets.forEach((s, i) => { const [a, b] = s.g.hold; keys.push({ t: a - 0.2, d: 1.6, r: box(s.at.reduce((r, p) => r, { x: s.x, y: s.y, w: s.w * s.k, h: s.h * s.k }), { fill: 0.94 }), until: b, lean: 0.06 }) }); keys.unshift({ t: -9, d: 0.01, r: box(P[0]), until: 1, lean: 0.02 }); keys.push({ t: dur - 3, d: 2, r: box(world, { fill: 0.94 }), until: dur, lean: 0 }) }
  else {
    order.forEach((o, i) => {
      const prev = order[i - 1], next = order[i + 1], jump = prev && prev.si !== o.si, room = prev ? o.t - prev.t : 1, free = prev ? o.t - prev.end : 1
      const d = cl(room * 0.7, 0.32, jump ? 1.35 : 0.85), lead = Math.min(d * 0.62, Math.max(0.16, free + 0.1), jump ? 0.95 : 0.75), at = i ? o.t - (free > 3.2 ? Math.max(lead, Math.min(2.2, free * 0.5)) : lead) : -9
      const sheet = sofar(o.si, o.t), until = (next?.t ?? o.end + 2) - 0.2, cs = o.p.first === o && o.l.words ? o.p.cuts : null
      // words that take their time get the window to themselves, and the view widens as the next row opens
      const steps = [[at, o.p]]
      if (cs?.length > 1 && cs[0].chain) { const k = o.p.w / o.p.q.w, part = n => { const a = cs.slice(0, n), x = Math.min(...a.map(c => c.x)), y = Math.min(...a.map(c => c.y)); return { x: o.p.x + x * k, y: o.p.y + y * k, w: (Math.max(...a.map(c => c.x + c.w)) - x) * k, h: (Math.max(...a.map(c => c.y + c.h)) - y) * k } }
        steps.length = 0; let n = 0; while (n < cs.length) { let m = n + 1; while (m < cs.length && cs[m].t - cs[n].t < 1) m++; steps.push([n ? cs[n].t - 0.4 : at, part(m)]); n = m } }
      steps.forEach(([t, r], k) => keys.push({ hop: jump && !k, t, d: k ? 0.75 : i ? (free > 3.2 ? 1.7 : d) : 0.01, r: box(r, { sheet: k === steps.length - 1 ? sheet : { ...sheet, ...union(sheet, r, o.p) } }), until: steps[k + 1]?.[0] ?? until, lean: 0.035 }))
      const e = o.end, n = next?.t ?? dur
      if (!quiet && n - e > 4.2 && i) { keys.push({ t: e + 0.35, d: 1.5, r: box(sofar(o.si, o.t), { fill: 0.9 }), until: n - 2, lean: 0.03 }); if (n - e > 9.5) keys.push({ t: e + 3.6, d: 2.4, r: box(all(o.t), { fill: 0.96 }), until: n - 2, lean: -0.05 }) }
    })
    if (quiet) { P.forEach(p => p.turns.forEach(x => { if (x.idle && x.look) keys.push({ t: x.t - 1.1, d: 1.8, r: box(p, { fill: 0.7 }), until: x.t + 5, lean: 0.05 }), keys.push({ t: x.t + 4.2, d: 2.4, r: box(world, { fill: 0.96 }), until: x.t + 12, lean: 0.03 }) })); keys.push({ t: lastEnd + 0.4, d: 2.2, r: box(world, { fill: 0.96 }), until: lastEnd + 12, lean: 0.03 }) }
    keys.sort((a, b) => a.t - b.t)
  }
  // how much each sheet and line is lit: the one being sung at full strength, the rest a step back, everything when the camera is far away
  const wide = t => { let k = 0; for (const q of keys) { if (q.t > t) break; const f = q.r.fill && q.r.fill > 0.75 ? 1 : 0; k = mix(k, f, smooth((t - q.t) / q.d)) } return kind === 'untimed' || quiet ? 1 : k }
  const grounds = []; order.forEach((o, i) => { const g = o.p.sc.ground, k = keys[0]; if (!grounds.length || grounds.at(-1).k !== g) grounds.push({ t: i ? o.t - Math.min(0.75, 0.62 * cl((o.t - order[i - 1].t) * 0.7, 0.32, 1.15)) : -9, k: g }) })

  const view = (k, t, asp) => {
    const r = k.r, fill = r.fill, fw = fill || 0.95, fh = fill ? fill * 0.97 : 0.93
    let w = Math.max(r.w / fw, (r.h / fh) * asp); w *= 1 - k.lean * lin(t, k.t, k.until + 0.4)
    let x = r.x + r.w / 2, y = r.y + r.h / 2; const h = w / asp
    if (r.sheet) { const s = r.sheet, sx = cl((w * 0.975 - r.w) / 2, 0, 1e9), sy = cl((h * 0.965 - r.h) / 2, 0, 1e9); x += cl(s.x + s.w / 2 - x, -sx, sx); y += cl(s.y + s.h / 2 - y, -sy, sy) }
    return [x, y, w]
  }
  const camera = (t, asp) => {
    let i = keys.length - 1; while (i > 0 && keys[i].t > t) i--
    let j = i; while (j > 0 && keys[j].t + keys[j].d > t) j--
    let v = view(keys[j], t, asp)
    for (let k = j + 1; k <= i; k++) { const u = smooth((t - keys[k].t) / keys[k].d), q = view(keys[k], t, asp), from = v; v = v.map((a, n) => mix(a, q[n], u)); if (keys[k].hop) { const need = Math.max(Math.abs(from[0] - q[0]) + (from[2] + q[2]) * 0.3, (Math.abs(from[1] - q[1]) + (from[2] + q[2]) * 0.3 / asp) * asp); v[2] += Math.max(0, need - v[2]) * Math.sin(PI * u) ** 1.5 * 0.85 } }
    return v
  }

  // ---- drawing
  const paints = (p, n) => p.sc.papers[p.turns[Math.max(0, n)]?.paint ?? 0]
  function draw(c, W, H, t) {
    const asp = W / H, [cx, cy, vw] = camera(t, asp), z = W / vw, far = wide(t)
    let ground = grounds[0]?.k; for (const g of grounds) { if (g.t > t) break; ground = blend(ground, g.k, soft((t - g.t) / 0.7)) }
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.fillStyle = ground; c.fillRect(0, 0, W, H)
    c.setTransform(z, 0, 0, z, W / 2 - cx * z, H / 2 - cy * z)
    const vis = r => r.x + r.w > cx - vw / 2 && r.x < cx + vw / 2 && r.y + r.h > cy - vw / asp / 2 && r.y < cy + vw / asp / 2
    let now = null; for (const o of order) { if (o.t - 0.3 > t) break; now = o }
    const busy = [], nowAt = order.indexOf(now)
    for (const p of P) {
      if (!p.first) continue
      const grown = { x: p.x - p.w * 0.3, y: p.y - p.h * 0.3, w: p.w * 1.6, h: p.h * 1.6 }; if (!vis(grown)) continue
      // which side is up, and is it turning
      let n = 0, turn = null; for (const x of p.turns) { if (x.t - x.d > t) break; n++; if (x.turn && t < x.t + LAND) turn = x }
      if (!n && !p.packet && !(p.cuts[0].peek && t > p.cuts[0].t - p.cuts[0].d - p.cuts[0].peek)) continue
      const o = [...p.turns].reverse().find(x => x.t - x.d <= t && !x.idle)?.o || p.first, hot = now && now.p === p ? soft((t - now.t + 0.3) / 0.25) : now ? 1 - soft((t - now.t + 0.25) / 0.45) : 1
      const recent = now && now.p === p ? 1 : order[nowAt - 1]?.p === p ? hot : 0, lit = Math.max(far, recent), state = { p, o, lit, ground, z, t }
      if (turn) { busy.push(() => over(c, state, turn, n)); continue }
      if (p.packet && t < p.packet.t + LAND) { packet(c, state, paints(p, 0)); continue }
      const col = paints(p, n ? n - 1 : 0); let open = 0
      for (const q of p.cuts) if (t >= q.t + LAND) open++
      if (open === p.cuts.length) flat(c, state, col)
      else p.cuts.forEach((q, k) => { if (t >= q.t + LAND) piece(c, state, q, col); else if (t > q.t - q.d - q.peek) busy.push(() => flap(c, state, q, col)) })
    }
    busy.forEach(f => f())
  }
  const tone = (k, s) => blend(k, s.ground, 0.06 * (1 - s.lit))
  // how one word looks right now: waiting, being sung, sung
  const speak = (s, col, paper, ink) => {
    const ws = s.o.l.words; if (!ws || ws.length !== s.p.first.l.words?.length || s.lit <= 0.02) return null
    const wait = blend(paper, ink, 0.2)
    return i => { if (i < 0 || !ws[i]) return { k: ink, s: 1 }; const a = lin(s.t, ws[i].t - EARLY - 0.03, ws[i].t - EARLY + 0.11); return a <= 0 ? { k: wait, s: 1 } : { k: blend(wait, ink, a), s: 1 + (0.32 / Math.max(3, ws[i].text.length)) * Math.sin(PI * lin(s.t, ws[i].t - EARLY, ws[i].t + 0.2)) } }
  }
  const words = (c, s, items, col, paper, m, iw) => {
    const k = s.p.w / s.p.q.w, ink = blend(paper, col.ink, 0.5 + 0.5 * s.lit), st = speak(s, col, paper, ink)
    c.save(); c.scale(k, k); c.translate(m, m); c.scale(iw, iw)
    for (const it of items) if (it.s * iw * k * s.z > 2.2) drawItem(c, it, voice, ink, st)
    c.restore()
  }
  const seam = s => 0.7 / s.z
  function flat(c, s, col) {
    const p = s.p, paper = tone(col.paper, s), e = seam(s); c.fillStyle = paper; c.fillRect(p.x - e, p.y - e, p.w + 2 * e, p.h + 2 * e)
    c.save(); c.translate(p.x, p.y); words(c, s, p.q.p.items, col, paper, p.q.m, p.q.w - 2 * p.q.m); c.restore()
  }
  function piece(c, s, q, col) {
    const p = s.p, k = p.w / p.q.w, paper = tone(col.paper, s), e = seam(s); c.fillStyle = paper; c.fillRect(p.x + q.x * k - e, p.y + q.y * k - e, q.w * k + 2 * e, q.h * k + 2 * e)
    c.save(); c.translate(p.x, p.y); words(c, s, q.items, col, paper, q.m, q.iw); c.restore()
  }
  // One stiff piece of paper standing on an edge at an angle. ang 0 lies back over what it came from, PI lies open.
  // side: which way it opens. (ex, ey) is the middle of its edge, len how far it reaches, half how wide it is either side.
  function stand(c, s, side, ex, ey, len, half, ang, col, back, print, away = 1) {
    const lo = 0
    const dx = side === 'right' ? 1 : side === 'left' ? -1 : 0, dy = side === 'bottom' ? 1 : side === 'top' ? -1 : 0, view = Math.max(len, half) * 3.4
    const at = d => { const r = -Math.cos(ang) * d, up = Math.abs(Math.sin(ang) * d), k = 1 / (1 - away * Math.min(0.6, up / view)); return [r * k, k, up] }
    const quad = (d0, d1, fill, off = 0) => { const [r0, k0, u0] = at(d0), [r1, k1, u1] = at(d1), a = half * k0, b = half * k1, o0 = u0 * off, o1 = u1 * off; c.fillStyle = fill; c.beginPath(); c.moveTo(ex + dx * r0 - dy * a + o0, ey + dy * r0 - dx * a + o0 * 1.3); c.lineTo(ex + dx * r1 - dy * b + o1, ey + dy * r1 - dx * b + o1 * 1.3); c.lineTo(ex + dx * r1 + dy * b + o1, ey + dy * r1 + dx * b + o1 * 1.3); c.lineTo(ex + dx * r0 + dy * a + o0, ey + dy * r0 + dx * a + o0 * 1.3); c.closePath(); c.fill() }
    const front = Math.cos(ang) < 0, sh = Math.sin(ang), face = front ? col.paper : back
    c.save(); c.globalAlpha = 0.11; quad(lo, len, '#000000', 0.09); c.restore()
    const paper = blend(tone(face, s), front ? '#000000' : '#ffffff', 0.16 * sh); quad(lo, len, paper)
    if (!front || !print) return
    // the print is drawn in thin strips, each at its own distance from the eye
    const N = 22, step = (len - lo) / N
    for (let i = 0; i < N; i++) {
      const d0 = lo + i * step, d1 = d0 + step, [r0, k0] = at(d0), [r1] = at(d1), km = (k0 + at(d1)[1]) / 2, squash = (r1 - r0) / step; if (Math.abs(squash) < 0.12) continue
      c.save(); c.translate(ex + dx * r0, ey + dy * r0)
      if (dy) c.scale(km, squash); else c.scale(squash, km)
      c.beginPath(); if (dy) c.rect(-half, dy > 0 ? -step * 0.04 : -step, half * 2, step * 1.04); else c.rect(dx > 0 ? -step * 0.04 : -step, -half, step * 1.04, half * 2); c.clip()
      c.translate(-dx * d0, -dy * d0); print(paper); c.restore()
    }
  }
  function flap(c, s, q, col) {
    const p = s.p, k = p.w / p.q.w, x = p.x + q.x * k, y = p.y + q.y * k, w = q.w * k, h = q.h * k, a = q.t - q.d, side = q.hinge
    let ang = mix(q.from, PI, inOut(lin(s.t, a, q.t + LAND)))
    if (q.peek) { // it lifts a little while before the voice comes in, waits, and then goes
      const rest = PI * 0.6, up = mix(PI / 2, rest, smooth(lin(s.t, a - q.peek, a - q.peek * 0.35))) + 0.05 * Math.sin((s.t - q.t) * 2.2) * lin(s.t, a - q.peek * 0.5, a - q.peek * 0.3) * (1 - lin(s.t, a - 0.2, a))
      ang = s.t < a ? up : mix(rest, PI, inOut(lin(s.t, a, q.t + LAND)))
    }
    const v = side === 'bottom' || side === 'top', ex = v ? x + w / 2 : side === 'right' ? x : x + w, ey = v ? (side === 'bottom' ? y : y + h) : y + h / 2
    stand(c, s, side, ex, ey, v ? h : w, (v ? w : h) / 2, ang, col, p.sc.back, paper => { c.translate(p.x - ex, p.y - ey); words(c, s, q.items, col, paper, q.m, q.iw) })
  }
  // A sheet nobody has sung from yet lies on the table folded in half, back side up. Its first line opens it.
  function packet(c, s, col) {
    const p = s.p, u = inOut(lin(s.t, p.packet.t - p.packet.d, p.packet.t + LAND)), cx = p.x + p.w / 2, cy = p.y + p.h / 2, e = seam(s)
    if (u > 0) { c.save(); c.beginPath(); c.rect(p.x - e, cy, p.w + 2 * e, p.h / 2 + e); c.clip(); flat(c, s, col); c.restore() }
    if (u <= 0) { const a = s.t - p.packet.t + p.packet.d, k = p.packet.t < 1 ? 1 : out(lin(a, -1.5, -1.05)); if (k) { c.fillStyle = p.sc.back; c.fillRect(p.x, cy, p.w * k, p.h / 2) } return }
    stand(c, s, 'top', cx, cy, p.h / 2, p.w / 2, u * PI, col, p.sc.back, paper => { c.translate(-p.w / 2, -p.h / 2); words(c, s, p.q.p.items, col, paper, p.q.m, p.q.w - 2 * p.q.m) })
  }
  // The whole panel turns over in its place: two halves of one stiff sheet around its middle.
  function over(c, s, turn, n) {
    const p = s.p, u = inOut(lin(s.t, turn.t - turn.d, turn.t + LAND)), a = u * PI, before = u < 0.5, col = paints(p, before ? n - 2 : n - 1), v = (p.pi + n) % 2 === 0
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2, len = (v ? p.h : p.w) / 2, half = (v ? p.w : p.h) / 2, ang = before ? PI - a : a
    c.fillStyle = blend(s.ground, '#000000', 0.09); c.fillRect(p.x, p.y, p.w, p.h)
    const print = paper => { c.translate(-p.w / 2, -p.h / 2); words(c, s, p.q.p.items, col, paper, p.q.m, p.q.w - 2 * p.q.m) }
    for (const side of v ? ['top', 'bottom'] : ['left', 'right']) stand(c, s, side, cx, cy, len, half, ang, col, col.paper, print, side === 'top' || side === 'left' ? -0.8 : 1)
  }

  // when the song is paused halfway through a fold, the time at which the paper has come to rest
  const moves = [...P.flatMap(p => [...(p.packet ? [p.packet] : []), ...(p.cuts || []), ...p.turns].map(x => [x.t - x.d, x.t + LAND])), ...keys.slice(1).map(k => [k.t, k.t + k.d * 0.85])].sort((a, b) => a[0] - b[0])
  const settle = t => { let r = t; for (const [a, b] of moves) { if (a >= r) break; if (b > r && b < t + 1.8) r = b } return r }

  return { draw, settle, dur, voice, info: { sheets: sheets.length, panels: P.length, voice }, look: { sheets, order, keys, P } }
}
