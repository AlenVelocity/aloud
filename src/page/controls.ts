import { element as $ } from './dom.js'
import type { MainMessages, Song } from '../shared/ipc.js'
import type { ControlOptions } from './controls-types.js'
import type { Can, PlaybackState } from '../shared/player.js'

const hideAfterMs = 2500
const messageMs = 1100
const seekStepSeconds = 5
// Playback, the keys, and when all of it steps out of the way.
import { makeDial } from './dial.js'
import { makePanel } from './panel.js'
import { makePlayers } from './players.js'

const IN = 'M4 10V4h6m4 16h6v-6M4 4l6 6m4 4 6 6'
const OUT = 'M10 4v6H4m16 4h-6v6M4 4l6 6m4 4 6 6'

export function makeControls({
  clock,
  say,
  info,
  setNudge,
  setSync,
  setWild,
  seek,
  follow,
  firstLine,
  cueAt,
  looks,
  versions,
  clips,
}: ControlOptions) {
  let timer = 0,
    noteTimer = 0,
    full = false,
    open = false,
    can: Can | null = null
  const body = document.body.classList
  function show(v: boolean) {
    if (open === v) return
    open = v
    body.toggle('open', v)
    body.toggle('still', !v)
    say('chrome', v)
  }
  function wake() {
    show(true)
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      if (
        dial.held ||
        panel.held ||
        panel.open ||
        players.open ||
        body.contains('sheet') ||
        body.contains('clipping') ||
        document.querySelector('button:hover, #track:hover, :focus-visible')
      )
        wake()
      else show(false)
    }, hideAfterMs)
  }
  const dial = makeDial({ clock, info, seek, wake, cueAt })
  const panel = makePanel({
    say,
    wake,
    setWild,
    setNudge,
    setSync,
    choose: looks.choose,
    audition: looks.audition,
    versions: versions.open,
    clip: clips.open,
  })
  const players = makePlayers({ say, wake })
  for (const event of ['pointermove', 'pointerdown', 'focusin', 'wheel'])
    addEventListener(event, wake, { passive: true })
  const act = {
    play: () => say('do', { cmd: 'toggle' }),
    next: () => can?.next !== false && say('do', { cmd: 'next' }),
    back: () => can?.back !== false && say('do', { cmd: 'back' }),
    full: () => say('full'),
    close: () => say('close'),
    min: () => say('min'),
    follow,
  }
  for (const [id, f] of Object.entries(act))
    $(id).addEventListener('click', (e) => {
      f()
      if (e.detail) $(id).blur()
    })
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    wake()
    const { song, nudge } = info()
    if (e.key === 'Escape' && dial.held) dial.cancel()
    else if (e.key === 'Escape' && (panel.open || players.open)) return
    else if (clips.key(e) || versions.key(e)) {
      panel.hide()
      players.hide()
    } else if (e.key === 'Escape' && !$('follow').hidden) follow()
    else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) act.play()
    else if (e.key === 'ArrowRight') e.shiftKey ? act.next() : song && seek(clock.time() + seekStepSeconds)
    else if (e.key === 'ArrowLeft') e.shiftKey ? act.back() : song && seek(clock.time() - seekStepSeconds)
    else if (e.target === $('track') && ['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key) && song) {
      const target = {
        Home: 0,
        End: song.dur,
        ArrowUp: clock.time() + seekStepSeconds,
        ArrowDown: clock.time() - seekStepSeconds,
      }[e.key]
      if (target !== undefined) seek(target)
    } else if (e.key === '.') setNudge(nudge + 0.1)
    else if (e.key === ',') setNudge(nudge - 0.1)
    else if (e.key === '/' && !e.repeat) firstLine()
    else if (e.key === 'f' || (e.key === 'Escape' && full)) act.full()
    else if (e.key === 'c' && !e.repeat && song) clips.open()
    else if (e.key === 'l' && !e.repeat && song) $('options').click()
    else if (e.key === 'p' && !e.repeat) players.toggle()
    else if (e.key === 'v' && !e.repeat) looks.visual()
    else if (e.key === 'm') looks.step(e.shiftKey ? -1 : 1)
    else if (e.key === 'M') looks.step(-1)
    else if (e.key === 'k' && !e.repeat) looks.words()
    else if (e.key === '=' || e.key === '+') setWild(info().wild + 1)
    else if (e.key === '-') setWild(info().wild - 1)
    else if (e.key === 'r' && !e.repeat) {
      if (info().song?.lyrics) note(panel.nextReading())
    } else return
    e.preventDefault()
  })
  function note(t: string, ms = messageMs) {
    if (panel.open || players.open) return
    $('line').textContent = t
    $('line').classList.add('show')
    clearTimeout(noteTimer)
    noteTimer = window.setTimeout(() => $('line').classList.remove('show'), ms)
  }
  return {
    panel,
    players,
    get open() {
      return open
    },
    get preview() {
      return dial.preview
    },
    tick(dt: number) {
      dial.tick(dt)
      panel.tick(dt)
      players.tick(dt)
    },
    note,
    hello(h: MainMessages['hello']) {
      panel.hello(h)
      $('corner').hidden = h.mac
      body.toggle('mac', h.mac)
      this.full(h.full)
    },
    full(f: boolean) {
      full = f
      body.toggle('full', f)
      $('fullshape').setAttribute('d', f ? OUT : IN)
      $('full').setAttribute('aria-label', f ? 'Leave full screen' : 'Full screen')
      wake()
    },
    state(s: PlaybackState) {
      body.toggle('playing', s === 'playing')
      $('play').setAttribute('aria-label', s === 'playing' ? 'Pause' : 'Play')
    },
    /** What the player that is on allows. null is everything. */
    allow(next: Can | null) {
      can = next
      dial.fix(can?.seek === false)
      for (const id of ['next', 'back'] as const) {
        const key = $(id)
        if (key instanceof HTMLButtonElement) key.disabled = can?.[id] === false
      }
    },
    song(s: Song | null) {
      dial.song(s)
      const l = s?.lyrics
      panel.song(s, { timed: l?.kind === 'timed' })
      $('options').hidden = !s
    },
  }
}
