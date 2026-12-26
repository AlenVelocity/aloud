// Apple Music keeps the lyrics it has shown in its own cache, next to the app.
// This finds the entry for the song that is playing and reads it. Nothing is
// asked of Apple, nothing in the cache is changed, and if the files move or
// change shape one day, Aloud carries on with LRCLIB.
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { key, alike } from '../../shared/text.js'
import { writes } from '../../shared/script.js'
import { fitWords, TIMING_VERSION } from './choose.js'
import { readTTML } from './ttml.js'

const MAC = path.join(os.homedir(), 'Library/Caches/com.apple.Music/fsCachedData')
const WINDOWS = path.join(process.env.LOCALAPPDATA ?? '', 'Packages/AppleInc.AppleMusicWin_nzyj5cx40ttqa/AC/INetCache')
const BIG = 3e6
// Files about the account rather than about songs.
const PRIVATE = /^(profile|badging-map|recommendations)/i

const bare = s => key(String(s).replace(/\s*[([（【][^)\]）】]*[)\]）】]/g, '').replace(/\s-\s.*$/, ''))
function sameSong(a, song) {
  const off = Math.abs(a.dur - song.dur)
  if (!a.dur || off > 1.6) return false
  const [x, y] = [a.name, song.name].map(key), p = key(a.artist), q = key(song.artist)
  const named = x === y || bare(a.name) === bare(song.name) || alike(x, y) > .85
  const sung = p.includes(q) || q.includes(p) || alike(p, q) > .45 || String(a.artist).split(/[,&/、]/).some(w => key(w) && q.includes(key(w)))
  // The same name to the same tenth of a second is the same recording, whatever script the artist is in.
  return named && (sung || x === y && off < .15)
}

const text = v => typeof v === 'string' ? v : Object.values(v ?? {}).find(x => typeof x === 'string')
const ttml = item => { const t = text(item?.attributes?.ttmlLocalizations ?? item?.attributes?.ttml); return t?.startsWith('<tt') ? t : null }
const about = x => ({ id: String(x.id), name: x.attributes.name, artist: x.attributes.artistName ?? '', dur: (x.attributes.durationInMillis ?? 0) / 1000, audio: x.attributes.audioLocale })

/** What one cache file holds: the songs it names, and the ids it has lyrics for. */
export function entry(json) {
  const songs = [], sheets = new Map(), todo = [json]
  while (todo.length) {
    const o = todo.pop()
    if (o.type === 'songs' && o.attributes?.name) {
      songs.push(about(o))
      const t = ttml(o.relationships?.['syllable-lyrics']?.data?.[0])
      if (t) sheets.set(String(o.id), t)
    } else if (/lyrics$/.test(o.type)) {
      const t = ttml(o)
      if (t && !sheets.has(String(o.id))) sheets.set(String(o.id), t)
    }
    for (const v of Object.values(o)) if (v && typeof v === 'object') todo.push(v)
  }
  return { songs, sheets }
}

export function makeApple(root, flat = process.platform === 'darwin') {
  root ||= flat ? MAC : WINDOWS
  // What each file is about. The lyrics themselves are read again when needed, not held on to.
  const seen = new Map()
  async function files() {
    const list = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
    if (flat) return list.filter(d => d.isFile()).map(d => path.join(root, d.name))
    const inside = await Promise.all(list.filter(d => d.isDirectory()).map(d => fs.readdir(path.join(root, d.name))
      .then(names => names.filter(n => n.endsWith('.json') && !PRIVATE.test(n)).map(n => path.join(root, d.name, n)), () => [])))
    return inside.flat()
  }
  const open = async file => entry(JSON.parse(await fs.readFile(file, 'utf8')))
  async function look() {
    const all = await files(), live = new Set(all)
    for (const f of seen.keys()) if (!live.has(f)) seen.delete(f)
    for (const f of all) {
      try {
        const { mtimeMs, size } = await fs.stat(f)
        if (seen.get(f)?.at === mtimeMs) continue
        seen.set(f, { at: mtimeMs, songs: [], sheets: [] })
        if (size > BIG) continue
        const raw = await fs.readFile(f)
        if (raw[0] !== 123 || !raw.includes('"songs"') && !raw.includes('lyrics"')) continue
        const { songs, sheets } = entry(JSON.parse(raw))
        const spans = [...sheets].map(([id, t]) => ({ id, dur: length(t) }))
        seen.set(f, { at: mtimeMs, songs, sheets: spans })
      } catch { seen.delete(f) } // half written, or gone again. The next look finds it.
    }
  }
  return {
    /** What is sung on this recording, if Apple said so: ja, ko, latn… Ask after find(). */
    audio(song) {
      for (const { songs } of seen.values()) for (const s of songs) if (s.audio && sameSong(s, song)) return writes(s.audio)
      return null
    },
    /** Lyrics for a song, or null. since is when it began, for entries that carry no name. */
    async find(song, since = Infinity) {
      await look()
      const ids = new Set()
      for (const { songs } of seen.values()) for (const s of songs) if (sameSong(s, song)) ids.add(s.id)
      const sheets = [...seen].flatMap(([file, e]) => e.sheets.map(s => ({ ...s, file, at: e.at }))).sort((a, b) => b.at - a.at)
      let hits = sheets.filter(s => ids.has(s.id))
      if (!hits.length) {
        // Windows files the words without a name. If exactly one sheet arrived
        // with this song and is as long as it, that is the one.
        const named = new Set([...seen.values()].flatMap(e => e.songs.map(s => s.id)))
        const fresh = sheets.filter(s => s.at >= since - 4000 && !named.has(s.id) && Math.abs(s.dur - song.dur) < 1.2)
        if (new Set(fresh.map(s => s.id)).size === 1) hits = fresh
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
const length = t => (t.match(/<body\b[^>]*\bdur="([^"]+)"/)?.[1] ?? '0').split(':').reduce((n, p) => n * 60 + parseFloat(p), 0)

export function read(sheet, dur) {
  if (/itunes:timing="None"/.test(sheet)) return null
  const { lines } = readTTML(sheet, dur)
  const sync = lines.some(l => l.words?.length > 1) ? 'word' : 'line'
  return { kind: 'timed', source: 'apple', timingVersion: TIMING_VERSION, sync, lines: lines.map(l => ({ ...l, explicitEnd: true, words: l.words?.length ? l.words : undefined })) }
}

/**
 * Apple's words are the official ones, but often only have a time for each
 * line. Where another record timed every word of the same line, use both.
 */
export function blend(apple, other) {
  if (apple.sync === 'word' || other?.kind !== 'timed') return apple
  const timed = other.lines.filter(l => l.words?.length > 1)
  if (!timed.length) return apple
  const lines = apple.lines.map(l => ({ ...l, k: key(l.text) }))
  const fits = fitWords(lines, timed)
  let found = 0
  const out = lines.map(({ k, ...l }, i) => {
    const f = fits[i], next = lines[i + 1]?.t ?? Infinity
    if (!f || l.background || Math.abs(f.t - l.t) > .7 || f.words.some(w => w.t >= Math.max(l.end, Math.min(next, l.end + .6)))) return l
    found++
    return { ...l, t: f.t, end: Math.max(l.end, f.words.at(-1).t + .1), words: f.words }
  })
  return found ? { ...apple, sync: 'word', lines: out.sort((a, b) => a.t - b.t) } : apple
}
