import { object } from './lyrics/values.js'
import { dialog, net, type BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { makeStore, fetchLyrics, songKey, Offline } from './lyrics/index.js'
import { createVersions } from './versions.js'
import { nudgeOf, setNudge, versionOf } from '../shared/versions.js'
import { makeApple, blend, recheckBlend } from './lyrics/apple.js'
import { readTTML } from './lyrics/ttml.js'
import { spellOut, tongueOf } from './reading/index.js'
import { scriptIn } from '../shared/script.js'
import { joined } from '../shared/reading.js'
import { createArtwork } from './artwork.js'
import { sameSong, createPlaybackGeneration, type CurrentSong } from './recording.js'
import { couldBeSong, fromWeb, meanwhile, tooShort } from './web.js'
import type { Tell, Song, PlaybackReport } from '../shared/ipc.js'
import { isAppleMusic, type PlayerState } from '../shared/player.js'
import type { Lyrics } from '../shared/lyrics.js'
import type { Preferences } from './settings.js'
import { setTimeout as delay } from 'node:timers/promises'

const skipDelayMs = 350,
  retryLimitMs = 60_000,
  appleCheckDelaysMs = [2500, 5000, 12000, 30000]
const readingOnlyWaitMs = 1500,
  originalTextWaitMs = 60
const maximumImportBytes = 2_000_000
export function createPlayback(
  home: string,
  settings: Preferences,
  tell: Tell,
  window: () => BrowserWindow | null,
) {
  const films = path.join(home, 'films'),
    covers = path.join(home, 'covers')
  const store = makeStore(path.join(home, 'lyrics')),
    imported = makeStore(path.join(home, 'imported')),
    picked = makeStore(path.join(home, 'picked'))
  const apple = makeApple(process.env.ALOUD_APPLE)
  const playback = createPlaybackGeneration()
  // Somebody chose these words, so nothing that is found replaces them.
  const chosen = (lyrics?: Lyrics | null) => versionOf(lyrics) !== 'aloud'
  let song: CurrentSong | null = null,
    last: PlayerState | null = null
  const artwork = createArtwork(covers, () => song, tell)
  const versions = createVersions({
    stores: { found: store, imported, picked },
    nudges: settings.nudge,
    tell,
    spell: addMissingReadings,
    isCurrent: (s) => s === song,
    show(s, lyrics) {
      s.lyrics = lyrics
      tell('lyrics', wire(s))
    },
  })
  const incompleteReportGraceMs = 2500,
    radioDurationSeconds = 600
  let blank = 0
  function onState(s: PlayerState) {
    const { web = false } = s,
      isSong = !web || couldBeSong({ name: s.name ?? '', artist: s.artist ?? '', dur: s.dur ?? 0 })
    if (web && tooShort(s.dur ?? 0)) s = meanwhile(s, last, song)
    // between songs a player can say it is playing without knowing what yet. wait for it, but not for ever: radio never gives a length
    if (s.state === 'playing' || s.state === 'paused') {
      if (s.name && (s.dur ?? 0) > 0) blank = 0
      else {
        blank ||= Date.now()
        if (Date.now() - blank < incompleteReportGraceMs) return
        s = s.name ? { ...s, dur: radioDurationSeconds } : { state: 'stopped', from: s.from, app: s.app }
      }
    }
    last = s
    const has = s.name && (s.dur ?? 0) > 0 && (s.state === 'playing' || s.state === 'paused')
    if (!has) {
      if (s.state === 'closed' || s.state === 'stopped' || s.state === 'denied') {
        if (song) {
          song = null
          playback.cancel()
        }
      }
    } else {
      const elsewhere = !isAppleMusic(s.from)
      if (!sameSong(s, song)) {
        const said = { name: s.name!, artist: s.artist || '' },
          rest = { album: s.album || '', dur: s.dur!, elsewhere }
        if (!web) take({ ...said, ...rest })
        else if (isSong) take({ ...fromWeb(said.name, said.artist), ...rest, said })
        else take({ ...said, ...rest, said, other: true })
      } else if (song) song.elsewhere = elsewhere
    }

    const key = has && song ? song.key : null
    return { report: s, key }
  }
  type Next = Pick<CurrentSong, 'name' | 'artist' | 'album' | 'dur' | 'elsewhere' | 'said' | 'web' | 'other'>
  function take(next: Next) {
    song = { ...next, key: songKey(next) }
    const me = song
    const { signal, isCurrentPlayback } = playback.begin()
    const began = Date.now()
    // Anonymous sheets can only belong to a song that Apple Music itself is playing.
    const findSheet = () => apple.find(me, me.elsewhere ? undefined : began).catch(() => null)
    // a kept song is there at once, with its cover. a new one waits a moment, so skipping through ten songs asks for one
    versions.forget()
    versions
      .kept(me)
      .then((kept) => kept || store.read(me))
      .then(async (had) => {
        if (!isCurrentPlayback()) return
        artwork.hydrate(me)
        me.film = film(me)
        tell('song', wire(me, !!had))
        // The first position can arrive before the cache read finishes. Repeat
        // it with the song so the renderer needn't wait for a second report.
        if (last && sameSong(last, me)) tell('state', reported(last, me.key))
        if (me.other) return await finish({ kind: 'none', lines: [] })
        if (had) await finish(had)
        if (!isCurrentPlayback() || chosen(had)) return
        if (had?.source === 'apple') {
          const checked = await recheckBlend(
            had,
            findSheet,
            async () => {
              await delay(skipDelayMs)
              if (!isCurrentPlayback() || me.lyrics !== had) return null
              return fetchLyrics({ ...me, audio: apple.audio(me) }, signal).catch(() => null)
            },
            signal,
          )
          if (!checked || !isCurrentPlayback() || me.lyrics !== had) return
          if (checked.changed) await settle(checked.lyrics)
          else await store.write(me, checked.lyrics)
          return
        }
        const found = await official()
        if (!isCurrentPlayback()) return
        if (!found && !me.elsewhere) later()
        if (had) {
          if (found) return
          try {
            const fresh = await store.refresh(me, had, signal)
            if (fresh && isCurrentPlayback()) await settle(fresh)
          } catch (e) {
            if (isCurrentPlayback() && !(e instanceof Offline)) console.error('lyrics refresh', String(e))
          }
          return
        }
        // Apple often has a time for each line only. Somebody else may have timed the words.
        if (found && me.lyrics?.sync === 'word') return
        await delay(skipDelayMs)
        if (!isCurrentPlayback()) return
        for (let wait = 4000; isCurrentPlayback(); wait = Math.min(wait * 1.6, retryLimitMs)) {
          try {
            const got = await fetchLyrics(me, signal)
            if (isCurrentPlayback()) await settle(got)
            return
          } catch (e) {
            if (!isCurrentPlayback()) return
            if (!(e instanceof Offline)) {
              console.error('lyrics', e)
              if (!me.lyrics) finish({ kind: 'none', lines: [] })
              return
            }
            if (!me.lyrics) finish({ kind: 'none', lines: [], offline: true, online: net.isOnline() })
            await delay(wait)
          }
        }
      })
      .catch((e) => console.error('lyrics', String(e)))
    // Apple's own words win. Anything else can only lend them its word times.
    const settle = async (got: Lyrics) => {
      if (!isCurrentPlayback() || chosen(me.lyrics)) return
      const best =
        got.source !== 'apple' && me.lyrics?.kind === 'timed' && me.lyrics.source === 'apple'
          ? blend(me.lyrics, got)
          : got
      if (best === me.lyrics) return
      await store.write(me, best).catch((e) => console.error('lyrics', String(e)))
      await finish(best)
    }
    const official = async () => {
      const got = await findSheet()
      me.audio = apple.audio(me)
      if (!got || !isCurrentPlayback() || chosen(me.lyrics)) return false
      await settle(blend(got, me.lyrics))
      return true
    }
    // Music asks for the words when the song starts, so they can land a little after it.
    const later = async () => {
      for (const w of appleCheckDelaysMs) {
        await delay(w)
        if (!isCurrentPlayback() || chosen(me.lyrics) || me.lyrics?.source === 'apple' || (await official()))
          return
      }
    }
    const finish = async (got: Lyrics) => {
      if (!isCurrentPlayback() || chosen(me.lyrics)) return
      me.lyrics = got
      // Loading a dictionary for the first time shouldn't hold back the original,
      // but a song that is only read in Latin letters may as well start in them.
      const ready = addMissingReadings(got),
        late = await Promise.race([
          ready.then(() => false),
          delay(settings.romaji === 'only' ? readingOnlyWaitMs : originalTextWaitMs, true),
        ])
      if (isCurrentPlayback() && me.lyrics === got) tell('lyrics', wire(me))
      if (late && (await ready) && isCurrentPlayback() && me.lyrics === got) tell('lyrics', wire(me))
      if (me.lyrics === got) await versions.changed(me)
    }
    if (!me.other) artwork.find(me, signal, isCurrentPlayback)
  }
  // Adds the reading of every line that hasn't got one. True if that changed anything.
  async function addMissingReadings(lyrics?: Lyrics) {
    if (settings.romaji === 'off' || !lyrics) return false
    const { lines } = lyrics,
      todo = lines.filter(
        (l) =>
          !l.read &&
          scriptIn(l.text) &&
          (!l.romaji || ('words' in l && Array.isArray(l.words) && l.words.length)),
      )
    if (!todo.length) return false
    try {
      const said = await spellOut(todo, tongueOf(lyrics))
      todo.forEach((l, i) => {
        if (said[i]) {
          l.read = said[i]
          l.romaji ||= joined(said[i])
        }
      })
      return said.some(Boolean)
    } catch (e) {
      console.error('reading', String(e))
      return false
    }
  }

  async function changeLyrics(me: CurrentSong, reset: boolean) {
    try {
      if (reset) {
        await imported.remove(me)
        const { name, artist, album, dur, elsewhere, said, web, other } = me
        if (me === song) take({ name, artist, album, dur, elsewhere, said, web, other })
        return
      }
      const win = window()
      if (!win) return
      const result = await dialog.showOpenDialog(win, {
        title: 'Lyrics for ' + me.name,
        properties: ['openFile'],
        filters: [{ name: 'Timed lyrics', extensions: ['ttml'] }],
      })
      if (result.canceled) return
      if (song !== me) return tell('note', 'Song changed. No lyrics added.')
      const file = result.filePaths[0]
      if ((await fs.promises.stat(file)).size > maximumImportBytes)
        return tell('note', 'Choose a TTML file under 2 MB')
      const lyrics = readTTML(await fs.promises.readFile(file, 'utf8'), me.dur)
      await imported.write(me, lyrics)
      await picked.remove(me)
      me.lyrics = lyrics
      await addMissingReadings(lyrics)
      if (song === me) tell('lyrics', wire(me))
      await versions.changed(me)
    } catch {
      if (song === me)
        tell('note', reset ? 'Could not restore lyrics' : 'Could not use this TTML file for this song')
    }
  }

  const reported = (s: PlayerState, key: string | null): PlaybackReport => ({
    state: s.state,
    pos: s.pos ?? 0,
    at: s.at ?? Date.now(),
    waiting: !!s.waiting,
    key,
    from: s.from ?? null,
    app: s.app ?? null,
    can: s.can ?? null,
  })
  const wire = (s: CurrentSong, soon?: boolean): Song => ({
    key: s.key,
    ...(s.lyrics?.as ?? { name: s.name, artist: s.artist }),
    album: s.album,
    dur: s.dur,
    art: s.art || null,
    film: s.film || null,
    nudge: nudgeOf(settings.nudge, s.key, versionOf(s.lyrics)),
    romaji: settings.romaji,
    lyrics: s.lyrics || null,
    soon,
  })
  // a finished film for this song, if one was put in the films folder. see src/stage/README.md
  function film(s: CurrentSong) {
    try {
      for (const d of fs.readdirSync(films)) {
        const f: unknown = JSON.parse(fs.readFileSync(path.join(films, d, 'film.json'), 'utf8'))
        if (
          !object(f) ||
          typeof f.name !== 'string' ||
          typeof f.min !== 'number' ||
          typeof f.max !== 'number' ||
          (f.page !== undefined && typeof f.page !== 'string')
        )
          continue
        if (new RegExp(f.name, 'i').test(s.name) && s.dur >= f.min && s.dur <= f.max)
          return `aloud://app/films/${encodeURIComponent(d)}/${f.page || 'index.html'}`
      }
    } catch {}
    return null
  }

  return {
    versions,
    get nudge() {
      return song ? nudgeOf(settings.nudge, song.key, versionOf(song.lyrics)) : 0
    },
    setNudge(by: number, id = versionOf(song?.lyrics)) {
      if (song) setNudge(settings.nudge, song.key, id, by)
    },
    /** Spells out the song, and every version of it that was asked for, after the setting has changed. */
    async respell(me: CurrentSong) {
      await addMissingReadings(me.lyrics)
      if (me !== song) return
      tell('lyrics', wire(me))
      await versions.changed(me)
    },
    get song() {
      return song
    },
    get last() {
      return last
    },
    artwork,
    wire,
    reported,
    changeLyrics,
    onState,
    films,
    covers,
  }
}
