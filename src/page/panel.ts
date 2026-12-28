import { element as $ } from './dom.js'
import type { MainMessages, Song } from '../shared/ipc.js'
import type { PanelOptions } from './controls-types.js'
import type { Ink, LookId } from '../stage/looks/types.js'
import type { Lyrics } from '../shared/lyrics.js'
interface PanelState {
  chosen: LookId
  on: LookId
  can(id: LookId): boolean
}
const previewDelayMs = 130
const restoreDelayMs = 160
function lyricSource(lyrics: Lyrics | null | undefined) {
  if (!lyrics) return 'Looking for the words'
  const words =
    lyrics.sync === 'word' || (lyrics.kind === 'timed' && lyrics.lines.some((line) => line.words?.length))
  const how = words ? 'word by word' : 'line by line'
  if (lyrics.local) return 'From your file, ' + how
  if (lyrics.kind === 'timed')
    return (lyrics.source === 'apple' ? 'From Apple Music' : 'From LRCLIB') + ', ' + how
  if (lyrics.kind === 'untimed') return 'From LRCLIB, not timed'
  if (lyrics.kind === 'instrumental') return 'Instrumental'
  return lyrics.offline ? 'Trying again in a moment' : 'No lyrics found'
}
// The three dots: which look is on, how far it goes, and where the words come from.
// Nothing in here moves or disappears while it is open. What a song can't use is dimmed.
import { LOOKS, lookOf } from '/stage/looks/index.js'
import { rgb, shine } from '/stage/looks/kit.js'
import { makeScale, makeSwitch } from './scale.js'
import { MODES, readingOf } from '/shared/reading.js'

const early = (n: number) => (n ? `${Math.abs(n).toFixed(1)} s ${n < 0 ? 'earlier' : 'later'}` : 'In time')

