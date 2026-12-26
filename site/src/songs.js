// The songs of the page: its own, the visitor's line and the languages. All of
// them become the same kind of record the app makes out of a real song.
import { voices } from '../../src/shared/timing.js'
import { inMode } from '../../src/shared/reading.js'
import { score } from '../../src/stage/kinetic/score.js'
import { cutPhrases, isUnspaced } from '../../src/stage/faces.js'
import { typeFor } from './type.js'

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
/** The words of a line, wherever they are written with or without spaces. */
export const wordsOf = text => text.trim() ? text.trim().split(/\s+/).flatMap(w => isUnspaced(w) ? cutPhrases(w) : [w]) : []
const glue = text => isUnspaced(text) ? '' : ' '

// About how long a word takes to say. The last one of a line is held.
const spoken = (w, last) => .17 + .05 * Math.min(8, [...w.replace(/[()]/g, '')].length) + (last ? .4 : 0)

/** A line with times nobody measured, for the ones the page says by itself. */
export function say(text, t, { words = wordsOf(text), rate = 1 } = {}) {
  let at = t, was = false
  const out = words.map((w, i) => {
    const answer = w.startsWith('(')
    if (answer && !was) at += .34
    was = answer
    const long = spoken(w, i === words.length - 1 || words[i + 1]?.startsWith('(')) / rate, word = { text: w, t: +at.toFixed(3), end: +(at + long * .9).toFixed(3), release: +(at + long * .9).toFixed(3) }
    at += long
    return word
  })
  return { t, end: +at.toFixed(3), text, words: out, explicitEnd: true }
}

function make(key, lines, rest, cast, tongue) {
  // Past the end, where nobody hears it, there is one more line. Dive needs somewhere to go.
  const dur = lines.at(-1).end + rest, all = [...lines, say('Aloud', dur + 3)], sung = voices({ lines: all, local: true, timingVersion: 9 }, dur + 6)
  const record = score({ key, name: '', artist: '', dur: dur + 6, ...sung })
  return { record, sung: { kind: 'timed', dur, ...sung }, dur, cast, tongue, lead: t => record.scenes.findLast(s => s.t <= t + .05) ?? record.scenes[0] }
}

// The page's own song. Each line is in a look that does what it says. Two of
// them have a second voice, which is enough to show what brackets do.
const OWN = [
  ['Lyrics as loud as the song', 'dive'],
  ['The words light up (as they’re sung)', 'prism'],
  ['They fill the whole window', 'stretch'],
  ['This page has no sound (it’s not you)', 'liquid'],
  ['LAST', 'coil'],
]
export function ownSong(touch) {
  let t = .35
  const cast = [], lines = OWN.map(([text, id]) => {
    // Dive moves the whole screen at every word. Said any faster, that flickers.
    const line = say(text === 'LAST' ? touch ? 'So tap the words' : 'So type something' : text, t, { rate: id === 'dive' ? .7 : .85 })
    cast.push({ t: cast.length ? t : 0, id })
    t = line.end + .7
    return line
  })
  return make('the page', lines, 1.6, cast, 'latn')
}

/**
 * The visitor's line in the visitor's own time. at holds when each word began.
 * Aloud answers with the end of it, hollow, in the same rhythm.
 */
export const REPS = ['stretch', 'prism', 'dive', 'dust', 'coil', 'paper', 'liquid', 'trails']
export function yourSong(text, at, until) {
  const words = wordsOf(text), gaps = words.map((w, i) => i ? clamp(at[i] - at[i - 1], .2, 1.5) : 0)
  const own = /[(（]/.test(text), hold = clamp(until - at.at(-1), .45, 1.1)
  const long = gaps.reduce((a, b) => a + b, 0), squeeze = Math.min(1, 6.5 / Math.max(long, .1))
  let x = 0
  const starts = gaps.map(g => x += g * squeeze), stop = x + hold
  const line = words.map((w, i) => { const end = Math.min(starts[i + 1] ?? stop, starts[i] + 1.2); return { text: w, t: starts[i], end, release: end } })
  // Up to three words come back, and not the little ones on their own.
  const from = Math.max(0, words.length - 3), gap = .42
  const back = own ? [] : line.slice(from).map(w => ({ ...w, text: w.text.replace(/[.,!?;:…]+$/, '') })).filter(w => w.text)
  const reply = back.map((w, i) => ({ ...w, text: (i ? '' : '(') + w.text + (i === back.length - 1 ? ')' : '') }))
  const shift = stop + gap - starts[from], end = !reply.length ? stop : stop + gap + (stop - starts[from])
  const joiner = glue(text), whole = !reply.length ? text : `${text} ${reply.map(w => w.text).join(joiner)}`
  const period = end + 1.05, lines = [], cast = []
  REPS.forEach((id, i) => {
    const t = .3 + i * period, move = (w, by) => ({ ...w, t: w.t + by, end: w.end + by, release: w.release + by })
    cast.push({ t: i ? t : 0, id })
    lines.push({ t, end: t + end, text: whole, explicitEnd: true, words: [...line.map(w => move(w, t)), ...reply.map(w => move(w, t + shift))] })
  })
  const song = make('your line ' + text, lines, 1.05, cast, typeFor(text).tongue)
  // The same line eight times would be one long chorus in one colour.
  song.record.scenes.forEach((s, i) => { s.colour = [0, 1, 2][i % 3] })
  return song
}

/** One line in one language, in the three places Romaji has. */
const STAGES = ['paper', 'prism', 'dust', 'coil', 'liquid', 'dive', 'trails', 'stretch']
export function languageSong(l, mode, n) {
  const words = [...l.words[0], ...l.words[1].map((w, i, all) => (i ? '' : '(') + w + (i === all.length - 1 ? ')' : ''))]
  const lines = [0, 1].map(i => ({ ...say(l.text, .35 + i * 4.6, { words, rate: .8 }), read: l.read, romaji: l.romaji ?? '' }))
  const shown = inMode(lines, l.read ? mode : 'off'), song = make(l.id, shown, 1.5, [{ t: 0, id: STAGES[n % STAGES.length] }], typeFor(shown[0].text).tongue)
  song.record.scenes.forEach((s, i) => { s.colour = (n + i) % 3 })
  return song
}
