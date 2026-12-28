import type { RawLine, DisplayLine, DisplayWord, Vocal, Echo, Lyrics } from './lyrics.js'
import { key } from './text.js'
import { slow } from './script.js'

// Old Aloud caches filled missing releases with the next onset and a 200 ms
// tail. Those times say when to advance, not how long to sustain a syllable.
const legacyTailSeconds = 0.2
const legacyTailToleranceSeconds = 0.002
const legacyGapSeconds = 0.04
const legacyReleaseLimitSeconds = 3.19
const lateClusterSeconds = 0.4
const lateClusterFraction = 0.235
const earlyWordToleranceSeconds = 0.05
const minimumLineSeconds = 0.08
const minimumEchoSeconds = 0.6
const containmentFraction = 0.55
const maximumFillExtraSeconds = 0.22
const fillSecondsPerLetter = 0.032
const fillAttackSeconds = 0.12

function timedLine(line: RawLine, next: number, legacy: boolean): DisplayLine {
  const words = line.words || []
  const last = words.at(-1)
  const syntheticTail =
    legacy &&
    last?.end != null &&
    Math.abs(last.end - last.t - legacyTailSeconds) < legacyTailToleranceSeconds
  const inferred = Math.min(next, line.t + Math.max(1.4, key(line.text).length * slow(line.text)))
  const end = Math.max(
    line.t + minimumLineSeconds,
    line.end != null && line.end > line.t ? line.end : inferred,
    syntheticTail ? inferred : 0,
  )
  const result: DisplayLine = { ...line, end, words: undefined }
  if (!last) return result

  // A single mark spanning a phrase or a burst compressed against the next
  // line cannot tell us where the intervening words are. Light the line together.
  if (words.length === 1 && !last.release) return result
  // A late cluster after a long, *unmeasured* interval is particularly
  // misleading on Japanese phrases. Use text length only to reject a poor
  // alignment, never to manufacture a timestamp or stretch the clock.
  const span = Math.min(end, line.end ?? end) - line.t
  const total = key(line.text).length
  let prefix = 0
  for (const [i, word] of words.entries()) {
    if (i && !words[i - 1].release && total > 0) {
      const late = word.t - line.t - (span * prefix) / total
      if (late > Math.max(lateClusterSeconds, span * lateClusterFraction)) return result
    }
    prefix += key(word.text).length
  }
  const marks = []
  for (const [i, w] of words.entries()) {
    const until = Math.min(words[i + 1]?.t ?? end, end)
    if (!Number.isFinite(w.t) || w.t < line.t - earlyWordToleranceSeconds || w.t >= until) return result
    // A legacy gap shorter than the interval to the next onset can
    // preserve an explicit release. Synthesized tails and caps cannot.
    const preserved =
      legacy &&
      i + 1 < words.length &&
      w.end != null &&
      w.end < until - legacyGapSeconds &&
      w.end - w.t < legacyReleaseLimitSeconds
    const knownEnd = w.release ?? (preserved ? w.end : undefined)
    const release = knownEnd != null && knownEnd > w.t ? Math.min(until, knownEnd) : undefined
    // A new word lights at its attack. A held note remains lit after the fill.
    const finish = Math.min(
      until,
      release ?? until,
      w.t + fillAttackSeconds + Math.min(maximumFillExtraSeconds, key(w.text).length * fillSecondsPerLetter),
    )
    marks.push({ text: w.text, t: w.t, end: finish, release })
  }
  result.words = marks
  return result
}

// Songwriters put a second voice in brackets. It can sing over the lead
// ("under"), come back after it ("answer") or start before it ("before").
// The order in the line and the word times say which, so the words are cut
// out of the lead and given a clock of their own.
const BRACKETS = /[(（]([^()（）]*)(?:[)）]|$)/g
const letters = (s: string) => key(s).length

function isVoice(text: string, inside: string, at: number) {
  if (!letters(inside) || /^[x×]\s*\d+$/i.test(inside.trim())) return false
  // 運命(さだめ) spells out how to read the word. Nobody sings it twice.
  return !(/^[぀-ヿ]+$/.test(inside) && /[㐀-鿿々]/.test(text[at - 1] || ''))
}

export function parts(text: string) {
  const out: { text: string; aside: boolean }[] = []
  let from = 0
  const put = (s: string, aside: boolean) => {
    if (letters(s)) out.push({ text: s.trim().replace(aside ? /^$/ : /[\s,、]+$/u, ''), aside })
  }
  for (const m of text.matchAll(BRACKETS)) {
    if (!isVoice(text, m[1], m.index)) continue
    put(text.slice(from, m.index), false)
    put(m[1], true)
    from = m.index + m[0].length
  }
  if (!from) return [{ text, aside: false }]
  put(text.slice(from), false)
  return out
}

// Hand each timed word to the part whose letters it covers.
function share(line: DisplayLine, list: ReturnType<typeof parts>) {
  const words: DisplayWord[][] = list.map(() => [])
  if (!line.words) return words
  const ends: number[] = []
  let n = 0
  for (const p of list) ends.push((n += letters(p.text)))
  n = 0
  for (const w of line.words) {
    const i = ends.findIndex((e) => n < e)
    n += letters(w.text)
    // A word that straddles a bracket can't be split between two voices.
    if (i < 0 || n > ends[i]) return list.map(() => [])
    words[i].push({ ...w, text: w.text.replace(/[()（）]/g, '') })
  }
  return words
}

