import type { Recording, Lyrics } from '../shared/lyrics.js'
export interface CurrentSong extends Recording {
  album: string
  key: string
  art?: string
  sharp?: boolean
  /** Not played by Apple Music, so nothing in its cache is there because of it. */
  elsewhere?: boolean
  film?: string | null
  lyrics?: Lyrics
  palette?: string
  reduced?: boolean
}
// The same recording can recur while its first lyric request is still in flight.
export function createPlaybackGeneration() {
  let playbackGeneration = 0
  let job: AbortController | undefined
  function cancel() {
    playbackGeneration++
    job?.abort()
  }
  function begin() {
    cancel()
    const mine = playbackGeneration
    job = new AbortController()
    return { signal: job.signal, isCurrentPlayback: () => mine === playbackGeneration }
  }
  return { cancel, begin }
}
export function sameSong(a: { name?: string; artist?: string; dur?: number } | null, b: Recording | null) {
  return !!a && !!b && a.name === b.name && a.artist === b.artist && Math.abs((a.dur ?? 0) - b.dur) < 1
}
