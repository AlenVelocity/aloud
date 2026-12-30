import type { Lyrics, Recording, TimedLyrics, RawLine, Word, ParsedLyrics } from '../../shared/lyrics.js'
import { object } from './values.js'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { key, alike } from '../../shared/text.js'
import { writes } from '../../shared/script.js'
import { fitWords } from './choose.js'
import { readTTML } from './ttml.js'

interface AppleSong extends Recording {
  id: string
}
interface CacheFile {
  at: number
  songs: AppleSong[]
  sheets: { id: string; dur: number }[]
}
const durationToleranceSeconds = 1.6
const exactTitleToleranceSeconds = 0.15
const anonymousToleranceSeconds = 1.2
const cacheLeadMs = 4000
// Only Apple blends changed. Community timings have their own refresh schedule.
const appleTimingVersion = 3
// Apple Music keeps the lyrics it has shown in its own cache, next to the app.
// This finds the entry for the song that is playing and reads it. Nothing is
// asked of Apple, nothing in the cache is changed, and if the files move or
// change shape one day, Aloud carries on with LRCLIB.

const MAC = path.join(os.homedir(), 'Library/Caches/com.apple.Music/fsCachedData')
const WINDOWS = path.join(
  process.env.LOCALAPPDATA ?? '',
  'Packages/AppleInc.AppleMusicWin_nzyj5cx40ttqa/AC/INetCache',
)
const maximumCacheBytes = 3e6
// Files about the account rather than about songs.
const PRIVATE = /^(profile|badging-map|recommendations)/i

const bare = (s: string) =>
  key(
    String(s)
      .replace(/\s*[([（【][^)\]）】]*[)\]）】]/g, '')
      .replace(/\s-\s.*$/, ''),
  )
function sameSong(a: Recording, song: Recording) {
  const off = Math.abs(a.dur - song.dur)
  if (!a.dur || off > durationToleranceSeconds) return false
  const [x, y] = [a.name, song.name].map(key),
    p = key(a.artist),
    q = key(song.artist)
  const named = x === y || bare(a.name) === bare(song.name) || alike(x, y) > 0.85
  const sung =
    p.includes(q) ||
    q.includes(p) ||
    alike(p, q) > 0.45 ||
    String(a.artist)
      .split(/[,&/、]/)
      .some((w) => key(w) && q.includes(key(w)))
  // The same name to the same tenth of a second is the same recording, whatever script the artist is in.
  return named && (sung || (x === y && off < exactTitleToleranceSeconds))
}

function ttml(item: unknown) {
  if (!object(item) || !object(item.attributes)) return null
  const source = item.attributes.ttmlLocalizations ?? item.attributes.ttml
  const text =
    typeof source === 'string'
      ? source
      : Object.values(object(source) ? source : {}).find((value) => typeof value === 'string')
  return text?.startsWith('<tt') ? text : null
}

/** Index song metadata and sheets separately. A relationship can refer to
 * a sheet whose own id differs from the song id. */
export function entry(json: unknown) {
  const songs: AppleSong[] = [],
    sheets = new Map<string, string>(),
    todo = [json]
  while (todo.length) {
    const item = todo.pop()
    if (!object(item)) continue
    const id = String(item.id)
    const attributes = item.attributes
    if (
      item.type === 'songs' &&
      object(attributes) &&
      typeof attributes.name === 'string' &&
      attributes.name
    ) {
      songs.push({
        id,
        name: attributes.name,
        artist: typeof attributes.artistName === 'string' ? attributes.artistName : '',
        dur: Number(attributes.durationInMillis ?? 0) / 1000,
        audio: typeof attributes.audioLocale === 'string' ? attributes.audioLocale : undefined,
      })
      const links = object(item.relationships) ? item.relationships['syllable-lyrics'] : undefined
      const xml = object(links) && Array.isArray(links.data) ? ttml(links.data[0]) : null
      if (xml) sheets.set(id, xml)
    } else if (typeof item.type === 'string' && /lyrics$/.test(item.type)) {
      const xml = ttml(item)
      if (xml && !sheets.has(id)) sheets.set(id, xml)
    }
    for (const value of Object.values(item)) if (object(value)) todo.push(value)
  }
  return { songs, sheets }
}

