// The page: hears about songs, keeps time, and tells the stage what to show.
import { typeReady } from './type-setup.js'
import { makeClock } from './clock.js'
import { openStage } from '/stage/index.js'
import { openFilm } from '/stage/film.js'
import { hash } from '/shared/text.js'
import { makeControls } from './controls.js'

const $ = q => document.getElementById(q), canvas = $('stage'), clock = makeClock(), now = () => performance.now(), body = document.body.classList
const SAYS = { closed: 'Open Apple Music', stopped: 'Play a song', denied: 'Let Aloud see Apple Music' }
let stage = null, song = null, state = 'stopped', nudge = 0, film = null, stillSince = 0, artWait = 0, shownArt = null, idleAt = null, idleShow = 0, bright = 1, lift = 0, small = false

const ui = makeControls({ clock, say: (t, v) => window.aloud.say(t, v), info: () => ({ song, nudge }), setNudge, seek })
function setNudge(by) { if (song?.lyrics?.kind !== 'timed') return; nudge = Math.max(-9.9, Math.min(9.9, Math.round(by * 10) / 10)); window.aloud.say('nudge', { key: song.key, by: nudge }); ui.nudge(nudge); ui.note(nudge ? `Lyrics ${Math.abs(nudge).toFixed(1)} s ${nudge < 0 ? 'earlier' : 'later'}` : 'Lyrics as written') }
function seek(t) { if (!song) return; t = Math.max(0, Math.min(song.dur - 0.5, t)); clock.jump(t); stillSince = now(); window.aloud.say('do', { cmd: 'seek', at: t }) }

// ---- where things go. the stage is told in its own pixels
function size() {
  const w = innerWidth, h = innerHeight, r = devicePixelRatio || 1, W = Math.round(w * r), H = Math.round(h * r); if (canvas.width === W && canvas.height === H && size.r === r) return
  size.r = r; canvas.width = W; canvas.height = H; small = w < 860 || w / h < 1.2; body.toggle('small', small)
  const s = small ? Math.min(w * 0.5, h - 260) : Math.min(w * 0.33, h - 290, h * 0.54), x = w * 0.095; document.documentElement.style.setProperty('--s', Math.round(Math.max(90, s)) + 'px'); document.documentElement.style.setProperty('--x', Math.round(x) + 'px')
  const left = small ? w * 0.075 : x + s + w * 0.085, width = (small ? w * 0.925 : w * 0.95) - left, em = small ? Math.min(w / 9.5, h / 7.5, 64) : Math.min(width / 11.2, h / 11)
  stage.room({ x: left * r, width: width * r, middle: h * r * 0.44, em: Math.round(em * r) })
}

// ---- the cover, and a stand-in made of plain colours for a song that has none
const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => i.decode().then(() => ok(i), () => ok(i)); i.onerror = no; i.src = src })
function plain(name) {
  const o = document.createElement('canvas'), c = o.getContext('2d'), h = name === 'aloud' ? 232 : hash(name) % 360, N = (o.width = o.height = 640), far = (k, x, y, r, b) => { c.filter = `blur(${b}px)`; c.fillStyle = k; c.beginPath(); c.arc(x * N, y * N, r * N, 0, 7); c.fill() }
  c.fillStyle = `oklch(.36 .06 ${h})`; c.fillRect(0, 0, N, N); far(`oklch(.6 .1 ${h + 40})`, 0.85, 0.1, 0.45, 90); far(`oklch(.22 .05 ${h - 30})`, 0.1, 0.95, 0.5, 90); far(`oklch(.93 .03 ${h + 40})`, 0.5, 0.5, 0.19, 26); return o
}
async function dress(s) {
  if (shownArt === (s ? s.art || s.key : 'aloud')) return; const want = (shownArt = s ? s.art || s.key : 'aloud')
  let img = null; if (s?.art) try { img = await load(s.art) } catch {} if (shownArt !== want) return
  const art = img || plain(s ? s.name : 'aloud'); stage.cover(art); stillSince = now()
  for (const old of $('cover').children) { old.classList.add('off'); setTimeout(() => old.remove(), 800) }
  if (s) { const pic = art; pic.alt = ''; pic.className = 'off'; $('cover').append(pic); pic.getBoundingClientRect(); pic.classList.remove('off') }
}

function name(s) {
  $('name').classList.add('off'); clearTimeout(name.wait)
  name.wait = setTimeout(() => { $('title').textContent = s.name; $('artist').textContent = s.artist; about(s); $('name').classList.remove('off') }, $('title').textContent ? 260 : 0)
}
const about = s => { const l = s.lyrics; $('about').textContent = !l ? '' : l.kind === 'instrumental' ? 'Instrumental' : l.kind === 'none' ? (l.offline ? 'Lyrics when you are back online' : 'No lyrics for this one') : '' }
function put(s) {
  const l = s.lyrics, sung = l && (l.kind === 'timed' || l.kind === 'untimed') && l.lines.length; if (l) { body.toggle('solo', !sung); about(s) }
  stage.song(sung ? { kind: l.kind, dur: s.dur, lines: l.lines.map(x => ({ ...x, romaji: s.romaji ? x.romaji : '' })) } : null); ui.song(s); stillSince = now()
}
function endFilm() { film?.close(); film = null; body.remove('filmed') }

