import type { ReadingRange } from '../../src/shared/lyrics.js'
export interface Language {
  id: string
  name: string
  english: string
  tongue: string
  text: string
  read: ReadingRange[] | null
  romaji: string | null
  words: [lead: string[], reply: string[]]
  phrases: false | Record<string, string[]>
}
