// The page: hears about songs, keeps time, and decides what is on the screen.
import { typeReady, speak } from './type-setup.js'
import { makeClock, onThisClock } from './clock.js'
import { makeEars } from './ears.js'
import { openStage } from '/stage/index.js'
import { openLooks, lookOf, LOOKS } from '/stage/looks/index.js'
import { cast, picture, shotAt } from '/stage/looks/director.js'
import { rgb } from '/stage/looks/kit.js'
import { sample, inks } from '/stage/kinetic/ink.js'
import { score as compose } from '/stage/kinetic/score.js'
import { voices, titleParts } from '/shared/timing.js'
import { openFilm } from '/stage/film.js'
import { hash } from '/shared/text.js'
import { inMode } from '/shared/reading.js'
import { seekTarget } from './dial.js'
import { makeControls } from './controls.js'

const $ = q => document.getElementById(q), canvas = $('stage'), body = document.body.classList
const clock = makeClock(), ears = makeEars(), now = () => performance.now()
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const SAYS = { closed: 'Open Apple Music', stopped: 'Play a song', denied: 'Let Aloud see Apple Music', broken: 'Can’t reach Apple Music' }
let stage = null, looks = null, song = null, state = 'stopped', nudge = 0, film = null, stillSince = 0, bright = 1, deck = 0
const wakeUp = () => { stillSince = now() }

// ---- what is on the screen
// score goes to the scrolling page, record to the looks. One setting is for
// songs with words and one for songs without, so neither upsets the other.
const set = { look: 'auto', visual: 'auto', wild: 10 }
let score = null, record = null, shots = [], ink = inks(0, null), sleeve = null
let trying = null, showing = 'lyrics', listening = false, fetching = false, warmed = -1, lastWords = 'auto'
const can = id => !looks?.broken(id)
const singable = () => score?.kind === 'timed' && score.lines.length > 0
// Nothing to read, as far as anyone knows.
const wordless = () => !!song?.lyrics && !score && !fetching
const usable = id => can(id) && (lookOf(id).kind !== 'words' || singable() || !!song && !song.lyrics)
const chosen = () => wordless() ? set.visual : set.look

