import type { TimedLyrics, RawLine } from '../../shared/lyrics.js'
import { median } from '../../shared/text.js'
import type { LookRecord } from './types.js'
import { plan } from './dive-plan.js'
import { pieces } from '../kinetic/score.js'

export interface DiveHold {
  /** Only travel adds letters. Trace and focus leave the spelling intact. */
  motion: 'travel' | 'trace' | 'focus'
  /** Index of the held mark in the shot. The release always comes from the source. */
  index: number
  start: number
  release: number
  /** A separately timed ending in the same word, e.g. the second part of fa-ther. */
  joined: boolean
  /** Start and end of the return to the original camera, in song seconds. */
  returnAt: number
  finish: number
}

// Apple only blends a sheet if the entire original has line timing. A blend
// can't add timed backing vocals or offset the first mark from the line start.
// Its Latin splits also retain spaces (cut), unlike individually trimmed spans.
// A plain list of whole words with an Apple label alone proves none of this.
function nativeSheet(line: RawLine) {
  const w = line.words
  if (!w || w.length < 2) return false
  return (
    line.background ||
    line.t !== w[0].t ||
    (line.text.includes(' ') &&
      w.length > line.text.split(' ').length &&
      w.every((m) => m.text && !/\s/.test(m.text)) &&
      w.map((m) => m.text).join('') === line.text.replace(/\s/g, ''))
  )
}

function direct(line: RawLine) {
  const words = line.words
  if (!words?.length || line.background) return false
  return (
    words.every(
      (w) =>
        w.text &&
        !/\s/.test(w.text) &&
        Number.isFinite(w.t) &&
        w.release != null &&
        Number.isFinite(w.release) &&
        w.release === w.end &&
        w.release > w.t,
    ) && words.map((w) => w.text).join('') === line.text.replace(/\s/g, '')
  )
}

// One vowel, a doubled vowel, or the short consonant-vowel-consonant-e
// spelling of words like "time". Never divide a word into guessed syllables.
const simple = /^[bcdfghjklmnpqrstvwxz]{0,3}([aeiou])\1?[bcdfghjklmnpqrstvwxz]{0,2}$/i
const finalE = /^[bcdfghjklmnpqrstvwxz]{1,2}[aeiou][bcdfghjklmnpqrstvwxz]e$/i

// A span includes consonants and sometimes a rest. Compare it with the
// other marks in the sheet, including how long endings normally run.
// The absolute floors leave enough time to read each camera move.
function thresholds(lines: RawLine[]) {
  const lengths = lines.flatMap((l) => l.words!.map((w) => w.release! - w.t))
  const endings = lines.map((l) => l.words!.at(-1)!).map((w) => w.release! - w.t)
  const typical = lengths.length >= 12 ? median(lengths) : 0.5
  const ending = endings.length >= 6 ? median(endings) : 0
  return {
    inside: Math.max(0.5, 1.5 * typical),
    travel: Math.max(0.75, 2 * typical),
    word: Math.max(1, 2 * typical),
    final: Math.max(1, 2 * typical, 1.5 * ending),
  }
}

