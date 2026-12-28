import { can, load, LOOKS, lookOf, webgl } from './looks.js'
import { openStage } from './stage.js'
import { ownSong } from './songs.js'
import { latin } from './type.js'
import { pullAll } from './pull.js'
import { isLookId } from '../../src/stage/looks/index.js'
import type { LookId, Scene } from '../../src/stage/looks/types.js'
import { button } from './buttons.js'
import { coverPicker } from './cover-picker.js'
import { languagePicker } from './language-picker.js'
import { navigation, LINE, NAMES, TONGUES, COVER } from './navigation.js'
import { captureLine } from './capture.js'
import { element as $ } from './dom.js'
import './get.js'

const html = document.documentElement
const reduced = matchMedia('(prefers-reduced-motion: reduce)'),
  touch = matchMedia('(hover: none)').matches
// ---- the four rooms
const stage = openStage($('show'), { still: () => reduced.matches, onLook: tellLook, onLoop: turn })
const own = ownSong(touch)
let touched = 0,
  room = -1,
  look: LookId = 'auto',
  tour = 0
const nav = navigation({
  stage,
  reduced,
  room: () => room,
  enter,
  song: () => input.mine ?? own,
  writing: () => input.writing,
  cancelInput: () => {
    if (input.active) input.cancel()
  },
  clearPreview: () => {
    clearTimeout(trying)
    tried = over = null
  },
})
const input = captureLine({
  stage,
  own,
  touch,
  hold: nav.hold,
  byInput: () => nav.near === LINE,
  canPlay: () => room === LINE || room === NAMES || room === COVER,
  atDownload: nav.atDownload,
})
const language = languagePicker(stage, nav.arrive, () => room === TONGUES)
const covers = coverPicker(stage, nav.arrive)
function turn() {
  language.turn()
}
function tellLook(id: LookId) {
  if (room !== NAMES) return
  for (const b of $('names').querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.id === id)
    b.setAttribute('aria-checked', String(b.dataset.id === look))
  }
  const l = lookOf(id)
  $('says').textContent =
    `${l.name}: ${l.says[0].toLowerCase()}${l.says.slice(1)}.${l.kind === 'sound' ? ' Works without lyrics.' : ''}`
}
// While nobody picks one, the looks take turns, a line each.
const TOUR: LookId[] = LOOKS.map((l) => l.id)
  .filter((id) => id !== 'auto' && can(id))
  .sort((a, b) => Number(a === 'lyrics') - Number(b === 'lyrics'))
let line: Scene | null | undefined = null
function rotate() {
  if (room !== NAMES || look !== 'auto' || tried) return
  const now = stage.song_?.lead(stage.t)
  if (line && now !== line) tour = (tour + 1) % TOUR.length
  line = now
  stage.look(TOUR[tour])
}
function enter(n: number) {
  if (n === room) return
  room = n
  nav.reset()
  // Even a paused page draws the room it comes into.
  touched = performance.now()
  line = null
  stage.look(null)
  if (n === TONGUES) language.speak()
  else stage.song(input.mine ?? own)
  if (n === NAMES) wear(tried ?? look)
  if (n === COVER) stage.look(can('trails') ? 'trails' : 'stretch')
}

// ---- the controls
function wear(id: LookId) {
  stage.look(id === 'auto' ? TOUR[tour] : id)
  tellLook(id === 'auto' ? TOUR[tour] : id)
}
function pickLook(id: LookId) {
  if (!can(id)) {
    $('says').textContent = `${lookOf(id).name} needs WebGL 2, and there is none here.`
    return
  }
  look = id
  for (const b of $('names').querySelectorAll('button'))
    b.setAttribute('aria-checked', String(b.dataset.id === id))
  if (id !== 'auto') tour = Math.max(0, TOUR.indexOf(id))
  nav.arrive()
  wear(id)
}
// As in the app: rest the pointer on a name to try it on, click to keep it.
// Only for a pointer that moves. A name that scrolls in under a still one is not a choice.
let trying = 0,
  tried: LookId | null = null,
  over: LookId | null = null
