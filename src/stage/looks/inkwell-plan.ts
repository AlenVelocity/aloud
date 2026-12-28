import type { LookRecord, Line, Vocal } from './types.js'
import { mix } from './kit.js'

/** One line, set on a page of its own inside a letter of its parent. */
export interface Page {
  i: number
  line: Line & { id: number }
  parent: Page | null
  depth: number
  kids: Page[]
  /** Everything the other singers add to this line, set together. */
  reply: Line | null
  /** They come in ahead of the lead, so they go above it. */
  above: boolean
  /** When the first word on it is sung, and when the camera leaves for it. */
  cue: number
  go: number
  /** Whatever is sung after this is shown at this moment, or the camera would be gone before it. */
  by: number
}
export type Ease = 'fall' | 'step' | 'climb' | 'hurry' | 'drift'
/** Somewhere the camera goes: from t, for long seconds. */
export interface Stop {
  page: Page
  t: number
  long: number
  /** When it has arrived there and at everything before it. */
  done: number
  /** How much of the room the words take. */
  fill: number
  /** Takes in only the words sung before this. Without it, all of them. */
  sung?: number
  ease: Ease
}
/** A stretch where nobody sings. What is played spreads through the ink from the middle of page. */
export interface Spell {
  from: number
  to: number
  page: Page
}

// A word this soon after another shares its step, since the eye needs time to land.
const together = 0.2
const fallSeconds = 0.55,
  leastFall = 0.14,
  // The last words of a line are up this long before the next one starts.
  lastCall = 0.3,
  stepSeconds = 0.18,
  // The camera is there a moment before the word is.
  ahead = 0.02
// On the way out: what one line may take at most, and at least.
const climbSeconds = 1.75,
  leastClimb = 1.05,
  sharpClimb = 0.55
const nameSeconds = 2.8

/** Several short replies to one line read as one. */
function chorus(voices: Vocal[]): Line | null {
  if (!voices.length) return null
  return {
    t: voices[0].t,
    end: Math.max(...voices.map((v) => v.end)),
    text: voices.map((v) => v.text).join(' '),
    romaji: voices
      .map((v) => v.romaji)
      .filter(Boolean)
      .join(' '),
    words: voices.flatMap((v) =>
      v.words?.length ? v.words : v.text.split(/\s+/).map((text) => ({ text, t: v.t, end: v.end })),
    ),
  }
}

const isEarly = (v: Vocal, t: number) => v.t < t - 0.05
/** When a word sung at t is up. */
export const upAt = (p: Page, t: number) => Math.min(t, p.by)

/** When the last word on a page has been said, and may be left. */
function heard(p: Page) {
  const { line, reply } = p
  if (line.title) return -Infinity
  const lead = line.words?.length ? upAt(p, line.words.at(-1)!.t) : line.t + (line.end - line.t) * 0.55
  return Math.max(lead + 0.14, upAt(p, reply?.words?.at(-1)?.t ?? -Infinity) + 0.3)
}

/** What to stop at on the way out to the name: each line once, and no more than there is time for. */
function landings(from: Page, long: number) {
  const seen = new Set([from.line.text]),
    all = [from]
  for (let p = from.parent; p; p = p.line.title ? null : p.parent)
    if (p.line.title || !seen.has(p.line.text)) {
      seen.add(p.line.text)
      all.push(p)
    }
  const most = Math.max(2, Math.floor(long / leastClimb)),
    last = all.length - 1
  if (last < most) return all.slice(1)
  const share = (k: number) => Math.floor((k * (most - 1)) / last)
  return all.filter((_, k) => k && (k === last || share(k) !== share(k - 1)))
}

/**
 * Puts a song on pages inside pages and sends the camera through them. A line
 * is inside the one before it. Where nobody sings, the camera climbs back out
 * to the name of the song, and the next verse goes into another letter of that.
 */
