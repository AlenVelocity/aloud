// Korean in Latin letters, the official way: written as it sounds, so what
// happens between two syllables counts. 좋아 is joa and 한국말 is hangungmal.
const FIRST = [
  'g',
  'kk',
  'n',
  'd',
  'tt',
  'r',
  'm',
  'b',
  'pp',
  's',
  'ss',
  '',
  'j',
  'jj',
  'ch',
  'k',
  't',
  'p',
  'h',
]
const VOWEL = [
  'a',
  'ae',
  'ya',
  'yae',
  'eo',
  'e',
  'yeo',
  'ye',
  'o',
  'wa',
  'wae',
  'oe',
  'yo',
  'u',
  'wo',
  'we',
  'wi',
  'yu',
  'eu',
  'ui',
  'i',
]
// Each ending: how it closes a syllable, then what stays and what moves on when a vowel follows.
const LAST = [
  ['', '', ''],
  ['k', '', 'g'],
  ['k', '', 'kk'],
  ['k', 'k', 's'],
  ['n', '', 'n'],
  ['n', 'n', 'j'],
  ['n', '', 'n'],
  ['t', '', 'd'],
  ['l', '', 'r'],
  ['k', 'l', 'g'],
  ['m', 'l', 'm'],
  ['l', 'l', 'b'],
  ['l', 'l', 's'],
  ['l', 'l', 't'],
  ['p', 'l', 'p'],
  ['l', '', 'r'],
  ['m', '', 'm'],
  ['p', '', 'b'],
  ['p', 'p', 's'],
  ['t', '', 's'],
  ['t', '', 'ss'],
  ['ng', 'ng', ''],
  ['t', '', 'j'],
  ['t', '', 'ch'],
  ['k', '', 'k'],
  ['t', '', 't'],
  ['p', '', 'p'],
  ['t', '', ''],
]
const BREATH = new Set([6, 15, 27]) // ㄶ ㅀ ㅎ
const strong: Record<string, string> = { g: 'k', d: 't', j: 'ch', b: 'p' }

const nasal: Record<string, string> = { k: 'ng', t: 'n', p: 'm' }
const beforeR: Record<string, string> = { ...nasal, n: 'l' }
export function hangul(word: string) {
  const all: ({ l: number; v: number; t: number } | { raw: string })[] = [...word].map((c) => {
    const n = c.charCodeAt(0) - 0xac00
    return n >= 0 && n < 11172
      ? { l: Math.floor(n / 588), v: Math.floor((n % 588) / 28), t: n % 28 }
      : { raw: c }
  })
  let out = '',
    carry: string | null = null
  all.forEach((s, i) => {
    if ('raw' in s) {
      out += s.raw
      carry = null
      return
    }
    const next = all[i + 1],
      [close, stay, move] = LAST[s.t]
    out += (carry ?? FIRST[s.l]) + VOWEL[s.v]
    carry = null
    if (!next || 'raw' in next) {
      out += close
      return
    }
    const to = FIRST[next.l],
      soft = next.v === 20 // 이
    if (to === '') {
      out += stay
      carry = s.t === 21 ? '' : soft && move === 'd' ? 'j' : soft && move === 't' ? 'ch' : move
    } else if (BREATH.has(s.t) && (strong[to] || to === 's')) {
      out += s.t === 27 ? '' : close
      carry = to === 's' ? 's' : strong[to]
    } else if (to === 'h' && 'kpt'.includes(close) && close) {
      const heavy = move === 'j' ? 'ch' : close
      out += stay
      carry = soft && (move === 'd' || move === 't') ? 'ch' : heavy
    } else if (to === 'n' || to === 'm') {
      out += nasal[close] ?? close
      carry = close === 'l' && to === 'n' ? 'l' : to
    } else if (to === 'r') {
      out += beforeR[close] ?? close
      carry = close === 'l' || close === 'n' ? 'l' : close ? 'n' : 'r'
    } else out += close
  })
  return out
}
