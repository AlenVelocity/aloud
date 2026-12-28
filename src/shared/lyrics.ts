/** All lyric times are absolute seconds from the start of the recording. */
export type ReadingRange = [text: string, from: number, to: number, joined?: boolean]
export interface TimedReading {
  text: string
  t: number
  end: number
}
export interface TextLine {
  text: string
  romaji?: string
  read?: ReadingRange[] | TimedReading[]
}
export interface Word {
  text: string
  t: number
  end?: number
  release?: number
}
export interface RawLine extends TextLine {
  t: number
  end?: number
  words?: Word[]
  agent?: string
  background?: boolean
  explicitEnd?: boolean
}
export interface TimedLine extends RawLine {
  end: number
}
/** The highlight finishes at end. A measured note can last until release. */
export interface DisplayWord extends Word {
  end: number
}
export interface DisplayLine extends TimedLine {
  words?: DisplayWord[]
  singer?: number | 'all'
  aside?: boolean
  echoes?: Echo[]
}
export interface Echo extends DisplayLine {
  kind: 'before' | 'answer'
  inline: true
}
export interface Vocal extends DisplayLine {
  kind: 'under' | 'before' | 'answer'
  of: number
  inline?: boolean
}
export interface Recording {
  name: string
  artist: string
  dur: number
  album?: string
  audio?: string | null
  /** Only for something in a browser, where name and artist are a guess. */
  web?: WebTitle
}
export interface WebTitle {
  /** The title of the video, as it was. */
  title: string
  /** Everybody else that is named in it, and its channel. */
  credits: string[]
  /** What it is if the title came before the artist. */
  other?: { name: string; artist: string }
  /** The artist may well be a film, or the title. */
  guess?: boolean
  /** Live, a cover, sped up: words from the record don't fit it. */
  version?: boolean
}
interface LyricMetadata {
  source?: 'apple'
  local?: boolean
  /** The id of the version somebody chose by hand. Nothing replaces it but another choice. */
  picked?: string
  /** An imported file that is kept, but was turned down for another version. */
  unused?: boolean
  lang?: string
  timingVersion?: number
  sync?: 'word' | 'line'
  from?: number
  /** How long the recording is that they were timed for, if it isn't the one that plays. */
  length?: number
  /** What the song is called by the people who wrote them down, where Aloud could only guess. */
  as?: { name: string; artist: string }
  words?: number | null
  records?: number
  agree?: number
  saved?: number
  checked?: number
  format?: number
}
export interface TimedLyrics extends LyricMetadata {
  kind: 'timed'
  lines: RawLine[]
}
export interface UntimedLyrics extends LyricMetadata {
  kind: 'untimed'
  lines: TextLine[]
}
export interface MissingLyrics extends LyricMetadata {
  kind: 'none' | 'instrumental'
  lines: []
  offline?: boolean
  online?: boolean
}
export type Lyrics = TimedLyrics | UntimedLyrics | MissingLyrics

/** One way a song has been written down: aloud is the automatic pick, file is the user's own, lrclib:123 an upload. */
export interface Version {
  id: string
  lyrics: TimedLyrics | UntimedLyrics
}

export interface ParsedLyrics extends TimedLyrics {
  lines: TimedLine[]
}
