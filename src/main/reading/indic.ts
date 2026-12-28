// The writing systems of India share one plan: every block has the same letter
// at the same place. So one table reads all of them, the way people type them.
const BLOCKS: Record<string, number> = {
  deva: 0x900,
  beng: 0x980,
  guru: 0xa00,
  gujr: 0xa80,
  taml: 0xb80,
  telu: 0xc00,
  knda: 0xc80,
  mlym: 0xd00,
}
const VOWEL: Record<number, string> = {
  5: 'a',
  6: 'aa',
  7: 'i',
  8: 'ee',
  9: 'u',
  10: 'oo',
  11: 'ri',
  13: 'e',
  14: 'e',
  15: 'e',
  16: 'ai',
  17: 'o',
  18: 'o',
  19: 'o',
  20: 'au',
}
const SIGN: Record<number, string> = {
  0x3e: 'aa',
  0x3f: 'i',
  0x40: 'ee',
  0x41: 'u',
  0x42: 'oo',
  0x43: 'ri',
  0x45: 'e',
  0x46: 'e',
  0x47: 'e',
  0x48: 'ai',
  0x49: 'o',
  0x4a: 'o',
  0x4b: 'o',
  0x4c: 'au',
  0x57: 'au',
}
const SOUND: Record<number, string> =
  'k kh g gh ng ch chh j jh ny t th d dh n t th d dh n n p ph b bh m y r r l l zh v sh sh s h'.split(' ')
const DOTTED: Record<number, string> = {
  0x58: 'q',
  0x59: 'kh',
  0x5a: 'gh',
  0x5b: 'z',
  0x5c: 'd',
  0x5d: 'dh',
  0x5e: 'f',
  0x5f: 'y',
}
const NUKTA: Record<string, string> = { k: 'q', kh: 'kh', g: 'gh', j: 'z', d: 'r', dh: 'rh', ph: 'f', y: 'y' }

// Malayalam the way people type it to each other. Letters in capitals sound
// different next to different ones: T is a d between vowels, and റ്റ is tt.
const MALAYALAM: Record<number, string> = { 9: 'nj', 10: 'T', 14: 'N', 15: 'th', 28: 'R' }
const TYPED: [RegExp, string][] = [
  [/chch/g, 'ch'],
  [/thth/g, 'th'],
  [/ngng/g, 'ng'],
  [/njnj|njch/g, 'nj'],
  [/ngk/g, 'nk'],
  [/NT/g, 'nd'],
  [/nR/g, 'nt'],
  [/RR/g, 'tt'],
  [/mp(?!h)/g, 'mb'],
  [/m(?=[kg])/g, 'n'],
  [/(?<=[aeiou])T(?=[aeiou])/g, 'd'],
]
const shortVowels: Record<string, string> = { aa: 'a', ee: 'i', oo: 'u' }
const typed = (s: string) => TYPED.reduce((s, [from, to]) => s.replace(from, to), s).toLowerCase()

export function indic(word: string, script: string) {
  const base = BLOCKS[script],
    south = ['taml', 'telu', 'knda', 'mlym'].includes(script),
    own = script === 'beng' ? 'o' : 'a'
  // Every written unit as [consonant, vowel, was the vowel written, tail].
  type Unit = [consonant: string, vowel: string, written: boolean, tail: string, cut?: boolean]
  const units: Unit[] = []
  for (const c of word.normalize('NFC')) {
    const at = (c.codePointAt(0) ?? 0) - base,
      last = units.at(-1)
    if (at < 0 || at > 0x7f) {
      if (!/[\u200c\u200d]/.test(c)) units.push([c, '', true, ''])
      continue
    }
    if (at >= 0x15 && at <= 0x39)
      units.push([(script === 'mlym' && MALAYALAM[at - 0x15]) || SOUND[at - 0x15], own, false, ''])
    else if (DOTTED[at] && script !== 'taml') units.push([DOTTED[at], own, false, ''])
    else if (VOWEL[at]) units.push(['', VOWEL[at], true, ''])
    else if (SIGN[at] && last) {
      last[1] = SIGN[at]
      last[2] = true
    } else if (at === 0x4d && last) {
      last[1] = ''
      last[2] = true
      last[4] = true
    } else if (at === 0x3c && last) last[0] = NUKTA[last[0]] ?? last[0]
    else if ((at === 1 || at === 2 || at === 0x70) && last)
      last[3] = script === 'mlym' && at === 2 ? 'm' : 'n'
    else if (at === 3 && last) last[3] = 'h'
    else if (at === 0x71)
      units.push(['+', '', true, '']) // doubles the next one
    else if (at >= 0x66 && at <= 0x6f) units.push([String(at - 0x66), '', true, ''])
    else if (script === 'mlym' && at >= 0x7a)
      units.push([['n', 'n', 'r', 'l', 'l', 'k'][at - 0x7a], '', true, ''])
  }
  // In the north the vowel nobody wrote is mostly not sung either: at the end
  // of a word, and between two full syllables.
  if (!south) {
    const spoken = (u: Unit) => u && u[1] !== ''
    for (let i = units.length - 1; i > 0; i--) {
      const u = units[i]
      if (u[2] || u[3] || !u[0] || units[i - 1][3]) continue
      if (
        i === units.length - 1
          ? spoken(units[i - 1]) || (units[i - 1][0] && i > 1)
          : spoken(units[i - 1]) && spoken(units[i + 1]) && units[i + 1][0]
      )
        u[1] = ''
    }
  }
  let out = ''
  units.forEach(([c, v, , tail, cut], i) => {
    if (c === '+') return
    const end = i === units.length - 1,
      twice = units[i - 1]?.[0] === '+' && c ? c[0] : ''
    // A Malayalam word that is cut short still ends in half a vowel: aanu, athu.
    if (end && cut && script === 'mlym') v = 'u'
    // A long vowel is written short where a word ends: mera, teri, nahin.
    if (end && c && (!tail || v === 'ee')) v = shortVowels[v] ?? v
    out += twice + c + v + (tail === 'n' && /^[pb]|^m/.test(units[i + 1]?.[0] ?? '') ? 'm' : tail)
  })
  return script === 'mlym' ? typed(out) : out
}
