// The page: four rooms and one dock. Scrolling falls from one room into the
// next, and the dock holds what each of them has to say.
import { inks, sample } from '../../src/stage/kinetic/ink.js'
import { rgb } from '../../src/stage/looks/kit.js'
import { COVERS, drawn } from './covers.js'
import { can, load, LOOKS, lookOf, webgl } from './looks.js'
import { openStage } from './stage.js'
import { languageSong, ownSong, wordsOf, yourSong } from './songs.js'
import { typeFor, latin } from './type.js'
import { pull, pullAll } from './pull.js'
import languages from './languages.json'
import './get.js'

const $ = id => document.getElementById(id), html = document.documentElement
const reduced = matchMedia('(prefers-reduced-motion: reduce)'), touch = matchMedia('(hover: none)').matches
const LINE = 0, NAMES = 1, TONGUES = 2, COVER = 3
const HEADINGS = ['', 'Fourteen looks', 'In the language it’s sung in', 'The colours come from the cover', 'Get Aloud']

// ---- colours. One cover, three pairs, and everything on the page uses them.
const SEED = 13
const shine = c => rgb(c).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0)
const contrast = (a, b) => { const [x, y] = [shine(a), shine(b)].sort((a, b) => b - a); return (x + .05) / (y + .05) }
const css = c => `rgb(${rgb(c).map(v => Math.round(v * 255)).join(' ')})`
function dye(canvas) {
  const pairs = inks(SEED, sample(canvas))
  stage.ink(pairs, canvas)
  // Small type sits on the dock, so it goes deeper until everything there reads.
  const [first, second, third] = pairs, type = third.type
  let l = 1, dock = css(third.ground)
  while (contrast(type, dock) < 8.5 && l > .4 && shine(type) > .5) { l -= .04; dock = `rgb(${rgb(third.ground).map(v => Math.round(v * l * 255)).join(' ')})` }
  // The loud one of the other two is for what is on and what to press.
  const loud = [second, first].find(p => contrast(p.ground, dock) >= 4.5) ?? { ground: type, type: dock }
  for (const [k, v] of Object.entries({ room: css(first.ground), dock, type, words: css(first.type), loud: css(loud.ground), on: css(loud.type) })) html.style.setProperty('--' + k, v)
  document.querySelector('meta[name="theme-color"]').content = dock
  const small = Object.assign(document.createElement('canvas'), { width: 240, height: 240 })
  small.getContext('2d').drawImage(canvas, 0, 0, 240, 240)
  $('sleeve').replaceChildren(small)
}

// ---- the four rooms
const stage = openStage($('show'), { still: () => reduced.matches, onLook: tellLook, onLoop: turn })
const own = ownSong(touch)
// Spanish is first in the list, but there is nothing in it to spell out. So the room opens on this one.
let language = languages.findIndex(l => l.id === 'ml')
let touched = 0, mine = null, room = -1, look = 'auto', tour = 0, mode = 'both', held = false, turns = 0