export function makePanel({ say, choose, audition, setWild, setNudge, setSync, wake }: PanelOptions) {
  const panel = $('tools'),
    grid = $('looks'),
    tiles = new Map<LookId, HTMLButtonElement>()
  let state: PanelState = { chosen: 'auto', on: 'lyrics', can: () => true },
    trying: LookId | null = null,
    timer = 0,
    key: string | undefined,
    reading = readingOf(null)

  for (const look of LOOKS) {
    const b = document.createElement('button')
    b.id = 'look-' + look.id
    b.setAttribute('role', 'radio')
    b.setAttribute('aria-label', look.name)
    if (look.id === 'auto') b.innerHTML = '<i>Auto</i>'
    else if (look.id === 'lyrics') b.innerHTML = '<i class="lines"><s></s>Lyrics<s></s></i>'
    else {
      const pic = new Image()
      pic.src = `looks/${look.id}.webp`
      pic.alt = ''
      pic.draggable = false
      b.append(pic)
    }
    b.addEventListener('click', () => pick(look.id))
    b.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') attempt(look.id, previewDelayMs)
    })
    grid.append(b)
    tiles.set(look.id, b)
  }
  grid.addEventListener('pointerleave', () => attempt(null, restoreDelayMs))
  grid.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 5, ArrowUp: -5 }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const at = LOOKS.findIndex((l) => tiles.get(l.id) === document.activeElement)
    for (let i = at + by; i >= 0 && i < LOOKS.length; i += Math.sign(by))
      if (state.can(LOOKS[i].id)) {
        tiles.get(LOOKS[i].id)?.focus()
        return pick(LOOKS[i].id)
      }
  })

  // Rest on a tile and the whole window tries it on. Leave, and it goes back.
  function attempt(id: LookId | null, wait: number) {
    clearTimeout(timer)
    tell(id)
    timer = window.setTimeout(() => {
      trying = id && state.can(id) ? id : null
      audition(trying)
    }, wait)
  }
  function pick(id: LookId) {
    if (!state.can(id)) return
    clearTimeout(timer)
    trying = null
    audition(null)
    choose(id)
  }
  function tell(id: LookId | null) {
    const look = lookOf(id ?? state.chosen),
      can = state.can(look.id)
    $('says').replaceChildren(
      Object.assign(document.createElement('b'), { textContent: look.name }),
      ' ' +
        (!can
          ? 'Needs timed lyrics'
          : look.id === 'auto' && state.on !== 'lyrics'
            ? `${look.says}. Now ${lookOf(state.on).name}`
            : look.says),
    )
    // Auto hands the slider to whichever look is on. Some have no use for it.
    const on = look.id === 'auto' ? lookOf(state.on) : look
    $('wildRow').inert = !look.energy
    $('feel').textContent =
      on.energy ?? on.name + (look.energy ? ' sets its own. The others follow this' : ' sets its own')
  }

  const scales = {
    wild: makeScale($('wild'), {
      from: 0,
      to: 20,
      rest: 10,
      say: (v) => `${v} of 20`,
      input: (v) => {
        $('wildValue').textContent = String(v)
        setWild(v)
      },
    }),
    nudge: makeScale($('nudgeScale'), {
      from: -9.9,
      to: 9.9,
      step: 0.1,
      strong: 10,
      slide: true,
      say: early,
      input: setNudge,
    }),
    sync: makeScale($('syncScale'), {
      from: -3,
      to: 3,
      step: 0.1,
      strong: 10,
      slide: true,
      say: early,
      input: setSync,
    }),
  }
  const reset = { wildValue: () => setWild(10), off: () => setNudge(0), syncOff: () => setSync(0) }
  for (const [id, action] of Object.entries(reset)) $(id).addEventListener('click', action)
  // Where the romaji goes: nowhere, below the original, or in its place.
  const WHERE = { off: 'Off', both: 'Below', only: 'Only' }
  const romaji = makeSwitch($('roma'), {
    stops: MODES,
    say: (m) => WHERE[m],
    input: (m) => {
      $('romaValue').textContent = WHERE[m]
      say('romaji', m)
    },
  })
  const lighting = makeSwitch($('lighting'), {
    stops: [false, true],
    say: (on) => (on ? 'On' : 'Off'),
    input: (on) => {
      $('lightValue').textContent = on ? 'On' : 'Off'
      say('lighting', on)
    },
  })
  $('romaValue').addEventListener('click', romaji.next)
  $('lightValue').addEventListener('click', lighting.next)
  $('lyricFile').addEventListener('click', () => {
    const local = $('lyricFile').dataset.local === 'true'
    panel.hidePopover()
    if (key) say('lyricFile', { key, reset: local })
  })

  // It opens beside the button, clear of most of the words, and stays there whatever the page behind it does.
  function place() {
    const at = $('options').getBoundingClientRect(),
      w = panel.offsetWidth,
      h = panel.offsetHeight
    const room = at.top - 12 >= h ? at.top - h - 6 : Math.max(10, innerHeight - h - 12)
    panel.style.left = Math.round(Math.min(innerWidth - w - 12, Math.max(12, at.left - 14))) + 'px'
    panel.style.top = Math.round(Math.max(10, room)) + 'px'
  }
  panel.addEventListener('beforetoggle', (e) => {
    if (e instanceof ToggleEvent && e.newState === 'open') panel.style.opacity = '0'
  })
  panel.addEventListener('toggle', (e) => {
    if (e instanceof ToggleEvent && e.newState === 'open') {
      place()
      panel.style.opacity = ''
    } else {
      clearTimeout(timer)
      trying = null
      audition(null)
      // So that the space bar plays and pauses again, instead of pressing the dots.
      if (document.activeElement === $('options')) $('options').blur()
    }
    wake()
  })
  addEventListener('resize', () => {
    if (panel.matches(':popover-open')) place()
  })

  return {
    get open() {
      return panel.matches(':popover-open')
    },
    get held() {
      return scales.wild.held || scales.nudge.held || scales.sync.held
    },
    hide() {
      panel.hidePopover()
    },
    tick(dt: number) {
      if (this.open) for (const s of [...Object.values(scales), romaji, lighting]) s.tick(dt)
    },
    /** chosen: the tile that is set. on: what is on screen. can(id): whether this song can use it. */
    looks(next: PanelState) {
      state = next
      for (const [id, b] of tiles) {
        b.setAttribute('aria-checked', String(id === state.chosen))
        b.setAttribute('aria-disabled', String(!state.can(id)))
        b.tabIndex = id === state.chosen ? 0 : -1
        b.classList.toggle('on', id === state.on && state.chosen === 'auto')
      }
      if (!trying) tell(null)
    },
    wild(v: number) {
      scales.wild.set(v)
      $('wildValue').textContent = String(v)
    },
    nudge(v: number) {
      scales.nudge.set(v)
      $('off').textContent = early(v)
    },
    sync(v: number) {
      scales.sync.set(v)
      $('syncOff').textContent = early(v)
    },
    hello(h: MainMessages['hello']) {
      lighting.set(!!h.lighting)
      $('lightValue').textContent = h.lighting ? 'On' : 'Off'
      romaji.set(h.romaji)
      $('romaValue').textContent = WHERE[h.romaji]
      $('syncRow').hidden = h.mac
    },
    /** Moves the romaji on by one place, and gives back what to say about it. */
    nextReading() {
      if (!reading.can) return reading.foreign ? 'Can’t spell this one out yet' : 'Already in Latin letters'
      romaji.next()
      return `${reading.name} ${WHERE[romaji.value].toLowerCase()}`
    },
    /** The lights get the song's colours, so their switch wears them. */
    tint(ink: Ink[]) {
      lighting.tint(ink.map((p) => (shine(rgb(p.ground)) > 0.1 ? p.ground : p.type)))
    },
    song(s: Song | null, { timed }: { timed: boolean }) {
      if (key !== s?.key) {
        this.hide()
        key = s?.key
      }
      $('nudgeRow').inert = !timed
      $('syncRow').inert = !timed
      reading = readingOf(s?.lyrics)
      $('romaRow').inert = !reading.can
      $('romaName').textContent = reading.name
      $('roma').setAttribute('aria-label', reading.name)
      const l = s?.lyrics
      $('source').textContent = lyricSource(l)
      $('lyricFile').dataset.local = String(!!l?.local)
      $('lyricFile').textContent = l?.local ? 'Undo' : 'Use a file…'
    },
  }
}
