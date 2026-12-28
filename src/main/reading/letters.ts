// Alphabets, letter by letter: Cyrillic and Greek.
const table = (s: string): Record<string, string> =>
  Object.fromEntries(
    s
      .trim()
      .split(/\s+/)
      .map((p) => {
        const [a, b = ''] = p.split('=')
        return [a, b]
      }),
  )
const RU = table(
  'а=a б=b в=v г=g д=d е=e ё=yo ж=zh з=z и=i й=y к=k л=l м=m н=n о=o п=p р=r с=s т=t у=u ф=f х=kh ц=ts ч=ch ш=sh щ=shch ъ= ы=y ь= э=e ю=yu я=ya',
)
const CYRILLIC: Record<string, Record<string, string>> = {
  ru: RU,
  uk: { ...RU, ...table('г=h ґ=g е=e є=ye и=y і=i ї=yi й=y щ=shch') },
  be: { ...RU, ...table('г=h і=i ў=w') },
  bg: { ...RU, ...table('х=h щ=sht ъ=a ь=y') },
  sr: { ...RU, ...table('х=h ц=c ч=č ш=š ж=ž ђ=đ ћ=ć љ=lj њ=nj џ=dž ј=j ѓ=ǵ ќ=ḱ ѕ=dz') },
  kk: { ...RU, ...table('ә=ä ғ=gh қ=q ң=ng ө=ö ұ=u ү=ü һ=h і=i ҙ=dh ҡ=q ҫ=th') },
}
/** Which language the Cyrillic of a whole song is in, by the letters only that one has. */
export function slavic(text: string) {
  const has = (re: RegExp) => (text.toLowerCase().match(re) || []).length
  if (has(/[ђћљњџјѓќѕ]/g) > 1) return 'sr'
  if (has(/[әғқңөұүһҙҡҫ]/g) > 1) return 'kk'
  if (has(/ў/g)) return 'be'
  if (has(/[ґєії]/g) > 1) return 'uk'
  return has(/[ыэё]/g) || has(/ъ/g) < 3 ? 'ru' : 'bg'
}
const cased = (from: string, to: string | undefined) =>
  !to || from === from.toLowerCase() ? to : to[0].toUpperCase() + to.slice(1)

export function cyrillic(word: string, lang = 'ru') {
  const map = CYRILLIC[lang]
  let out = ''
  for (const [i, c] of [...word].entries()) {
    const low = c.toLowerCase(),
      before = word[i - 1]?.toLowerCase()
    // Russian е opens with a y at the start of a word and after a vowel.
    const to =
      low === 'е' && (lang === 'ru' || lang === 'be') && (!before || /[аеёиоуыэюяъь'’-]/.test(before))
        ? 'ye'
        : map[low]
    out += to === undefined ? c : cased(c, to)
  }
  return out.length > 2 && word === word.toUpperCase() && word !== word.toLowerCase()
    ? out.toUpperCase()
    : out
}

const GREEK = table(
  'α=a β=v γ=g δ=d ε=e ζ=z η=i θ=th ι=i κ=k λ=l μ=m ν=n ξ=x ο=o π=p ρ=r σ=s ς=s τ=t υ=y φ=f χ=ch ψ=ps ω=o',
)
const PAIRS = table('ου=ou αι=ai ει=ei οι=oi υι=yi γγ=ng γκ=gk γξ=nx γχ=nch')
export function greek(word: string) {
  // ϊ and άι are two sounds, so the marks matter before they are taken off.
  const apart = word
    .normalize('NFD')
    .replace(/([αεο])\u0301([ιυ])(?!\u0301)/gi, '$1|$2')
    .replace(/([ιυ])\u0308/gi, '|$1')
  const s = apart.replace(/[\u0300-\u036f]/g, '')
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i],
      low = c.toLowerCase(),
      pair = low + (s[i + 1]?.toLowerCase() ?? '')
    if (c === '|') continue
    if (/^[αεη]υ$/.test(pair)) {
      out += cased(c, GREEK[low]) + (/[θκξπσςτφχψ]/i.test(s[i + 2] ?? 'σ') ? 'f' : 'v')
      i++
    } else if (pair === 'μπ') {
      out += cased(c, i && s[i + 2] ? 'mp' : 'b')
      i++
    } else if (PAIRS[pair]) {
      out += cased(c, PAIRS[pair])
      i++
    } else out += GREEK[low] === undefined ? c : cased(c, GREEK[low])
  }
  return out.normalize('NFC')
}
