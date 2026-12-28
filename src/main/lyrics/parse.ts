import type { RawLine, Word } from '../../shared/lyrics.js'
import { tidy } from '../../shared/text.js'

export interface WordLine extends RawLine {
  words: Word[]
}
type ParsedPart = { text: string; t?: number; end?: number }
interface ParsedLine extends ParsedPart {
  deep: number
  words: ParsedPart[]
}
// Reads the two forms LRCLIB keeps lyrics in: LRC lines, and the lyricsfile with a time for every word.

const CREDIT =
  /^\s*(作词|作詞|作曲|編曲|编曲|词|曲|詞|歌|lyrics?( by)?|music( by)?|written by|composed by|arranged by|produced by|vocals?)\s*[:：]/i

export function readLrc(s: string) {
  const out: RawLine[] = []
  let shiftSeconds = 0
  for (const raw of String(s || '').split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i)
    if (off) {
      shiftSeconds = -off[1] / 1000
      continue
    }
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)]
    if (!stamps.length) continue
    const content = raw.replace(/\[\d+:\d+(?:[.:]\d+)?\]/g, '')
    const text = tidy(content.replace(/<\d+:\d+(?:\.\d+)?>/g, ''))
    const inline = stamps.length === 1 ? inlineTimes(content, shiftSeconds) : null
    for (const m of stamps)
      out.push({
        t: Math.max(0, Number(m[1]) * 60 + +m[2].replace(':', '.') + shiftSeconds),
        text,
        ...inline,
      })
  }
  return close(out.sort((a, b) => a.t - b.t))
}

// Enhanced LRC uses inline starts. A trailing empty stamp closes the
// phrase. Inter-word intervals alone do not prove that a note was held.
function inlineTimes(content: string, offsetSeconds: number) {
  const tags = [...content.matchAll(/<(\d+):(\d+(?:\.\d+)?)>/g)]
  if (tags.length < 2 || content.slice(0, tags[0].index).trim()) return null
  const at = (m: RegExpMatchArray) => Math.max(0, Number(m[1]) * 60 + Number(m[2]) + offsetSeconds)
  const words = []
  let end
  for (const [i, tag] of tags.entries()) {
    const text = tidy(content.slice(tag.index + tag[0].length, tags[i + 1]?.index))
    const t = at(tag)
    if (i && t <= at(tags[i - 1])) return null
    if (text) words.push({ text, t, end: tags[i + 1] && at(tags[i + 1]) })
    else if (i === tags.length - 1) end = t
  }
  return words.length ? { words, end } : null
}

// An empty timed line means the one before it has ended.
function close(rows: RawLine[]) {
  const out: RawLine[] = []
  rows.forEach((r) => {
    const last = out.at(-1)
    if (!r.text) {
      if (last && last.end == null) last.end = r.t
      return
    }
    if (CREDIT.test(r.text)) return
    out.push({ ...r })
  })
  return out
}

const plainScalar = (s: string) => {
  s = s.trim()
  if (/^'.*'$/.test(s)) s = s.slice(1, -1).replace(/''/g, "'")
  else if (/^".*"$/.test(s)) {
    try {
      const parsed: unknown = JSON.parse(s)
      if (typeof parsed === 'string') s = parsed
    } catch {
      s = s.slice(1, -1)
    }
  }
  return tidy(s)
}

export function readWords(file: string): WordLine[] {
  const out: ParsedLine[] = []
  let line: ParsedLine | null = null,
    word: ParsedPart | null = null,
    inside = false
  for (const l of String(file || '').split(/\r?\n/)) {
    if (/^\S/.test(l) && !l.startsWith('-')) {
      if (inside) break
      inside = /^lines:/.test(l)
      continue
    }
    if (!inside) continue
    let m
    if ((m = l.match(/^\s*- text: ?(.*)/))) {
      const deep = l.search(/-/)
      if (line == null || deep <= line.deep) {
        line = { deep, text: plainScalar(m[1]), words: [] }
        word = null
        out.push(line)
      } else {
        word = { text: plainScalar(m[1]) }
        line.words.push(word)
      }
    } else if ((m = l.match(/^\s*(start|end)_ms: (\d+)/))) {
      const part = word ?? line
      if (part) part[m[1] === 'start' ? 't' : 'end'] = Number(m[2]) / 1000
    } else if (/^\s*words:/.test(l)) word = null
  }
  return out
    .filter((l): l is ParsedLine & { t: number } => l.t != null)
    .map((l) => ({
      t: l.t,
      end: l.end,
      text: l.text,
      words: l.words.filter((w): w is Word => !!w.text && w.t != null).map((w) => ({ ...w, release: w.end })),
    }))
    .filter((l) => l.text && !CREDIT.test(l.text))
}
