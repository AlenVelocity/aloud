// Reads the two forms LRCLIB keeps lyrics in: LRC lines, and the lyricsfile with a time for every word.
import { tidy } from '../../shared/text.js'

const CREDIT = /^\s*(作词|作詞|作曲|編曲|编曲|词|曲|詞|歌|lyrics?( by)?|music( by)?|written by|composed by|arranged by|produced by|vocals?)\s*[:：]/i

export function readLrc(s) {
  const out = []; let shift = 0
  for (const raw of String(s || '').split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i); if (off) { shift = -off[1] / 1000; continue }
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)]; if (!stamps.length) continue
    const text = tidy(raw.replace(/\[\d+:\d+(?:[.:]\d+)?\]/g, '').replace(/<\d+:\d+(?:\.\d+)?>/g, ''))
    for (const m of stamps) out.push({ t: Math.max(0, m[1] * 60 + +m[2].replace(':', '.') + shift), text })
  }
  return close(out.sort((a, b) => a.t - b.t))
}

// An empty timed line means the one before it has ended.
function close(rows) {
  const out = []
  rows.forEach(r => {
    const last = out.at(-1)
    if (!r.text) { if (last && last.end == null) last.end = r.t; return }
    if (CREDIT.test(r.text)) return
    out.push({ ...r })
  })
  return out
}

const plainScalar = s => {
  s = s.trim()
  if (/^'.*'$/.test(s)) s = s.slice(1, -1).replace(/''/g, "'")
  else if (/^".*"$/.test(s)) { try { s = JSON.parse(s) } catch { s = s.slice(1, -1) } }
  return tidy(s)
}

export function readWords(file) {
  const out = []; let line = null, word = null, inside = false
  for (const l of String(file || '').split(/\r?\n/)) {
    if (/^\S/.test(l) && !l.startsWith('-')) { if (inside) break; inside = /^lines:/.test(l); continue }
    if (!inside) continue
    let m
    if ((m = l.match(/^\s*- text: ?(.*)/))) {
      const deep = l.search(/-/)
      if (line == null || deep <= line.deep) { line = { deep, text: plainScalar(m[1]), words: [] }; word = null; out.push(line) }
      else { word = { text: plainScalar(m[1]) }; line.words.push(word) }
    } else if ((m = l.match(/^\s*(start|end)_ms: (\d+)/))) (word || line || {})[m[1] === 'start' ? 't' : 'end'] = m[2] / 1000
    else if (/^\s*words:/.test(l)) word = null
  }
  return out.filter(l => l.t != null).map(l => ({ t: l.t, end: l.end, text: l.text, words: l.words.filter(w => w.text && w.t != null).map(w => ({ t: w.t, end: w.end, text: w.text })) }))
    .filter(l => l.text && !CREDIT.test(l.text))
}
