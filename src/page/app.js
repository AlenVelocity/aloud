// The page: hears about songs, keeps time, and hands every frame to a stage.
import { typeReady } from './type-setup.js'
import { makeClock } from './clock.js'
import { stageFor } from '/stage/index.js'
import { makeIdle } from '/stage/idle.js'
import { openFilm } from '/stage/film.js'
import { palette, blend } from '/shared/colour.js'
import { isCJ } from '/shared/text.js'
import { makeControls } from './controls.js'

const $ = q => document.getElementById(q), canvas = $('stage'), c = canvas.getContext('2d', { alpha: false }), clock = makeClock(), now = () => performance.now()
const WORDS = { closed: ['open', 'apple', 'music'], stopped: ['play', 'a', 'song'], denied: ['allow', 'me', 'in'], paused: ['still', 'here'] }
let song = null, stage = null, idle = makeIdle(WORDS.stopped), idleFor = 'stopped', state = 'stopped', view = 'idle', turn = null, dim = 1, stillSince = 0, built = '', nudge = 0, artWait = 0, asleep = false

const ui = makeControls({ clock, say: (t, v) => window.aloud.say(t, v), info: () => ({ song, stage, state, nudge }), setNudge, seek })
function setNudge(by) { if (!song) return; nudge = Math.max(-9.9, Math.min(9.9, Math.round(by * 10) / 10)); window.aloud.say('nudge', { key: song.key, by: nudge }); ui.nudge(nudge); ui.note(nudge ? `${Math.abs(nudge).toFixed(1)} s ${nudge < 0 ? 'earlier' : 'later'}` : 'as written') }
function seek(t) { if (!song) return; t = Math.max(0, Math.min(song.dur - 0.5, t)); clock.jump(t); window.aloud.say('do', { cmd: 'seek', at: t }) }

// ---- turning from one picture to the next: the old one swings shut like a page
const shot = new OffscreenCanvas(2, 2), sc = shot.getContext('2d', { alpha: false })
function page() { if (view === 'none') return; shot.width = canvas.width; shot.height = canvas.height; sc.drawImage(canvas, 0, 0); turn = { at: now(), d: 520 } }
function drawTurn(W, H) {
  const u = (now() - turn.at) / turn.d; if (u >= 1) { turn = null; return }
  const a = Math.PI - (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2) * (Math.PI / 2), N = 150, at = d => { const k = 1 / (1 - (Math.sin(a) * d) / (W * 3)); return [-Math.cos(a) * d * k, k] }
  for (let i = 0; i < N; i++) { const d0 = (i * W) / N, d1 = ((i + 1) * W) / N, [x0, k0] = at(d0), [x1, k1] = at(d1), k = (k0 + k1) / 2; if (x1 - x0 > 0.2) c.drawImage(shot, d0, 0, d1 - d0, H, x0, H / 2 - (H * k) / 2, x1 - x0 + 1, H * k) }
  const [xe, ke] = at(W); c.globalAlpha = 0.25 * Math.sin(Math.PI - a); c.fillStyle = '#000'; c.beginPath(); c.moveTo(0, 0); c.lineTo(xe, H / 2 - (H * ke) / 2); c.lineTo(xe, H / 2 + (H * ke) / 2); c.lineTo(0, H); c.fill(); c.globalAlpha = 1
}

function build(s, why) {
  const colours = palette(s.art, s.name), lyr = s.lyrics, lines = lyr ? lyr.lines : [], kind = !lyr ? 'waiting' : lyr.kind
  const next = stageFor({ name: s.name, artist: s.artist, dur: s.dur, kind, lines, colours, romaji: s.romaji })
  // the title is laid out the same with or without the lyrics, so they can slip in underneath it. anything else turns the page
  const smooth = why === 'lyrics' && built === 'waiting' && next.voice === stage?.voice && (clock.time() - nudge < (lines[0]?.t ?? 0) - 1.5)
  if (stage && !smooth) page()
  stage?.close?.(); stage = next; built = kind; ui.song(s, stage, colours)
  if (s.film) { const me = s; openFilm(s.film, $('film')).then(f => { if (song === me) stage = f; else f.close() }).catch(() => {}) }
}