export function plan(record: LookRecord) {
  const { scenes, vocals, name } = record,
    pages: Page[] = [],
    stops: Stop[] = [],
    spells: Spell[] = []
  if (!scenes.length) return { pages, stops, spells }

  function page(line: Page['line'], parent: Page | null, more: Partial<Page> = {}) {
    const p: Page = {
      i: pages.length,
      line,
      parent,
      depth: parent ? parent.depth + 1 : 0,
      kids: [],
      reply: null,
      above: false,
      cue: line.t,
      go: line.t,
      by: Infinity,
      ...more,
    }
    parent?.kids.push(p)
    pages.push(p)
    return p
  }
  const stop = (page: Page, t: number, long: number, ease: Ease, fill = 1, sung?: number) =>
    stops.push({ page, t, long: Math.max(0.05, long), done: 0, ease, fill, sung })
  const last = scenes.length - 1,
    opens = scenes[0].title
  const title: Page['line'] = scenes.find((s) => s.title) ?? {
    id: 1,
    t: 0,
    end: 1,
    text: name || scenes[0].text,
    romaji: '',
    title: true,
  }
  let on = page({ ...title, t: opens ? scenes[0].t : -9 }, null),
    // Since when the camera has been waiting for what comes next.
    quiet: number | null = null
  function next(line: Page['line'], go: number, more?: Partial<Page>) {
    on = page(line, on, { ...more, go })
    if (quiet != null) spells.push({ from: quiet, to: go, page: on })
    quiet = null
    return on
  }
  /** With nothing else to do it falls on, through the name inside the name. */
  function wait(from: number, to: number, fill: number) {
    const n = Math.max(0, Math.floor((to - from - 2) / nameSeconds)),
      each = (to - from) / (n + 1)
    stop(on, from, each - 0.5, 'drift', fill)
    quiet = from
    for (let k = 1; k <= n; k++) {
      const t = from + k * each
      stop(next({ ...title, t }, t - 0.5), t - 0.5, 0.55, 'fall')
      stop(on, t + 0.05, each - 0.55, 'drift', 0.87)
      quiet = t + 0.05
    }
  }
  /** Up and out, a line at a time. */
  function climb(from: number, to: number, end: boolean) {
    const long = to - from,
      rest = end ? 2.4 : Math.min(4.2, Math.max(1.7, long * 0.17)),
      way = landings(on, long - rest),
      up = Math.min(long - rest, way.length * climbSeconds),
      sharp = up / way.length >= sharpClimb
    // Longer lines take longer to read.
    const weights = way.map((p) => 0.8 + Math.min(0.6, p.line.text.length / 60)),
      sum = weights.reduce((a, b) => a + b, 0)
    let t = from - 0.1
    way.forEach((p, k) => {
      const each = (up * weights[k]) / sum
      stop(p, t, each * (sharp ? 0.8 : 1), sharp ? 'climb' : 'hurry')
      t += each
    })
    spells.push({ from, to: end ? to : t, page: on })
    on = way.at(-1)!
    if (end) stop(on, t, Math.max(1, to - t), 'drift', 0.78)
    else wait(t, to, 0.85)
  }

  const voicesOf = (i: number) => vocals.filter((v) => v.of === scenes[i].index)
  /** A reply that starts ahead of its line is there on time, unless the line before is still being sung. */
  function cueOf(i: number) {
    const { t } = scenes[i],
      before = scenes[i - 1],
      early = voicesOf(i).find((v) => isEarly(v, t))
    if (!early) return t
    const free = before?.title
      ? Math.max(t - 2, mix(before.t, t, 0.6))
      : before
        ? heard(on) + leastFall
        : -Infinity
    return Math.min(t, Math.max(early.t, free))
  }
  if (opens) {
    stop(on, 0, 0.05, 'step')
    wait(0.05, last ? cueOf(1) : scenes[0].until, 0.86)
  }
  // When the line after this one starts, if it does so right away.
  let coming: number | null = null
  scenes.forEach((s, i) => {
    if (s.title) {
      if (i) climb(s.t, i < last ? cueOf(i + 1) : s.until, i === last)
      return
    }
    const cue = coming ?? cueOf(i),
      voices = voicesOf(i),
      go = i ? leave(cue) : cue - 0.05
    const p = next(s, go, { cue, reply: chorus(voices), above: voices.some((v) => isEarly(v, s.t)) })
    coming = i < last && !scenes[i + 1].title ? cueOf(i + 1) : null
    if (coming != null) p.by = Math.max(cue, coming - lastCall)
    // Close to the words sung so far, and back a step for each new one, whoever sings it.
    // A line with a reading is there as a whole.
    const beats = [cue]
    for (const w of [...(s.words ?? []), s, ...(p.reply?.words ?? [])].sort((a, b) => a.t - b.t)) {
      const t = upAt(p, w.t)
      if (!s.romaji && t - beats.at(-1)! >= together) beats.push(t)
    }
    beats.forEach((t, k) => {
      if (k) stop(p, t - 0.19, stepSeconds, 'step', 1, beats[k + 1])
      else stop(p, go, cue - ahead - go, 'fall', 1, beats[1])
    })
    const from = beats.at(-1)! + 0.08,
      until = coming != null ? leave(coming) : i === last ? s.end : scenes[i + 1].t,
      rest = until - from
    if (rest > 0.15) stop(p, from, rest, 'drift', 1 - Math.min(0.14, rest * 0.1))
  })
  function leave(cue: number) {
    return Math.min(cue - leastFall, Math.max(heard(on), cue - fallSeconds))
  }
  stops.sort((a, b) => a.t - b.t)
  let done = 0
  for (const s of stops) s.done = done = Math.max(done, s.t + s.long)
  return { pages, stops, spells }
}
