// The typefaces a song is set in, and where its lines may break. Both depend on
// the language, and a song has one: 今日 is drawn, cut and read differently in
// Japanese and in Chinese. Set it before anything is measured.
import { isUnspaced, isRTL } from '../shared/script.js'

const LATIN = '"DM Sans", "DM Extended"',
  ANTON = '"Anton", "Anton Extended"'
const SYSTEM =
  '"Noto JP", "Noto KR", "Noto SC", "Noto Arabic", "Noto Hebrew", "Noto Thai", "Noto Devanagari", "Hiragino Sans", "Yu Gothic", "PingFang SC", "Microsoft YaHei", "Apple SD Gothic Neo", "Malgun Gothic", "Segoe UI", "Nirmala UI", "Leelawadee UI", sans-serif'
// [the files it needs, the broad face, the tall one]
type Faces = [files: string[], broad: string, tall: string]
const own = (file: string, name: string): Faces => [
  [file],
  `${LATIN}, "${name}", ${SYSTEM}`,
  `${ANTON}, "${name}", ${SYSTEM}`,
]
const SETS: Record<string, Faces> = {
  latn: [[], `${LATIN}, ${SYSTEM}`, `${ANTON}, ${LATIN}, ${SYSTEM}`],
  // A letter from another typeface in the middle of a word shows, so these leave DM Sans altogether.
  marks: [
    ['noto', 'anton-vi'],
    `"Noto Sans", ${SYSTEM}`,
    `${ANTON}, "Anton Vietnamese", "Noto Sans", ${SYSTEM}`,
  ],
  cyrl: [
    ['sofia', 'sofia-tall', 'noto'],
    `"Sofia Sans", "Noto Sans", ${SYSTEM}`,
    `"Sofia Tall", "Noto Sans", ${SYSTEM}`,
  ],
  ko: own('noto-kr', 'Noto KR'),
  zh: own('noto-sc', 'Noto SC'),
  arab: own('noto-arabic', 'Noto Arabic'),
  hebr: own('noto-hebrew', 'Noto Hebrew'),
  thai: own('noto-thai', 'Noto Thai'),
  deva: own('noto-devanagari', 'Noto Devanagari'),
}
SETS.grek = SETS.cyrl
const setOf = (id: string) => SETS[id] ?? SETS.latn

export let FACE = SETS.latn[1],
  TALL = SETS.latn[2],
  tongue = 'latn'
export const filesFor = (id: string) => setOf(id)[0]
export function setTongue(id = 'latn') {
  tongue = id
  ;[, FACE, TALL] = setOf(id)
}

const PINYIN = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i
/** The broad face for one text. Pinyin takes all of its letters from the Chinese face, marks and all. */
export const faceFor = (text: string) =>
  tongue === 'zh' && PINYIN.test(text) ? `"Noto SC", ${SYSTEM}` : FACE

const SOLID =
  /[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]|[ー々]/u
/** Set in square or joined letters, which have no tall face, no capitals and no room to be tightened. */
export const isSolid = (text: string) => SOLID.test(text)
const locale = () => (tongue === 'grek' ? 'el' : tongue === 'tr' ? 'tr' : undefined)
export const capitals = (text: string) => text.toLocaleUpperCase(locale())

/** A word on its own doesn't know which way its line runs. This keeps the question mark on the correct side of it. */
export const upright = (text: string) => (isRTL(text) ? `\u200f${text}\u200f` : text)

// Where the phrases of a line without spaces start.
type PhraseParser = (text: string, tongue: string) => string[] | null | undefined
let phrases: PhraseParser | null = null
const words = new Intl.Segmenter('ja', { granularity: 'word' })
/** f(text, tongue) cuts a line into phrases, or gives null for a language it doesn't know. */
export const setPhrases = (f: PhraseParser | null) => {
  phrases = f
}
export function cutPhrases(s: string) {
  const known = phrases?.(s, tongue)
  if (known) return known
  const out = []
  for (const { segment } of words.segment(s))
    if (out.length && !/[\p{L}\p{N}]/u.test(segment)) out[out.length - 1] += segment
    else out.push(segment)
  return out
}
export function phraseStarts(s: string) {
  if (!phrases) return null
  let at = 0
  return new Set(cutPhrases(s).map((p) => (at += p.length) - p.length))
}
export { isUnspaced }
