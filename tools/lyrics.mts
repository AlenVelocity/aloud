function isEntry(row: unknown): row is [string, string, string, number] {
  return (
    Array.isArray(row) && row.slice(0, 3).every((v) => typeof v === 'string') && typeof row[3] === 'number'
  )
}
// npm run lyrics -- <library.json> [name filters] : tries many songs and prints only numbers, never the words.
import fs from 'node:fs'
import { fetchLyrics } from '../src/main/lyrics/index.js'
import { isCJ } from '../src/shared/text.js'
const lib: unknown = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')),
  pick = process.argv.slice(3)
if (!Array.isArray(lib) || !lib.every(isEntry)) throw new Error('Invalid library')
const list = lib.filter((x) =>
  pick.length ? pick.some((p) => (x[0] + ' ' + x[1]).toLowerCase().includes(p.toLowerCase())) : true,
)
for (const [name, artist, album, dur] of list) {
  const t = Date.now()
  try {
    const r = await fetchLyrics({ name, artist, album, dur }),
      L = r.lines
    console.log(
      `${name.slice(0, 34).padEnd(34)} | ${artist.slice(0, 14).padEnd(14)} | ${r.kind.padEnd(8)} ${(r.sync || '').padEnd(4)} | lines ${String(L.length).padStart(3)} with words ${String(L.filter((l) => 'words' in l && l.words).length).padStart(3)} | ja ${Math.round((100 * L.filter((l) => isCJ(l.text)).length) / (L.length || 1))}% | first ${(r.kind === 'timed' ? r.lines[0]?.t : undefined) ?? '-'} | recs ${r.records ?? '-'} agree ${r.agree ?? '-'} | ${Date.now() - t} ms`,
    )
  } catch (e) {
    console.log(name, 'ERR', String(e))
  }
}
