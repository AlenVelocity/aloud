import type { LookRecord, RendererId } from './types.js'
import { rand } from './kit.js'

export interface Shot {
  t: number
  id: RendererId
}
type Available = (id: RendererId) => boolean
// Auto. Casts one look for a song, a second for its hooks, and a picture for
// the breaks where nobody sings. The same song always gets the same cut.

const LEADS: RendererId[] = ['prism', 'dive', 'trails', 'liquid', 'stretch', 'dust', 'inkwell', 'paper']
const SOUNDS: RendererId[] = ['melt', 'melt', 'iris', 'slipstream', 'silk']
const minimumShotSeconds = 9

/** A picture for a song without words. */
export function picture(seed: number, can: Available = () => true): RendererId | null {
  const list = SOUNDS.filter(can)
  return list[Math.floor(rand(seed, 301) * list.length)] ?? null
}

/** [{ t, id }] in order. Cuts only fall on the first word of a line. */
export function cast(record: LookRecord, can: Available = () => true) {
  const { seed, scenes, pace } = record,
    words = LEADS.filter(can)
  const sung = scenes.filter((s) => !s.title)
  if (!sung.length || !words.length) {
    const id = picture(seed, can) ?? words[0]
    return id ? [{ t: 0, id }] : []
  }
  // Fast songs suit the looks that move from word to word, slow ones those that take their time.
  const suits = (id: RendererId) =>
    (
      ({
        stretch: pace < 3 ? 1.5 : 0.6,
        dust: pace > 3 ? 1.4 : 0.7,
        liquid: pace > 2.6 ? 1.3 : 0.8,
        dive: 1.6,
        inkwell: 1.5,
        prism: 1.35,
        trails: 1.2,
      }) as Partial<Record<RendererId, number>>
    )[id] ?? 1
  const order = words
    .map((id, i) => ({ id, score: rand(seed, 311 + i) ** (1 / suits(id)) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.id)
  const [verse, hook = verse, third = verse] = order,
    screen = picture(seed, can)
  const shots: Shot[] = []
  let i = 0
  const put = (t: number, id: RendererId) => {
    if (shots.at(-1)?.id !== id) shots.push({ t, id })
  }
  while (i < scenes.length) {
    const s = scenes[i]
    // The name of the song goes up in the look that is about to sing it.
    if (s.title) {
      const long = s.until - s.t
      if (i && screen && long > minimumShotSeconds + 3) {
        put(s.t, screen)
        if (scenes[i + 1]) put(scenes[i + 1].t, verse)
      } else if (!i) put(s.t, verse)
      i++
      continue
    }
    let j = i
    while (scenes[j + 1] && !scenes[j + 1].title && scenes[j + 1].hook === s.hook) j++
    const end = scenes[j].until,
      turn = s.t / record.dur
    // Only a stretch that lasts gets its own look. The last third may bring in another.
    const want = s.hook ? hook : turn > 0.62 && s.section % 3 === 0 ? third : verse
    if (!shots.length || (end - s.t >= minimumShotSeconds && s.t - shots.at(-1)!.t >= minimumShotSeconds))
      put(s.t, want)
    i = j + 1
  }
  if (shots[0]?.t > 0) shots[0].t = 0
  return shots
}

export function shotAt(shots: readonly { t: number }[], t: number) {
  let i = 0
  while (i + 1 < shots.length && shots[i + 1].t <= t) i++
  return i
}
