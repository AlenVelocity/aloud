import type { Lyrics } from '../../shared/lyrics.js'
import type { FrameOptions, LookRecord, Scene, Vocal } from './types.js'
import { diveHolds } from './dive-holds.js'

// Some lines of a song, and nothing of the ones around them. Dive keeps the next line inside this one, and Stretch
// the last ones under it, so cutting the time alone would show both.

const leastLeadInSeconds = 0.2
const leastTailSeconds = 0.35
const mostTailSeconds = 0.8

export interface Passage {
  /** Its scene in the whole song. */
  index: number
  text: string
  replies: string[]
  t: number
  end: number
  /** Whether a part of the song begins here. */
  opens: boolean
}

const voicesOf = (record: LookRecord, { index }: Scene) => record.vocals.filter((v) => v.of === index)

/** The lines somebody can choose from, with whoever sings along in them. */
export function passages(record: LookRecord): Passage[] {
  let section = -1
  return record.scenes
    .filter((scene) => !scene.title)
    .map((scene) => {
      const voices = voicesOf(record, scene),
        opens = scene.section !== section
      section = scene.section
      return {
        index: scene.index,
        text: scene.text,
        replies: voices.map((v) => v.text),
        t: Math.min(scene.t, ...voices.map((v) => v.t)),
        end: Math.max(scene.end, ...voices.map((v) => v.end)),
        opens,
      }
    })
}

/**
 * When a clip of these lines begins and ends. a and b are places in the list, not scenes.
 * It begins on a whole second of the recording, which is nudge later than the lyrics. Whoever adds the song somewhere
 * else can only pick whole ones there.
 */
export function span(list: Passage[], a: number, b: number, nudge = 0) {
  const end = Math.max(...list.slice(a, b + 1).map((p) => p.end)),
    next = list[b + 1]?.t ?? Infinity
  return {
    from: Math.max(0, Math.floor(list[a].t + nudge - leastLeadInSeconds)) - nudge,
    to: end + Math.min(mostTailSeconds, Math.max(leastTailSeconds, next - end)),
  }
}

/** As much of a to b as fits, holding on to a. */
export function reach(list: Passage[], a: number, b: number, longest: number, nudge = 0): [number, number] {
  const step = Math.sign(b - a)
  let at = a
  while (at !== b) {
    const further = at + step,
      { from, to } = span(list, Math.min(a, further), Math.max(a, further), nudge)
    if (to - from > longest) break
    at = further
  }
  return [Math.min(a, at), Math.max(a, at)]
}

/** The record of these scenes only. They keep their colours and their place in the song. */
export function excerpt(
  record: LookRecord,
  lyrics: Lyrics | null | undefined,
  first: number,
  last: number,
  to: number,
): LookRecord {
  const scenes = record.scenes.slice(first, last + 1).map((scene, index, all) => ({
    ...scene,
    index,
    until: index === all.length - 1 ? to : scene.until,
  }))
  const vocals = record.vocals
    .filter((v): v is Vocal & { of: number } => v.of !== null && v.of >= first && v.of <= last)
    .map((v) => ({ ...v, of: v.of - first }))
  const part: LookRecord = { ...record, scenes, vocals, dur: to }
  // Dive takes another way through fewer lines, so the held notes of the whole song would be in the wrong places.
  part.diveHolds = lyrics?.kind === 'timed' ? diveHolds(part, lyrics) : undefined
  return part
}

/** Where the type goes. Nothing has to stay clear of any controls, but a phone lays its own over the top and the foot. */
export function framing(w: number, h: number): Required<Pick<FrameOptions, 'box' | 'fill'>> {
  const tall = h > w,
    [top, foot] = tall ? [0.1, 0.17] : [0.09, 0.09]
  return { box: { x: w * 0.07, y: h * top, w: w * 0.86, h: h * (1 - top - foot) }, fill: tall }
}
