import { nativeImage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { isWeb, named, searchCatalogue } from './lyrics/index.js'
import { alike, key } from '../shared/text.js'
import type { Tell } from '../shared/ipc.js'
import type { CurrentSong } from './recording.js'
import type { Artwork, PlayerIcon } from '../shared/player.js'

export function createArtwork(covers: string, current: () => CurrentSong | null, tell: Tell) {
  const cover = (s: CurrentSong) => path.join(covers, s.key + '.jpg')
  function hydrate(me: CurrentSong) {
    if (fs.existsSync(cover(me))) {
      me.art = picture(me)
      me.sharp = nativeImage.createFromPath(cover(me)).getSize().width >= SHARP
    }
  }
  function find(me: CurrentSong, signal: AbortSignal, isCurrentPlayback: () => boolean) {
    // a song that isn't in the library has no cover here, or one the size of a stamp. Apple's public search has it
    const get = async (u: string) => {
      const r = await fetch(u, { signal })
      if (!r.ok) throw new Error('cover ' + r.status)
      return Buffer.from(await r.arrayBuffer())
    }
    const ask = async (waits = [300, 4000, 15000, 60000]) => {
      for (const w of waits) {
        await new Promise((r) => setTimeout(r, w))
        if (!isCurrentPlayback() || me.sharp) return
        try {
          // the words may have come with a better name than the title of the video
          const called = { ...me, ...me.lyrics?.as },
            fits = isWeb(called) && named(called)
          const records = await searchCatalogue(called, 'us', '', signal),
            hits = fits ? records.filter((h) => fits(h.trackName, h.artistName)) : records,
            near = (h: (typeof hits)[number]) => alike(key(h.collectionName || ''), key(me.album))
          if (!hits.length && fits && !me.lyrics) continue
          if (!hits.length) return
          const urls = [
            ...new Set(
              hits
                .sort((a, b) => Number(near(b)) - Number(near(a)))
                .map((h) => h.artworkUrl100)
                .filter((url) => url !== undefined),
            ),
          ].slice(0, 8)
          let url = me.art ? null : urls[0]
          // one song can be on several records. if there is a small cover, only a bigger copy of that same picture will do
          if (me.art) {
            const mine = nativeImage.createFromPath(cover(me))
            for (const u of urls)
              if (unlike(mine, nativeImage.createFromBuffer(await get(u))) < 14) {
                url = u
                break
              }
          }
          // but a still from a video is on no record at all
          if (fits) url ??= urls[0]
          if (!url) return
          const data = await get(url.replace('100x100', '1200x1200'))
          if (isCurrentPlayback() && !me.sharp) onArt({ ...(me.said ?? me), data })
          return
        } catch {}
      }
    }
    ask()
  }
  // how different two pictures are, 0 to 255
  function unlike(a: Electron.NativeImage, b: Electron.NativeImage) {
    if (a.isEmpty() || b.isEmpty()) return 255
    const [p, q] = [a, b].map((i) => i.resize({ width: 16, height: 16, quality: 'best' }).toBitmap())
    let d = 0
    for (let i = 0; i < p.length; i++) d += Math.abs(p[i] - q[i])
    return d / (p.length * 0.75)
  }
  const SHARP = 500
  let shots = 0
  function onArt(a: Omit<Artwork, 'data'> & { data: Buffer | string }) {
    const song = current()
    if (!song || a.name !== (song.said ?? song).name || song.sharp) return
    const i = nativeImage.createFromBuffer(Buffer.isBuffer(a.data) ? a.data : Buffer.from(a.data, 'base64'))
    if (i.isEmpty()) return
    const { width: w, height: h } = i.getSize(),
      n = Math.min(1200, w, h)
    if (song.art && n < SHARP) return
    // square, and no bigger than it is ever shown
    const pic = i
      .crop({
        x: (w - Math.min(w, h)) >> 1,
        y: (h - Math.min(w, h)) >> 1,
        width: Math.min(w, h),
        height: Math.min(w, h),
      })
      .resize({ width: n, height: n, quality: 'best' })
    try {
      fs.mkdirSync(covers, { recursive: true })
      fs.writeFileSync(cover(song), pic.toJPEG(92))
    } catch (e) {
      return console.error('cover', String(e))
    }
    song.sharp = n >= SHARP
    song.art = picture(song)
    tell('art', { key: song.key, art: song.art })
  }
  // Every cover can be had again, so only the newest are kept.
  function tidyCovers(most = 1500) {
    try {
      const all = fs
        .readdirSync(covers)
        .filter((f) => /^[0-9a-f]{16}\.jpg$/.test(f))
        .map((f) => path.join(covers, f))
        .map((f) => ({ f, at: fs.statSync(f).mtimeMs }))
      for (const { f } of all.sort((a, b) => b.at - a.at).slice(most)) fs.rmSync(f, { force: true })
    } catch {}
  }
  const picture = (s: CurrentSong) => `aloud://app/covers/${s.key}.jpg?${++shots}`

  return { find, hydrate, onArt, tidyCovers }
}

/** The icon of a player, as a data URL. */
export function iconUrl({ size, data }: PlayerIcon) {
  const pixels = Buffer.from(data, 'base64')
  if (pixels.length !== size * size * 4) return null
  const image = nativeImage.createFromBitmap(pixels, { width: size, height: size })
  return image.isEmpty() ? null : image.toDataURL()
}
