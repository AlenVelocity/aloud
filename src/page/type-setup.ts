import type { TextLine } from '../shared/lyrics.js'
import { Parser } from '/lib/budoux/parser.js'
import { model as ja } from '/lib/budoux/data/models/ja.js'
import { model as hans } from '/lib/budoux/data/models/zh-hans.js'
import { model as hant } from '/lib/budoux/data/models/zh-hant.js'
import { model as thai } from '/lib/budoux/data/models/th.js'
import { setPhrases, setTongue, filesFor } from '/stage/index.js'
import { scriptIn, scriptOf, isVietnamese } from '/shared/script.js'

const FACES: Record<string, [family: string, weight: string]> = {
  anton: ['Anton', '400'],
  'anton-ext': ['Anton Extended', '400'],
  'anton-vi': ['Anton Vietnamese', '400'],
  'dm-sans': ['DM Sans', '100 1000'],
  'dm-sans-ext': ['DM Extended', '100 1000'],
  'noto-jp': ['Noto JP', '650'],
  'noto-kr': ['Noto KR', '700'],
  'noto-sc': ['Noto SC', '700'],
  noto: ['Noto Sans', '400 900'],
  sofia: ['Sofia Sans', '1 1000'],
  'sofia-tall': ['Sofia Tall', '400'],
  'noto-arabic': ['Noto Arabic', '700'],
  'noto-hebrew': ['Noto Hebrew', '700'],
  'noto-thai': ['Noto Thai', '700'],
  'noto-devanagari': ['Noto Devanagari', '700'],
}
const loading = new Map<string, Promise<void>>(),
  here = new Set<string>()
function load(file: string) {
  if (!loading.has(file)) {
    const [family, weight] = FACES[file]
    loading.set(
      file,
      new FontFace(family, `url(/fonts/${file}.woff2)`, { weight })
        .load()
        .then((f) => {
          document.fonts.add(f)
          here.add(file)
        })
        // The system has a face for nearly everything, so a missing file only looks different.
        .catch(() => {
          here.add(file)
        }),
    )
  }
  return loading.get(file)
}

export async function typeReady() {
  const parsers: Record<string, Parser> = {},
    parser = (id: string, model: ConstructorParameters<typeof Parser>[0]) =>
      (parsers[id] ??= new Parser(model))
  setPhrases((s: string, tongue: string) => {
    const script = scriptIn(s)
    if (script === 'thai') return parser('thai', thai).parse(s)
    if (script === 'zh' && tongue === 'zh')
      return /[們這個說愛會時來對為無過還沒開後裡麼樣聽見誰讓從]/.test(s)
        ? parser('hant', hant).parse(s)
        : parser('hans', hans).parse(s)
    return script === 'ja' || script === 'zh' ? parser('ja', ja).parse(s) : null
  })
  await Promise.all(['anton', 'anton-ext', 'dm-sans', 'dm-sans-ext', 'noto-jp'].map(load))
}

/** What to set these lines in. Pinyin and Vietnamese carry marks that most Latin faces don't have. */
function tongueFor(lines: TextLine[]) {
  const { id } = scriptOf(lines)
  if (id !== 'latn') return id
  const texts = lines.map((l) => l.text),
    some = (f: (text: string) => boolean) => texts.filter(f).length >= Math.min(3, texts.length || 1)
  if (some(isVietnamese) || some((t) => /[ǎǐǒǔǚǜěāīūō]/i.test(t) && /[ǎǐǒǔǚǜ]/i.test(t))) return 'marks'
  return some((t) => /[ğış]/.test(t)) ? 'tr' : 'latn'
}
/**
 * Sets the typefaces for a song, and gives back what they are for setTongue().
 * fonts is there only if some of them have to be fetched first.
 */
export function speak(lines: TextLine[], title: string) {
  const tongue = tongueFor(lines.length ? lines : [{ text: title }])
  setTongue(tongue)
  const all = new Set([tongue, ...lines.map((l) => scriptIn(l.text)), scriptIn(title)])
  const missing = [...new Set([...all].filter((id) => id != null).flatMap(filesFor))].filter(
    (f) => !here.has(f),
  )
  return { tongue, fonts: missing.length ? Promise.all(missing.map(load)) : null }
}
