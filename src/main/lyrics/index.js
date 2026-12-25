// Finds the words for a song: LRCLIB for lyrics, Apple's public catalogue search for a song's name in its own script.
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { key, alike, isCJ, tidy } from '../../shared/text.js'
import { readLrc, readWords } from './parse.js'
import { choose, looksRomaji } from './choose.js'

const UA = { 'User-Agent': 'aloud/0.1' }, API = 'https://lrclib.net/api', FORMAT = 3
export class Offline extends Error {}

async function get(url, signal, tries = 2) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.any([signal, AbortSignal.timeout(9000)].filter(Boolean)) })
      if (r.status === 404) return null
      if (r.ok) return await r.json()
      throw new Error('status ' + r.status)
    } catch (e) {
      if (signal?.aborted) throw e
      if (i >= tries) throw new Offline(e.message)
      await new Promise(r => setTimeout(r, 400 * (i + 1)))
    }
  }
}

// Things catalogues add to a title that people who file lyrics leave out.
const bare = s => tidy(s).replace(/\s*[([（【][^)\]）】]*[)\]）】]/g, '').replace(/\s+-\s*(reload|remaster(ed)?|single|from|feat).*$/i, '').replace(/\s+-[^-]+-\s*$/, '').replace(/\s*(feat\.|ft\.).*$/i, '').trim()
const people = s => tidy(s).split(/\s*(?:\/|,|&|、|feat\.|ft\.| x | with | — | - )\s*/i).map(x => x.replace(/\(.*?\)/g, '').trim()).filter(Boolean)
const VERSION = /\b(instrumental|karaoke|off ?vocal|inst\.?)\b/i

export const songKey = s => crypto.createHash('sha1').update([key(s.name), key(s.artist), Math.round(s.dur)].join('|')).digest('hex').slice(0, 16)

export async function searchCatalogue(song, country, lang, signal) {
  const p = new URLSearchParams({ term: `${people(song.artist)[0] || ''} ${bare(song.name) || song.name}`.trim(), entity: 'song', limit: '12', country }); if (lang) p.set('lang', lang)
  const r = await get('https://itunes.apple.com/search?' + p, signal, 1)
  return (r?.results || []).filter(x => Math.abs(x.trackTimeMillis / 1000 - song.dur) < 2.5)
}

async function find(song, signal) {
  const all = new Map(), names = [...new Set([tidy(song.name), bare(song.name)].filter(Boolean))], who = people(song.artist)
  const add = (list, strict = true) => {
    for (const r of list || []) {
      if (Math.abs(r.duration - song.dur) > 2.6) continue
      const a = key(r.artistName), known = who.some(w => { const k = key(w); return k && (a.includes(k) || k.includes(a) || alike(a, k) > 0.6) })
      if (strict && !known) continue
      if (VERSION.test(r.trackName) !== VERSION.test(song.name) && (VERSION.test(r.trackName) || !r.syncedLyrics)) continue
      r.known = known; all.set(r.id, r)
    }
  }
  const search = q => get(API + '/search?' + new URLSearchParams(q), signal)
  const good = () => [...all.values()].filter(r => r.syncedLyrics).length
  const first = await Promise.allSettled([
    search({ track_name: names[0], artist_name: who[0] || '' }),
    search({ q: `${names.at(-1)} ${who[0] || ''}`.trim() }),
    ...(names.length > 1 ? [search({ track_name: names[1], artist_name: who[0] || '' })] : []),
    ...(who[1] ? [search({ track_name: names.at(-1), artist_name: who[1] })] : [])])
  if (first.every(f => f.status === 'rejected')) throw first[0].reason
  first.forEach(f => f.value && add(f.value))

  // Apple files many Japanese songs under an English or romanised name. Ask the Japanese shop what it is really called.
  const lines = [...all.values()].filter(r => r.syncedLyrics).map(r => readLrc(r.syncedLyrics))
  let ja = isCJ(song.name + song.artist)
  if (good() < 2 || (lines.length && lines.every(looksRomaji))) {
    try {
      const hits = await searchCatalogue(song, 'jp', 'ja_jp', signal)
      const own = [...new Set(hits.filter(h => who.some(w => alike(key(h.artistName), key(w)) > 0.5) || isCJ(h.artistName)).map(h => bare(h.trackName)))].filter(n => key(n) !== key(names.at(-1))).slice(0, 2)
      for (const n of own) { if (isCJ(n)) ja = true; const h = hits.find(x => bare(x.trackName) === n); if (h && !who.some(w => key(w) === key(h.artistName))) who.push(h.artistName); add(await search({ track_name: n, artist_name: who[0] })); if (!good()) add(await search({ q: `${n} ${h?.artistName || who[0]}` })) }
    } catch (e) { if (signal?.aborted) throw e }
  }
  // last try: the name alone, but only with a near exact title and length
  if (!good()) add((await search({ track_name: names.at(-1) }) || []).filter(r => key(bare(r.trackName)) === key(names.at(-1)) && Math.abs(r.duration - song.dur) < 1.2 && names.at(-1).length > 5), false)
  return { list: [...all.values()], ja }
}

export async function fetchLyrics(song, signal) {
  if (VERSION.test(song.name)) return { kind: 'none', lines: [] }
  const { list, ja } = await find(song, signal)
  const synced = list.filter(r => r.syncedLyrics)
  if (synced.length) {
    const near = synced.sort((a, b) => Math.abs(a.duration - song.dur) - Math.abs(b.duration - song.dur)).slice(0, 24)
    const words = new Map()
    await Promise.allSettled(near.filter(r => r.hasWordSync).slice(0, 7).map(async r => { const f = await get(`${API}/get/${r.id}`, signal, 1); if (f?.lyricsfile) words.set(r.id, readWords(f.lyricsfile)) }))
    const got = choose(near.map(r => ({ id: r.id, dur: r.duration, name: r.trackName, lines: readLrc(r.syncedLyrics), words: words.get(r.id) })), song.dur, ja, bare(song.name))
    if (got) return { kind: 'timed', ...got }
  }
  const plain = list.find(r => r.plainLyrics && r.plainLyrics.trim().length > 20)
  if (plain) return { kind: 'untimed', from: plain.id, lines: plain.plainLyrics.split(/\r?\n/).map(tidy).filter(Boolean).map(text => ({ text })) }
  return { kind: list.some(r => r.instrumental) ? 'instrumental' : 'none', lines: [] }
}

// Kept in the app's own data folder. A song that had nothing is asked about again after three days.
export function makeStore(dir) {
  const file = s => path.join(dir, songKey(s) + '.json')
  return {
    async read(song) {
      try { const r = JSON.parse(await fs.readFile(file(song), 'utf8')); if (r.format !== FORMAT || (r.kind !== 'timed' && Date.now() - r.saved > 2592e5)) return null; return r } catch { return null }
    },
    async write(song, r) { await fs.mkdir(dir, { recursive: true }); const f = file(song); await fs.writeFile(f + '.part', JSON.stringify({ format: FORMAT, saved: Date.now(), ...r })); await fs.rename(f + '.part', f) },
    async load(song, signal) { const had = await this.read(song); if (had) return had; const r = await fetchLyrics(song, signal); await this.write(song, r); return r },
  }
}
