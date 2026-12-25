// Loads the bundled type before anything is measured.
import { Parser } from '/lib/budoux/parser.js'
import { model } from '/lib/budoux/data/models/ja.js'
import { setPhrases } from '/stage/index.js'
let ready
export const typeReady = () => (ready ??= (async () => {
  const p = new Parser(model); setPhrases(s => p.parse(s))
  await Promise.all(['words', 'words-ja'].map(async n => document.fonts.add(await new FontFace(n, `url(/fonts/${n}.woff2)`).load())))
})())
