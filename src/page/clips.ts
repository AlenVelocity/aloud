import type { ClipSound, ClipState, Shape } from '../shared/clips.js'
import type { AloudBridge, Song } from '../shared/ipc.js'
import type { CoverImage, Ink, LookId, LookRecord, RendererId } from '../stage/looks/types.js'
import { clock, longestClipSeconds, SHAPES } from '../shared/clips.js'
import { excerpt, framing, passages, reach, span, type Passage } from '/stage/looks/excerpt.js'
import { fitPixels } from '/stage/looks/budget.js'
import { LOOKS, openLooks } from '/stage/looks/index.js'
import { inks, sample } from '/stage/kinetic/ink.js'
import { setTongue } from '/stage/index.js'
import { makeAlong, type ClipPlayer } from './clip-along.js'
import { cutSound, readSound, sampleRate } from './clip-audio.js'
import { makeClipLines } from './clip-lines.js'
import { element as $ } from './dom.js'
import { makeLookTiles } from './look-tiles.js'
import { prepareSong } from './prepare-song.js'
import { makeRuler, makeScale } from './scale.js'

// Choosing a few lines of a song and saving them as a video. Everything in here is about a copy of the song as it was
// when it was opened, so whatever the player does meanwhile makes no difference. The preview is silent until somebody
// listens. Then it follows the player, or the file they gave for the video.

interface ClipHost {
  say: AloudBridge['say']
  reduced: MediaQueryList
  can(id: LookId): boolean
  /** The look to start with. */
  look(): RendererId
  /** 0 to 1. */
  wild(): number
  heldNotes(): boolean
  player: ClipPlayer
  note(text: string): void
  changed(): void
}
interface Sound {
  id: number
  name: string
  buffer: AudioBuffer
  /** How much later the song is in this file. */
  shift: number
}

const words = LOOKS.filter((l) => l.kind === 'words')
const farthestShift = 5
const noticeableSeconds = 2
// What it opens with. Long enough to be something already, and as long as one page of a story.
const usualSeconds = 15
const fadeMs = 160
const reshapeMs = 280
const later = (by: number) =>
  by ? `${Math.abs(by).toFixed(2)} s ${by < 0 ? 'earlier' : 'later'}` : 'In time'
const isRenderer = (id: LookId): id is RendererId => id !== 'auto' && id !== 'lyrics'