const hear = {
  hello(h) { ui.hello(h) },
  full(f) { ui.full(f) },
  song(s) {
    const same = song?.key === s.key; song = s; nudge = s.nudge; ui.nudge(nudge); body.remove('empty'); if (!same) { clock.reset(); endFilm(); name(s) }
    put(s); clearTimeout(artWait)
    // the cover is usually a moment behind the title. it is worth a short wait, so the light doesn't change twice
    if (s.art) dress(s); else artWait = setTimeout(() => { if (song === s && !s.art) dress(s) }, 1500)
    if (s.film && !film) openFilm(s.film, $('film')).then(f => { if (song?.key === s.key) { film = f; body.add('filmed') } else f.close() }).catch(() => {})
  },
  art(a) { if (song?.key !== a.key) return; song.art = a.art; clearTimeout(artWait); dress(song) },
  lyrics(s) { if (song?.key !== s.key) return; Object.assign(song, s, { art: song.art || s.art }); put(song); if (song.art) dress(song) },
  state(s) {
    if (state !== s.state) { state = s.state; stillSince = now(); ui.state(state); body.toggle('paused', state === 'paused') }
    if (s.key && song?.key === s.key) clock.hear({ state: s.state, pos: s.pos, at: s.at - performance.timeOrigin })
    if (!s.key && song) { song = null; stage.song(null); clock.reset(); endFilm(); ui.song(null) }
    if (!s.key) { body.add('empty'); dress(null); if (SAYS[state]) $('idle').textContent = SAYS[state] }
    $('idle').hidden = !!s.key
  },
}
$('idle').addEventListener('click', () => window.aloud.say(state === 'denied' ? 'access' : 'do', { cmd: state === 'closed' ? 'open' : 'toggle' }))

// ---- the words can be pressed, and looked through with the wheel
canvas.addEventListener('wheel', e => { stage.browse(e.deltaY * size.r); stillSince = now() }, { passive: true })
const under = e => stage.hit(e.clientX * size.r, e.clientY * size.r)
canvas.addEventListener('click', e => { const t = under(e); if (t != null && e.detail === 1) { seek(t + nudge) } })
canvas.addEventListener('mousemove', e => { canvas.style.cursor = under(e) != null ? 'pointer' : '' })
canvas.addEventListener('webglcontextlost', e => e.preventDefault()); canvas.addEventListener('webglcontextrestored', () => stage.reopen())

// ---- frames
const stats = { gap: [], draw: [], n: 0 }; let before = 0
function frame(n) {
  requestAnimationFrame(frame); const real = n - before, dt = Math.min(0.1, real / 1000); before = n
  size(); ui.tick(); const moving = state === 'playing' && !!song, rest = (now() - stillSince) / 1000
  // left alone for long, it steps back
  const to = moving ? 1 : rest > 600 ? 0.1 : rest > 60 ? 0.4 : 1; if (bright !== to) { bright += (to - bright) * Math.min(1, dt * 2); if (Math.abs(bright - to) < 0.005) bright = to; document.documentElement.style.setProperty('--bright', bright.toFixed(3)) }
  if (film) { film.draw(0, 0, 0, Math.max(0, clock.time() - nudge)); return }
  idleShow += ((song ? 0 : 1) - idleShow) * Math.min(1, dt * 3)
  if (!song && !idleAt) idleAt = now(); if (song && idleShow < 0.01) idleAt = null
  // nothing playing: it wanders a little, so it never burns into the screen
  const dx = Math.sin(now() / 41000) * innerWidth * 0.05, dy = Math.cos(now() / 53000) * innerHeight * 0.06; if (!song) $('idle').style.translate = `${dx}px ${dy}px`
  const up = small && ui.open ? 1 : 0, rising = Math.abs(up - lift) > 0.002; lift = rising ? lift + (up - lift) * Math.min(1, dt * 14) : up
  if (song && !moving && !rising && stage.resting && rest > 2) return
  const a = now(), r = size.r, u = Math.min(innerWidth, innerHeight) * 0.026
  stage.draw(Math.max(0, clock.time() - nudge), dt, { moving, floor: lift * 190 * r, idle: idleAt ? { x: (innerWidth / 2 + dx) * r, y: (innerHeight / 2 - u * 1.6 + dy) * r, r: u * r, show: idleShow } : null })
  if (moving && real < 400) { stats.gap.push(real); stats.draw.push(now() - a); if (stats.gap.length > 20000) { stats.gap.splice(0, 10000); stats.draw.splice(0, 10000) } } stats.n++
}

window.aloud.on((type, data) => hear[type]?.(data))
typeReady().then(() => { stage = openStage(canvas); size(); body.add('empty'); window.aloud.say('ready'); requestAnimationFrame(frame) })
// for tests: node tools/drive.mjs
window.look = { hear, clock, stats, get song() { return song }, get stage() { return stage }, get state() { return state }, get nudge() { return nudge } }
