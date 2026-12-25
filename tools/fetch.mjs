// node tools/fetch.mjs <library.json> <name part> <artist part> <out folder> : one song's record and cover, for look.mjs. Keep the folder outside the repo.
import fs from 'node:fs'; import { fetchLyrics, searchCatalogue } from '../src/main/lyrics/index.js'
const [lib, a, b, out] = process.argv.slice(2), x = JSON.parse(fs.readFileSync(lib)).find(x => x[0].toLowerCase().startsWith(a.toLowerCase()) && x[1].toLowerCase().includes(b.toLowerCase())); if (!x) throw new Error('not in the library')
const song = { name: x[0], artist: x[1], dur: x[3] }, l = await fetchLyrics(song), id = a.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase(); fs.mkdirSync(out, { recursive: true })
const hit = (await searchCatalogue(song, 'us').catch(() => []))[0]; let art; if (hit) { art = `${out}/${id}.jpg`; fs.writeFileSync(art, Buffer.from(await (await fetch(hit.artworkUrl100.replace('100x100', '300x300'))).arrayBuffer())) }
fs.writeFileSync(`${out}/${id}.json`, JSON.stringify({ ...song, kind: l.kind, lines: l.lines, art })); console.log(id, l.kind, l.sync, l.lines.length, !!art)
