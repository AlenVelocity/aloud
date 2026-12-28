import { rand, clamp, mix, pieces, isUnspaced } from './kit.js'
import type { Scene, Line, Word, Vocal, LookRecord } from './types.js'
import { SIGNS } from './signs.js'

export interface Copy {
  ground: number
  type: number
  turn: number
}
interface Passage {
  kind: string
  turn: number
  pull: boolean
  copies: Copy[]
  region: string
}
export interface Run {
  start: number
  end: number
  from: number
  to: number
  depths: number[]
  crept: number
  size?: string
}
export interface Shot {
  line: Line
  cue: number
  end: number
  scene: Scene
  under: Vocal[]
  title?: boolean
  sign?: number
  blank?: boolean
  hollow?: boolean
  kind?: string
  step?: number
  count?: number
  i: number
  way: Passage
  ground: number
  type: number
  live: string
  style: string
  align: number
  high: boolean
  inhale: boolean
  floods?: boolean
  go: number
  land: number
  run?: Run
}
const LIGHT = [0, 1, 5],
  DARK = [2, 3, 4],
  isLight = (c: number) => LIGHT.includes(c)
const HOLES = /[abdegopqrABDOPQR04689&@口日目田国回中四西白百間聞面夜電車音言話語者春昔]/
const LEANS =
  /^(a|an|the|to|of|in|on|at|and|or|but|my|your|his|her|our|for|with|is|i|i'm|you're|that|so|no)$/i

// Takes a timed line a word at a time, or a long one a phrase at a time. Two
// words a moment apart share a stop, since the camera needs time to land.
function stops(line: Line) {
  const spans = pieces(line)
  if (line.romaji || isUnspaced(line.text) || spans.length < 2 || !spans[0].word) return null
  const long = spans.length > 7,
    least = long ? 0.62 : 0.36,
    groups: { t: number; spans: ReturnType<typeof pieces> }[] = []
  for (const p of spans) {
    const g = groups.at(-1),
      last = g?.spans.at(-1)
    const fits =
      g && p.word && p.space && p.word.t - g.t >= least && line.end - p.word.t >= (long ? 0.45 : 0.3)
    if (!g || (fits && !(long && (g.spans.length < 2 || (LEANS.test(last!.text) && p.word!.t - g.t < 1.3)))))
      groups.push({ t: p.word?.t ?? line.t, spans: [p] })
    else g.spans.push(p)
  }
  if (groups.length < 2 || (!long && groups.length > 5)) return null
  return groups.map((g, i) => ({
    t: g.t,
    end: groups[i + 1]?.t ?? line.end,
    text: g.spans.map((p, k) => (k && p.space ? ' ' : '') + p.text).join(''),
    words: g.spans.map((p) => p.word).filter((w): w is Word => !!w),
  }))
}

// The signs for a silence. Each stands for a shorter one, so they count down to
// the voice. After the last line they get longer instead, and end on the hold.
function silence(long: number, last: boolean) {
  const all = SIGNS.length,
    n = Math.max(1, Math.round(long / (last ? 4.5 : 3.4)))
  const row = Array.from({ length: n }, (_, i) => (n < all ? i + (last ? 0 : 1) : Math.floor((i * all) / n)))
  return last ? row.reverse() : row
}

