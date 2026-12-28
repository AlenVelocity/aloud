import type { Lyrics, TimedLyrics, TextLine, RawLine, Recording } from '../../shared/lyrics.js'
import type { Candidate, Clue } from './choose.js'
import { catalogueResults, object, upload, savedLyrics, type CatalogueSong, type Upload } from './values.js'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { key, alike, tidy } from '../../shared/text.js'
import { scriptIn, scriptOf, sungIn } from '../../shared/script.js'
import { readLrc, readWords } from './parse.js'
import { choose, original, looksRomanised, TIMING_VERSION } from './choose.js'

export type SearchResult = Upload & { script: string } & (
    { timed: true; lines: RawLine[] } | { timed: false; lines: TextLine[] }
  )
const requestTimeoutMs = 9000
const retryStepMs = 400
const minimumRetainedText = 0.7
const catalogueWaitMs = 4000
const searchToleranceSeconds = 2.6
const catalogueToleranceSeconds = 2.5
const titleOnlyToleranceSeconds = 1.2
const maximumCandidates = 24
const maximumWordRequests = 7
const oneDayMs = 86_400_000
const untimedExpiryMs = 3 * oneDayMs
const refreshIntervalMs = 14 * oneDayMs

// Finds the words for a song: LRCLIB for lyrics, Apple's public catalogue search for a song's name in its own script.

const UA = { 'User-Agent': 'aloud/0.1' },
  API = 'https://lrclib.net/api',
  FORMAT = 4
export class Offline extends Error {}

async function get(url: string, signal?: AbortSignal, tries = 2): Promise<unknown> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, {
        headers: UA,
        signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(requestTimeoutMs)]),
      })
      if (r.status === 404) return null
      if (r.ok) return await r.json()
      throw new Error('status ' + r.status)
    } catch (e) {
      if (signal?.aborted) throw e
      if (i >= tries) throw new Offline(e instanceof Error ? e.message : String(e))
      await new Promise((r) => setTimeout(r, retryStepMs * (i + 1)))
    }
  }
}

// Things catalogues add to a title that people who file lyrics leave out.
export const bare = (s: string) =>
  tidy(s)
    .replace(/\s*[([（【][^)\]）】]*[)\]）】]/g, '')
    .replace(/\s+-\s*(reload|remaster(ed)?|single|from|feat).*$/i, '')
    .replace(/\s+-[^-]+-\s*$/, '')
    .replace(/\s*(feat\.|ft\.).*$/i, '')
    .trim()
const people = (s: string) =>
  tidy(s)
    .split(/\s*(?:\/|,|&|、|feat\.|ft\.| x | with | — | - )\s*/i)
    .map((x) => x.replace(/\(.*?\)/g, '').trim())
    .filter(Boolean)
const VERSION = /\b(instrumental|karaoke|off ?vocal|inst\.?)\b/i

export const songKey = (s: Recording) =>
  crypto
    .createHash('sha1')
    .update([key(s.name), key(s.artist), Math.round(s.dur)].join('|'))
    .digest('hex')
    .slice(0, 16)

export async function searchCatalogue(song: Recording, country: string, lang: string, signal?: AbortSignal) {
  const p = new URLSearchParams({
    term: `${people(song.artist)[0] || ''} ${bare(song.name) || song.name}`.trim(),
    entity: 'song',
    limit: '12',
    country,
  })
  if (lang) p.set('lang', lang)
  const r = await get('https://itunes.apple.com/search?' + p, signal, 1)
  return catalogueResults(r).filter(
    (x) => Math.abs(x.trackTimeMillis / 1000 - song.dur) < catalogueToleranceSeconds,
  )
}