function tellLook(id) {
  if (room !== NAMES) return
  for (const b of $('names').children) { b.classList.toggle('on', b.dataset.id === id); b.setAttribute('aria-checked', String(b.dataset.id === look)) }
  const l = lookOf(id)
  $('says').textContent = `${l.name}: ${l.says[0].toLowerCase()}${l.says.slice(1)}.${l.kind === 'sound' ? ' Works without lyrics.' : ''}`
}
// While nobody picks one, the looks take turns, a line each.
const TOUR = LOOKS.map(l => l.id).filter(id => id !== 'auto' && can(id)).sort((a, b) => (a === 'lyrics') - (b === 'lyrics'))
let line = null
function rotate() {
  if (room !== NAMES || look !== 'auto' || tried) return
  const now = stage.song_?.lead(stage.t)
  if (line && now !== line) tour = (tour + 1) % TOUR.length
  line = now
  stage.look(TOUR[tour])
}
const how = l => l.read ? `Aloud spells out ${l.english} by itself.` : l.tongue === 'latn' ? `${l.english} is in Latin letters already.` : `${l.english} needs a reading from Apple Music.`
async function speak() {
  const l = languages[language], song = languageSong(l, mode, turns)
  for (const b of $('tongues').children) { b.classList.toggle('on', b.dataset.id === l.id); b.setAttribute('aria-checked', String(b.dataset.id === l.id)) }
  $('roman').textContent = { ja: 'Romaji', ko: 'Romaja', zh: 'Pinyin', yue: 'Jyutping' }[l.id] ?? 'Latin'
  $('roma').classList.toggle('off', !l.read)
  for (const r of $('roma').querySelectorAll('input')) r.disabled = !l.read
  $('spelled').textContent = how(l)
  await typeFor(l.text + (l.romaji ?? '')).ready
  if (room === TONGUES && languages[language] === l) stage.song(song)
}
function turn() {
  if (room !== TONGUES) return
  turns++
  if (!held) language = (language + 1) % languages.length
  speak()
}
function enter(n) {
  if (n === room) return
  room = n
  base = -1
  // Even a paused page draws the room it comes into.
  touched = performance.now()
  line = null
  stage.look(null)
  if (n === TONGUES) speak()
  else stage.song(mine ?? own)
  if (n === NAMES) wear(tried ?? look)
  if (n === COVER) stage.look(can('trails') ? 'trails' : 'stretch')
}

