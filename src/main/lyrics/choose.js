// Many people file the same song. This compares the records, keeps what most of them agree on,
// and puts exact word times under the clean text when a record has them.
import { key, alike, isCJ, hasKana, median, hash } from '../../shared/text.js'

const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && alike(a, b) >= 0.72)

// Romanised Japanese is nearly all consonant plus vowel. English is not.
export function looksRomaji(lines) {
  const ws = lines.flatMap(l => l.text.toLowerCase().match(/[a-zāīūēō']+/g) || []); if (ws.length < 12) return false
  const one = /^(?:(?:[kgsztdnhbpmyrwjf]|sh|ch|ts|ky|gy|ny|hy|by|py|my|ry|j|dz)?[aiueoāīūēō]+|n|n'|kk?|ss|tt?|pp)+$/
  const good = ws.filter(w => one.test(w.replace(/([kstpcgdbzj])\1/g, '$1').replace(/tch/g, 'ch').replace(/n(?![aiueoyāīūēō])/g, ''))).length
  const eng = ws.filter(w => /^(the|and|you|is|of|it|that|with|this|for|what|all|my|your|we|are)$/.test(w)).length
  return good / ws.length > 0.82 && eng / ws.length < 0.05
}
export const jaShare = lines => lines.filter(l => isCJ(l.text)).length / (lines.length || 1)

// Lines of b matched to lines of a, in order. Returns pairs of indexes.
function pair(a, b) {
  const out = []; let from = 0
  a.forEach((x, i) => {
    let best = -1, gap = 1e9
    for (let j = from; j < b.length; j++) {
      const d = Math.abs(b[j].t - x.t); if (b[j].t - x.t > 8) break
      if (d < gap && d < 8 && same(x.k, b[j].k)) { best = j; gap = d }
    }
    if (best >= 0) { out.push([i, best]); from = best + 1 }
  })
  return out
}
const agree = (a, b) => (2 * pair(a, b).length) / (a.length + b.length || 1)

// Word times that are only the line cut in equal pieces are a guess, not a time.
export function realWords(lines) {
  const cv = lines.filter(l => l.words?.length >= 4).map(l => {
    const d = l.words.slice(1).map((w, i) => (w.t - l.words[i].t) / Math.max(1, l.words[i].text.length)), m = d.reduce((x, y) => x + y, 0) / d.length
    return m > 0 ? Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / d.length) / m : 0
  })
  return cv.length > 3 && median(cv) > 0.2
}

/**
 * records: [{id, dur, name, lines, words?}] where lines come from readLrc and words from readWords.
 * Returns {lines, from, sync} or null.
 */
export function choose(records, dur, wantJa = false, title = '') {
  let rs = records.filter(r => r.lines.length >= 3).map(r => ({ ...r, lines: r.lines.map(l => ({ ...l, k: key(l.text) })).filter(l => l.k) }))
  if (!rs.length) return null
  // the original over a romanised or translated copy
  const ja = rs.filter(r => jaShare(r.lines) > 0.2)
  if (ja.length && (wantJa || ja.length >= rs.length * 0.25 || rs.every(r => ja.includes(r) || looksRomaji(r.lines)))) rs = ja
  // copies of one upload shouldn't outvote everybody else
  const seen = new Map()
  for (const r of rs) { const h = hash(r.lines.map(l => l.k + Math.round(l.t * 10)).join('|')), o = seen.get(h); if (o) { o.copies++; if (!o.words && r.words) o.words = r.words } else seen.set(h, Object.assign(r, { copies: 1 })) }
  rs = [...seen.values()].slice(0, 14)
  for (const r of rs) {
    const others = rs.filter(o => o !== r), wt = others.reduce((s, o) => s + Math.sqrt(o.copies), 0)
    r.agree = others.length ? others.reduce((s, o) => s + Math.sqrt(o.copies) * agree(r.lines, o.lines), 0) / wt : 0.6
    r.score = r.agree + 0.04 * Math.min(4, r.copies) - 0.08 * Math.min(3, Math.abs(r.dur - dur)) + (/unsynced|cover|karaoke|instrumental|nightcore|sped|slowed|english ver|translat|paused|tv size/i.test(r.name || '') ? -0.35 : 0)
  }
  rs.sort((a, b) => b.score - a.score)
  const best = rs[0]
  const crowd = rs.filter(r => agree(best.lines, r.lines) > 0.5)

  // drop what only this record has
  let lines = best.lines.map(l => ({ ...l }))
  if (crowd.length >= 3) {
    const votes = lines.map(() => 0); let all = 0
    for (const r of crowd) { if (r === best) continue; all++; for (const [i] of pair(lines, r.lines)) votes[i]++ }
    const kept = lines.filter((_, i) => votes[i] / all >= 0.25); if (kept.length >= lines.length * 0.7) lines = kept
  }
  // where most records put each line
  const pool = lines.map(l => [l.t])
  for (const r of crowd) if (r !== best) for (const [i, j] of pair(lines, r.lines)) pool[i].push(r.lines[j].t)
  // a record can be shifted as a whole: move it to where the others are
  if (crowd.length >= 3) { const off = median(lines.map((l, i) => median(pool[i]) - l.t)); if (Math.abs(off) > 0.15) lines.forEach(l => { l.t += off; if (l.end) l.end += off }) }

  // exact words from whichever record fits these lines best
  const mid = lines.map((l, i) => (pool[i].length >= 3 ? median(pool[i]) : l.t))
  const timed = rs.filter(r => r.words?.length && realWords(r.words)).map(r => {
    const fit = fitWords(lines, r.words)
    const off = median(fit.filter(f => f).map(f => f.i).map(i => fit[i].t - mid[i]))
    return { r, fit, n: fit.filter(Boolean).length / lines.length, off: Math.abs(off), len: r.words.length }
  }).filter(x => x.n >= 0.5 && x.off < 0.6)
  timed.sort((a, b) => b.n - a.n - (b.off - a.off) * 0.5)
  let sync = 'line'
  if (timed[0]) {
    const { fit } = timed[0]; sync = 'word'
    lines = lines.map((l, i) => (fit[i] ? { ...l, t: fit[i].t, end: fit[i].end, words: fit[i].words } : l))
  }
  // nobody's timed words match this wording, but a timed record sings the same song: its own wording comes with its times
  else {
    const own = rs.filter(r => r.words?.length && realWords(r.words)).map(r => {
      const L = r.words.map(l => ({ ...l, k: key(l.text) })).filter(l => l.k), p = pair(lines, L)
      return { r, L, near: p.filter(([i, j]) => Math.abs(lines[i].t - L[j].t) < 0.6).length / lines.length }
    }).filter(x => x.near >= 0.25 && x.L.length >= lines.length * 0.7).sort((a, b) => b.near - a.near)[0]
    if (own) { timed.push({ r: own.r }); sync = 'word'; lines = own.L.map(l => ({ ...l, words: l.words.length ? l.words : undefined })) }
  }
  lines = lines.sort((a, b) => a.t - b.t).filter(l => l.t < dur + 1)
  // some records open with the song's name, which nobody sings
  if (lines.length > 6 && lines[0].t < 3 && lines[0].k.includes(key(title)) && title && (lines[1].t - lines[0].t > 6 || lines[0].k.length > key(title).length + 2 && /[-–—/]/.test(lines[0].text))) lines.shift()
  return { lines: finish(lines, dur), from: best.id, words: timed[0]?.r.id ?? null, sync, records: rs.length, agree: +best.agree.toFixed(2) }
}

const pieces = l => l.text.split(' ').filter(w => key(w))

// Finds each clean line inside the running list of timed words, a little either side of its time.
export function fitWords(lines, timed) {
  const W = timed.flatMap(l => l.words.map((w, i) => ({ ...w, k: key(w.text), last: i === l.words.length - 1, lineEnd: l.end }))).filter(w => w.k)
  let from = 0
  return lines.map((l, li) => {
    // letters to letters, because records cut words differently, above all in Japanese
    const want = l.k; let best = null
    for (let s = from; s < W.length && W[s].t < l.t + 3; s++) {
      if (W[s].t < l.t - 3) continue
      let got = '', e = s
      while (e < W.length && got.length < want.length && W[e].t - W[s].t < 25) got += W[e++].k
      const a = got === want ? 1 : alike(got, want), d = Math.abs(W[s].t - l.t)
      if (a >= 0.86 && Math.abs(got.length - want.length) <= Math.max(1, want.length * 0.12) && (!best || a - d * 0.1 > best.a)) best = { a: a - d * 0.1, s, e, exact: got === want }
    }
    if (!best) return null
    const ws = W.slice(best.s, best.e); from = best.e
    const words = spread(l, ws, best.exact); if (!words) return null
    return { i: li, t: words[0].t, end: Math.max(ws.at(-1).end ?? 0, words.at(-1).t + 0.2), words }
  })
}

// Gives the clean line's own words the times found. Only starts that were really timed are used.
function spread(l, ws, exact) {
  const own = isCJ(l.text) ? null : pieces(l)
  if (!own) { if (!exact) return null; return cut(l.text, ws) }
  if (own.length === ws.length && own.every((w, i) => same(key(w), ws[i].k) || alike(key(w), ws[i].k) > 0.4)) return own.map((text, i) => ({ text, t: ws[i].t, end: ws[i].end ?? ws[i + 1]?.t }))
  if (!exact) return null
  const at = []; let n = 0; for (const w of ws) { at.push([n, w]); n += w.k.length }
  const out = []; n = 0
  for (const text of own) { const hit = at.find(a => a[0] === n); if (!hit) return null; n += key(text).length; const e = at.filter(a => a[0] < n).at(-1); out.push({ text, t: hit[1].t, end: e[1].end }) }
  return out
}
// Japanese has no spaces: the timed pieces are cut out of the written line, punctuation included.
function cut(text, ws) {
  const out = []; let p = 0
  for (let i = 0; i < ws.length; i++) {
    let got = '', s = p
    while (p < text.length && got.length < ws[i].k.length) { p++; got = key(text.slice(s, p)) }
    if (got !== ws[i].k) return null
    while (p < text.length && !key(text[p]) && !/[(（「『"]/.test(text[p])) p++
    out.push({ text: text.slice(s, p), t: ws[i].t, end: ws[i].end ?? ws[i + 1]?.t })
  }
  if (p < text.length && key(text.slice(p))) return null
  return out
}

function finish(lines, dur) {
  return lines.map((l, i) => {
    const next = lines[i + 1]?.t ?? dur
    let end = l.end != null && l.end > l.t + 0.1 ? Math.min(l.end, next) : null
    const words = l.words?.map((w, j) => { const nx = l.words[j + 1]?.t ?? end ?? next; return { text: w.text, t: +w.t.toFixed(3), end: +Math.min(w.end ?? nx, Math.max(nx, w.t + 0.08), w.t + 3.2).toFixed(3) } })
    // with no end written, a line lasts about as long as its letters take to sing
    if (end == null) end = Math.min(next, l.t + Math.max(1.4, l.k.length * (isCJ(l.text) ? 0.32 : 0.13)))
    return { t: +l.t.toFixed(3), end: +end.toFixed(3), text: l.text, ...(words ? { words } : {}) }
  })
}
export { hasKana }
