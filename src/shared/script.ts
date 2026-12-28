// Which writing a text is in. It decides which record of a song is the
// original, which typeface it gets, how it is cut into words, which way it
// runs and how it is spelled out in Latin letters.
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  HAN = /\p{Script=Han}/u
const OTHERS: [string, RegExp][] = Object.entries({
  ko: 'Hangul',
  cyrl: 'Cyrillic',
  grek: 'Greek',
  arab: 'Arabic',
  hebr: 'Hebrew',
  thai: 'Thai',
  deva: 'Devanagari',
  beng: 'Bengali',
  guru: 'Gurmukhi',
  gujr: 'Gujarati',
  taml: 'Tamil',
  telu: 'Telugu',
  knda: 'Kannada',
  mlym: 'Malayalam',
  sinh: 'Sinhala',
  laoo: 'Lao',
  khmr: 'Khmer',
  mymr: 'Myanmar',
  geor: 'Georgian',
  armn: 'Armenian',
  ethi: 'Ethiopic',
  tibt: 'Tibetan',
}).map(([id, name]) => [id, new RegExp(`\\p{Script=${name}}`, 'u')])
const FOREIGN = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u

/** ja, ko, zh, cyrl… for one text, or null when it is all Latin letters. Characters alone count as zh. */
export function scriptIn(text: string) {
  if (!FOREIGN.test(text)) return null
  if (KANA.test(text)) return 'ja'
  for (const [id, re] of OTHERS) if (re.test(text)) return id
  return HAN.test(text) ? 'zh' : null
}

/** The writing of a whole song: { id, share, second }. A few foreign words don't make it foreign. */
export function scriptOf(lines: readonly (string | { text: string })[]) {
  const minimumKanaShare = 0.1
  const minimumForeignLines = 3
  const minimumForeignShare = 0.08
  const n: Record<string, number> = {},
    texts = lines.map((l) => (typeof l === 'string' ? l : l.text))
  for (const t of texts) {
    const s = scriptIn(t)
    if (s) n[s] = (n[s] || 0) + 1
  }
  // A Japanese song has lines of nothing but characters too.
  if (n.zh && n.ja && n.ja >= (n.ja + n.zh) * minimumKanaShare) {
    n.ja += n.zh
    delete n.zh
  }
  const [first, second] = Object.entries(n).sort((a, b) => b[1] - a[1]),
    all = texts.length || 1
  if (!first || first[1] < Math.min(minimumForeignLines, all) || first[1] / all < minimumForeignShare)
    return { id: 'latn', share: 0, second: 0 }
  return { id: first[0], share: first[1] / all, second: (second?.[1] ?? 0) / all }
}

const NAMES: Record<string, string> = {
  japanese: 'ja',
  japan: 'ja',
  jap: 'ja',
  jp: 'ja',
  jpn: 'ja',
  korean: 'ko',
  korea: 'ko',
  kor: 'ko',
  kr: 'ko',
  chinese: 'zh',
  china: 'zh',
  mandarin: 'zh',
  cantonese: 'zh',
  chn: 'zh',
  cn: 'zh',
  ch: 'zh',
  russian: 'cyrl',
  thai: 'thai',
  english: 'latn',
  eng: 'latn',
  en: 'latn',
  spanish: 'latn',
  french: 'latn',
  italian: 'latn',
  german: 'latn',
  portuguese: 'latn',
}
const NATIVE: [RegExp, string][] = [
  [/日本語|日文|일본어/, 'ja'],
  [/한국어|한글|韓国語|韩语|韓語|韩文/, 'ko'],
  [/中文|中国語|国语|國語|普通话|华语|華語|粤语|粵語|중국어/, 'zh'],
  [/英語|英文|영어/, 'latn'],
]
/** The language a title says it is sung in: "-Japanese ver.-" is ja. Null when it doesn't say. */
export function sungIn(title = '') {
  for (const m of title.matchAll(/([a-z]+)\.?\s*(?:ver\b|version|lyrics)/gi)) {
    const id = NAMES[m[1].toLowerCase()]
    if (id) return id
  }
  return NATIVE.find(([re]) => re.test(title))?.[1] ?? null
}

const WRITES: Record<string, string> = {
  ja: 'ja',
  ko: 'ko',
  zh: 'zh',
  yue: 'zh',
  ru: 'cyrl',
  uk: 'cyrl',
  be: 'cyrl',
  bg: 'cyrl',
  mk: 'cyrl',
  kk: 'cyrl',
  mn: 'cyrl',
  el: 'grek',
  ar: 'arab',
  fa: 'arab',
  ur: 'arab',
  he: 'hebr',
  yi: 'hebr',
  th: 'thai',
  hi: 'deva',
  mr: 'deva',
  ne: 'deva',
  bn: 'beng',
  pa: 'guru',
  gu: 'gujr',
  ta: 'taml',
  te: 'telu',
  kn: 'knda',
  ml: 'mlym',
  si: 'sinh',
  lo: 'laoo',
  km: 'khmr',
  my: 'mymr',
  ka: 'geor',
  hy: 'armn',
  am: 'ethi',
  bo: 'tibt',
}
/** What a language code like ko or zh-Hans is written in. */
export const writes = (code?: string | null) =>
  !code || /^(und|mul|zxx)/i.test(code) ? null : (WRITES[code.toLowerCase().split(/[-_]/)[0]] ?? 'latn')

export const isRTL = (text: string) => /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text)
/** Letters that join or stack. Cut one of these words into letters and it stops being a word. */
export const isJoined = (text: string) =>
  /[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u.test(
    text,
  )
/** Written without spaces, so somebody has to know where the words are. */
export const isUnspaced = (text: string) =>
  /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(
    text,
  )
export const isVietnamese = (text: string) =>
  /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text.normalize('NFC'))

/** About how long one letter takes to sing, for a line nobody timed. */
export const slow = (text: string) => {
  const s = scriptIn(text)
  return s === 'ja' || s === 'zh' ? 0.32 : s === 'ko' ? 0.24 : 0.13
}