export function diveHolds(record: LookRecord, lyrics: TimedLyrics) {
  const holds = new Map<number, DiveHold>()
  if (
    !lyrics.local &&
    (lyrics.source !== 'apple' ||
      lyrics.sync !== 'word' ||
      (lyrics.timingVersion !== 2 && lyrics.timingVersion !== 3) ||
      !lyrics.lines.some(nativeSheet))
  )
    return holds
  const lines = lyrics.lines.filter((l) => (lyrics.local || l.explicitEnd) && direct(l))
  if (!lines.length) return holds
  const source = new Map(lines.map((l) => [l.t, l]))
  const min = thresholds(lines)
  const shots = plan(record)
  let ready = -Infinity,
    nextTravel = -Infinity
  const previous = new Map<string, DiveHold['motion'] | 'done'>()
  for (const s of shots) {
    if (!s.i || s.title || s.reply || s.line.romaji || !s.line.words) continue
    const raw = source.get(s.scene.t)
    if (!raw || raw.text !== s.scene.text) continue
    const spans = pieces(s.line)
    if (spans.some((x) => !x.word || x.text !== x.word.text)) continue
    const marks = raw.words!
    // Check the whole shot in order. voices() can shorten a release when
    // another line arrives early. An edited end cannot stand in for the raw one.
    const first = marks.findIndex((m) => m.t === spans[0]?.word?.t)
    if (
      first < 0 ||
      spans.some(({ word: w }, i) => {
        const m = marks[first + i]
        return !m || m.t !== w!.t || m.text !== w!.text || m.release !== w!.release
      })
    )
      continue
    let best: DiveHold | undefined
    for (const [index, p] of spans.entries()) {
      const w = p.word!,
        start = w.t,
        release = w.release!
      const next = spans[index + 1],
        joined = !!next && !next.space
      const whole = !joined && (!index || p.space)
      const duration = release - start
      const required = joined ? min.inside : first + index === marks.length - 1 ? min.final : min.word
      if (
        duration < required ||
        (best && duration <= best.release - best.start) ||
        start < Math.max(s.cue, ready) ||
        !(simple.test(w.text) || (whole && finalE.test(w.text)))
      )
        continue
      const go = s.go ?? Infinity
      // Backing voices can enter well after a lead in the same shot.
      // Protect their time on screen, including the fades in company().
      let clearUntil = Infinity
      for (const x of record.vocals) if (x.end + 0.12 > start) clearUntil = Math.min(clearUntil, x.t - 0.16)
      if (release > clearUntil) continue
      let returnAt: number, finish: number
      if (joined) {
        // The tail lands exactly on its own mark. It needs time to be read
        // before another syllable or a camera turn can take over.
        const v = next.word!,
          after = spans[index + 2]
        if (v.t !== release || !/^[a-z]{2,5}$/i.test(v.text) || (after && !after.space)) continue
        if (v.release! - start < 1) continue
        returnAt = release
        const leaving = shots[s.i + 1]
        const room = !leaving || leaving.way.pull ? 0 : Math.min(0.072, (s.land - go) * 0.28)
        finish = Math.min(release + 0.63, go + room, v.release!, after?.word?.t ?? Infinity, clearUntil)
        if (finish - release < 0.16) continue
      } else {
        // A final syllable or whole word has no next syllable to aim for.
        // Ease back *within* its measured duration, leaving the normal
        // departure and any gap before the next word completely untouched.
        finish = Math.min(release, go, next?.word?.t ?? Infinity)
        const available = finish - start
        if (available < 0.62) continue
        returnAt = finish - Math.min(0.46, available * 0.3)
      }
      // Keep the original trip into the next syllable if both halves
      // of one word are sustained. A shot gets one continuous move.
      if (best?.joined && best.index + 1 === index) continue
      best = { index, start, release, joined, returnAt, finish, motion: joined ? 'trace' : 'focus' }
    }
    if (!best) continue
    const { index, start, release, finish } = best
    // A word gets at most one reprise and a different treatment on it.
    // Use the complete spelling even if only the final part is sustained.
    let firstPart = index
    while (firstPart && !spans[firstPart].space) firstPart--
    const key = spans
      .slice(firstPart, index + (best.joined ? 2 : 1))
      .map((p) => p.text)
      .join('')
      .toLowerCase()
    const last = previous.get(key)
    if (last === 'done') continue
    // A single vowel with a separately timed ending can carry the big move.
    // Keep it rare, even on returning choruses. Never duplicate a whole
    // word's guessed vowel, or turn a row of narrow I's into a barcode.
    if (last) {
      if (!best.joined && release - start < 1.6) continue
      best.motion = last === 'trace' ? 'focus' : 'trace'
    } else if (
      best.joined &&
      !s.under.length &&
      release - start >= min.travel &&
      finish - release >= 0.2 &&
      start >= nextTravel &&
      /^[^aeiou]*[aeou][^aeiou]?$/i.test(spans[index].text)
    ) {
      best.motion = 'travel'
      nextTravel = finish + 10
    }
    previous.set(key, last ? 'done' : best.motion)
    holds.set(s.i, best)
    ready = finish + 1.25
  }
  return holds
}
