// The typefaces. The app loads each one whole. The page only carries the
// letters it shows (tools/languages.mts), and only once they are wanted.
import { setPhrases, setTongue, filesFor } from '../../src/stage/faces.js'
import { scriptOf, scriptIn, isVietnamese } from '../../src/shared/script.js'
import { languages } from './languages.js'

const FACES: Record<string, [family: string, weight: string, url: URL]> = {
  'anton-ext': ['Anton Extended', '400', new URL('../../fonts/anton-ext.woff2', import.meta.url)],
  'dm-sans-ext': ['DM Extended', '100 1000', new URL('../../fonts/dm-sans-ext.woff2', import.meta.url)],
  'noto-jp': ['Noto JP', '650', new URL('../fonts/noto-jp.woff2', import.meta.url)],
  'noto-kr': ['Noto KR', '700', new URL('../fonts/noto-kr.woff2', import.meta.url)],
  'noto-sc': ['Noto SC', '700', new URL('../fonts/noto-sc.woff2', import.meta.url)],
  'noto-arabic': ['Noto Arabic', '700', new URL('../fonts/noto-arabic.woff2', import.meta.url)],
  'noto-devanagari': ['Noto Devanagari', '700', new URL('../fonts/noto-devanagari.woff2', import.meta.url)],
  sofia: ['Sofia Sans', '1 1000', new URL('../fonts/sofia.woff2', import.meta.url)],
  'sofia-tall': ['Sofia Tall', '400', new URL('../fonts/sofia-tall.woff2', import.meta.url)],
  noto: ['Noto Sans', '400 900', new URL('../fonts/noto.woff2', import.meta.url)],
  'anton-vi': ['Anton Vietnamese', '400', new URL('../../fonts/anton-vi.woff2', import.meta.url)],
}
const loading = new Map<string, Promise<void>>()
function load(file: string) {
  if (!FACES[file]) return null
  if (!loading.has(file)) {
    const [family, weight, url] = FACES[file]
    // The system has a face for nearly everything, so a missing file only looks different.
    loading.set(
      file,
      new FontFace(family, `url(${url.href})`, { weight })
        .load()
        .then((f) => {
          document.fonts.add(f)
        })
        .catch(() => {}),
    )
  }
  return loading.get(file)
}

const phrases = new Map(languages.flatMap((l) => Object.entries(l.phrases || {})))
setPhrases((s: string) => phrases.get(s) ?? null)
// These two are the page's own as well, so style.css has them.
export const latin = () =>
  Promise.all(['400 20px Anton', '700 20px "DM Sans"'].map((f) => document.fonts.load(f).catch(() => {})))

/** What a line is written in, and a promise for its typefaces. */
export function typeFor(text: string) {
  const { id } = scriptOf([{ text }])
  const tongue =
    id !== 'latn'
      ? id
      : isVietnamese(text) || /[ǎǐǒǔǚǜ]/i.test(text)
        ? 'marks'
        : /[ğış]/.test(text)
          ? 'tr'
          : 'latn'
  const files = [...new Set([tongue, scriptIn(text)].filter((id) => id != null).flatMap(filesFor))]
  if (/[\u0100-\u024f\u1e00-\u1eff]/.test(text)) files.push('anton-ext', 'dm-sans-ext')
  return { tongue, ready: Promise.all([latin(), ...files.map(load)]) }
}
export { setTongue }