// ---- where the page is
const HOLD = 900, EDGE = .07, STOPS = [...document.querySelectorAll('#track a')]
let H = 1, base = -1, landed = 0, near = -1, spread = '', hand = -1
$('ticks').innerHTML = '<i></i>'.repeat(61)
function measure() {
  html.style.setProperty('--under', $('dock').offsetHeight + 'px')
  H = $('page').offsetHeight / 4
  stage.resize()
}
/** Says what the stage has to do now: nothing to add, or how far down the fall is. */
function where(now) {
  if (writing) return null
  const y = Math.min(3, Math.max(0, scrollY / H)), closest = Math.round(y)
  const far = y < 3 ? y : 3 + Math.min(1, (scrollY - 3 * H) / Math.max(1, html.scrollHeight - innerHeight - 3 * H)), wide = STOPS.map((_, i) => (1 + 1.7 * Math.max(0, 1 - Math.abs(far - i))).toFixed(2))
  if (wide.join() !== spread) { spread = wide.join(); STOPS.forEach((a, i) => a.style.setProperty('--w', wide[i])) }
  if (far !== hand) $('hand').style.setProperty('--at', (hand = far).toFixed(4))
  if (closest !== near) {
    near = closest
    // What was started in one room is not carried on in another.
    if (near !== LINE) { $('words').blur(); if (typed) cancel() }
    $('words').tabIndex = near === LINE ? 0 : -1
    if (near !== NAMES) { clearTimeout(trying); tried = over = null }
    $('tap').setAttribute('aria-label', ['Tap the words in time', 'Next look', 'Next language', 'Next cover'][near])
    document.querySelectorAll('.panel').forEach((p, i) => p.classList.toggle('on', i === near))
  }
  const at = scrollY > 3.3 * H ? 4 : near
  STOPS.forEach((a, k) => k === at ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'))
  if (reduced.matches) { enter(closest); return null }
  // At a room, or between two of them.
  if (Math.abs(y - closest) <= EDGE) {
    if (base >= 0 && closest > Math.max(room, base)) {
      landed ||= now
      if (now - landed < HOLD) return { n: closest - 1 - base, p: 1, rest: (now - landed) / 1000 }
    }
    enter(closest)
    base = -1
    return null
  }
  landed = 0
  if (typed) cancel()
  const r = Math.floor(y)
  if (base < 0) {
    // Down, it goes through the words that are up. Back up, it comes out through every heading.
    const song = mine ?? own, down = room === r, from = down ? stage : { text: song.lead(0).text, tongue: song.tongue }
    base = down ? r : 0
    stage.aim([from.text, ...HEADINGS.slice(base + 1)], 'fall ' + base, from.tongue)
  }
  return { n: r - base, p: (y - r - EDGE) / (1 - 2 * EDGE) }
}
// The heading has its moment, unless somebody wants something first.
const arrive = () => { if (Math.abs(scrollY / H - near) <= EDGE) enter(near) }

// Halfway down a letter is nowhere to stop. Let go and it lands. Any hand on
// the wheel, the screen or the keys takes it back.
let was = 0, way = 1, finger = false, rest = 0, flight = 0
const ease = x => x < .5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2
function hold() { clearTimeout(rest); cancelAnimationFrame(flight); flight = 0 }
function fly(to, ms = 900) {
  hold()
  if (reduced.matches) return scrollTo({ top: to, behavior: 'instant' })
  const from = scrollY, t0 = performance.now(), step = now => {
    const k = Math.min(1, (now - t0) / ms)
    scrollTo({ top: from + (to - from) * ease(k), behavior: 'instant' })
    flight = k < 1 ? requestAnimationFrame(step) : 0
  }
  flight = requestAnimationFrame(step)
}
function settle() {
  const y = scrollY / H, to = way > 0 ? Math.ceil(y) : Math.floor(y)
  if (writing || reduced.matches || finger || flight || y >= 3 || Math.abs(y - Math.round(y)) <= EDGE * .6) return
  fly(to * H, 350 + 650 * Math.abs(to - y))
}
const soon = () => { clearTimeout(rest); if (!flight) rest = setTimeout(settle, 140) }
const ends = 'onscrollend' in window
addEventListener('scroll', () => {
  if (scrollY !== was) way = Math.sign(scrollY - was)
  was = scrollY
  if (ends) clearTimeout(rest)
  else soon()
}, { passive: true })
addEventListener('scrollend', soon)
addEventListener('wheel', hold, { passive: true })
for (const a of document.querySelectorAll('a[href^="#"]')) a.addEventListener('click', hold)
addEventListener('touchstart', () => { finger = true; hold() }, { passive: true })
for (const e of ['touchend', 'touchcancel']) addEventListener(e, () => { finger = false; soon() }, { passive: true })
// The keys that scroll go a room at a time.
addEventListener('keydown', e => {
  const on = document.activeElement, y = scrollY / H
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || on !== document.body && on !== html && (e.key === ' ' || on.matches('input:not(#words)'))) return
  const by = e.key === ' ' ? e.shiftKey ? -1 : 1 : { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[e.key]
  const to = by > 0 ? Math.floor(y + .01) + 1 : Math.ceil(y - .01) - 1
  if (!by || y > 3.01 || to < 0 || y >= 2.99 && by > 0) return
  e.preventDefault()
  if (!flight) fly(to * H, 1000)
})

// ---- your line
// typed is the line while the hand is still on it: when each word began, and
// how many of them are lit if it is being tapped.
let typed = null, wait = 0, began = -1e4, writing = false
const blank = () => ({ at: [], text: '', words: [], caret: true, tongue: 'latn', pair: stage.pair })
const HOW = { rest: 'Or tap the big words in time, one tap each.', type: touch ? 'Press go to play it.' : 'Press Enter or stop typing to play it.', done: 'Played in your timing. Hollow words are a second singer.' }
const tell = s => { if ($('how').textContent !== s) $('how').textContent = s }
function stop() { typed = null; clearTimeout(wait); stage.type(null) }
function cancel() { stop(); tell(mine ? HOW.done : HOW.rest) }
function perform() {
  const { text, at, last } = typed
  stop()
  if (!text.trim()) return mine ? stage.song(mine) : reset()
  mine = yourSong(text.trim(), at, last + 420 > at.at(-1) ? (last + 420) / 1000 : at.at(-1) + .5)
  if (room === NAMES || room === COVER || room === LINE) stage.song(mine)
  tell(HOW.done)
  began = performance.now()
}
function reset() { mine = null; began = -1e4; stage.song(own); tell(HOW.rest) }
/** A line too long for the field gets smaller, so all of it can be read. */
function shrink() {
  const e = $('words')
  e.style.fontSize = ''
  if (!touch && e.scrollWidth > e.clientWidth) e.style.fontSize = Math.max(32, parseFloat(getComputedStyle(e).fontSize) * e.clientWidth / e.scrollWidth - .5) + 'px'
}
$('words').addEventListener('input', () => {
  shrink()
  const text = $('words').value, words = wordsOf(text), now = performance.now()
  clearTimeout(wait)
  if (!text.trim()) { stop(); reset(); if (writing) stage.type(typed = blank()); return }
  if (!typed || typed.tap) typed = { at: [], pair: stage.pair }
  typed.at.length = Math.min(typed.at.length, words.length)
  while (typed.at.length < words.length) typed.at.push(now / 1000)
  Object.assign(typed, { text, words, last: now, caret: true, tongue: typeFor(text).tongue })
  stage.type(typed)
  tell(HOW.type)
  wait = setTimeout(done, touch ? 4000 : 1300)
})
/** The field lets go: at once if they said so, or a while after they stopped, in case it was only a pause. */
function done(sure) {
  if (typed && !typed.tap) perform()
  if (sure || touch) $('words').blur()
  else wait = setTimeout(() => $('words').blur(), 2400)
}
$('say').addEventListener('submit', e => { e.preventDefault(); clearTimeout(wait); done(true) })
$('words').addEventListener('focus', () => { shrink(); if (near !== LINE) scrollTo({ top: 0, behavior: 'instant' }) })
// On a phone the keyboard covers half of the page, and the browser scrolls to
// where it thinks the field is. So the field sits at the very top, out of sight,
// the stage takes whatever the keyboard leaves, and the letters are typed there.
const view = window.visualViewport
function fit() {
  if (!writing) return
  html.style.setProperty('--seen', (view?.height ?? innerHeight) + 'px')
  html.style.setProperty('--off', (view?.offsetTop ?? 0) + 'px')
  stage.resize()
}
function write() {
  if (!touch) return $('words').focus()
  hold()
  scrollTo({ top: 0, behavior: 'instant' })
  writing = true
  html.classList.add('writing')
  $('words').value = ''
  stage.type(typed = blank())
  fit()
  $('words').focus({ preventScroll: true })
}
if (touch) { html.classList.add('touch'); $('stage').append($('words')) }
// With a pointer the field lies over these words, so Tab only needs the field.
else { $('start').tabIndex = -1; $('start').setAttribute('aria-hidden', 'true') }
for (const e of ['resize', 'scroll']) view?.addEventListener(e, fit)
$('start').onclick = write
$('words').addEventListener('blur', () => {
  if (!writing) return
  writing = false
  html.classList.remove('writing')
  clearTimeout(wait)
  scrollTo({ top: 0, behavior: 'instant' })
  stage.resize()
  if (typed && !typed.tap) perform()
})
// Any letter starts a line, wherever the page is.
addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.activeElement === $('words')) { $('words').value = ''; stop(); reset(); return $('words').blur() }
  if (scrollY > 3.3 * H || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || !/^[\p{L}\p{N}]$/u.test(e.key) || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'radio') return
  $('words').value = ''
  $('words').focus({ preventScroll: true })
})
function tap() {
  const now = performance.now()
  // A hand that keeps going after the last word isn't starting another line.
  if (typed && (!typed.tap || typed.lit >= typed.words.length) || now - began < 900) return
  if (!typed) {
    const text = stage.text, words = wordsOf(text)
    typed = { tap: true, text, words, at: [], lit: 0, tongue: stage.tongue, pair: stage.pair }
    $('words').value = ''
  }
  typed.at.push(now / 1000)
  typed.last = now
  typed.lit = typed.at.length
  // The stage only has to know it is the same line still.
  stage.type(typed)
  const left = typed.words.length - typed.lit
  tell(left > 1 ? `${left} more.` : left ? 'One more.' : HOW.done)
  clearTimeout(wait)
  if (!left) wait = setTimeout(perform, 520)
  // Gave up halfway: the rest comes at the same pace.
  else wait = setTimeout(() => { const g = typed.lit > 1 ? (typed.at.at(-1) - typed.at[0]) / (typed.lit - 1) : .4; while (typed.at.length < typed.words.length) typed.at.push(typed.at.at(-1) + g); perform() }, 2200)
}

