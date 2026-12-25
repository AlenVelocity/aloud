// Loads the bundled type before anything is measured.
import { Parser } from '/lib/budoux/parser.js'
import { model } from '/lib/budoux/data/models/ja.js'
import { setPhrases, forget } from '/stage/fold/type.js'
const FACES = ['plain', 'round', 'slow', 'loud', 'other', 'plain-ja', 'round-ja', 'slow-ja', 'loud-ja', 'other-ja', 'plain-ja-column', 'round-ja-column', 'slow-ja-column', 'loud-ja-column', 'other-ja-column']
let ready
export const typeReady = () => (ready ??= (async () => {
  const p = new Parser(model); setPhrases(s => p.parse(s))
  await Promise.all(FACES.map(async n => {
    // the round Latin font has a few kana of its own, which would clash with its Japanese partner
    const f = new FontFace(n, `url(/fonts/${n}.woff2)`, n === 'round' ? { unicodeRange: 'U+0-2FF, U+1E00-1EFF, U+2000-206F, U+20A0-20CF, U+AC00-D7AF, U+3130-318F' } : {})
    document.fonts.add(await f.load())
  }))
  forget()
})())