export function makeClips(host: ClipHost) {
  const { say, reduced, player } = host
  const page = $('clip'),
    frame = $('clipFrame'),
    picture = $('clipPicture'),
    saveButton = $('clipSave'),
    listenButton = $('clipListen'),
    body = document.body.classList
  let song: Song | null = null,
    nudge = 0,
    prepared: ReturnType<typeof prepareSong> | null = null,
    list: Passage[] = [],
    record: LookRecord | null = null,
    part = { from: 0, to: 1 },
    ink: Ink[] = [],
    cover: CoverImage | null = null,
    look: RendererId = 'dive',
    trying: RendererId | null = null,
    shape: Shape = 'tall',
    state: ClipState = { state: 'idle' },
    // What is chosen is no longer what is being saved.
    other = false,
    opening = false,
    // When the loop began, on the clock of whatever keeps it.
    began = 0,
    ratio = 0,
    room: { w: number; h: number } = SHAPES.tall,
    mac = true
  let sound: Sound | null = null,
    // Said in place of a file's name.
    remark = '',
    speaker: AudioContext | null = null,
    playing: AudioBufferSourceNode | null = null,
    reading = false,
    cutting = 0,
    fading = 0
  const along = makeAlong(player)

  const looks = openLooks(picture, () => {}, 1)
  const lines = makeClipLines($('clipLines'), () => {
    settle()
    cut()
  })
  const tiles = makeLookTiles($('clipLooks'), words, {
    across: words.length,
    choose(id) {
      if (!isRenderer(id) || !host.can(id)) return
      look = id
      settle()
      dress()
    },
    audition(id) {
      trying = id && isRenderer(id) ? id : null
    },
  })
  const ruler = makeRuler($('clipRuler'), { longest: longestClipSeconds, scrub: jump })
  const timing = makeScale($('clipShift'), {
    from: -farthestShift,
    to: farthestShift,
    step: 0.05,
    strong: 10,
    slide: true,
    say: later,
    input(by) {
      if (!sound) return
      sound.shift = by
      $('clipShiftOff').textContent = later(by)
      settle()
      dress()
      void hear()
    },
  })
  const seconds = () => part.to - part.from,
    making = () => state.state === 'making',
    listening = () => !!playing || along.on,
    /** Where the player goes on to the next song. The words can run on for longer. */
    ending = () => song?.dur || Infinity,
    /** The same part, in the time of the recording. */
    recorded = () => ({ from: part.from + nudge, to: part.to + nudge }),
    /** Whether there is anything to listen to. */
    audible = () => !!sound || (!!song && along.can(song.key, recorded(), ending()))

  // ---- what is said and what can be pressed
  /** Something is different from what was saved. */
  function settle() {
    other = making()
    if (state.state === 'saved' || state.state === 'failed') state = { state: 'idle' }
  }
  function dress() {
    tiles.set({ chosen: look, on: look, can: host.can })
    for (const id of ['tall', 'wide'] as const) $(id).setAttribute('aria-checked', String(shape === id))
    const long = Math.max(1, Math.round(seconds()))
    // Every percent of it would be read out.
    $('clipSays').ariaLive = making() ? 'off' : 'polite'
    $('clipSays').textContent =
      state.state === 'making'
        ? `Saving ${Math.floor(state.done * 100)}%`
        : state.state === 'saved'
          ? 'Saved'
          : state.state === 'failed'
            ? 'Couldn’t save it'
            : `${long} of ${longestClipSeconds} s`
    saveButton.textContent =
      state.state === 'making'
        ? 'Cancel'
        : state.state === 'saved'
          ? mac
            ? 'Show in Finder'
            : 'Show in folder'
          : 'Save'
    saveButton.classList.toggle('quiet', making() || state.state === 'saved')
    const about = $('clipSound'),
      by = sound && song ? sound.buffer.duration - song.dur : 0
    about.replaceChildren(remark || (sound ? sound.name : 'No sound in the video'))
    about.title = sound?.name ?? ''
    if (sound && Math.abs(by) > noticeableSeconds)
      about.append(
        Object.assign(document.createElement('span'), {
          textContent: ` ${clock(Math.abs(by))} ${by > 0 ? 'longer' : 'shorter'} than the song`,
        }),
      )
    $('clipFile').textContent = sound ? 'Remove' : 'Use a file…'
    // It may still be using this one.
    $('clipFile').inert = making() || reading
    // Without it the video would be a silent one.
    saveButton.inert = reading
    // A silent one has to be placed by hand, so it says where. One with sound can be moved against it.
    $('clipTiming').hidden = !sound
    $('clipStarts').hidden = !!sound
    $('clipStartsAt').textContent = clock(part.from + nudge)
    listenButton.setAttribute('aria-pressed', String(listening()))
    listenButton.inert = !audible()
    listenButton.title = listening() ? 'Stop' : sound ? 'Listen' : 'Listen in the player'
  }

  // ---- the picture
  function fit() {
    if (page.hidden) return
    ratio = devicePixelRatio || 1
    const { w, h, dpr } = SHAPES[shape],
      { clientWidth, clientHeight } = frame,
      k = Math.min(clientWidth / w, clientHeight / h)
    if (!(k > 0)) return
    picture.style.width = Math.round(w * k) + 'px'
    picture.style.height = Math.round(h * k) + 'px'
    const sharp = k * ratio * fitPixels(w * k * ratio, h * k * ratio),
      wide = Math.round(w * Math.min(1, sharp))
    // Counted in pixels of the video, so this is that picture and only smaller.
    room = { w: wide, h: Math.round((wide * h) / w) }
    looks.room(room.w, room.h, (dpr * wide) / w)
  }
  new ResizeObserver(fit).observe(frame)

  /** The lines are other ones, so what is drawn is another piece of the song. */
  function cut() {
    if (!prepared || !list.length) return
    const [a, b] = lines.range,
      now = part.from + position(performance.now())
    part = span(list, a, b, nudge)
    part.to = Math.min(part.to, part.from + longestClipSeconds)
    record = excerpt(prepared.record, song?.lyrics, list[a].index, list[b].index, part.to)
    setTongue(prepared.tongue)
    looks.song(record)
    const inside = now >= part.from && now < part.to
    if (along.on) along.move(recorded(), ending(), inside ? null : 0)
    else jump(inside ? now - part.from : 0)
    dress()
  }

  // ---- time, and the sound if there is any
  function position(nowMs: number) {
    if (along.on) return Math.min(along.position(), seconds())
    // What the speaker has been given is not what can be heard yet, least of all without a wire.
    const at =
        playing && speaker ? speaker.currentTime - speaker.outputLatency - began : nowMs / 1000 - began,
      long = seconds()
    return at < 0 ? 0 : at % long
  }
  function jump(at: number) {
    if (along.on) return along.move(recorded(), ending(), at)
    began = (playing && speaker ? speaker.currentTime : performance.now() / 1000) - at
    void hear()
  }
  function mute() {
    cutting++
    if (!playing) return
    const at = position(performance.now())
    playing.stop()
    playing.disconnect()
    playing = null
    began = performance.now() / 1000 - at
  }
  async function hear() {
    if (!playing || !sound || !speaker) return
    const mine = ++cutting,
      piece = await cutSound(sound.buffer, part.from + nudge + sound.shift, seconds())
    if (mine !== cutting || !speaker) return
    const old = playing,
      at = (((speaker.currentTime - began) % seconds()) + seconds()) % seconds(),
      next = speaker.createBufferSource()
    next.buffer = piece
    next.loop = true
    next.connect(speaker.destination)
    next.start(0, at)
    old.stop()
    old.disconnect()
    playing = next
  }
  /** The preview goes on by itself. */
  function alone(at: number) {
    began = performance.now() / 1000 - at
    dress()
  }
  function listen(on: boolean) {
    if (on === listening() || (on && !audible())) return
    const at = position(performance.now())
    if (along.on) {
      along.stop()
      began = performance.now() / 1000 - at
    } else if (on && !sound) {
      if (song) along.start(song.key, recorded(), ending(), at)
    } else if (on) {
      along.hush()
      speaker ??= new AudioContext({ sampleRate })
      void speaker.resume()
      // Something to replace. The piece itself takes a moment to cut.
      playing = speaker.createBufferSource()
      playing.start()
      began = speaker.currentTime - at
      void hear()
    } else {
      mute()
      along.unhush()
    }
    dress()
  }
  function forgetSound() {
    listen(false)
    sound = null
    remark = ''
    reading = false
    timing.set(0)
    $('clipShiftOff').textContent = later(0)
  }

  // ---- in and out
  async function open(next: Song | null, itsCover: CoverImage | null, by: number) {
    if (!next || opening || !page.hidden) return
    song = structuredClone(next)
    nudge = by
    cover = itsCover
    prepared = prepareSong(song, host.can)
    if (prepared.fonts) {
      opening = true
      await prepared.fonts
      opening = false
      // It has gone on to another one meanwhile.
      if (player.key() !== next.key) return
      prepared = prepareSong(song, host.can)
    }
    list = passages(prepared.record)
    if (!list.length) return
    clearTimeout(fading)
    looks.close()
    const now = player.time() - nudge,
      at = Math.max(
        0,
        list.findLastIndex((p) => p.t <= now),
      )
    ink = inks(prepared.record.seed, sample(cover))
    look = host.look()
    settle()
    page.hidden = false
    body.add('clipping')
    looks.cover(cover)
    lines.show(list, reach(list, at, list.length - 1, usualSeconds, nudge), nudge)
    fit()
    part = { from: 0, to: 1 }
    cut()
    jump(0)
    lines.centre()
    host.changed()
  }
  function leave() {
    if (page.hidden) return
    tiles.stop()
    forgetSound()
    void speaker?.close()
    speaker = null
    page.hidden = true
    body.remove('clipping')
    // The picture stays until the page has faded.
    fading = window.setTimeout(() => {
      looks.song(null)
      looks.close()
    }, fadeMs)
    song = prepared = record = null
    host.changed()
  }
  function save() {
    other = false
    if (making()) return say('clipCancel')
    if (state.state === 'saved') return say('clipShow')
    if (!song || !record) return
    listen(false)
    const [a, b] = lines.range,
      { key, name, artist, dur, art, romaji, lyrics } = song
    say('clip', {
      song: { key, name, artist, dur, art, romaji, lyrics },
      look,
      shape,
      wild: host.wild(),
      heldNotes: host.heldNotes(),
      still: reduced.matches,
      first: list[a].index,
      last: list[b].index,
      span: part,
      at: Math.max(0, part.from + nudge),
      sound: sound && { id: sound.id, shift: nudge + sound.shift },
    })
  }

  $('clipLeave').addEventListener('click', leave)
  saveButton.addEventListener('click', save)
  $('clipFile').addEventListener('click', () => {
    if (!sound) return song ? say('clipSound', { key: song.key }) : undefined
    forgetSound()
    settle()
    dress()
  })
  listenButton.addEventListener('click', () => listen(!listening()))
  $('clipShiftOff').addEventListener('click', () => {
    timing.set(0)
    if (sound) sound.shift = 0
    $('clipShiftOff').textContent = later(0)
    settle()
    dress()
    void hear()
  })
  const turn = (to: Shape) => {
    if (shape === to) return
    shape = to
    settle()
    const { width, height } = picture.style
    fit()
    if (!reduced.matches)
      picture.animate([{ width, height }, {}], {
        duration: reshapeMs,
        easing: 'cubic-bezier(.32, .72, 0, 1)',
      })
    dress()
  }
  for (const id of ['tall', 'wide'] as const) $(id).addEventListener('click', () => turn(id))
  $('clipShape').addEventListener('keydown', (e) => {
    if (!e.key.startsWith('Arrow')) return
    turn(shape === 'tall' ? 'wide' : 'tall')
    $(shape).focus()
    e.preventDefault()
    e.stopPropagation()
  })
  // So that the space bar plays and pauses again, instead of pressing the same thing.
  page.addEventListener('click', (e) => {
    if (e.detail && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) listen(false)
  })

  // Keys that are about the song that plays, or about what is under this page.
  const elsewhere = new Set([
    ...['ArrowLeft', 'ArrowRight', 'Home', 'End', ',', '.', '/', '+', '=', '-'],
    ...['c', 'k', 'l', 'p', 'r', 's', 'v'],
  ])
  /** True if this key has done what it does in here. */
  function key(e: KeyboardEvent) {
    if (page.hidden) return false
    if (e.key === 'Escape' || (e.key === 'c' && !e.repeat)) leave()
    else if (e.key === ' ' && audible() && !(e.target instanceof HTMLButtonElement)) listen(!listening())
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') lines.focus()
    else if (e.key === 'm' || e.key === 'M') {
      const can = words.filter((l) => host.can(l.id)),
        by = e.shiftKey ? -1 : 1,
        next = can[(can.findIndex((l) => l.id === look) + by + can.length) % can.length]
      if (isRenderer(next.id)) look = next.id
      settle()
      dress()
    } else return elsewhere.has(e.key)
    return true
  }

  return {
    open,
    leave,
    key,
    get up() {
      return !page.hidden
    },
    hello(h: { mac: boolean }) {
      mac = h.mac
    },
    /** The player wouldn't go there. */
    refused() {
      if (!along.on) return
      const at = along.position()
      along.undo()
      alone(Math.min(at, seconds()))
    },
    /** A cover that came late, for the song that is open in here. */
    cover(key: string, img: CoverImage | null, art: string | null) {
      if (!song || song.key !== key || !prepared) return
      cover = img
      song.art = art
      ink = inks(prepared.record.seed, sample(img))
      looks.cover(img)
    },
    hear(next: ClipState) {
      state = next
      // Nobody is looking at that one any more, so there is only word of it.
      if (page.hidden || other) {
        if (next.state === 'saved') host.note('Clip saved')
        else if (next.state === 'failed') host.note('Couldn’t save the clip')
        if (!making()) state = { state: 'idle' }
      }
      if (!making()) other = false
      dress()
    },
    async sound(next: ClipSound) {
      // It was for the last song that was open in here.
      if (page.hidden || song?.key !== next.key) return
      const mine = song
      forgetSound()
      settle()
      if ('problem' in next) remark = next.problem
      else {
        reading = true
        remark = 'Reading the file'
      }
      dress()
      if (!('url' in next)) return
      const buffer = await readSound(next.url).catch(() => null)
      if (song !== mine) return
      listen(false)
      reading = false
      remark = buffer ? '' : 'Can’t read this file'
      if (buffer) sound = { id: next.id, name: next.name, buffer, shift: 0 }
      dress()
      if (!document.hidden) listen(!!sound)
    },
    draw(nowMs: number, dt: number) {
      lines.tick()
      timing.tick(dt)
      if (devicePixelRatio !== ratio) fit()
      if (!prepared || !record) return
      if (along.on) {
        const at = Math.min(along.position(), seconds())
        if (!along.tick()) alone(at)
      }
      // The song in the player can go away, and come back.
      if (listenButton.inert === audible()) dress()
      const at = position(nowMs),
        options = {
          wild: host.wild(),
          heldNotes: host.heldNotes(),
          still: reduced.matches,
          ...framing(room.w, room.h),
        }
      ruler.tick(seconds(), at)
      lines.at(part.from + at)
      setTongue(prepared.tongue)
      const wanted = trying && host.can(trying) ? trying : look
      if (!looks.draw(wanted, part.from + at, ink, options) && looks.on)
        looks.draw(looks.on, part.from + at, ink, options)
    },
    /** For npm run drive. */
    get inspection() {
      return { list, range: lines.range, part, look, shape, state, sound, playing: listening(), record }
    },
  }
}
