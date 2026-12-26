// Finds the words for a song: LRCLIB for lyrics, Apple's public catalogue search for a song's name in its own script.
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { key, alike, tidy } from '../../shared/text.js'
import { scriptIn, scriptOf, sungIn } from '../../shared/script.js'
import { readLrc, readWords } from './parse.js'
import { choose, original, looksRomanised, TIMING_VERSION } from './choose.js'

const UA = { 'User-Agent': 'aloud/0.1' }, API = 'https://lrclib.net/api', FORMAT = 4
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

// Apple's shops file a song by where it comes from, and each one has its name as written there.
const SHOPS = [[/k-?pop|korean|trot/i, 'ko', 'kr', 'ko_kr'], [/j-?pop|anime|japan|enka|kayo|vocaloid/i, 'ja', 'jp', 'ja_jp'], [/canto|hk-pop/i, 'zh', 'hk', 'zh_hk'],
  [/mandopop|chinese|c-pop|tai-?pop/i, 'zh', 'tw', 'zh_tw'], [/russia/i, 'cyrl', 'ru', 'ru_ru'], [/thai/i, 'thai', 'th', 'th_th'], [/arab|levant|khaleej|maghreb/i, 'arab', 'ae', 'ar_ae'],
  [/israel|hebrew/i, 'hebr', 'il', 'he_il'], [/greek/i, 'grek', 'gr', 'el_gr']]
const shopOf = genre => { const s = SHOPS.find(([re]) => re.test(genre || '')); return s && { script: s[1], country: s[2], lang: s[3] } }
const soon = (p, ms) => Promise.race([p, new Promise(ok => setTimeout(ok, ms, []).unref?.())])

async function find(song, signal) {
  const all = new Map(), names = [...new Set([tidy(song.name), bare(song.name)].filter(Boolean))], who = people(song.artist)
  const billed = name => { const a = key(name); return who.some(w => { const k = key(w); return k && (a.includes(k) || k.includes(a) || alike(a, k) > 0.6) }) }
  const add = (list, strict = true) => {
    for (const r of list || []) {
      if (all.has(r.id) || Math.abs(r.duration - song.dur) > 2.6 || strict && !billed(r.artistName)) continue
      if (VERSION.test(r.trackName) !== VERSION.test(song.name) && (VERSION.test(r.trackName) || !r.syncedLyrics)) continue
      const lines = r.syncedLyrics ? readLrc(r.syncedLyrics) : String(r.plainLyrics || '').split(/\r?\n/).map(tidy).filter(Boolean).map(text => ({ text }))
      all.set(r.id, { ...r, lines, script: scriptOf(lines).id })
    }
  }
  const search = q => get(API + '/search?' + new URLSearchParams(q), signal)
  const synced = () => [...all.values()].filter(r => r.syncedLyrics)
  // Asked at the same time, and only waited for when the records alone can't settle the language.
  const shelf = searchCatalogue(song, 'us', '', signal).catch(() => [])
  const first = await Promise.allSettled([
    search({ track_name: names[0], artist_name: who[0] || '' }),
    search({ q: `${names.at(-1)} ${who[0] || ''}`.trim() }),
    ...(names.length > 1 ? [search({ track_name: names[1], artist_name: who[0] || '' })] : []),
    ...(who[1] ? [search({ track_name: names.at(-1), artist_name: who[1] })] : [])])
  if (first.every(f => f.status === 'rejected')) throw first[0].reason
  first.forEach(f => f.value && add(f.value))

  const clue = { name: song.name, title: bare(song.name), artist: song.artist, audio: song.audio ?? null, home: null }
  const has = script => synced().some(r => r.script === script)
  // Nothing to read, or only copies spelled out in Latin letters.
  const thin = () => synced().length < 2 || synced().every(r => r.script === 'latn' && looksRomanised(r.lines))
  const said = sungIn(song.name) ?? clue.audio ?? scriptIn(song.name)
  const plain = !thin() && (said ? has(said) : synced().every(r => r.script === 'latn'))
  if (!plain) {
    // "Japanese ver." is often filed without its dashes and brackets.
    const note = sungIn(song.name) && !has(said) && song.name.match(/[a-z]+\.?\s*(ver\b|version)/i)?.[0]
    if (note) add(await search({ q: `${names.at(-1)} ${note} ${who[0] || ''}`.trim() }))
    const same = h => key(bare(h.trackName)) === key(names.at(-1)), hits = (await soon(shelf, 4000)).filter(h => billed(h.artistName) && sungIn(h.trackName) === sungIn(song.name))
    const hit = hits.find(same) ?? hits.find(h => alike(key(bare(h.trackName)), key(names.at(-1))) > .5), shop = shopOf(hit?.primaryGenreName)
    clue.home = shop?.script ?? null
    clue.cantonese = shop?.country === 'hk'
    // Apple files many songs under an English or spelled-out name. Ask the shop at home what it is really called.
    if (thin() || shop && !has(shop.script)) {
      try {
        const at = shop ?? { country: 'jp', lang: 'ja_jp' }
        let own = shop && hit ? (await get('https://itunes.apple.com/lookup?' + new URLSearchParams({ id: hit.trackId, country: at.country, lang: at.lang }), signal, 1))?.results ?? [] : []
        if (!own.length) own = (await searchCatalogue(song, at.country, at.lang, signal)).filter(h => billed(h.artistName) || scriptIn(h.artistName))
        const titles = new Map(own.map(h => [key(bare(h.trackName)), h]))
        titles.delete(key(names.at(-1)))
        for (const h of [...titles.values()].slice(0, 2)) {
          const name = bare(h.trackName)
          clue.home ??= scriptIn(name)
          if (!who.some(w => key(w) === key(h.artistName))) who.push(h.artistName)
          add(await search({ track_name: name, artist_name: who[0] }))
          if (thin() || clue.home && !has(clue.home)) add(await search({ q: `${name} ${h.artistName}` }))
        }
      } catch (e) { if (signal?.aborted) throw e }
    }
  }
  // last try: the name alone, but only with a near exact title and length
  if (!synced().length) add((await search({ track_name: names.at(-1) }) || []).filter(r => key(bare(r.trackName)) === key(names.at(-1)) && Math.abs(r.duration - song.dur) < 1.2 && names.at(-1).length > 5), false)
  return { list: [...all.values()], clue }
}

