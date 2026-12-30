import type { RawLine, TextLine, TimedLine, Word } from '../../shared/lyrics.js'
import type { WordLine } from './parse.js'
import { key, alike, isCJ, median, hash } from '../../shared/text.js'
import { scriptOf, scriptIn, sungIn, slow } from '../../shared/script.js'

export interface Clue {
  title?: string
  name?: string
  artist?: string
  audio?: string | null
  home?: string | null
  cantonese?: boolean
}
interface Submission<T extends TextLine> {
  id: number
  name?: string
  dur: number
  lines: T[]
  script?: string
  words?: WordLine[]
  exact?: boolean
}
export type Candidate = Submission<RawLine>
interface KeyedLine extends RawLine {
  k: string
}
type KeyedWord = Word & { k: string }
type Indexed = Submission<KeyedLine>
type WordTrack = Indexed & { words: WordLine[] }
type Counted = Indexed & { copies: number }

const pairWindowSeconds = 8
const minimumLineCount = 3
const maximumFingerprints = 14
const minimumAgreement = 0.5
const maximumWordOffsetSeconds = 0.6
const voteToleranceSeconds = 0.2
const isolatedCorrectionSeconds = 0.4
const trackDriftSeconds = 0.15
const minimumPreservedFraction = 0.7

// Many people file the same song. This compares the records, keeps what most of them agree on,
// and puts exact word times under the clean text when a record has them.

export const TIMING_VERSION = 2
const minimumTextSimilarity = 0.72
const minimumRomanisationSample = 12
const commonEnglishFraction = 0.05
const minimumRomajiFraction = 0.82
const minimumRomajaFraction = 0.3
const minimumIndependentRecords = 3
const minimumSupport = 0.25
const minimumDonorCoverage = 0.5
const minimumAlternativeOverlap = 0.25
const same = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= 4 && alike(a, b) >= minimumTextSimilarity)

