import data from './languages.json'
import type { ReadingRange } from '../../src/shared/lyrics.js'

import type { Language } from './sample.js'
export type { Language } from './sample.js'
function range(row: unknown[]): row is ReadingRange {
  const [word, from, to, joined] = row
  return (
    typeof word === 'string' &&
    Number.isInteger(from) &&
    Number.isInteger(to) &&
    (row.length === 3 || (row.length === 4 && typeof joined === 'boolean'))
  )
}

// JSON inference retains the strings, but loses the tuple lengths.
export const languages = data.map((entry): Language => {
  const read: unknown[][] | null = entry.read
  const { words } = entry
  if (words.length !== 2 || (read && !read.every(range)))
    throw new Error('Invalid language sample: ' + entry.id)
  const phrases: Language['phrases'] =
    typeof entry.phrases === 'object'
      ? Object.fromEntries(
          Object.entries(entry.phrases).filter((pair): pair is [string, string[]] => Array.isArray(pair[1])),
        )
      : false
  return { ...entry, words: [words[0], words[1]], read, phrases }
})
