// All decisions are indexed by the record and song time. A seek needs no pre-roll.
import { hash, median } from '../../shared/text.js'
import { isUnspaced } from '../../shared/script.js'
import { titleParts } from '../../shared/timing.js'

const segmenter = new Intl.Segmenter('ja', { granularity: 'word' })
export const clamp = n => Math.min(1, Math.max(0, n))
export function smooth(n) { n = clamp(n); return n * n * (3 - 2 * n) }

// The performers worth a credit. Soundtracks list the label as well.
const credit = (artist = '') => artist.split(/\s+\/\s+/).slice(0, 2).join(' / ')

// A bracketed line right behind a lead is sung over the end of it, so the
// lead stays up and the reply joins it. A longer run of them is a part of
// its own, like a chorus of backing singers.
function attach(lines) {
  const leads = [], replies = []
  for (let i = 0; i < lines.length; i++) {
    let j = i
    while (lines[j]?.aside) j++
    const run = lines.slice(i, j), lead = leads.at(-1)
    if (run.length && run.length < 3 && lead && !lead.aside && run[0].t - lead.end < 1.5 && run.at(-1).end - run[0].t < 5) {
      replies.push(...run.map(l => ({ ...l, kind: 'answer', of: lead })))
      i = j - 1
    } else if (run.length) { leads.push(...run); i = j - 1 }
    else leads.push(lines[i])
  }
  return { leads, replies }
}

export function score(song) {
  const seed = hash(String(song.key || [song.name, song.artist]))
  const all = song.lines.filter(l => l.text.trim())
  const { leads: lines, replies } = attach(all)
  const vocals = [...replies, ...(song.vocals || []).map(v => ({ ...v, of: song.lines[v.of] }))].sort((a, b) => a.t - b.t)
  const pace = median(all.map(l => l.end - l.t)) || 3
  const style = ['press', 'orbit', 'rush', 'fold'][seed % 4]
  const breath = Math.min(.58, Math.max(.19, pace * .12)) * (.84 + (seed >>> 8) % 36 / 100)
  // Give a recurring line the same cut, even the first time it appears.
  // Leave a run of repeated lines on the same colour so fast hooks don't flash.
  const scenes = [], seen = new Set(), refrain = new Set()
  for (const { text } of lines) {
    if (seen.has(text)) refrain.add(text)
    seen.add(text)
  }
  seen.clear()
  const { main, note } = titleParts(song.name || '')
  const reading = [note, credit(song.artist)].filter(Boolean).join(' · ')
  let section = 0, since = -Infinity, colour = 0
  function add(line, until, title = false) {
    const id = hash(seed + line.text)
    const hook = !title && refrain.has(line.text)
    const desired = title ? 0 : hook ? 1 : section % 2 ? 2 : 0
    if (desired !== colour && line.t - since >= 1.25) {
      colour = desired
      since = line.t
    }
    scenes.push({ ...line, index: scenes.length, until, title, id, colour, hook, section, repeat: seen.has(line.text) && !title })
    seen.add(line.text)
  }
  function credits(t, end) {
    if (song.name) add({ t, end, text: main, romaji: reading }, end, true)
  }
  if (!lines.length || lines[0].t > 2) credits(0, lines[0]?.t ?? song.dur)
  lines.forEach((line, i) => {
    if (i && (line.t - lines[i - 1].end > 2 || i % 6 === 0)) section++
    const next = lines[i + 1]?.t ?? song.dur
    // The scene lasts until the last voice in it has finished.
    const end = vocals.reduce((t, v) => v.of === line ? Math.max(t, v.end) : t, line.end)
    const cut = next - end > 4.5 && song.name ? end + .55 : next
    add(line, cut)
    if (cut < next) credits(cut, next)
  })
  const at = new Map(lines.map((l, i) => [l, scenes.findIndex(s => s.t === l.t && s.text === l.text && !s.title)]))
  for (const v of vocals) v.of = at.get(v.of) ?? null
  return { seed, style, breath, scenes, vocals, pace, dur: song.dur, name: main, note, artist: credit(song.artist) }
}

export function sceneAt(scenes, t) {
  let lo = 0, hi = scenes.length
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1
    if (scenes[m].t <= t) lo = m
    else hi = m
  }
  return scenes[lo]
}

// Split the display string, not the timed transcription. Punctuation, spaces
// and unmatched letters must survive even if a provider omitted them.
export function pieces(line) {
  const { text, words = [] } = line
  const spans = []
  let from = 0
  function append(part, word) {
    const space = /^\s/.test(part) || /\s/.test(text[from - 1] || '') ||
      (/[,:;!?]/.test(text[from - 1]) && /^[a-z]/i.test(part))
    if (part.trim()) spans.push({ text: part.trim(), space, word })
    from += part.length
  }
  function plain(part) {
    if (!isUnspaced(part)) {
      for (const chunk of part.match(/\s+|\S+/gu) || []) append(chunk)
      return
    }
    for (const { segment } of segmenter.segment(part)) {
      const last = spans.at(-1)
      if (last && !last.word && /^[はのにをでがもと、。！？…」]+$/u.test(segment)) {
        last.text += segment
        from += segment.length
      } else append(segment)
    }
  }
  for (const w of words) {
    const s = w.text.trim()
    if (!s) continue
    const at = text.indexOf(s, from)
    if (at < 0) continue
    const before = text.slice(from, at)
    if (spans.length && /^[.,!?:;、。「」！？…]+$/u.test(before.trim())) {
      spans.at(-1).text += before.trim()
      from = at
    } else plain(before)
    append(s, w)
  }
  const tail = text.slice(from)
  if (spans.length && !/[\p{L}\p{N}]/u.test(tail)) spans.at(-1).text += tail.trim()
  else plain(tail)
  return spans
}

export function sustain(word, t) {
  if (!word) return 0
  const end = word.release ?? word.end, length = end - word.t
  if (length < .58 || t < word.t || t > end) return 0
  return smooth((t - word.t - .12) / Math.min(.6, length * .52)) * smooth((end - t) / .18)
}