$('names').addEventListener('pointermove', (e) => {
  if (!(e.target instanceof Element)) return
  const id = e.target.closest('button')?.dataset.id
  if (e.pointerType !== 'mouse' || !isLookId(id) || id === over) return
  over = id
  clearTimeout(trying)
  if (!can(id)) return
  trying = window.setTimeout(() => {
    tried = id === 'auto' ? null : id
    nav.arrive()
    wear(id)
  }, 130)
})
$('names').addEventListener('pointerleave', () => {
  clearTimeout(trying)
  over = null
  if (tried) {
    tried = null
    if (nav.near === NAMES) wear(look)
  }
})
for (const [id, label] of [
  ['names', 'Look'],
  ['tongues', 'Language'],
  ['covers', 'Cover'],
]) {
  $(id).setAttribute('role', 'radiogroup')
  $(id).setAttribute('aria-label', label)
}
$('names').replaceChildren()
for (const l of LOOKS) {
  const b = button($('names'), l.id, l.name)
  b.dataset.pull = ''
  b.setAttribute('role', 'radio')
  b.setAttribute('aria-checked', String(l.id === look))
  if (!can(l.id)) {
    b.classList.add('off')
    b.setAttribute('aria-disabled', 'true')
  }
  b.onclick = () => {
    tried = null
    pickLook(l.id)
  }
}
// Each list is one stop for Tab. The arrows go through it.
for (const list of [$('names'), $('tongues'), $('covers')]) {
  const all = () => [...list.querySelectorAll('button')]
  const mark = () => {
    const on = all().find((b) => b.getAttribute('aria-checked') === 'true') ?? all()[0]
    for (const b of all()) b.tabIndex = b === on ? 0 : -1
  }
  new MutationObserver(mark).observe(list, { subtree: true, attributeFilter: ['aria-checked'] })
  mark()
  list.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key],
      at = all().findIndex((button) => button === document.activeElement)
    if (!by || at < 0) return
    e.preventDefault()
    const b = all().at((at + by) % all().length)
    b?.focus()
    b?.click()
  })
}
$('tap').onclick = () => {
  if (input.writing) return $('words').blur()
  nav.arrive()
  if (room === nav.near) act[nav.near]()
}
const act = [
  input.tap,
  () => pickLook(TOUR[((stage.on ? TOUR.indexOf(stage.on) : -1) + 1) % TOUR.length]),
  language.next,
  covers.next,
]
$('pause').onclick = () => {
  stage.play(!stage.playing)
  html.classList.toggle('paused', !stage.playing)
  $('pause').setAttribute('aria-label', stage.playing ? 'Pause' : 'Play')
}
// Everything can be reached with Tab. The page follows to the room it is in.
$('panels').addEventListener('focusin', (e) => {
  if (!(e.target instanceof Element)) return
  const panel = e.target.closest('.panel')
  if (!panel) return
  const i = [...document.querySelectorAll('.panel')].indexOf(panel)
  if (i >= 0 && i !== nav.near) scrollTo({ top: i * nav.height, behavior: 'instant' })
})

// ---- frames
function frame(now: number) {
  requestAnimationFrame(frame)
  if (document.hidden) return
  const fall = nav.where(now)
  rotate()
  stage.draw(now, {
    fall,
    idle:
      scrollY > 3 * nav.height + innerHeight * 0.8 ||
      (!stage.playing && !stage.due && !fall && !input.active && paused(now)),
  })
}
// A paused song is drawn for a moment longer, so a new look or cover still shows.
for (const e of ['pointerdown', 'keydown', 'scroll', 'resize', 'change'])
  addEventListener(
    e,
    () => {
      touched = performance.now()
    },
    { passive: true },
  )
const paused = (now: number) => now - touched > 900

$('says').textContent = `${lookOf('auto').says}.`
covers.pickCover(0)
// The page opens in Dive, so don't wait for the typefaces to ask for it.
void load('dive').catch((error) => console.warn('Dive unavailable', error))
latin().then(() => {
  pullAll()
  nav.measure()
  new ResizeObserver(nav.measure).observe($('dock'))
  addEventListener('resize', nav.measure)
  if (!webgl) html.classList.add('flat')
  enter(Math.min(3, Math.round(scrollY / nav.height)))
  html.classList.add('on')
  requestAnimationFrame(frame)
})
// For the scripts that check the page.
const inspection = {
  stage,
  get room() {
    return room
  },
  get mine() {
    return input.mine
  },
}
declare global {
  interface Window {
    aloud: typeof inspection
  }
}
window.aloud = inspection