const hear = {
  hello(h) { ui.hello(h) },
  full(f) { ui.full(f) },
  song(s) {
    if (song?.key !== s.key) { page(); stage?.close?.(); stage = null; clock.reset(); built = '' }
    song = s; nudge = s.nudge; ui.nudge(nudge); clearTimeout(artWait)
    // the cover is usually a moment behind the title. wait that long, once a song, so the colours don't change under it
    const go = () => { if (song === s && !stage) { build(s, 'song'); view = 'song' } }
    if (s.art) go(); else artWait = setTimeout(go, 700)
  },
  art(a) { if (song?.key !== a.key || song.art) return; song.art = a.art; if (!stage) { clearTimeout(artWait); build(song, 'song'); view = 'song' } else build(song, 'art') },
  lyrics(s) { if (song?.key !== s.key) return; const art = song.art || s.art; Object.assign(song, s, { art }); if (stage || art) { clearTimeout(artWait); build(song, stage ? 'lyrics' : 'song'); view = 'song' } },
  state(s) {
    const was = state; state = s.state; if (was !== state) { stillSince = now(); ui.state(state) }
    if (s.key && song?.key === s.key) clock.hear({ state: s.state, pos: s.pos, at: s.at - performance.timeOrigin })
    if (!s.key && song) { page(); song = null; stage?.close?.(); stage = null; clock.reset(); view = 'idle'; ui.song(null) }
    if (!s.key) want(state)
  },
}
function want(w) { if (idleFor !== w && WORDS[w]) { idleFor = w; idle = makeIdle(WORDS[w]) } }

// the paper does what it says when it is pressed
canvas.addEventListener('click', () => { if (!song) window.aloud.say(state === 'denied' ? 'access' : 'do', state === 'closed' ? { cmd: 'open' } : { cmd: 'toggle' }) })

// ---- frames
const stats = { n: 0, long: 0, draw: [], gap: [], last: 0 }
function size() { const r = window.devicePixelRatio || 1, W = Math.round(innerWidth * r), H = Math.round(innerHeight * r); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; return true } return false }
let drawn = -1, over = 0, overAt = 0, held = null
// a pause lets the paper finish the fold it is in. on play it waits for the song to catch up
function shown(t) {
  const n = now(), dt = Math.min(0.05, (n - overAt) / 1000); overAt = n
  if (state === 'paused' && stage.settle) { if (held?.t !== t || held.stage !== stage) { const jump = !held || held.stage !== stage || Math.abs(held.t - t) > 0.3; held = { t, stage, to: stage.settle(t) - t }; if (jump && now() - stillSince > 400) over = held.to } over = over < held.to ? Math.min(held.to, over + dt) : held.to }
  else { held = null; over = Math.max(0, over - dt * 0.6) }
  return t + over
}
function frame(n) {
  requestAnimationFrame(frame)
  ui.tick()
  const fresh = size(), W = canvas.width, H = canvas.height, rest = state !== 'playing' ? (now() - stillSince) / 1000 : 0, away = song && rest > 240
  if (stage && !away) {
    const t = shown(Math.max(0, clock.time() - nudge)); asleep = false
    // a held picture steps back after a while
    const to = rest > 40 ? 0.35 : 1; dim += (to - dim) * 0.04; if (Math.abs(to - dim) < 0.004) dim = to
    if (t === drawn && !turn && !fresh && dim === to) return
    const a = now(); drawn = dim === to ? t : -1; stage.draw(c, W, H, t); if (dim < 1) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1 - dim; c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.globalAlpha = 1 }
    count(n, now() - a)
  } else if (!song || away) { if (away && !asleep) { asleep = true; page(); want('paused') } drawn = -1; idle.draw(c, W, H, now() / 1000) } else return
  c.setTransform(1, 0, 0, 1, 0, 0); if (turn) drawTurn(W, H)
}
function count(n, ms) { if (stats.last && n - stats.last < 400) { stats.gap.push(n - stats.last); stats.draw.push(ms); if (stats.gap.length > 20000) { stats.gap.splice(0, 10000); stats.draw.splice(0, 10000) } } stats.last = n; stats.n++ }

window.aloud.on((type, data) => hear[type]?.(data))
typeReady().then(() => { window.aloud.say('ready'); requestAnimationFrame(frame) })
// for tests: node tools/drive.mjs
window.look = { hear, get song() { return song }, get stage() { return stage }, clock, stats, blend, isCJ, get state() { return state }, get nudge() { return nudge } }
