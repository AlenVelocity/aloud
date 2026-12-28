import type { TimedLine } from '../../src/shared/lyrics.js'
import type { Mode } from '../../src/shared/reading.js'
import type { RendererId } from '../../src/stage/looks/types.js'
import type { Language } from './languages.js'

import type { Shot } from '../../src/stage/looks/director.js'
export type DemoSong = ReturnType<typeof make>
// The songs of the page: its own, the visitor's line and the languages. All of
// them become the same kind of record the app makes out of a real song.
import { voices } from '../../src/shared/timing.js'
import { inMode } from '../../src/shared/reading.js'
import { score } from '../../src/stage/kinetic/score.js'
import { cutPhrases, isUnspaced } from '../../src/stage/faces.js'
import { typeFor } from './type.js'

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
/** The words of a line, wherever they are written with or without spaces. */
export const wordsOf = (text: string) =>
  text.trim()
    ? text
        .trim()
        .split(/\s+/)
        .flatMap((w) => (isUnspaced(w) ? cutPhrases(w) : [w]))
    : []
const glue = (text: string) => (isUnspaced(text) ? '' : ' ')

// About how long a word takes to say. The last one of a line is held.
const spoken = (w: string, last: boolean) =>
  0.17 + 0.05 * Math.min(8, [...w.replace(/[()]/g, '')].length) + (last ? 0.4 : 0)

/** A line with times nobody measured, for the ones the page says by itself. */
export function say(text: string, t: number, { words = wordsOf(text), rate = 1 } = {}) {
  let at = t,
    was = false
  const out = words.map((w, i) => {
    const answer = w.startsWith('(')
    if (answer && !was) at += 0.34
    was = answer
    const long = spoken(w, i === words.length - 1 || words[i + 1]?.startsWith('(')) / rate,
      word = {
        text: w,
        t: +at.toFixed(3),
        end: +(at + long * 0.9).toFixed(3),
        release: +(at + long * 0.9).toFixed(3),
      }
    at += long
    return word
  })
  return { t, end: +at.toFixed(3), text, words: out, explicitEnd: true }
}

function make(key: string, lines: TimedLine[], rest: number, cast: Shot[], tongue: string) {
  // Past the end, where nobody hears it, there is one more line. Dive needs somewhere to go.
  const dur = lines[lines.length - 1].end + rest,
    all = [...lines, say('Aloud', dur + 3)],
    sung = voices({ lines: all, local: true, timingVersion: 9 }, dur + 6)
  const record = score({ key, name: '', artist: '', dur: dur + 6, ...sung })
  return {
    record,
    sung: { kind: 'timed' as const, dur, ...sung },
    dur,
    cast,
    tongue,
    lead: (t: number) => record.scenes.findLast((s) => s.t <= t + 0.05) ?? record.scenes[0],
  }
}

// The page's own song. Each line is in a look that does what it says. Two of
// them have a second voice, which is enough to show what brackets do.
const OWN: [string, RendererId][] = [
  ['Lyrics as loud as the song', 'dive'],
  ['The words light up (as they’re sung)', 'prism'],
  ['They fill the whole window', 'stretch'],
  ['This page has no sound (it’s not you)', 'liquid'],
  ['LAST', 'inkwell'],
]
export function ownSong(touch: boolean) {
  let t = 0.35
  const cast: Shot[] = [],
    lines = OWN.map(([text, id]) => {
      // Dive moves the whole screen at every word. Said any faster, that flickers.
      const line = say(text === 'LAST' ? (touch ? 'So tap the words' : 'So type something') : text, t, {
        rate: id === 'dive' ? 0.7 : 0.85,
      })
      cast.push({ t: cast.length ? t : 0, id })
      t = line.end + 0.7
      return line
    })
  return make('the page', lines, 1.6, cast, 'latn')
}

/**
 * The visitor's line in the visitor's own time. Onsets are absolute seconds.
 * Aloud answers with the end of it, in the same rhythm.
 */
export const REPS: RendererId[] = ['stretch', 'prism', 'dive', 'dust', 'inkwell', 'paper', 'liquid', 'trails']
export function yourSong(text: string, onsetsSeconds: number[], untilSeconds: number) {
  const words = wordsOf(text),
    gaps = words.map((w, i) => (i ? clamp(onsetsSeconds[i] - onsetsSeconds[i - 1], 0.2, 1.5) : 0))
  const own = /[(（]/.test(text),
    hold = clamp(untilSeconds - onsetsSeconds[onsetsSeconds.length - 1], 0.45, 1.1)
  const long = gaps.reduce((a, b) => a + b, 0),
    squeeze = Math.min(1, 6.5 / Math.max(long, 0.1))
  let x = 0
  const starts = gaps.map((g) => (x += g * squeeze)),
    stop = x + hold
  const line = words.map((w, i) => {
    const end = Math.min(starts[i + 1] ?? stop, starts[i] + 1.2)
    return { text: w, t: starts[i], end, release: end }
  })
  // Up to three words come back, and not the little ones on their own.
  const from = Math.max(0, words.length - 3),
    gap = 0.42
  const back = own
    ? []
    : line
        .slice(from)
        .map((w) => ({ ...w, text: w.text.replace(/[.,!?;:…]+$/, '') }))
        .filter((w) => w.text)
  const reply = back.map((w, i) => ({
    ...w,
    text: (i ? '' : '(') + w.text + (i === back.length - 1 ? ')' : ''),
  }))
  const shift = stop + gap - starts[from],
    end = !reply.length ? stop : stop + gap + (stop - starts[from])
  const joiner = glue(text),
    whole = !reply.length ? text : `${text} ${reply.map((w) => w.text).join(joiner)}`
  const period = end + 1.05,
    lines: TimedLine[] = [],
    cast: Shot[] = []
  REPS.forEach((id, i) => {
    const t = 0.3 + i * period,
      move = (w: (typeof line)[number], by: number) => ({
        ...w,
        t: w.t + by,
        end: w.end + by,
        release: w.release + by,
      })
    cast.push({ t: i ? t : 0, id })
    lines.push({
      t,
      end: t + end,
      text: whole,
      explicitEnd: true,
      words: [...line.map((w) => move(w, t)), ...reply.map((w) => move(w, t + shift))],
    })
  })
  const song = make('your line ' + text, lines, 1.05, cast, typeFor(text).tongue)
  // The same line eight times would be one long chorus in one colour.
  song.record.scenes.forEach((s, i) => {
    s.colour = [0, 1, 2][i % 3]
  })
  return song
}

/** One line in one language, in the three places Romaji has. */
const STAGES: RendererId[] = ['paper', 'prism', 'dust', 'inkwell', 'liquid', 'dive', 'trails', 'stretch']
export function languageSong(l: Language, mode: Mode, n: number) {
  const words = [
    ...l.words[0],
    ...l.words[1].map((w, i, all) => (i ? '' : '(') + w + (i === all.length - 1 ? ')' : '')),
  ]
  const lines: TimedLine[] = [0, 1].map((i) => ({
    ...say(l.text, 0.35 + i * 4.6, { words, rate: 0.8 }),
    read: l.read ?? undefined,
    romaji: l.romaji ?? '',
  }))
  const shown = inMode(lines, l.read ? mode : 'off'),
    song = make(l.id, shown, 1.5, [{ t: 0, id: STAGES[n % STAGES.length] }], typeFor(shown[0].text).tongue)
  song.record.scenes.forEach((s, i) => {
    s.colour = (n + i) % 3
  })
  return song
}