function wanted(t) {
  if (!song || film) return 'lyrics'
  const id = trying ?? chosen(), { kind } = lookOf(id)
  if (id === 'lyrics' || !can(id)) return 'lyrics'
  if (kind === 'sound') return id
  // The words are on their way. Put the name of the song up meanwhile.
  if (!song.lyrics || fetching) return kind === 'words' ? id : lookOf(showing).kind === 'words' ? showing : 'prism'
  if (singable()) return kind === 'words' ? id : shots[shotAt(shots, t)]?.id ?? 'lyrics'
  // Words without times are there to be read.
  return score ? 'lyrics' : picture(record.seed, can) ?? 'lyrics'
}
function show(id) {
  if (showing === id) return
  const before = showing
  showing = id
  if (id === 'lyrics') looks.hide()
  if ((before === 'lyrics') !== (id === 'lyrics')) {
    body.toggle('staged', id !== 'lyrics')
    stage.follow()
  }
  tell()
}
// Everything the controls and the player need to know about the above.
function tell() {
  body.toggle('solo', !!song && !score && !song.soon && showing === 'lyrics')
  ui.panel.looks({ chosen: chosen(), on: showing, can: usable })
  const listen = !!lookOf(showing).hears && state === 'playing' && !reduced.matches && !document.hidden
  if (listen !== listening) window.aloud.say('meter', listening = listen)
  wakeUp()
}
const choice = {
  choose(id) {
    if (!usable(id)) return
    const slot = wordless() ? 'visual' : 'look'
    if (lookOf(id).kind !== 'sound' && slot === 'look' && id !== 'lyrics') lastWords = id
    set[slot] = id
    window.aloud.say(slot, id)
    tell()
  },
  audition(id) { trying = id; if (id && ['words', 'sound'].includes(lookOf(id).kind)) looks.ready(id); wakeUp() },
  step(by) {
    if (!song) return
    const list = LOOKS.filter(l => usable(l.id)), i = list.findIndex(l => l.id === chosen())
    const next = list[(i + by + list.length) % list.length]
    choice.choose(next.id)
    ui.note(next.name)
  },
  // K goes between reading along and the last look, V to a picture and back.
  words() { if (song) choice.choose(chosen() === 'lyrics' ? wordless() ? 'auto' : lastWords : 'lyrics') },
  visual() {
    if (!song) return
    if (wordless()) return choice.step(1)
    choice.choose(lookOf(set.look).kind === 'sound' ? lastWords : picture(record.seed, can) ?? 'melt')
  },
}
function setWild(v) {
  v = Math.max(0, Math.min(20, v))
  if (!lookOf(chosen()).energy) return ui.note(`${lookOf(chosen()).name} sets its own energy`)
  if (v !== set.wild) window.aloud.say('wild', v)
  set.wild = v
  ui.panel.wild(v)
  ui.note(`Energy ${v}`)
  wakeUp()
}
function tint() {
  ink = inks(record?.seed ?? 0, sleeve)
  ui.panel.tint(ink)
  if (song) window.aloud.say('palette', { key: song.key, reduced: reduced.matches,
    colors: ink.map(p => rgb(p.ground).map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')).join('') })
  wakeUp()
}
reduced.addEventListener('change', () => { tint(); tell() })
document.addEventListener('visibilitychange', () => tell())

// ---- timing and seeking
let seekId = 0, windows = false, sync = 0
// Screen coordinates and seek requests are in audible song time. The
// Windows offset belongs only to reports from the running player.
const playerOffset = () => state === 'playing' ? sync : 0
const playhead = { time: () => Math.max(0, clock.time() - playerOffset()) }
const follow = () => { stage.follow(); wakeUp() }
const ui = makeControls({ clock: playhead, say: (t, v) => window.aloud.say(t, v), info: () => ({ song, nudge, windows, sync, wild: set.wild }),
  setNudge, setSync, setWild, seek, follow, looks: choice, cueAt: t => stage.cueAt(t - nudge) })
const tenth = (by, end) => Math.max(-end, Math.min(end, Math.round(by * 10) / 10))
function setSync(by) {
  sync = tenth(by, 3)
  window.aloud.say('sync', sync)
  ui.panel.sync(sync)
  wakeUp()
}
function setNudge(by) {
  if (song?.lyrics?.kind !== 'timed') return
  nudge = tenth(by, 9.9)
  window.aloud.say('nudge', { key: song.key, by: nudge })
  ui.panel.nudge(nudge)
  ui.note(nudge ? `Lyrics ${Math.abs(nudge).toFixed(1)} s ${nudge < 0 ? 'earlier' : 'later'}` : 'Lyrics as written')
  wakeUp()
}
function seek(t) {
  if (!song || !Number.isFinite(t)) return
  t = seekTarget(t, song.dur, windows)
  clock.jump(t + playerOffset(), windows ? 3500 : 400)
  follow()
  window.aloud.say('do', { cmd: 'seek', key: song.key, at: t, id: ++seekId })
}

// ---- where things go. the stage is told in its own pixels
// A look gets every pixel up to 1440p. If this computer can't keep up with
// one of them, that one is drawn a little smaller.
const effort = new Map()
let pace = 16.7, late = 0, seen = 0
function sizeLooks() {
  const fit = Math.min(1, Math.sqrt(2560 * 1440 / (canvas.width * canvas.height))) * (effort.get(showing) ?? 1)
  if (sizeLooks.fit === fit && sizeLooks.w === canvas.width && sizeLooks.h === canvas.height) return
  Object.assign(sizeLooks, { fit, w: canvas.width, h: canvas.height })
  looks.room(Math.round(canvas.width * fit), Math.round(canvas.height * fit), size.r * fit)
}
function judge(gap) {
  if (gap > 300) return
  pace = Math.min(pace * 1.002, Math.max(4, gap))
  seen++
  if (gap > pace * 1.7 + 3) late++
  if (seen < 150) return
  const now = effort.get(showing) ?? 1
  if (late > seen * .3 && now > .5) effort.set(showing, now * .8)
  seen = late = 0
}
function size() {
  const w = innerWidth, h = innerHeight, r = devicePixelRatio || 1, W = Math.round(w * r), H = Math.round(h * r)
  if (canvas.width === W && canvas.height === H && size.r === r) return
  size.r = r
  canvas.width = W
  canvas.height = H
  const short = h < 440, small = w < 840 || w / h < 1.15 || h < 500
  body.toggle('small', small)
  body.toggle('short', short)
  deck = small ? parseFloat(getComputedStyle(document.body).getPropertyValue('--deck')) : 0
  const s = Math.round(small ? Math.min(w * .68, h - 240, 480) : Math.min(w * .31, h * .55, h - 252))
  const x = Math.round((w * .47 - s) / 2)
  const left = small ? w * .075 : w * .48
  const width = (small ? w * .925 : w * .94) - left
  const em = small ? Math.min(width / 11.8, (h - deck) / 7.5, 56) : Math.min(width / 12.65, h / 13.8)
  const style = document.documentElement.style
  style.setProperty('--s', Math.max(140, s) + 'px')
  style.setProperty('--x', x + 'px')
  style.setProperty('--center', left + width / 2 + 'px')
  stage.room({ x: left * r, width: width * r, em: Math.round(em * r) })
  wakeUp()
}

// ---- the cover, and a stand-in made of plain colours for a song that has none
const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => i.decode().then(() => ok(i), () => ok(i)); i.onerror = no; i.src = src })
function plain(name) {
  const o = document.createElement('canvas'), c = o.getContext('2d')
  const h = name === 'aloud' ? 244 : hash(name) % 360
  o.width = o.height = 800
  const dye = c.createLinearGradient(0, 0, 800, 800)
  dye.addColorStop(0, `oklch(.72 .12 ${h})`)
  dye.addColorStop(1, `oklch(.32 .08 ${h + 50})`)
  c.fillStyle = dye
  c.fillRect(0, 0, 800, 800)
  if (name === 'aloud') return o
  // A cropped record for a track with no picture.
  const vinyl = c.createConicGradient(-.35, 460, 502)
  for (let i = 0; i <= 8; i++) vinyl.addColorStop(i / 8, i % 4 === 1 ? '#45454a' : '#101014')
  function disc(radius, ink) {
    c.beginPath()
    c.arc(460, 502, radius, 0, Math.PI * 2)
    c.fillStyle = ink
    c.fill()
  }
  disc(420, vinyl)
  c.strokeStyle = '#ffffff19'
  for (let r = 150; r < 410; r += 4) {
    c.beginPath()
    c.arc(460, 502, r, 0, Math.PI * 2)
    c.stroke()
  }
  disc(138, dye)
  disc(12, '#161619')
  return o
}
let shownArt = null, hold = 0
async function dress(s) {
  const want = s ? s.art || s.key : 'aloud'
  if (shownArt === want) return
  shownArt = want
  let img = null
  if (s?.art) try { img = await load(s.art) } catch {}
  if (shownArt !== want) return
  const art = img || plain(s ? s.name : 'aloud')
  hold = 0
  sleeve = sample(img)
  stage.cover(art)
  looks.cover(img)
  tint()
  for (const old of $('cover').children) { old.classList.add('off'); setTimeout(() => old.remove(), 800) }
  if (!s) return
  art.alt = ''
  art.className = 'off'
  $('cover').append(art)
  art.getBoundingClientRect()
  art.classList.remove('off')
}

function fitTitle() {
  const title = $('title')
  title.classList.remove('long')
  if (title.scrollWidth > title.clientWidth) title.classList.add('long')
}
new ResizeObserver(fitTitle).observe($('meta'))
function name(s) {
  $('name').classList.add('off')
  clearTimeout(name.wait)
  name.wait = setTimeout(() => {
    const { main, note } = titleParts(s.name)
    $('title').replaceChildren(main)
    // (Reload) and (From "Alan Wake 2") are about the song. They aren't its name.
    if (note) $('title').append(' ', Object.assign(document.createElement('span'), { className: 'note', textContent: note }))
    $('title').title = s.name
    $('artist').title = $('artist').textContent = s.artist
    about(s)
    fitTitle()
    $('name').classList.remove('off')
  }, !reduced.matches && $('title').textContent ? 180 : 0)
}
function about({ lyrics: l }) {
  $('about').textContent = l?.kind === 'instrumental' ? 'Instrumental' : l?.kind !== 'none' ? '' : l.offline ? l.online ? 'Can’t reach the lyrics right now' : 'Lyrics when you are back online' : 'No lyrics for this one'
}
function put(s) {
  const l = s.lyrics, sung = l && (l.kind === 'timed' || l.kind === 'untimed') && l.lines.length
  const lines = sung ? inMode(l.lines, s.romaji) : []
  about(s)
  score = null
  // The first Korean song of the day needs its typeface before it can be measured.
  const wait = speak(lines, `${s.name} ${s.artist}`)
  fetching = !!wait
  wait?.then(() => { if (song?.key === s.key && fetching) put(song) })
  if (sung && !wait) {
    const parts = l.kind === 'timed' ? voices({ ...l, lines }, s.dur) : { lines }
    score = { kind: l.kind, key: s.key, name: s.name, artist: s.artist, dur: s.dur, ...parts }
  }
  record = compose(singable() ? score : { key: s.key, name: s.name, artist: s.artist, dur: s.dur, lines: [] })
  shots = singable() ? cast(record, can) : []
  warmed = -1
  stage.song(score)
  looks.song(record)
  tint()
  ui.song(s)
  tell()
}
function endFilm() { film?.close(); film = null; body.remove('filmed') }

// With no song there is one thing in the window: what to do about it.
function idle(text, press) {
  clearTimeout(idle.wait)
  const b = $('idle')
  if (text) b.textContent = text
  b.disabled = !press
  b.hidden = !text
}

const hear = {
  level(v) { ears.hear(v) },
  note(t) { ui.note(t) },
  hello(h) {
    windows = !h.mac
    sync = h.sync ?? 0
    for (const k of ['look', 'visual', 'wild']) if (h[k] != null) set[k] = h[k]
    if (lookOf(set.look).kind === 'words') lastWords = set.look
    ui.panel.sync(sync)
    ui.panel.wild(set.wild)
    ui.hello(h)
    ui.state(state)
    tell()
  },
  seekFailed(s) {
    if (s.key !== song?.key || s.id !== seekId) return
    clock.reset()
    clock.hear({ state: s.state, pos: s.pos, at: onThisClock(s.at) })
    ui.note('Apple Music couldn’t seek here')
    wakeUp()
  },
  full(f) { ui.full(f) },
  song(s) {
    const same = song?.key === s.key
    song = s
    nudge = s.nudge
    ui.panel.nudge(nudge)
    body.remove('empty')
    if (!same) {
      clock.reset()
      ears.reset()
      endFilm()
      trying = null
      looks.forgive()
      // Wait a moment for the new cover, so the song doesn't open in borrowed colours.
      if (s.art && shownArt !== s.art) hold = now() + 400
      else if (!s.art) { sleeve = null; looks.cover(null) }
      name(s)
    }
    put(s)
    dress(s)
    if (s.film && !film) openFilm(s.film, $('film')).then(f => { if (song?.key === s.key) { film = f; show('lyrics'); body.add('filmed') } else f.close() }).catch(() => {})
  },
  art(a) { if (song?.key !== a.key) return; song.art = a.art; dress(song) },
  lyrics(s) { if (song?.key !== s.key) return; Object.assign(song, s, { soon: false, art: song.art || s.art }); put(song); if (song.art) dress(song) },
  state(s) {
    if (state !== s.state) { state = s.state; ui.state(state); tell() }
    if (s.key && song?.key === s.key) {
      if (state === 'paused' && Math.abs(clock.time() - s.pos) > .04) wakeUp()
      clock.hear({ state: s.state, pos: s.pos, at: onThisClock(s.at) })
    }
    if (!s.key && song) {
      song = score = record = null
      shots = []
      show('lyrics')
      looks.song(null)
      stage.song(null)
      clock.reset()
      endFilm()
      ui.song(null)
    }
    if (!s.key) { body.add('empty'); dress(null); idle(SAYS[state] ?? $('idle').textContent, state !== 'broken') }
    else idle()
  },
}
$('idle').addEventListener('click', () => window.aloud.say(state === 'denied' ? 'access' : 'do', { cmd: state === 'closed' ? 'open' : 'toggle' }))

// ---- the words can be pressed, and looked through with the wheel
for (const event of ['pointermove', 'keydown', 'pointerdown']) addEventListener(event, wakeUp)
canvas.addEventListener('wheel', e => { if (!film) stage.browse(e.deltaY * size.r); wakeUp() }, { passive: true })
const under = e => film ? null : stage.hit(e.clientX * size.r, e.clientY * size.r)
canvas.addEventListener('click', e => { const t = under(e); if (t != null && e.detail === 1) seek(t + nudge) })
canvas.addEventListener('mousemove', e => {
  const t = under(e)
  canvas.style.cursor = t != null ? 'pointer' : ''
  stage.hover(t)
})
canvas.addEventListener('mouseleave', () => stage.hover(null))
canvas.addEventListener('dblclick', e => { if (under(e) == null) window.aloud.say('full') })
for (const el of [$('show'), $('cover')]) el.addEventListener('dblclick', () => window.aloud.say('full'))
canvas.addEventListener('webglcontextlost', e => e.preventDefault())
canvas.addEventListener('webglcontextrestored', () => stage.reopen())

// ---- frames
const stats = { gap: [], draw: [], n: 0 }
let before = 0, painted = -Infinity
// Left alone for long, it steps back.
function dim(moving, rest, dt) {
  const to = moving ? 1 : rest > 600 ? .1 : rest > 60 ? .4 : 1
  if (bright === to) return
  bright += (to - bright) * Math.min(1, dt * 2)
  if (Math.abs(bright - to) < .005) bright = to
  document.documentElement.style.setProperty('--dim', bright === 1 ? 'none' : `brightness(${bright.toFixed(3)})`)
}
function frame(n) {
  requestAnimationFrame(frame)
  const real = n - before, dt = Math.min(.1, real / 1000)
  before = n
  size()
  ui.tick(dt)
  const moving = state === 'playing' && !!song, rest = (now() - stillSince) / 1000
  dim(moving, rest, dt)
  if (film) { $('follow').hidden = true; film.draw(0, 0, 0, Math.max(0, clock.time() - nudge)); return }
  const preview = ui.preview, floor = body.contains('full') && !ui.open ? 0 : deck * size.r
  const t = Math.max(0, (preview ?? playhead.time()) - (score?.kind === 'timed' ? nudge : 0))
  const id = hold > now() ? showing : wanted(t)
  if (!moving && preview == null && rest > 2 && id === showing && (id !== 'lyrics' || stage.resting && stage.floor === floor)) return
  // Sixty a second is plenty for a look, even on a screen that does more.
  if (moving && preview == null && showing !== 'lyrics' && n - painted < 11) return
  const gap = n - painted, a = now()
  painted = n
  if (hold > now()) return
  const options = { wild: set.wild / 20, still: reduced.matches || preview != null, levels: ears.levels() }
  if (id !== 'lyrics') {
    sizeLooks()
    if (looks.draw(id, t, ink, options)) show(id)
    // Still opening. What was up stays up until it has something to show.
    else if (showing !== 'lyrics') looks.draw(showing, t, ink, options)
    if (moving) judge(real)
    if (moving && trying == null && lookOf(chosen()).id === 'auto' && singable()) getReady(t, options)
  }
  if (id === 'lyrics' || showing === 'lyrics') {
    if (id === 'lyrics') show('lyrics')
    stage.draw(t, dt, { moving, floor, scrubbing: preview != null, reduced: reduced.matches })
  }
  const cue = [stage.cueAt(t), ...(score?.vocals || []).filter(v => v.t <= t && t < v.end).map(v => v.text)].filter(Boolean).join(' / ') || 'Lyrics'
  const target = showing === 'lyrics' ? canvas : $('show')
  if (target.ariaLabel !== cue) target.ariaLabel = cue
  const away = showing !== 'lyrics' || !stage.browsing
  if ($('follow').hidden !== away) $('follow').hidden = away
  if (moving && gap < 400) {
    stats.gap.push(gap)
    stats.draw.push(now() - a)
    if (stats.gap.length > 20000) { stats.gap.splice(0, 10000); stats.draw.splice(0, 10000) }
  }
  stats.n++
}
// Open the next shot while this one is still playing, and paint it once out of sight.
function getReady(t, options) {
  const next = shots[shotAt(shots, t) + 1]
  if (!next || next.t - t > 4) return
  looks.ready(next.id)
  if (warmed !== next.t && looks.has(next.id) && next.t - t < 2.5) { warmed = next.t; looks.warm(next.id, next.t, ink, options) }
}

typeReady().then(() => {
  try { stage = openStage(canvas) } catch (e) {
    console.error('stage', e)
    $('corner').hidden = /Mac/.test(navigator.userAgent)
    return idle('Aloud needs WebGL 2 to draw')
  }
  looks = openLooks($('show'), id => { if (id) ui.note(`${lookOf(id).name} won’t run here`); tell() })
  size()
  window.aloud.on((type, data) => hear[type]?.(data))
  window.aloud.say('ready')
  // macOS may be asking about Music just now, and the helper says nothing until it has an answer.
  idle.wait = setTimeout(() => idle('Waiting for Apple Music'), 2500)
  requestAnimationFrame(frame)
})
// for tests: node tools/drive.mjs
window.look = { hear, clock, stats, set, effort, get song() { return song }, get stage() { return stage }, get looks() { return looks }, get shots() { return shots }, get record() { return record }, get showing() { return showing }, get state() { return state }, get nudge() { return nudge } }