export function makeApple(directory?: string, flat = process.platform === 'darwin') {
  const root = directory || (flat ? MAC : WINDOWS)
  // What each file is about. The lyrics themselves are read again when needed, not held on to.
  const seen = new Map<string, CacheFile>()
  async function files() {
    const list = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
    if (flat) return list.filter((d) => d.isFile()).map((d) => path.join(root, d.name))
    const inside = await Promise.all(
      list
        .filter((d) => d.isDirectory())
        .map((d) =>
          fs.readdir(path.join(root, d.name)).then(
            (names) =>
              names
                .filter((n) => n.endsWith('.json') && !PRIVATE.test(n))
                .map((n) => path.join(root, d.name, n)),
            () => [],
          ),
        ),
    )
    return inside.flat()
  }
  const open = async (file: string) => entry(JSON.parse(await fs.readFile(file, 'utf8')))
  async function look() {
    const all = await files(),
      live = new Set(all)
    for (const f of seen.keys()) if (!live.has(f)) seen.delete(f)
    for (const f of all) {
      try {
        const { mtimeMs, size } = await fs.stat(f)
        if (seen.get(f)?.at === mtimeMs) continue
        seen.set(f, { at: mtimeMs, songs: [], sheets: [] })
        if (size > maximumCacheBytes) continue
        const raw = await fs.readFile(f)
        if (raw[0] !== 123 || (!raw.includes('"songs"') && !raw.includes('lyrics"'))) continue
        const { songs, sheets } = entry(JSON.parse(raw.toString()))
        const spans = [...sheets].map(([id, t]) => ({ id, dur: length(t) }))
        seen.set(f, { at: mtimeMs, songs, sheets: spans })
      } catch {
        seen.delete(f)
      } // half written, or gone again. The next look finds it.
    }
  }
  return {
    /** What is sung on this recording, if Apple said so: ja, ko, latn… Ask after find(). */
    audio(song: Recording) {
      for (const { songs } of seen.values())
        for (const s of songs) if (s.audio && sameSong(s, song)) return writes(s.audio)
      return null
    },
    /** Lyrics for a song, or null. since is when it began, for entries that carry no name. */
    async find(song: Recording, since = Infinity) {
      await look()
      const ids = new Set<string>()
      for (const { songs } of seen.values()) for (const s of songs) if (sameSong(s, song)) ids.add(s.id)
      const sheets = [...seen]
        .flatMap(([file, e]) => e.sheets.map((s) => ({ ...s, file, at: e.at })))
        .sort((a, b) => b.at - a.at)
      let hits = sheets.filter((s) => ids.has(s.id))
      if (!hits.length) {
        // Windows files the words without a name. If exactly one sheet arrived
        // with this song and is as long as it, that is the one.
        const named = new Set([...seen.values()].flatMap((e) => e.songs.map((s) => s.id)))
        const fresh = sheets.filter(
          (s) =>
            s.at >= since - cacheLeadMs &&
            !named.has(s.id) &&
            Math.abs(s.dur - song.dur) < anonymousToleranceSeconds,
        )
        if (new Set(fresh.map((s) => s.id)).size === 1) hits = fresh
      }
      for (const hit of hits) {
        try {
          const sheet = (await open(hit.file)).sheets.get(hit.id)
          if (sheet) return read(sheet, song.dur)
        } catch {}
      }
      return null
    },
  }
}
const length = (t: string) =>
  (t.match(/<body\b[^>]*\bdur="([^"]+)"/)?.[1] ?? '0').split(':').reduce((n, p) => n * 60 + parseFloat(p), 0)