export async function fetchLyrics(song, signal) {
  if (VERSION.test(song.name)) return { kind: 'none', lines: [] }
  const { list, clue } = await find(song, signal)
  const named = r => ({ id: r.id, dur: r.duration, name: r.trackName, lines: r.lines, script: r.script, exact: r.hasWordSync })
  const synced = list.filter(r => r.syncedLyrics)
  if (synced.length) {
    const near = original(synced.map(named), clue).sort((a, b) => Math.abs(a.dur - song.dur) - Math.abs(b.dur - song.dur)).slice(0, 24)
    await Promise.allSettled(near.filter(r => r.exact).slice(0, 7).map(async r => { const f = await get(`${API}/get/${r.id}`, signal, 1); if (f?.lyricsfile) r.words = readWords(f.lyricsfile) }))
    const got = choose(near, song.dur, clue)
    if (got) return { kind: 'timed', ...(clue.cantonese ? { lang: 'yue' } : {}), ...got }
  }
  const plain = list.filter(r => r.plainLyrics && r.plainLyrics.trim().length > 20)
  const [r] = plain.length ? original(plain.map(named), clue) : []
  if (r) return { kind: 'untimed', from: r.id, lines: r.lines.map(l => ({ text: l.text })) }
  return { kind: list.some(r => r.instrumental) ? 'instrumental' : 'none', lines: [] }
}

// Kept in the app's own data folder. A song that had nothing is asked about again after three days.
// Before format 4 a Japanese copy could push out the original. Everything else from then is still good.
const fine = r => r.format === 3 && (r.local || r.source === 'apple' || r.kind === 'timed' && !['ja', 'zh'].includes(scriptOf(r.lines).id))
export function makeStore(dir, lookup = fetchLyrics) {
  const file = s => path.join(dir, songKey(s) + '.json')
  return {
    async read(song) {
      try { const r = JSON.parse(await fs.readFile(file(song), 'utf8')); if (r.format !== FORMAT && !fine(r) || (r.kind !== 'timed' && Date.now() - r.saved > 2592e5)) return null; return r } catch { return null }
    },
    async remove(song) { await fs.rm(file(song), { force: true }) },
    async write(song, r) { await fs.mkdir(dir, { recursive: true }); const f = file(song); await fs.writeFile(f + '.part', JSON.stringify({ ...r, format: FORMAT, saved: Date.now() })); await fs.rename(f + '.part', f) },
    async refresh(song, cached, signal) {
      if (cached.local || cached.source === 'apple' || cached.kind !== 'timed') return
      const age = Date.now() - (cached.checked ?? cached.saved ?? 0)
      if (cached.timingVersion === TIMING_VERSION && age < 14 * 864e5) return
      if (cached.checked && age < 864e5) return
      const fresh = await lookup(song, signal)
      if (signal?.aborted || fresh.kind !== 'timed') return
      // A partial response or a translation mustn't replace a usable score.
      const coverage = r => r.lines.filter(l => l.words?.length > 1).length
      const matches = new Set(fresh.lines.map(l => key(l.text)))
      if (coverage(fresh) < coverage(cached) || cached.lines.filter(l => matches.has(key(l.text))).length < .7 * cached.lines.length) {
        await this.write(song, { ...cached, checked: Date.now() })
        return
      }
      await this.write(song, fresh)
      return fresh
    },
    async load(song, signal) { const had = await this.read(song); if (had) return had; const r = await lookup(song, signal); await this.write(song, r); return r },
  }
}
