// The same song in Latin letters. A reading is a line's romaji, plus read: the
// words of it as [text, from, to, joined] in the letters of the line, or as
// { text, t, end } when Apple timed them itself.
import { scriptIn, scriptOf } from './script.js'

const RULES = new Set(['ja', 'ko', 'zh', 'cyrl', 'grek', 'deva', 'beng', 'guru', 'gujr', 'taml', 'telu', 'knda', 'mlym'])
export const MODES = ['off', 'both', 'only']
/** Whether Aloud can spell this line out, or somebody already has. */
export const readable = line => !!line.romaji || RULES.has(scriptIn(line.text))
const NAMES = { ja: 'Romaji', ko: 'Romaja', zh: 'Pinyin' }
/** Whether a song can be spelled out, whether it needs to be, and what people call it. */
export function readingOf(lyrics) {
  const lines = lyrics?.lines ?? [], one = lines.find(readable), { id } = scriptOf(lines)
  const script = one && id === 'latn' ? scriptIn(one.text) : id
  return { can: !!one, foreign: id !== 'latn', 
    name: !one ? 'Romaji' : script === 'zh' && lyrics.lang === 'yue' ? 'Jyutping' : NAMES[script] ?? 'Latin' }
}

/** The words of a reading as one line. Some are only the next syllable of the word before. */
export const joined = read => read.map((w, i) => (i && !w[3] ? ' ' : '') + w[0]).join('')

/**
 * A line with its reading in place of the original. Every time in it was
 * measured on the original: a word starts where its first letter was sung.
 * Where the two were cut differently, the pieces are joined until they match.
 */
export function spelled(line) {
  const { read, romaji, ...rest } = line
  if (!read?.length) return romaji ? { ...rest, words: undefined, text: romaji, romaji: '' } : line
  if (read[0].text) return { ...rest, text: romaji, romaji: '', words: read.map(w => ({ ...w, release: w.end })) }
  const text = joined(read)
  const sung = []
  let from = 0
  for (const w of line.words ?? []) {
    const s = w.text.trim(), at = s ? line.text.indexOf(s, from) : -1
    if (at >= 0) sung.push({ ...w, from: at, to: from = at + s.length })
  }
  const words = []
  let i = 0, j = 0
  while (i < read.length && j < sung.length) {
    const said = [read[i]], first = sung[j]
    let to = read[i++][2], last = sung[j++]
    while (true) {
      if (i < read.length && read[i][1] < last.to) { said.push(read[i]); to = read[i++][2] }
      else if (j < sung.length && sung[j].from < to) last = sung[j++]
      else break
    }
    words.push({ text: joined(said), t: first.t, end: last.end, release: last.release })
  }
  // Something nobody timed goes with the piece before it.
  if (words.length) for (; i < read.length; i++) words.at(-1).text += (read[i][3] ? '' : ' ') + read[i][0]
  return { ...rest, text, romaji: '', words: words.length ? words : undefined }
}

/** The lines of a song the way the setting wants them. */
export const inMode = (lines, mode) => mode === 'only' ? lines.map(l => ({ ...spelled(l), read: undefined })) : lines.map(l => ({ ...l, read: undefined, romaji: mode === 'both' ? l.romaji : '' }))