// Apple's shops file a song by where it comes from, and each one has its name as written there.
const SHOPS: [RegExp, string, string, string][] = [
  [/k-?pop|korean|trot/i, 'ko', 'kr', 'ko_kr'],
  [/j-?pop|anime|japan|enka|kayo|vocaloid/i, 'ja', 'jp', 'ja_jp'],
  [/canto|hk-pop/i, 'zh', 'hk', 'zh_hk'],
  [/mandopop|chinese|c-pop|tai-?pop/i, 'zh', 'tw', 'zh_tw'],
  [/russia/i, 'cyrl', 'ru', 'ru_ru'],
  [/thai/i, 'thai', 'th', 'th_th'],
  [/arab|levant|khaleej|maghreb/i, 'arab', 'ae', 'ar_ae'],
  [/israel|hebrew/i, 'hebr', 'il', 'he_il'],
  [/greek/i, 'grek', 'gr', 'el_gr'],
]
const shopOf = (genre?: string) => {
  const s = SHOPS.find(([re]) => re.test(genre || ''))
  return s && { script: s[1], country: s[2], lang: s[3] }
}
const waitForCatalogue = (p: Promise<CatalogueSong[]>, ms: number) =>
  Promise.race([p, new Promise<CatalogueSong[]>((ok) => setTimeout(ok, ms, []).unref?.())])

async function localTitles(
  song: Recording,
  shortTitle: string,
  shop: ReturnType<typeof shopOf>,
  hit: CatalogueSong | undefined,
  creditedArtist: (artist: string) => boolean,
  signal?: AbortSignal,
) {
  const { country, lang } = shop ?? { country: 'jp', lang: 'ja_jp' }
  let matches: CatalogueSong[] = []
  if (shop && hit) {
    const query = new URLSearchParams({ id: String(hit.trackId), country, lang })
    const response = await get('https://itunes.apple.com/lookup?' + query, signal, 1)
    matches = catalogueResults(response)
  }
  if (!matches.length) {
    const candidates = await searchCatalogue(song, country, lang, signal)
    matches = candidates.filter((item) => creditedArtist(item.artistName) || scriptIn(item.artistName))
  }
  const titles = new Map(matches.map((item) => [key(bare(item.trackName)), item]))
  titles.delete(key(shortTitle))
  return titles
}

