import { clock } from '../shared/clips.js'

// Short enough for a folder deep down on Windows. A Japanese letter takes three.
const longestBytes = 140

/** A name that both systems allow, with where the clip begins in the song. */
export function fileName({ name, artist }: { name: string; artist: string }, at: number) {
  let title = [artist, name]
    .filter(Boolean)
    .join(' - ')
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  while (new TextEncoder().encode(title).length > longestBytes) title = [...title].slice(0, -1).join('')
  return `${title.trim() || 'Clip'} at ${clock(at).replace(':', '.')}.mp4`
}
