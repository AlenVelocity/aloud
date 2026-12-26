// Many people file the same song. This compares the records, keeps what most of them agree on,
// and puts exact word times under the clean text when a record has them.
import { key, alike, isCJ, median, hash } from '../../shared/text.js'
import { scriptOf, scriptIn, sungIn, slow } from '../../shared/script.js'

export const TIMING_VERSION = 2
const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && alike(a, b) >= 0.72)

// Romanised Japanese is nearly all consonant plus vowel. English is not.
export function looksRomaji(lines) {
  const ws = lines.flatMap(l => l.text.toLowerCase().match(/[a-zāīūēō']+/g) || []); if (ws.length < 12) return false
  const one = /^(?:(?:[kgsztdnhbpmyrwjf]|sh|ch|ts|ky|gy|ny|hy|by|py|my|ry|j|dz)?[aiueoāīūēō]+|n|n'|kk?|ss|tt?|pp)+$/
  const good = ws.filter(w => one.test(w.replace(/([kstpcgdbzj])\1/g, '$1').replace(/tch/g, 'ch').replace(/n(?![aiueoyāīūēō])/g, ''))).length
  const eng = ws.filter(w => /^(the|and|you|is|of|it|that|with|this|for|what|all|my|your|we|are)$/.test(w)).length
  return good / ws.length > 0.82 && eng / ws.length < 0.05
}
// Romanised Korean is full of eo, eu and ae, and doubled letters no English word starts with.
function looksRomaja(lines) {
  const ws = lines.flatMap(l => l.text.toLowerCase().match(/[a-z']+/g) || []); if (ws.length < 12) return false
  const odd = ws.filter(w => /eo|eu|ae|yeo|^(kk|tt|pp|ss|jj)/.test(w)).length
  const eng = ws.filter(w => /^(the|and|you|is|of|it|that|with|this|for|what|all|my|your|we|are|to|in|me)$/.test(w)).length
  return odd / ws.length > .3 && eng / ws.length < .05
}
export const looksRomanised = lines => looksRomaji(lines) || looksRomaja(lines)

/**
 * A song that has been out in two languages has records in both, and people
 * file translations and spelled-out copies too. This keeps the records in the
 * language that is being sung. clue: { name, artist, audio, home }. audio is
 * what Apple says is sung on this recording, home where the song comes from.
 */
export function original(records, { name = '', artist = '', audio = null, home = null } = {}) {
  let rs = records.map(r => ({ ...r, script: r.script ?? scriptOf(r.lines).id, note: sungIn(r.name) }))
  const keep = f => { const some = rs.filter(f); if (some.length) rs = some; return some.length > 0 }
  const said = sungIn(name) ?? (audio === 'latn' ? null : audio)
  if (said) {
    // The wrong language is worse than no words. A song can still be mostly English in any of its versions.
    if (!keep(r => r.script === said)) rs = rs.filter(r => r.script === 'latn' && !looksRomanised(r.lines))
    return rs
  }
  // Filed as another language's version of it.
  keep(r => !r.note)
  const count = {}
  for (const r of rs) count[r.script] = (count[r.script] || 0) + 1
  const native = Object.keys(count).filter(s => s !== 'latn')
  if (!native.length) return rs
  const all = native.reduce((n, s) => n + count[s], 0), titled = scriptIn(name), billed = scriptIn(artist)
  const near = (a, b) => a === b ? 1 : a === 'zh' && b === 'ja' ? .5 : 0
  const score = s => count[s] / all + 2 * near(titled, s) + .5 * near(billed, s) + (home === s ? .6 : 0)
  const best = native.sort((a, b) => score(b) - score(a))[0]
  // An English song has a few translations filed under it. A foreign one has English copies.
  const latin = rs.filter(r => r.script === 'latn' && !looksRomanised(r.lines)).length
  const sure = near(titled, best) || count[best] >= (audio === 'latn' ? .5 : home === best ? .15 : .25) * (count[best] + latin)
  keep(r => r.script === (sure ? best : 'latn'))
  return rs
}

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
export function choose(records, dur, clue = {}) {
  const title = clue.title ?? clue.name ?? ''
  let rs = records.filter(r => r.lines.length >= 3).map(r => ({ ...r, lines: r.lines.map(l => ({ ...l, k: key(l.text) })).filter(l => l.k) }))
  if (!rs.length) return null
  rs = original(rs, clue)
  if (!rs.length) return null
  // Keep word tracks even when another upload has exactly the same line starts.
  const wordTracks = rs.filter(r => r.words?.length && realWords(r.words))
  // copies of one upload shouldn't outvote everybody else
  const seen = new Map()
  for (const r of rs) { const h = hash(r.lines.map(l => l.k + Math.round(l.t * 10)).join('|')), o = seen.get(h); if (o) { o.copies++; if (r.lines.some(l => l.words?.length) && !o.lines.some(l => l.words?.length)) o.lines = r.lines } else seen.set(h, Object.assign(r, { copies: 1 })) }
  rs = [...seen.values()].slice(0, 14)
  for (const r of rs) {
    const others = rs.filter(o => o !== r), wt = others.reduce((s, o) => s + Math.sqrt(o.copies), 0)
    r.agree = others.length ? others.reduce((s, o) => s + Math.sqrt(o.copies) * agree(r.lines, o.lines), 0) / wt : 0.6
    r.score = r.agree + 0.04 * Math.min(4, r.copies) - 0.08 * Math.min(3, Math.abs(r.dur - dur)) + (scriptOf(r.lines).second > .25 ? -.3 : 0) + (/unsynced|cover|karaoke|instrumental|nightcore|sped|slowed|english ver|translat|paused|tv size/i.test(r.name || '') ? -0.35 : 0)
  }
  rs.sort((a, b) => b.score - a.score)
  const best = rs[0]
  const crowd = rs.filter(r => agree(best.lines, r.lines) > 0.5)

  // drop what only this record has
  let lines = best.lines.slice()
  if (crowd.length >= 3) {
    const votes = lines.map(() => 0); let all = 0
    for (const r of crowd) { if (r === best) continue; all++; for (const [i] of pair(lines, r.lines)) votes[i]++ }
    const kept = lines.filter((_, i) => votes[i] / all >= 0.25); if (kept.length >= lines.length * 0.7) lines = kept
  }
  // where most records put each line
  const pool = lines.map(l => [l.t])
  for (const r of crowd) if (r !== best) for (const [i, j] of pair(lines, r.lines)) pool[i].push(r.lines[j].t)
  // Only move a cue when at least two independent uploads put that
  // phrase together. Keep word spacing and measured releases intact.
  const mid = lines.map((l, i) => {
    const times = pool[i]
    if (times.length < 3) return l.t
    const center = median(times)
    const votes = times.filter(t => Math.abs(t - center) <= .2)
    return votes.length > times.length / 2 ? median(votes) : l.t
  })
  function shift(line, by) {
    const move = t => t == null ? t : t + by
    return { ...line, t: move(line.t), end: move(line.end),
      words: line.words?.map(w => ({ ...w, t: move(w.t), end: move(w.end), release: move(w.release) })) }
  }
  const drift = median(lines.map((l, i) => mid[i] - l.t))
  lines = lines.map((l, i) => {
    const diff = mid[i] - l.t
    const by = Math.abs(diff) >= .4 ? diff : Math.abs(drift) > .15 ? drift : 0
    if (!by || l.t + by < 0 || l.t + by <= lines[i-1]?.t || l.t + by >= lines[i+1]?.t) return l
    return shift(l, by)
  })

  // exact words from whichever record fits these lines best
  const timed = wordTracks.map(r => {
    const fit = fitWords(lines, r.words)
    const off = median(fit.filter(f => f).map(f => f.i).map(i => fit[i].t - mid[i]))
    const useful = fit.filter(f => f?.words.length > 1)
    const detailed = useful.filter(f => f.words.every(w => w.release > w.t))
    const quality = (useful.length + detailed.length * .5) / lines.length
    return { r, fit, n: fit.filter(Boolean).length / lines.length, off: Math.abs(off), quality }
  }).filter(x => x.n >= 0.5 && x.off < 0.6)
  timed.sort((a, b) => b.n - a.n + .35 * (b.quality - a.quality) - (b.off - a.off) * 0.5)
  let sync = 'line'
  if (timed[0]) {
    const { fit } = timed[0]; sync = 'word'
    lines = lines.map((l, i) => {
      const f = fit[i]
      // An otherwise excellent word track can have an individual line
      // a second late. Don't let it undo a well-supported line start.
      if (!f || (Math.abs(f.t - mid[i]) >= .6 && pool[i].filter(t => Math.abs(t - mid[i]) <= .2).length >= 2)) return l
      return { ...l, t: f.t, end: f.end, words: f.words }
    })
  }
  // nobody's timed words match this wording, but a timed record sings the same song: its own wording comes with its times
  else {
    const own = wordTracks.map(r => {
      const L = r.words.map(l => ({ ...l, k: key(l.text) })).filter(l => l.k), p = pair(lines, L)
      return { r, L, near: p.filter(([i, j]) => Math.abs(lines[i].t - L[j].t) < 0.6).length / lines.length }
    }).filter(x => x.near >= 0.25 && x.L.length >= lines.length * 0.7).sort((a, b) => b.near - a.near)[0]
    if (own) { timed.push({ r: own.r }); sync = 'word'; lines = own.L.map(l => ({ ...l, words: l.words.length ? l.words : undefined })) }
  }
  lines = lines.sort((a, b) => a.t - b.t).filter(l => l.t < dur + 1)
  // some records open with the song's name, which nobody sings
  if (lines.length > 6 && lines[0].t < 3 && lines[0].k.includes(key(title)) && title && (lines[1].t - lines[0].t > 6 || lines[0].k.length > key(title).length + 2 && /[-–—/]/.test(lines[0].text))) lines.shift()
  if (lines.some(l => l.words?.length)) sync = 'word'
  return { timingVersion: TIMING_VERSION, lines: finish(lines, dur), from: best.id, words: timed[0]?.r.id ?? null, sync, records: rs.length, agree: +best.agree.toFixed(2) }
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
    return { i: li, t: words[0].t, end: ws.at(-1).end ?? (ws.at(-1).last ? ws.at(-1).lineEnd : undefined) ?? l.end, words }
  })
}

// Gives the clean line's own words the times found. Only starts that were really timed are used.
function spread(l, ws, exact) {
  const own = isCJ(l.text) ? null : pieces(l)
  if (!own) { if (!exact) return null; return cut(l.text, ws) }
  // Preserve syllable boundaries inside a written word when supplied.
  if (exact && ws.length > own.length) return cut(l.text, ws)
  if (own.length === ws.length && own.every((w, i) => same(key(w), ws[i].k) || alike(key(w), ws[i].k) > 0.4)) return own.map((text, i) => ({ text, t: ws[i].t, end: ws[i].end, release: ws[i].end }))
  if (!exact) return null
  const at = []; let n = 0; for (const w of ws) { at.push([n, w]); n += w.k.length }
  const out = []; n = 0
  for (const text of own) { const hit = at.find(a => a[0] === n); if (!hit) return null; n += key(text).length; const e = at.filter(a => a[0] < n).at(-1); out.push({ text, t: hit[1].t, end: e[1].end, release: e[1].end }) }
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
    out.push({ text: text.slice(s, p), t: ws[i].t, end: ws[i].end, release: ws[i].end })
  }
  if (p < text.length && key(text.slice(p))) return null
  return out
}

function finish(lines, dur) {
  return lines.map((l, i) => {
    let j = i + 1
    while (j < lines.length && lines[j].t === l.t) j++
    const next = lines[j]?.t ?? dur
    const explicitEnd = l.end > l.t && l.end <= dur + 1
    const estimate = l.t + Math.max(1.4, l.k.length * slow(l.text))
    const last = l.words?.at(-1)
    const end = explicitEnd ? l.end : Math.min(next, Math.max(estimate, (last?.t ?? l.t) + .25))
    // Preserve actual release times, including sustained notes across line
    // boundaries. A following onset is only an upper bound for the fill.
    const words = l.words?.map((w, k) => ({
      text: w.text, t: w.t, end: w.end ?? l.words[k + 1]?.t ?? end, release: w.release,
    }))
    return { t: +l.t.toFixed(3), end: +end.toFixed(3), text: l.text, explicitEnd, ...(words?.length ? { words } : {}) }
  })
}
