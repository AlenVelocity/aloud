// One line, spelled out: a list of [text, from, to, joined], where from and to
// are the letters of the line that it stands for, and joined says it is the
// next syllable of the same word. The song's language decides how
// characters are read, because 今日 is kyou in one song and jīnrì in another.
import { scriptIn } from '../../shared/script.js'
import { romaji, spell } from './ja.js'
import { hangul } from './ko.js'
import { cyrillic, greek } from './letters.js'
import { indic } from './indic.js'
import { simplified } from './simplified.js'

const known = {}, words = new Intl.Segmenter('zh', { granularity: 'word' })
export const teach = (lang, f) => { known[lang] = f }

const RUNS = /[\p{Script=Han}々]+|\p{Script=Hangul}+|[\p{Script=Cyrillic}'’-]*\p{Script=Cyrillic}[\p{Script=Cyrillic}\u0301-]*|[\p{Script=Greek}\u0300-\u036f]+|[^\p{Script=Han}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Greek}]+/gu
const plain = s => s.normalize('NFKC').replace(/[，、]/g, ',').replace(/。/g, '.').replace(/[「『《〈]/g, '“').replace(/[」』》〉]/g, '”').replace(/[~〜～]/g, '~').replace(/[·・]/g, ' ')

// One written word. Characters are a syllable each, so they stand apart. Everything else stays together.
function word(text, from, characters, lang, out) {
  let at = from, last = null, han = false
  const add = (said, length, apart) => {
    if (said && last && !(apart && !/[“¿¡]$/.test(last[0]))) { last[0] += said; last[2] = at + length }
    else if (said) out.push(last = [said, at, at + length])
    at += length
  }
  for (const [run] of text.matchAll(RUNS)) {
    const script = scriptIn(run)
    if (script === 'zh') for (const c of run) {
      const { sound = c, inside } = characters[at] ?? {}
      add(sound, c.length, true)
      // Xī'ān, or it would be read as xian.
      if (inside && last[0] === sound) { last[3] = true; if (/^[aoeāáǎàōóǒòēéěè]/.test(sound)) last[0] = "'" + sound }
    }
    else {
      const said = script === 'ko' ? hangul(run) : script === 'cyrl' ? cyrillic(run, lang.split('-')[1]) : script === 'grek' ? greek(run) : script && indicOf(run, script) || plain(run)
      add(said, run.length, han && /^[\p{L}\p{N}]/u.test(said))
    }
    han = script === 'zh'
  }
}
const INDIC = /[\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\u200c\u200d]+/gu
const indicOf = (run, script) => /^(deva|beng|guru|gujr|taml|telu|knda|mlym)$/.test(script) ? run.replace(INDIC, w => indic(w, script)).replace(/[।॥]/g, '.') : ''

function phrase(text, from, lang) {
  const out = []
  if (!/[\p{L}\p{N}]/u.test(text)) return out
  if (known.ja && lang === 'ja' && !/\p{Script=Hangul}/u.test(text)) return romaji(known.ja(text)).map(w => [w.text, from + w.from, from + w.to])
  // Which way a character is read depends on the ones around it, so the whole phrase is looked up at once.
  const list = known[lang] && /\p{Script=Han}/u.test(text) ? known[lang](lang === 'zh' ? simplified(text) : text) : null, characters = {}
  if (list) {
    // Pinyin is written a word at a time. Jyutping isn't.
    const starts = new Set([...words.segment(text)].map(w => from + w.index))
    let at = from, before = false
    for (const [i, c] of [...text].entries()) {
      const han = /\p{Script=Han}/u.test(c)
      if (han) characters[at] = { sound: list[i] || c, inside: lang === 'zh' && before && !starts.has(at) }
      before = han
      at += c.length
    }
  }
  for (const m of text.matchAll(/\S+/g)) word(m[0], from + m.index, characters, lang, out)
  for (const w of out) w[0] = w[0].replace(/[“”]/g, '"').replace(/[;\u037e]$/, lang === 'grek' ? '?' : ';')
  return out
}

export function read(line, lang) {
  if (!scriptIn(line)) return null
  const out = []
  let from = 0, open = false
  // Brackets hold a second voice, so nothing is read across one. 運命(さだめ) is one word and its reading.
  for (const m of line.matchAll(/([\p{Script=Han}々]+)[(（]([ぁ-ゖァ-ヺー]+)[)）]|[()（）]|$/gu)) {
    const part = phrase(line.slice(from, m.index), from, lang)
    if (open && part.length) { part[0][0] = '(' + part[0][0]; part[0][1]--; open = false }
    out.push(...part)
    if (m[1]) out.push([spell(m[2]), m.index, m.index + m[0].length])
    else if (/[(（]/.test(m[0])) open = true
    else if (m[0]) { if (open) open = false; else if (out.length) { out.at(-1)[0] += ')'; out.at(-1)[2]++ } }
    from = m.index + m[0].length
  }
  return out.length && !scriptIn(out.map(w => w[0]).join('')) ? out : null
}
