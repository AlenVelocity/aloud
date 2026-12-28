import type { Lyrics, Version } from '../shared/lyrics.js'
import type { Comparison, Tell, Versions } from '../shared/ipc.js'
import type { CurrentSong } from './recording.js'
import type { makeStore } from './lyrics/index.js'
import { findVersions, usable } from './lyrics/versions.js'
import { difference } from './lyrics/choose.js'
import { nudgeOf, versionOf } from '../shared/versions.js'

type Store = Pick<ReturnType<typeof makeStore>, 'read' | 'write' | 'remove'>
interface VersionOptions {
  /** What Aloud found by itself, the file somebody gave it, and the version they chose instead. */
  stores: { found: Store; imported: Store; picked: Store }
  nudges: Record<string, number>
  tell: Tell
  /** Adds readings, if they are wanted. */
  spell(lyrics: Lyrics): Promise<unknown>
  /** Puts these words on the screen. */
  show(song: CurrentSong, lyrics: Lyrics): void
  isCurrent(song: CurrentSong): boolean
  search?: typeof findVersions
}

/** Puts these lyrics where the older ones by that name are, or adds them. */
function put(list: Version[], lyrics: Version['lyrics']) {
  const id = versionOf(lyrics)
  if (list.some((v) => v.id === id)) return list.map((v) => (v.id === id ? { id, lyrics } : v))
  return id === 'aloud' ? [{ id, lyrics }, ...list] : [...list, { id, lyrics }]
}

function compared(using: Lyrics | null | undefined, { id, lyrics }: Version): Comparison | undefined {
  if (id === versionOf(using) || using?.kind !== 'timed' || lyrics.kind !== 'timed') return
  return difference(using.lines, lyrics.lines)
}

// The versions of the lyrics of the song that is playing, for choosing one by hand.
export function createVersions({
  stores: { found, imported, picked },
  nudges,
  tell,
  spell,
  show,
  isCurrent,
  search = findVersions,
}: VersionOptions) {
  let about: { song: CurrentSong; list: Version[]; state: Versions['state']; job: AbortController } | null =
    null

  async function send(me: NonNullable<typeof about>) {
    const { song, state } = me
    await Promise.all(me.list.map((v) => spell(v.lyrics)))
    if (about !== me || !isCurrent(song) || me.state !== state) return
    tell('versions', {
      key: song.key,
      using: versionOf(song.lyrics),
      state,
      list: me.list.map((v) => ({
        ...v,
        nudge: nudgeOf(nudges, song.key, v.id),
        compared: compared(song.lyrics, v),
      })),
    })
  }
  /** The ones that need no asking: Aloud's pick, a file, and the one in use. */
  async function known(song: CurrentSong) {
    const list: Version[] = [],
      add = (lyrics: Lyrics | null | undefined) => {
        if (usable(lyrics) && !list.some((v) => v.id === versionOf(lyrics)))
          list.push({ id: versionOf(lyrics), lyrics })
      }
    const using = versionOf(song.lyrics)
    add(using === 'aloud' ? song.lyrics : await found.read(song))
    add(using === 'file' ? song.lyrics : await imported.read(song))
    add(song.lyrics)
    return list
  }
  return {
    /** The words somebody chose for this song, or their own file. Null if they left it to Aloud. */
    async kept(song: CurrentSong) {
      const chosen = await picked.read(song)
      if (chosen) return chosen
      const file = await imported.read(song)
      return file?.unused ? null : file
    },
    /** Sends what there is at once, and everything else when it has been found. */
    async list(song: CurrentSong) {
      if (about?.song === song && about.state !== 'offline') return send(about)
      about?.job.abort()
      const me = (about = {
        song,
        list: [] as Version[],
        state: 'searching' as Versions['state'],
        job: new AbortController(),
      })
      me.list = await known(song)
      if (about !== me) return
      await send(me)
      try {
        const all = await search(song, me.list, me.job.signal)
        // Better words may have come in from Apple while it was looking.
        const mine = song.lyrics
        me.list = usable(mine) ? put(all, mine) : all
        me.state = 'done'
      } catch (e) {
        if (me.job.signal.aborted) return
        me.state = 'offline'
        console.error('versions', String(e))
      }
      await send(me)
    },
    async use(song: CurrentSong, id: string) {
      const version = about?.song === song ? about.list.find((v) => v.id === id) : undefined
      if (!version || id === versionOf(song.lyrics)) return
      const { lyrics } = version
      const file = await imported.read(song)
      if (id === 'aloud' || id === 'file') {
        await picked.remove(song)
        if (file && !!file.unused !== (id === 'aloud'))
          await imported.write(song, { ...file, unused: id === 'aloud' })
        if (id === 'aloud' && !(await found.read(song))) await found.write(song, lyrics)
      } else await picked.write(song, { ...lyrics, picked: id })
      if (!isCurrent(song)) return
      show(song, id === 'aloud' || id === 'file' ? lyrics : { ...lyrics, picked: id })
      if (about?.song === song) await send(about)
    },
    /** The song has other words now. */
    async changed(song: CurrentSong) {
      if (about?.song !== song || !usable(song.lyrics)) return
      about.list = put(about.list, song.lyrics)
      await send(about)
    },
    forget() {
      about?.job.abort()
      about = null
    },
  }
}