export async function find(song: Recording, signal?: AbortSignal) {
  const all = new Map<number, SearchResult>(),
    names = [...new Set([tidy(song.name), bare(song.name)].filter(Boolean))],
    artists = people(song.artist)
  const shortTitle = names[names.length - 1]
  const billed = (name: string) => {
    const a = key(name)
    return artists.some((w) => {
      const k = key(w)
      return k && (a.includes(k) || k.includes(a) || alike(a, k) > 0.6)
    })
  }
  const add = (list: Upload[], strict = true) => {
    for (const r of list) {
      if (
        all.has(r.id) ||
        Math.abs(r.duration - song.dur) > searchToleranceSeconds ||
        (strict && !billed(r.artistName))
      )
        continue
      if (
        VERSION.test(r.trackName) !== VERSION.test(song.name) &&
        (VERSION.test(r.trackName) || !r.syncedLyrics)
      )
        continue
      const result = r.syncedLyrics
        ? { timed: true as const, lines: readLrc(r.syncedLyrics) }
        : {
            timed: false as const,
            lines: String(r.plainLyrics || '')
              .split(/\r?\n/)
              .map(tidy)
              .filter(Boolean)
              .map((text) => ({ text })),
          }
      all.set(r.id, { ...r, ...result, script: scriptOf(result.lines).id })
    }
  }
  const search = async (q: Record<string, string>): Promise<Upload[]> => {
    const result = await get(API + '/search?' + new URLSearchParams(q), signal)
    return Array.isArray(result) ? result.filter(upload) : []
  }
  const synced = () => [...all.values()].filter((r) => r.syncedLyrics)
  // Asked at the same time, and only waited for when the records alone can't settle the language.
  const catalogueQuery = searchCatalogue(song, 'us', '', signal).catch(() => [])
  const first = await Promise.allSettled([
    search({ track_name: names[0], artist_name: artists[0] || '' }),
    search({ q: `${shortTitle} ${artists[0] || ''}`.trim() }),
    ...(names.length > 1 ? [search({ track_name: names[1], artist_name: artists[0] || '' })] : []),
    ...(artists[1] ? [search({ track_name: shortTitle, artist_name: artists[1] })] : []),
  ])
  if (first[0].status === 'rejected' && first.every((f) => f.status === 'rejected')) throw first[0].reason
  for (const result of first) if (result.status === 'fulfilled') add(result.value)

  const clue: Clue = {
    name: song.name,
    title: bare(song.name),
    artist: song.artist,
    audio: song.audio ?? null,
    home: null,
  }
  const has = (script: string | null) => synced().some((r) => r.script === script)
  // Nothing to read, or only copies spelled out in Latin letters.
  const needsMoreRecords = () =>
    synced().length < 2 || synced().every((r) => r.script === 'latn' && looksRomanised(r.lines))
  const requestedScript = sungIn(song.name) ?? clue.audio ?? scriptIn(song.name)
  const languageSettled =
    !needsMoreRecords() &&
    (requestedScript ? has(requestedScript) : synced().every((r) => r.script === 'latn'))
  if (!languageSettled) {
    // "Japanese ver." is often filed without its dashes and brackets.
    const note =
      sungIn(song.name) && !has(requestedScript) && song.name.match(/[a-z]+\.?\s*(ver\b|version)/i)?.[0]
    if (note) add(await search({ q: `${shortTitle} ${note} ${artists[0] || ''}`.trim() }))
    const same = (h: CatalogueSong) => key(bare(h.trackName)) === key(shortTitle),
      hits = (await waitForCatalogue(catalogueQuery, catalogueWaitMs)).filter(
        (h) => billed(h.artistName) && sungIn(h.trackName) === sungIn(song.name),
      )
    const hit = hits.find(same) ?? hits.find((h) => alike(key(bare(h.trackName)), key(shortTitle)) > 0.5),
      shop = shopOf(hit?.primaryGenreName)
    clue.home = shop?.script ?? null
    clue.cantonese = shop?.country === 'hk'
    // Apple files many songs under an English or spelled-out name. Ask the shop at home what it is really called.
    if (needsMoreRecords() || (shop && !has(shop.script))) {
      try {
        const titles = await localTitles(song, shortTitle, shop, hit, billed, signal)
        for (const h of [...titles.values()].slice(0, 2)) {
          const name = bare(h.trackName)
          clue.home ??= scriptIn(name)
          if (!artists.some((w) => key(w) === key(h.artistName))) artists.push(h.artistName)
          add(await search({ track_name: name, artist_name: artists[0] }))
          if (needsMoreRecords() || (clue.home && !has(clue.home)))
            add(await search({ q: `${name} ${h.artistName}` }))
        }
      } catch (e) {
        if (signal?.aborted) throw e
      }
    }
  }
  // last try: the name alone, but only with a near exact title and length
  if (!synced().length) {
    const byTitle = await search({ track_name: shortTitle })
    const exact = byTitle.filter(
      (record) =>
        key(bare(record.trackName)) === key(shortTitle) &&
        Math.abs(record.duration - song.dur) < titleOnlyToleranceSeconds &&
        shortTitle.length > 5,
    )
    add(exact, false)
  }
  return { list: [...all.values()], clue }
}

const named = <T extends TextLine>(r: Upload & { script: string; lines: T[] }) => ({
  id: r.id,
  dur: r.duration,
  name: r.trackName,
  lines: r.lines,
  script: r.script,
  exact: r.hasWordSync,
})
/** Fetches the word times of the uploads that have them. */
export async function addWords(records: Candidate[], signal?: AbortSignal) {
  await Promise.allSettled(
    records
      .filter((r) => r.exact && !r.words)
      .map(async (r) => {
        const f = await get(`${API}/get/${r.id}`, signal, 1)
        if (object(f) && typeof f.lyricsfile === 'string' && f.lyricsfile) r.words = readWords(f.lyricsfile)
      }),
  )
}
export const candidates = (list: SearchResult[]): Candidate[] => list.filter((r) => r.timed).map(named)