/** Cuts a song into shots. Each has a cue, by which the camera has landed on it. */
export function plan(record: LookRecord) {
  const { seed, scenes, vocals } = record,
    shots: Shot[] = []
  const r = (n: number, k = 0) => rand(seed + k * 7919, n)
  // What this song's camera likes to do.
  const taste = {
    dive: 0.7 + r(1),
    roll: 0.35 + 1.5 * r(2) ** 2,
    hole: 0.5 + 1.4 * r(3),
    pull: 0.5 + 1.4 * r(4),
    plunge: 0.2 + 0.45 * r(5),
    tilt: 0.24 * r(6),
    hand: r(7) < 0.5 ? 1 : -1,
    style: ['orbit', 'press', 'rush', 'fold', 'orbit'][Math.floor(r(8) * 5)],
    live: [r(9), r(10), r(11)],
  }
  const sung = new Map<number, number>()
  let plunged = -9
  for (const s of scenes) {
    const mine = vocals.filter((v) => v.of === s.index)
    const add = (line: Line, more: Partial<Shot>) =>
      shots.push({ line, cue: line.t, end: line.end, scene: s, under: [], ...more } as Shot)
    if (s.title) {
      const only = scenes.length === 1,
        long = s.until - s.t,
        last = s === scenes.at(-1)
      // The name is there once, when the song starts. Without any words it is
      // all there is, so the camera falls from the name into the singer and back.
      const named = s.index ? 0 : only || long < 9.5 ? long : 4.5,
        n = only ? Math.max(1, Math.round(long / 6)) : 1
      for (let i = 0; i < n && named; i++) {
        const each = named / n,
          t = s.t + i * each,
          other = i % 2 && record.artist
        add(
          {
            ...s,
            t,
            end: t + Math.min(each * 0.5, 3),
            text: other ? record.artist : s.text,
            romaji: other ? record.name : s.romaji,
          },
          { title: true },
        )
      }
      if (named < long) {
        // The hold at the end of a song is held.
        const from = s.t + (named || 0.65),
          until = last ? s.until - Math.min(5, 0.35 * (s.until - from)) : s.until
        silence(until - from, last).forEach((sign, i, row) => {
          const t = from + ((until - from) * (i + 1)) / (row.length + (last ? 0 : 1))
          add({ t, end: t, text: '' }, { sign })
        })
      }
      // Inside the hold there is only its colour.
      if (last && !only) add({ t: s.until + 0.6, end: s.until + 0.6, text: '' }, { blank: true })
      continue
    }
    const under = mine.filter((v) => v.kind === 'under')
    let cue = s.t
    for (const v of mine.filter((v) => v.kind === 'before')) {
      if (s.t - v.t >= 0.5)
        add({ ...v, end: Math.min(v.end, s.t), id: s.id }, { hollow: true, kind: 'before' })
      else {
        cue = Math.min(cue, v.t)
        under.push(v)
      }
    }
    const count = sung.get(s.id) ?? 0
    sung.set(s.id, count + 1)
    const final = s.words?.at(-1)?.t ?? s.t + (s.end - s.t) * 0.6
    const apart: Vocal[] = [],
      replies = mine.filter((v) => v.kind === 'answer')
    replies.forEach((v, i) => {
      const next = replies[i + 1]?.t ?? s.until,
        from = apart.at(-1)?.t ?? final
      if (v.t - from >= 0.3 && next - v.t >= 0.45) apart.push(v)
      else under.push(v)
    })
    const end = Math.min(s.end, apart[0]?.t ?? s.until),
      line = { ...s, end }
    const cut =
      !under.length &&
      !s.aside &&
      !count &&
      ((s.words?.length ?? 0) > 7
        ? r(s.index, 1) < 0.75
        : s.index - plunged > 2 && r(s.index, 1) < taste.plunge * (s.hook ? 1.8 : 1)) &&
      stops(line)
    if (cut) {
      plunged = s.index
      cut.forEach((g, i) => add({ ...g, id: s.id, hook: s.hook }, { step: i, count }))
    } else
      add(line, {
        cue,
        under,
        hollow: !!s.aside,
        count,
        end: Math.min(apart[0]?.t ?? s.until, Math.max(end, ...under.map((v) => v.end))),
      })
    apart.forEach((v, i) =>
      add(
        { ...v, end: Math.min(v.end, apart[i + 1]?.t ?? s.until), id: s.id },
        { hollow: true, kind: 'answer' },
      ),
    )
  }
  if (!shots.length) return shots
  // Before the first line there is only its colour.
  const first = shots[0],
    late = first.cue < 0.25
  shots.unshift({
    blank: true,
    cue: -1,
    end: -1,
    under: [] as Vocal[],
    line: { text: '', t: -1 },
    ground: 0,
    type: 2,
    scene: first.scene,
    live: 'kick',
  } as Shot)
  if (late) first.land = 0.75

  let lastKind = 'pull',
    lastLive = '',
    turns = 0
  shots.forEach((s, i) => {
    s.i = i
    if (!i) return
    const p = shots[i - 1],
      next = shots[i + 1]
    const wants = (x: Shot) => (x?.title ? 2 : x ? ([2, 1, 3][x.scene.colour] ?? 2) : 2)
    const gap = s.cue - p.end,
      long = gap > 1.3
    const pick = (table: Record<string, number>, n: number) => {
      const all = Object.entries(table).filter(([, w]) => w > 0),
        sum = all.reduce((x, [, w]) => x + w, 0)
      let at = r(i, n) * sum
      for (const [k, w] of all) if ((at -= w) <= 0) return k
      return all.at(-1)![0]
    }
    const tone = (from: number, not: number, wish: number, n: number) => {
      const all = isLight(from) ? DARK : LIGHT
      if (all.includes(wish) && wish !== not && r(i, n) < 0.7) return wish
      const rest = all.filter((c) => c !== not)
      return rest[Math.floor(r(i, n + 1) * rest.length)]
    }
    // How the camera gets here.
    let kind
    if (p.blank) kind = 'pull'
    else if (s.sign != null) kind = 'sign'
    else if (p.sign != null) kind = r(i, 20) < 0.5 ? 'roll' : 'dive'
    else if ((s.step ?? 0) > 0) kind = lastKind === 'dive' ? 'roll' : 'dive'
    else if (s.scene.hook && !s.hollow && (s.count ?? 0) > 0 && !long) kind = 'echo'
    else {
      const table: Record<string, number> = {
        dive: taste.dive,
        roll: taste.roll,
        hole: HOLES.test(p.line.text) || p.hollow ? taste.hole : 0,
        pull: long ? 0 : taste.pull * (p.end - p.cue > 3.5 ? 0.35 : 1),
      }
      if (s.kind === 'answer') table.pull = 0
      if (Object.values(table).filter(Boolean).length > 1) table[lastKind] = 0
      kind = pick(table, 20)
    }
    const way: Passage = (s.way = {
      kind,
      copies: [],
      turn: 0,
      pull: kind === 'pull',
      region: kind !== 'hole' ? 'ink' : p.hollow ? 'face' : 'hole',
    })
    // A hollow line floods with ink as the camera goes in, and is ground like any other.
    if (p.hollow && !way.pull && way.region === 'ink') p.floods = true
    if (s.sign != null) way.turn = (i % 2 ? 1 : -1) * (0.12 + 0.2 * r(i, 23))
    else if (kind === 'roll') way.turn = (Math.PI / 2) * (turns++ % 2 ? -1 : 1) * taste.hand
    else way.turn = (r(i, 23) - 0.5) * 2 * taste.tilt * (kind === 'hole' ? 1.8 : 1)
    if (kind === 'pull') {
      // What it pulls out of is a letter's ink, or the empty middle of a hollow one.
      s.type = s.hollow ? tone(p.ground, p.type, -1, 30) : p.ground
      s.ground = s.hollow ? p.ground : tone(s.type, p.type, wants(s), 30)
    } else {
      s.ground = way.region === 'ink' ? p.type : p.ground
      if (kind === 'echo') {
        // Come through copies of the line itself, one more each time it returns.
        const room = clamp((s.cue - p.end + 0.1) / 0.5)
        let n = Math.max(1, Math.min(3, Math.round(room * Math.min(3, 1 + s.count!))))
        // A chorus lands on the light ground whenever a copy more or less can do it.
        if (isLight(s.ground) === !!(n % 2)) n = n > 1 ? n - 1 : room > 0.3 ? 2 : 1
        for (let k = 0; k < n; k++) {
          const type = tone(s.ground, p.ground, k === n - 1 ? wants(s) : -1, 40 + k * 2)
          way.copies.push({ ground: s.ground, type, turn: k === 1 ? (Math.PI / 2) * taste.hand : 0 })
          s.ground = type
        }
      }
      s.type = tone(s.ground, way.region === 'ink' ? p.ground : p.type, next && wants(next), 32)
    }
    lastKind = kind
    // How it lives while it is sung.
    if (kind === 'pull' || kind === 'echo' || s.step != null || !s.line.words || s.title) s.live = 'kick'
    // After a wait the camera has been looking at it for a while, so its words are there already.
    else if (long || p.sign != null) s.live = r(i, 25) < 0.5 ? 'tone' : 'kick'
    else {
      const table: Record<string, number> = {
        tone: 0.4 + taste.live[0],
        seeds: 0.4 + taste.live[1],
        stroke: s.hollow ? 0 : 0.3 + taste.live[2],
      }
      table[lastLive] = 0
      s.live = pick(table, 25)
    }
    lastLive = s.live
    s.style = s.title || s.scene.hook ? 'orbit' : taste.style
    s.align = s.title || s.step != null ? 0.5 : [0, 0.5, 1][Math.floor(r(s.line.id ?? i, 3) * 3)]
    s.high = r(i, 26) < 0.5
    s.inhale = r(i, 27) < 0.5
  })
  // When it leaves. Never before its last word has been heard.
  shots.forEach((s, i) => {
    const next = shots[i + 1]
    if (!next) return
    const land = next.land ?? next.cue,
      gap = Math.max(0, land - s.end)
    // Between two lines it is a quick move. With time to spare it is one long
    // fall, from when the voice stops until the next line.
    const most = mix(next.way.copies.length ? 0.62 : 0.5, Math.min(gap, 3.4), clamp((gap - 0.7) / 0.8))
    const heard = s.line.words?.at(-1)?.t ?? s.cue + (s.end - s.cue) * 0.5
    s.go = Math.min(
      land - 0.1,
      Math.max(land - Math.min(most, Math.max(0.22, gap + 0.14)), heard + 0.14, s.cue + 0.12),
    )
    if (s.blank) s.go = Math.max(0, land - 1.4)
    s.land = land
  })
  // Through a silence it is one even fall, from the last line to the next. The
  // times in between are only a guess until draw() knows how deep each sign is.
  shots.forEach((s, i) => {
    const before = shots[i - 1]
    if (s.sign == null || before.run) return
    let to = i
    while (shots[to + 1].sign != null) to++
    if (shots[to + 1].blank) to--
    const run = {
      from: i - 1,
      to,
      start: Math.max(before.end, before.line.words?.at(-1)?.t ?? 0, before.cue) + 0.14,
      end: shots[to + 1].cue,
    }
    for (let n = run.from; n <= to; n++)
      Object.assign(shots[n], { run, go: n < i ? run.start : shots[n].cue })
  })
  return shots
}