// ---- the controls
function button(host, id, text, more = {}) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, ...more })
  b.dataset.id = id
  host.append(b)
  return b
}
function wear(id) {
  stage.look(id === 'auto' ? TOUR[tour] : id)
  tellLook(id === 'auto' ? TOUR[tour] : id)
}
function pickLook(id) {
  if (!can(id)) { $('says').textContent = `${lookOf(id).name} needs WebGL 2, and there is none here.`; return }
  look = id
  for (const b of $('names').children) b.setAttribute('aria-checked', String(b.dataset.id === id))
  if (id !== 'auto') tour = Math.max(0, TOUR.indexOf(id))
  arrive()
  wear(id)
}
// As in the app: rest the pointer on a name to try it on, click to keep it.
// Only for a pointer that moves. A name that scrolls in under a still one is not a choice.
let trying = 0, tried = null, over = null
$('names').addEventListener('pointermove', e => {
  const id = e.target.closest('button')?.dataset.id
  if (e.pointerType !== 'mouse' || !id || id === over) return
  over = id
  clearTimeout(trying)
  if (!can(id)) return
  trying = setTimeout(() => { tried = id === 'auto' ? null : id; arrive(); wear(id) }, 130)
})
$('names').addEventListener('pointerleave', () => { clearTimeout(trying); over = null; if (tried) { tried = null; if (near === NAMES) wear(look) } })
for (const [id, label] of [['names', 'Look'], ['tongues', 'Language'], ['covers', 'Cover']]) { $(id).setAttribute('role', 'radiogroup'); $(id).setAttribute('aria-label', label) }
$('names').replaceChildren()
for (const l of LOOKS) {
  const b = button($('names'), l.id, l.name)
  b.dataset.pull = ''
  b.setAttribute('role', 'radio')
  b.setAttribute('aria-checked', String(l.id === look))
  if (!can(l.id)) { b.classList.add('off'); b.setAttribute('aria-disabled', 'true') }
  b.onclick = () => { tried = null; pickLook(l.id) }
}
$('tongues').replaceChildren()
for (const [i, l] of languages.entries()) {
  const b = button($('tongues'), l.id, l.name, { title: l.english, lang: l.id })
  b.setAttribute('role', 'radio')
  b.onclick = () => { language = i; held = true; turns++; arrive(); speak() }
}
$('roma').addEventListener('change', e => { mode = e.target.value; held = true; arrive(); speak() })
let cover = 0
const YOURS = 'Yours can be any picture. It stays on this device.'
const pickCover = i => {
  cover = i
  $('yours').textContent = YOURS
  const c = COVERS[i]
  dye(c.art ??= drawn(c))
  for (const [k, b] of [...$('covers').children].entries()) b.setAttribute('aria-checked', String(k === i))
  arrive()
}
for (const [i, c] of COVERS.entries()) {
  const b = button($('covers'), c.id, '', { title: c.says })
  b.setAttribute('role', 'radio')
  b.setAttribute('aria-label', c.says)
  const o = Object.assign(document.createElement('canvas'), { width: 160, height: 160 })
  o.getContext('2d').drawImage(c.art ??= drawn(c), 0, 0, 160, 160)
  b.append(o)
  b.onclick = () => pickCover(i)
}
const yours = Object.assign(document.createElement('label'), { className: 'yours', innerHTML: '<input type="file" accept="image/*"><span data-pull>Yours</span>' })
$('covers').append(yours)
yours.firstChild.onchange = e => { use(e.target.files[0]); e.target.value = '' }
async function use(file) {
  if (!file) return
  try {
    const img = await createImageBitmap(file), n = Math.min(img.width, img.height), c = document.createElement('canvas')
    c.width = c.height = Math.min(1200, n)
    c.getContext('2d').drawImage(img, (img.width - n) / 2, (img.height - n) / 2, n, n, 0, 0, c.width, c.width)
    dye(c)
    for (const b of $('covers').children) b.setAttribute('aria-checked', String(b === yours))
    arrive()
    const small = Object.assign(document.createElement('canvas'), { width: 160, height: 160 })
    small.getContext('2d').drawImage(c, 0, 0, 160, 160)
    yours.querySelector('canvas')?.remove()
    yours.append(small)
    $('yours').textContent = YOURS
  } catch { $('yours').textContent = 'That file didn’t open as a picture.' }
}
// Each list is one stop for Tab. The arrows go through it.
for (const list of [$('names'), $('tongues'), $('covers')]) {
  const all = () => [...list.querySelectorAll('button')]
  const mark = () => { const on = all().find(b => b.getAttribute('aria-checked') === 'true') ?? all()[0]; for (const b of all()) b.tabIndex = b === on ? 0 : -1 }
  new MutationObserver(mark).observe(list, { subtree: true, attributeFilter: ['aria-checked'] })
  mark()
  list.addEventListener('keydown', e => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], at = all().indexOf(document.activeElement)
    if (!by || at < 0) return
    e.preventDefault()
    const b = all().at((at + by) % all().length)
    b.focus()
    b.click()
  })
}
$('sleeve').onclick = () => pickCover((cover + 1) % COVERS.length)
$('tap').onclick = () => { if (writing) return $('words').blur(); arrive(); if (room === near) act[near]() }
const act = [tap,
  () => pickLook(TOUR[(TOUR.indexOf(stage.on) + 1) % TOUR.length]),
  () => { language = (language + 1) % languages.length; held = true; turns++; speak() },
  () => pickCover((cover + 1) % COVERS.length)]