function split(line: DisplayLine): { line: DisplayLine; echoes: Echo[] } {
  const list = parts(line.text)
  if (!list.some((p) => p.aside)) return { line, echoes: [] }
  if (list.every((p) => p.aside)) {
    const text = list.map((p) => p.text).join(' ')
    return {
      line: {
        ...line,
        text,
        romaji: line.romaji?.replace(/[()（）]/g, ''),
        aside: true,
        words: line.words?.map((w) => ({ ...w, text: w.text.replace(/[()（）]/g, '') })),
      },
      echoes: [],
    }
  }
  const words = share(line, list),
    read = line.romaji ? parts(line.romaji) : []
  const matched = read.length === list.length && read.every((r, i) => r.aside === list[i].aside)
  const total = list.reduce((sum, p) => sum + letters(p.text), 0)
  let before = 0
  const cues = list.map((p, i) => {
    // Without word times the order is still known. Letters say about when.
    const guess = line.t + ((line.end - line.t) * before) / total
    before += letters(p.text)
    return { ...p, end: 0, t: words[i][0]?.t ?? guess, words: words[i], romaji: matched ? read[i].text : '' }
  })
  cues.forEach((c, i) => {
    c.end = Math.max(c.words.at(-1)?.release ?? 0, cues[i + 1]?.t ?? line.end, c.t + minimumLineSeconds)
  })
  const lead = cues.filter((c) => !c.aside),
    first = cues.indexOf(lead[0])
  const timed = lead.flatMap((c) => c.words)
  const joined = lead.map((c) => c.text).join(' ')
  return {
    line: {
      ...line,
      text: joined,
      t: first ? lead[0].t : line.t,
      end: Math.max(lead[lead.length - 1].end, lead[0].t + minimumLineSeconds),
      romaji: line.romaji && (matched ? lead.map((c) => c.romaji).join(' ') : line.romaji),
      words: timed.length ? timed : undefined,
    },
    echoes: cues
      .filter((c) => c.aside)
      .map((c) => ({
        text: c.text,
        // A reply that is in Latin letters already needs no reading.
        romaji: c.romaji.toLowerCase() === c.text.toLowerCase() ? '' : c.romaji,
        agent: line.agent,
        inline: true,
        t: c.t,
        end: Math.max(c.end, c.t + minimumEchoSeconds),
        words: c.words.length ? c.words : undefined,
        kind: cues.indexOf(c) < first ? 'before' : 'answer',
      })),
  }
}

/** Where the last line can end: with the song, or with the longer one that the words were timed for. */
export const reach = (song: { dur: number; lyrics?: Lyrics | null }) =>
  Math.max(song.dur, song.lyrics?.length ?? 0)

export function voices(lyrics: { lines: RawLine[]; local?: boolean; timingVersion?: number }, dur: number) {
  const lines: DisplayLine[] = [],
    vocals: Vocal[] = [],
    all = lyrics.lines
  const legacy = !lyrics.local && !lyrics.timingVersion
  // Singers in the order they are first heard. A group sings as everyone.
  const cast = [...new Set(all.map((l) => l.agent).filter((a) => a && a !== 'all'))]
  const singer = (l: RawLine) => (l.agent === 'all' ? 'all' : Math.max(0, cast.indexOf(l.agent)))
  for (const [i, raw] of all.entries()) {
    const last = lines.at(-1)
    let j = i + 1
    while (j < all.length && (all[j].background || all[j].t === raw.t)) j++
    const { line, echoes } = split(timedLine(raw, all[j]?.t ?? dur, legacy))
    line.singer = singer(raw)
    // Another voice needs a background tag, a simultaneous start, or to sit
    // mostly inside the line before. Coming in over the tail end of a line is
    // just the next line.
    const over = last ? Math.min(last.end, line.end) - line.t : 0
    const inside =
      over > minimumLineSeconds &&
      over > (line.end - line.t) * containmentFraction &&
      (lyrics.local || last?.explicitEnd)
    if (line.background || (last && (last.t === line.t || inside))) {
      if (last?.t !== line.t || key(last.text) !== key(line.text))
        vocals.push(
          { ...line, kind: 'under', of: lines.length - 1 },
          ...echoes.map((e) => ({ ...e, singer: line.singer, of: lines.length - 1 })),
        )
    } else {
      lines.push(line)
      if (echoes.length) line.echoes = echoes
      vocals.push(...echoes.map((e) => ({ ...e, singer: line.singer, of: lines.length - 1 })))
    }
  }
  return { lines, vocals: vocals.sort((a, b) => a.t - b.t) }
}

// Mass Destruction -Reload- and Dark Ocean Summoning (From "Alan Wake 2"):
// the name of the song, and the note after it.
export function titleParts(name = '') {
  const m = name.match(
    /^(.*?\S)\s*(?:[(（\[【]([^)）\]】]+)[)）\]】]|\s-\s?([^-]+?)\s?-|[~～]([^~～]+)[~～]|\s-\s(.*\b(?:remaster\w*|live|version|ver\.?|edit|mix|remix|acoustic|single|from|feat\.?|reload)\b.*))\s*$/iu,
  )
  const note = m && (m[2] ?? m[3] ?? m[4] ?? m[5])
  return m && note && letters(m[1]) ? { main: m[1].trim(), note: note.trim() } : { main: name, note: '' }
}