export function read(sheet: string, dur: number): ParsedLyrics | null {
  if (/itunes:timing="None"/.test(sheet)) return null
  const { lines } = readTTML(sheet, dur)
  const sync = lines.some((l) => (l.words?.length ?? 0) > 1) ? 'word' : 'line'
  return {
    kind: 'timed',
    source: 'apple',
    timingVersion: appleTimingVersion,
    sync,
    lines: lines.map((l) => ({ ...l, explicitEnd: true, words: l.words?.length ? l.words : undefined })),
  }
}

/**
 * Apple's words are the official ones, but often only have a time for each
 * line. Where another record timed every word of the same line, use both.
 */
export function blend(apple: TimedLyrics, other?: Lyrics | null): TimedLyrics {
  if (apple.sync === 'word' || other?.kind !== 'timed') return apple
  const timed = other.lines.filter((l): l is RawLine & { words: Word[] } => (l.words?.length ?? 0) > 1)
  if (!timed.length) return apple
  const lines = apple.lines.map((l) => ({ ...l, k: key(l.text) }))
  const fits = fitWords(lines, timed, 'lyrics')
  let found = 0
  const out = lines.map(({ k, ...l }, i) => {
    const f = fits[i],
      next = lines[i + 1]?.t ?? Infinity
    const maximumStartDifferenceSeconds = 0.7
    const maximumExtensionSeconds = 0.6
    if (!f || l.end == null || l.background || Math.abs(f.t - l.t) > maximumStartDifferenceSeconds) return l
    const latestStart = Math.max(l.end, Math.min(next, l.end + maximumExtensionSeconds))
    if (f.words.some((w) => w.t >= latestStart)) return l
    found++
    return { ...l, t: f.t, end: Math.max(l.end, f.words[f.words.length - 1].t + 0.1), words: f.words }
  })
  return found
    ? { ...apple, timingVersion: appleTimingVersion, sync: 'word', lines: out.sort((a, b) => a.t - b.t) }
    : apple
}

// Version 2 stored both native Apple words and blends as "apple". Even a real
// release can coincide with the next start. Check the sources before changing it.
export async function recheckBlend(
  cached: Lyrics,
  findSheet: () => Promise<TimedLyrics | null>,
  findDonor: () => Promise<Lyrics | null>,
  signal: AbortSignal,
) {
  if (
    cached.kind !== 'timed' ||
    cached.source !== 'apple' ||
    cached.local ||
    cached.picked ||
    cached.timingVersion !== 2 ||
    cached.sync !== 'word' ||
    signal.aborted
  )
    return
  // A blend can only add multiword timing to leads, starting at the first word.
  for (const { background, t, words } of cached.lines) {
    if (!words || words.length < 2) continue
    if (background || t !== words[0].t || words.some((w) => w.release == null || w.release !== w.end)) return
  }
  const sheet = await findSheet()
  if (!sheet || signal.aborted || sheet.lines.length !== cached.lines.length) return
  const fresh = sheet.sync === 'word' ? sheet : blend(sheet, await findDonor())
  if (signal.aborted || fresh.sync !== 'word') return

  // A different upload or a partial lookup can't vouch for these word times.
  // Keep the cached wording, singers and cues. Only the releases can change.
  let changed = false
  const lines: RawLine[] = []
  for (const [i, line] of cached.lines.entries()) {
    const other = fresh.lines[i]
    if (line.text !== other.text || line.words?.length !== other.words?.length) return
    for (const [j, w] of (line.words ?? []).entries()) {
      const next = other.words![j]
      if (w.t !== next.t || w.text !== next.text || w.end !== next.end) return
      if (w.release !== next.release) changed = true
    }
    lines.push({ ...line, words: other.words })
  }
  return { lyrics: { ...cached, timingVersion: appleTimingVersion, lines }, changed }
}