$('pause').onclick = () => {
  stage.play(!stage.playing)
  html.classList.toggle('paused', !stage.playing)
  $('pause').setAttribute('aria-label', stage.playing ? 'Pause' : 'Play')
}
// Everything can be reached with Tab. The page follows to the room it is in.
$('panels').addEventListener('focusin', e => {
  const i = [...document.querySelectorAll('.panel')].indexOf(e.target.closest('.panel'))
  if (i >= 0 && i !== near) scrollTo({ top: i * H, behavior: 'instant' })
})

// ---- frames
function frame(now) {
  requestAnimationFrame(frame)
  if (document.hidden) return
  const fall = where(now)
  rotate()
  stage.draw(now, { fall, idle: scrollY > 3 * H + innerHeight * .8 || !stage.playing && !stage.due && !fall && !typed && paused(now) })
}
// A paused song is drawn for a moment longer, so a new look or cover still shows.
for (const e of ['pointerdown', 'keydown', 'scroll', 'resize', 'change']) addEventListener(e, () => { touched = performance.now() }, { passive: true })
const paused = now => now - touched > 900

$('spelled').textContent = how(languages[language])
$('says').textContent = `${lookOf('auto').says}.`
pickCover(0)
// The page opens in Dive, so don't wait for the typefaces to ask for it.
load('dive')
latin().then(() => {
  pullAll()
  measure()
  new ResizeObserver(measure).observe($('dock'))
  addEventListener('resize', measure)
  if (!webgl) html.classList.add('flat')
  enter(Math.min(3, Math.round(scrollY / H)))
  html.classList.add('on')
  requestAnimationFrame(frame)
})
// For the scripts that check the page.
window.aloud = { stage, get room() { return room }, get mine() { return mine } }