// Romanised Japanese is nearly all consonant plus vowel. English is not.
export function looksRomaji(lines: TextLine[]) {
  const ws = lines.flatMap((l) => l.text.toLowerCase().match(/[a-zāīūēō']+/g) || [])
  if (ws.length < minimumRomanisationSample) return false
  const one =
    /^(?:(?:[kgsztdnhbpmyrwjf]|sh|ch|ts|ky|gy|ny|hy|by|py|my|ry|j|dz)?[aiueoāīūēō]+|n|n'|kk?|ss|tt?|pp)+$/
  const good = ws.filter((w) =>
    one.test(
      w
        .replace(/([kstpcgdbzj])\1/g, '$1')
        .replace(/tch/g, 'ch')
        .replace(/n(?![aiueoyāīūēō])/g, ''),
    ),
  ).length
  const eng = ws.filter((w) =>
    /^(the|and|you|is|of|it|that|with|this|for|what|all|my|your|we|are)$/.test(w),
  ).length
  return good / ws.length > minimumRomajiFraction && eng / ws.length < commonEnglishFraction
}
// Romanised Korean is full of eo, eu and ae, and doubled letters no English word starts with.
function looksRomaja(lines: TextLine[]) {
  const ws = lines.flatMap((l) => l.text.toLowerCase().match(/[a-z']+/g) || [])
  if (ws.length < minimumRomanisationSample) return false
  const odd = ws.filter((w) => /eo|eu|ae|yeo|^(kk|tt|pp|ss|jj)/.test(w)).length
  const eng = ws.filter((w) =>
    /^(the|and|you|is|of|it|that|with|this|for|what|all|my|your|we|are|to|in|me)$/.test(w),
  ).length
  return odd / ws.length > minimumRomajaFraction && eng / ws.length < commonEnglishFraction
}
export const looksRomanised = (lines: TextLine[]) => looksRomaji(lines) || looksRomaja(lines)

/**
 * A song that has been out in two languages has records in both, and people
 * file translations and spelled-out copies too. This keeps the records in the
 * language that is being sung. clue: { name, artist, audio, home }. audio is
 * what Apple says is sung on this recording, home where the song comes from.
 */
export function original<T extends Submission<TextLine>>(
  records: T[],
  { name = '', artist = '', audio = null, home = null }: Clue = {},
) {
  let eligible = records.map((r) => ({
    ...r,
    script: r.script ?? scriptOf(r.lines).id,
    note: sungIn(r.name),
  }))
  const keep = (f: (r: (typeof eligible)[number]) => boolean) => {
    const some = eligible.filter(f)
    if (some.length) eligible = some
    return some.length > 0
  }
  const said = sungIn(name) ?? (audio === 'latn' ? null : audio)
  if (said) {
    // The wrong language is worse than no words. A song can still be mostly English in any of its versions.
    if (!keep((r) => r.script === said))
      eligible = eligible.filter((r) => r.script === 'latn' && !looksRomanised(r.lines))
    return eligible
  }
  // Filed as another language's version of it.
  keep((r) => !r.note)
  const count: Record<string, number> = {}
  for (const r of eligible) count[r.script] = (count[r.script] || 0) + 1
  const native = Object.keys(count).filter((s) => s !== 'latn')
  if (!native.length) return eligible
  const all = native.reduce((n, s) => n + count[s], 0),
    titled = scriptIn(name),
    billed = scriptIn(artist)
  const near = (a: string | null, b: string) => (a === b ? 1 : a === 'zh' && b === 'ja' ? 0.5 : 0)
  const score = (s: string) =>
    count[s] / all + 2 * near(titled, s) + 0.5 * near(billed, s) + (home === s ? 0.6 : 0)
  const best = native.sort((a, b) => score(b) - score(a))[0]
  // An English song has a few translations filed under it. A foreign one has English copies.
  const latin = eligible.filter((r) => r.script === 'latn' && !looksRomanised(r.lines)).length
  let requiredShare = 0.25
  if (audio === 'latn') requiredShare = 0.5
  else if (home === best) requiredShare = 0.15
  const sure = near(titled, best) || count[best] >= requiredShare * (count[best] + latin)
  keep((r) => r.script === (sure ? best : 'latn'))
  return eligible
}

// Lines of b matched to lines of a, in order. Returns pairs of indexes.
function pair(a: KeyedLine[], b: KeyedLine[]) {
  const out: [number, number][] = []
  let from = 0
  a.forEach((x, i) => {
    let best = -1,
      gap = 1e9
    for (let j = from; j < b.length; j++) {
      const d = Math.abs(b[j].t - x.t)
      if (b[j].t - x.t > pairWindowSeconds) break
      if (d < gap && d < pairWindowSeconds && same(x.k, b[j].k)) {
        best = j
        gap = d
      }
    }
    if (best >= 0) {
      out.push([i, best])
      from = best + 1
    }
  })
  return out
}
const agree = (a: KeyedLine[], b: KeyedLine[]) => (2 * pair(a, b).length) / (a.length + b.length || 1)

// The lines that are in both of them only once can be told apart however far away they are.
function pairApart(a: KeyedLine[], b: KeyedLine[]) {
  const once = (lines: KeyedLine[]) => {
    const at = new Map<string, number>()
    lines.forEach((l, i) => at.set(l.k, at.has(l.k) ? -1 : i))
    return at
  }
  const theirs = once(b)
  return [...once(a)]
    .map(([k, i]): [number, number] => [i, theirs.get(k) ?? -1])
    .filter(([i, j]) => i >= 0 && j >= 0)
}

/**
 * How b differs from a. shared is how many of the lines are in both at about the same time,
 * wording how alike the whole texts are wherever they are cut, late how much later b usually
 * is, stray how far a line of b can be from where that puts it, and lines how many of them
 * those two were measured on.
 */
export function difference(a: RawLine[], b: RawLine[]) {
  const [x, y] = [a, b].map((lines) => lines.map((l) => ({ ...l, k: key(l.text) })).filter((l) => l.k))
  const near = pair(x, y),
    // An upload for another cut of the song can be a long way off all the time.
    pairs = near.length < (x.length + y.length) * 0.15 ? pairApart(x, y) : near,
    gaps = pairs.map(([i, j]) => y[j].t - x[i].t),
    late = median(gaps),
    off = gaps.map((g) => Math.abs(g - late)).sort((m, n) => m - n)
  return {
    shared: (2 * near.length) / (x.length + y.length || 1),
    wording: alike(x.map((l) => l.k).join(''), y.map((l) => l.k).join('')),
    late,
    stray: off[Math.floor(off.length * 0.9)] ?? 0,
    lines: pairs.length,
  }
}

// Word times that are only the line cut in equal pieces are a guess, not a time.
export function realWords(lines: WordLine[]) {
  const minimumWords = 4
  const minimumPhrases = 4
  const variationThreshold = 0.2
  const variations = lines
    .filter((l) => l.words.length >= minimumWords)
    .map((l) => {
      const d = l.words.slice(1).map((w, i) => (w.t - l.words[i].t) / Math.max(1, l.words[i].text.length)),
        m = d.reduce((x, y) => x + y, 0) / d.length
      return m > 0 ? Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / d.length) / m : 0
    })
  return variations.length >= minimumPhrases && median(variations) > variationThreshold
}

function matchingCandidates(records: Candidate[], clue: Clue): Indexed[] {
  const rows = records
    .filter((r) => r.lines.length >= minimumLineCount)
    .map((r) => ({
      ...r,
      lines: r.lines.map((l) => ({ ...l, k: key(l.text) })).filter((l) => l.k),
    }))
  return original(rows, clue)
}

// Duplicate uploads lend their inline times, but should not multiply their votes.
function countDistinct(records: Indexed[]) {
  const seen = new Map<number, Counted>()
  for (const record of records) {
    const fingerprint = hash(record.lines.map((line) => line.k + Math.round(line.t * 10)).join('|'))
    const existing = seen.get(fingerprint)
    if (!existing) {
      seen.set(fingerprint, Object.assign(record, { copies: 1 }))
      continue
    }
    existing.copies++
    if (record.lines.some((line) => line.words?.length) && !existing.lines.some((line) => line.words?.length))
      existing.lines = record.lines
  }
  return [...seen.values()].slice(0, maximumFingerprints)
}

const alternateVersion =
  /unsynced|cover|karaoke|instrumental|nightcore|sped|slowed|english ver|translat|paused|tv size/i
function rankByAgreement(records: Counted[], durationSeconds: number) {
  return records
    .map((record) => {
      const others = records.filter((other) => other !== record)
      const weight = others.reduce((sum, other) => sum + Math.sqrt(other.copies), 0)
      const agreement = others.length
        ? others.reduce((sum, other) => sum + Math.sqrt(other.copies) * agree(record.lines, other.lines), 0) /
          weight
        : 0.6
      const copyBonus = 0.04 * Math.min(4, record.copies)
      const durationPenalty = 0.08 * Math.min(3, Math.abs(record.dur - durationSeconds))
      const mixedScripts = scriptOf(record.lines).second > 0.25
      const score =
        agreement +
        copyBonus -
        durationPenalty +
        (mixedScripts ? -0.3 : 0) +
        (alternateVersion.test(record.name || '') ? -0.35 : 0)
      return { ...record, agree: agreement, score }
    })
    .sort((a, b) => b.score - a.score)
}

function correctCues(best: Indexed, crowd: Indexed[]) {
  // drop what only this record has
  let lines = best.lines.slice()
  if (crowd.length >= minimumIndependentRecords) {
    const votes = lines.map(() => 0)
    let all = 0
    for (const r of crowd) {
      if (r === best) continue
      all++
      for (const [i] of pair(lines, r.lines)) votes[i]++
    }
    const kept = lines.filter((_, i) => votes[i] / all >= minimumSupport)
    if (kept.length >= lines.length * minimumPreservedFraction) lines = kept
  }
  // where most records put each line
  const votesByLine = lines.map((l) => [l.t])
  for (const r of crowd)
    if (r !== best) for (const [i, j] of pair(lines, r.lines)) votesByLine[i].push(r.lines[j].t)
  // Only move a cue when at least two independent uploads put that
  // phrase together. Keep word spacing and measured releases intact.
  const centers = lines.map((l, i) => {
    const times = votesByLine[i]
    if (times.length < minimumIndependentRecords) return l.t
    const center = median(times)
    const votes = times.filter((t) => Math.abs(t - center) <= voteToleranceSeconds)
    return votes.length > times.length / 2 ? median(votes) : l.t
  })
  function shift(line: KeyedLine, by: number) {
    const move = (t: number | undefined) => (t == null ? t : t + by)
    return {
      ...line,
      t: line.t + by,
      end: move(line.end),
      words: line.words?.map((w) => ({ ...w, t: w.t + by, end: move(w.end), release: move(w.release) })),
    }
  }
  const drift = median(lines.map((l, i) => centers[i] - l.t))
  lines = lines.map((l, i) => {
    const diff = centers[i] - l.t
    let by = 0
    if (Math.abs(diff) >= isolatedCorrectionSeconds) by = diff
    else if (Math.abs(drift) > trackDriftSeconds) by = drift
    if (!by || l.t + by < 0 || l.t + by <= lines[i - 1]?.t || l.t + by >= lines[i + 1]?.t) return l
    return shift(l, by)
  })

  return { lines, centers, votesByLine }
}

// A donor whose line breaks differ can still carry the same performance.
// Require both nearby starts and enough of the original line count.
function alternativeWording(lines: KeyedLine[], tracks: WordTrack[]) {
  return tracks
    .map((track) => {
      const wording = track.words.map((line) => ({ ...line, k: key(line.text) })).filter((line) => line.k)
      const pairs = pair(lines, wording)
      const near = pairs.filter(([i, j]) => Math.abs(lines[i].t - wording[j].t) < maximumWordOffsetSeconds)
      return { track, wording, overlap: near.length / lines.length }
    })
    .filter(
      (candidate) =>
        candidate.overlap >= minimumAlternativeOverlap &&
        candidate.wording.length >= lines.length * minimumPreservedFraction,
    )
    .sort((a, b) => b.overlap - a.overlap)[0]
}

function alignDonor(
  { lines, centers, votesByLine }: ReturnType<typeof correctCues>,
  wordTracks: WordTrack[],
) {
  const timed = wordTracks
    .map((track) => {
      const fit = fitWords(lines, track.words)
      const matches = fit.filter((match) => match !== null)
      const offsetSeconds = Math.abs(median(matches.map((match) => match.t - centers[match.i])))
      const useful = matches.filter((match) => match.words.length > 1)
      const detailed = useful.filter((match) =>
        match.words.every((w) => w.release != null && w.release > w.t),
      )
      const quality = (useful.length + detailed.length * 0.5) / lines.length
      return { track, fit, coverage: matches.length / lines.length, offsetSeconds, quality }
    })
    .filter((x) => x.coverage >= minimumDonorCoverage && x.offsetSeconds < maximumWordOffsetSeconds)
  timed.sort(
    (a, b) =>
      b.coverage - a.coverage + 0.35 * (b.quality - a.quality) - (b.offsetSeconds - a.offsetSeconds) * 0.5,
  )

  const donor = timed[0]
  if (!donor) {
    const alternative = alternativeWording(lines, wordTracks)
    if (!alternative) return { lines, donorId: null }
    const replacement = alternative.wording.map((line) => ({
      ...line,
      words: line.words.length ? line.words : undefined,
    }))
    return { lines: replacement, donorId: alternative.track.id }
  }
  const aligned = lines.map((line, i) => {
    const match = donor.fit[i]
    if (!match) return line
    // A strong donor can have one late phrase. Preserve a well-supported start.
    if (Math.abs(match.t - centers[i]) >= maximumWordOffsetSeconds) {
      const supporters = votesByLine[i].filter((t) => Math.abs(t - centers[i]) <= voteToleranceSeconds)
      if (supporters.length >= 2) return line
    }
    return { ...line, t: match.t, end: match.end, words: match.words }
  })
  return { lines: aligned, donorId: donor.track.id }
}

// Some uploads open with a credit line that nobody sings. A title appearing
// as the first lyric is common too, so demand a gap or a separate credit.
function opensWithCredit(lines: KeyedLine[], title: string) {
  const maximumStartSeconds = 3
  const minimumGapSeconds = 6
  const [first, next] = lines
  if (lines.length <= 6 || first.t >= maximumStartSeconds || !title) return false
  const titleKey = key(title)
  if (!first.k.includes(titleKey)) return false
  return (
    next.t - first.t > minimumGapSeconds ||
    (first.k.length > titleKey.length + 2 && /[-–—/]/.test(first.text))
  )
}

export function choose(records: Candidate[], dur: number, clue: Clue = {}) {
  const title = clue.title ?? clue.name ?? ''
  const matching = matchingCandidates(records, clue)
  if (!matching.length) return null
  // Save the word tracks before deduplicating the line starts.
  const wordTracks = matching.filter((r): r is WordTrack => !!r.words?.length && realWords(r.words))
  const ranked = rankByAgreement(countDistinct(matching), dur)
  const best = ranked[0]
  const crowd = ranked.filter((record) => agree(best.lines, record.lines) > minimumAgreement)
  const aligned = alignDonor(correctCues(best, crowd), wordTracks)
  const { donorId } = aligned
  const lines = aligned.lines.sort((a, b) => a.t - b.t).filter((l) => l.t < dur + 1)
  if (opensWithCredit(lines, title)) lines.shift()
  const sync: 'line' | 'word' = donorId != null || lines.some((l) => l.words?.length) ? 'word' : 'line'
  return {
    timingVersion: TIMING_VERSION,
    lines: finish(lines, dur),
    from: best.id,
    words: donorId,
    sync,
    records: ranked.length,
    agree: +best.agree.toFixed(2),
  }
}

const pieces = (l: TextLine) => l.text.split(' ').filter((w) => key(w))

// Finds each clean line inside the running list of timed words, a little either side of its time.
export function fitWords(
  lines: KeyedLine[],
  timed: { words: Word[]; end?: number }[],
  source: 'wordFile' | 'lyrics' = 'wordFile',
) {
  const alignmentWindowSeconds = 3
  const maximumPhraseSeconds = 25
  const minimumWordSimilarity = 0.86
  const maximumLengthDifference = 0.12
  const penaltyPerSecond = 0.1
  const sequence = timed
    .flatMap((l) =>
      l.words.map((w, i) => ({
        ...w,
        // A raw word file can supply a measured end. In finished lyrics
        // the next start or the phrase boundary may have filled that field.
        release: w.release ?? (source === 'wordFile' ? w.end : undefined),
        k: key(w.text),
        last: i === l.words.length - 1,
        lineEnd: l.end,
      })),
    )
    .filter((w) => w.k)
  let from = 0
  return lines.map((line, lineIndex) => {
    // letters to letters, because records cut words differently, above all in Japanese

    const target = line.k
    let best = null
    for (
      let start = from;
      start < sequence.length && sequence[start].t < line.t + alignmentWindowSeconds;
      start++
    ) {
      const onset = sequence[start].t
      if (onset < line.t - alignmentWindowSeconds) continue
      let found = '',
        end = start
      while (
        end < sequence.length &&
        found.length < target.length &&
        sequence[end].t - onset < maximumPhraseSeconds
      ) {
        found += sequence[end++].k
      }
      const similarity = found === target ? 1 : alike(found, target)
      if (similarity < minimumWordSimilarity) continue
      if (Math.abs(found.length - target.length) > Math.max(1, target.length * maximumLengthDifference))
        continue
      const score = similarity - Math.abs(onset - line.t) * penaltyPerSecond
      if (!best || score > best.score) best = { score, start, end, exact: found === target }
    }
    if (!best) return null
    const selected = sequence.slice(best.start, best.end)
    from = best.end
    const words = spread(line, selected, best.exact)
    if (!words) return null
    const finalWord = selected[selected.length - 1]
    const end = finalWord.end ?? (finalWord.last ? finalWord.lineEnd : undefined) ?? line.end
    return { i: lineIndex, t: words[0].t, end, words }
  })
}

function timedWord(text: string, first: Word, last = first) {
  return { text, t: first.t, end: last.end, release: last.release }
}

// Gives the clean line's own words the times found. Only starts that were really timed are used.
function spread(l: KeyedLine, ws: KeyedWord[], exact: boolean) {
  const own = isCJ(l.text) ? null : pieces(l)
  if (!own) {
    if (!exact) return null
    return cut(l.text, ws)
  }
  // Preserve syllable boundaries inside a written word when supplied.
  if (exact && ws.length > own.length) return cut(l.text, ws)
  if (own.length === ws.length && own.every((w, i) => same(key(w), ws[i].k) || alike(key(w), ws[i].k) > 0.4))
    return own.map((text, i) => timedWord(text, ws[i]))
  if (!exact) return null
  const at: [number, KeyedWord][] = []
  let n = 0
  for (const w of ws) {
    at.push([n, w])
    n += w.k.length
  }
  const out = []
  n = 0
  for (const text of own) {
    const hit = at.find((a) => a[0] === n)
    if (!hit) return null
    n += key(text).length
    const e = at.filter((a) => a[0] < n).at(-1)
    if (!e) return null
    out.push(timedWord(text, hit[1], e[1]))
  }
  return out
}
// Japanese has no spaces: the timed pieces are cut out of the written line, punctuation included.
function cut(text: string, ws: KeyedWord[]) {
  const out = []
  let p = 0
  for (let i = 0; i < ws.length; i++) {
    let got = '',
      s = p
    while (p < text.length && got.length < ws[i].k.length) {
      p++
      got = key(text.slice(s, p))
    }
    if (got !== ws[i].k) return null
    while (p < text.length && !key(text[p]) && !/[(（「『"]/.test(text[p])) p++
    out.push(timedWord(text.slice(s, p), ws[i]))
  }
  if (p < text.length && key(text.slice(p))) return null
  return out
}

function finish(lines: KeyedLine[], dur: number): TimedLine[] {
  return lines.map((l, i) => {
    let j = i + 1
    while (j < lines.length && lines[j].t === l.t) j++
    const next = lines[j]?.t ?? dur
    const explicitEnd = l.end != null && l.end > l.t && l.end <= dur + 1
    const estimate = l.t + Math.max(1.4, l.k.length * slow(l.text))
    const last = l.words?.at(-1)
    const end =
      explicitEnd && l.end != null ? l.end : Math.min(next, Math.max(estimate, (last?.t ?? l.t) + 0.25))
    // Preserve actual release times, including sustained notes across line
    // boundaries. A following onset is only an upper bound for the fill.
    const words = l.words?.map((w, k) => ({
      text: w.text,
      t: w.t,
      end: w.end ?? l.words?.[k + 1]?.t ?? end,
      release: w.release,
    }))
    return {
      t: +l.t.toFixed(3),
      end: +end.toFixed(3),
      text: l.text,
      explicitEnd,
      ...(words?.length ? { words } : {}),
    }
  })
}