export async function fetchLyrics(song: Recording, signal?: AbortSignal): Promise<Lyrics> {
  if (VERSION.test(song.name)) return { kind: 'none', lines: [] }
  const { list, clue } = await find(song, signal)
  return settleOn(song, list, clue, signal)
}
/** What Aloud goes with when nobody has said otherwise. */
export async function settleOn(
  song: Recording,
  list: SearchResult[],
  clue: Clue,
  signal?: AbortSignal,
): Promise<Lyrics> {
  const synced = candidates(list)
  if (synced.length) {
    const near = original(synced, clue)
      .sort((a, b) => Math.abs(a.dur - song.dur) - Math.abs(b.dur - song.dur))
      .slice(0, maximumCandidates)
    await addWords(near.filter((r) => r.exact).slice(0, maximumWordRequests), signal)
    const got = choose(near, song.dur, clue)
    if (got) return { kind: 'timed', ...(clue.cantonese ? { lang: 'yue' } : {}), ...got }
  }
  const plain = list.filter((r) => r.plainLyrics && r.plainLyrics.trim().length > 20)
  const [r] = plain.length ? original(plain.map(named), clue) : []
  if (r) return { kind: 'untimed', from: r.id, lines: r.lines.map((l) => ({ text: l.text })) }
  return { kind: list.some((r) => r.instrumental) ? 'instrumental' : 'none', lines: [] }
}

// Kept in the app's own data folder. A song that had nothing is asked about again after three days.
// Before format 4 a Japanese copy could push out the original. Everything else from then is still good.
const compatibleFormatThree = (r: Lyrics) =>
  r.format === 3 &&
  (r.local || r.source === 'apple' || (r.kind === 'timed' && !['ja', 'zh'].includes(scriptOf(r.lines).id)))
export function makeStore(dir: string, lookup = fetchLyrics) {
  const file = (s: Recording) => path.join(dir, songKey(s) + '.json')
  return {
    async read(song: Recording) {
      try {
        const result: unknown = JSON.parse(await fs.readFile(file(song), 'utf8'))
        if (!savedLyrics(result)) return null
        if (result.format !== FORMAT && !compatibleFormatThree(result)) return null
        if (
          result.kind !== 'timed' &&
          !result.picked &&
          result.saved != null &&
          Date.now() - result.saved > untimedExpiryMs
        )
          return null
        return result
      } catch {
        return null
      }
    },
    async remove(song: Recording) {
      await fs.rm(file(song), { force: true })
    },
    async write(song: Recording, r: Lyrics) {
      await fs.mkdir(dir, { recursive: true })
      const f = file(song)
      await fs.writeFile(f + '.part', JSON.stringify({ ...r, format: FORMAT, saved: Date.now() }))
      await fs.rename(f + '.part', f)
    },
    async refresh(song: Recording, cached: Lyrics, signal?: AbortSignal) {
      if (cached.local || cached.source === 'apple' || cached.kind !== 'timed') return
      const ageMs = Date.now() - (cached.checked ?? cached.saved ?? 0)
      if (cached.timingVersion === TIMING_VERSION && ageMs < refreshIntervalMs) return
      if (cached.checked && ageMs < oneDayMs) return
      const fresh = await lookup(song, signal)
      if (signal?.aborted || fresh.kind !== 'timed') return
      // A partial response or a translation mustn't replace a usable score.
      const coverage = (r: TimedLyrics) => r.lines.filter((l) => (l.words?.length ?? 0) > 1).length
      const matches = new Set(fresh.lines.map((l) => key(l.text)))
      if (
        coverage(fresh) < coverage(cached) ||
        cached.lines.filter((l) => matches.has(key(l.text))).length <
          minimumRetainedText * cached.lines.length
      ) {
        await this.write(song, { ...cached, checked: Date.now() })
        return
      }
      await this.write(song, fresh)
      return fresh
    },
    async load(song: Recording, signal?: AbortSignal) {
      const had = await this.read(song)
      if (had) return had
      const r = await lookup(song, signal)
      await this.write(song, r)
      return r
    },
  }
}
