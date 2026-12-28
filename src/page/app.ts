import { drawing } from './drawing.js'
import type { LookId, LookRecord } from '../stage/looks/types.js'
import type { Song, MainMessages, Settings, AloudBridge } from '../shared/ipc.js'
import type { Can, PlaybackState } from '../shared/player.js'
import type { Shot } from '../stage/looks/director.js'
import { prepareSong, type PageScore } from './prepare-song.js'
import { selectLook, type VisibleLook } from './selection.js'
import { viewport } from './viewport.js'
import { seeking, tenth } from './seeking.js'
import { coverPresentation } from './cover.js'
import { element as $, canvasById } from './dom.js'
// The page: hears about songs, keeps time, and decides what is on the screen.
import { typeReady } from './type-setup.js'
import { makeClock, onThisClock } from '../shared/clock.js'
import { makeEars } from './ears.js'
import { openStage } from '/stage/index.js'
import { openLooks, lookOf, LOOKS } from '/stage/looks/index.js'
import { picture } from '/stage/looks/director.js'
import { rgb } from '/stage/looks/kit.js'
import { sample, inks } from '/stage/kinetic/ink.js'
import { openFilm } from '/stage/film.js'
import { makeControls } from './controls.js'

const canvas = canvasById('stage'),
  body = document.body.classList
const clock = makeClock(),
  ears = makeEars(),
  now = () => performance.now()
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let stage: ReturnType<typeof openStage>, looks: ReturnType<typeof openLooks>
let song: Song | null = null,
  state: PlaybackState = 'stopped',
  nudge = 0
let film: Awaited<ReturnType<typeof openFilm>> | null = null
let stillSince = 0
const wakeUp = () => {
  stillSince = now()
}

// ---- what is on the screen
// score goes to the scrolling page, record to the looks. One setting is for
// songs with words and one for songs without, so neither upsets the other.
const set: Pick<Settings, 'look' | 'visual' | 'wild'> = { look: 'auto', visual: 'auto', wild: 10 }
let score: PageScore | null = null,
  record: LookRecord | null = null,
  shots: Shot[] = [],
  ink = inks(0, null),
  sleeve: ReturnType<typeof sample> = null
let trying: LookId | null = null,
  showing: VisibleLook = 'lyrics',
  listening = false,
  fetching = false,
  lastWords: LookId = 'auto'
const can = (id: LookId) => !looks?.broken(id)
const singable = () => score?.kind === 'timed' && score.lines.length > 0
// Nothing to read, as far as anyone knows.
const wordless = () => !!song?.lyrics && !score && !fetching
const usable = (id: LookId) =>
  can(id) && (lookOf(id).kind !== 'words' || singable() || (!!song && !song.lyrics))
const chosen = () => (wordless() ? set.visual : set.look)

function wanted(t: number): VisibleLook {
  if (!song || film) return 'lyrics'
  return selectLook(trying ?? chosen(), showing, !song.lyrics || fetching, score, record, shots, t, can)
}
function show(id: VisibleLook) {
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
  if (listen !== listening) {
    listening = listen
    window.aloud.say('meter', listen)
  }
  wakeUp()
}
const choice = {
  choose(id: LookId) {
    if (!usable(id)) return
    const slot = wordless() ? 'visual' : 'look'
    if (lookOf(id).kind !== 'sound' && slot === 'look' && id !== 'lyrics') lastWords = id
    set[slot] = id
    if (slot === 'look') window.aloud.say('look', id)
    else window.aloud.say('visual', id)
    tell()
  },
  audition(id: LookId | null) {
    trying = id
    if (id && id !== 'auto' && id !== 'lyrics') looks.ready(id)
    wakeUp()
  },
  step(by: number) {
    if (!song) return
    const list = LOOKS.filter((l) => usable(l.id)),
      i = list.findIndex((l) => l.id === chosen())
    const next = list[(i + by + list.length) % list.length]
    choice.choose(next.id)
    ui.note(next.name)
  },
  // K goes between reading along and the last look, V to a picture and back.
  words() {
    if (!song) return
    if (chosen() !== 'lyrics') return choice.choose('lyrics')
    choice.choose(wordless() ? 'auto' : lastWords)
  },
  visual() {
    if (!song) return
    if (wordless()) return choice.step(1)
    choice.choose(lookOf(set.look).kind === 'sound' ? lastWords : (picture(record?.seed ?? 0, can) ?? 'melt'))
  },
}
function setWild(v: number) {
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
  if (song)
    window.aloud.say('palette', {
      key: song.key,
      reduced: reduced.matches,
      colors: ink
        .map((p) =>
          rgb(p.ground)
            .map((v) =>
              Math.round(v * 255)
                .toString(16)
                .padStart(2, '0'),
            )
            .join(''),
        )
        .join(''),
    })
  wakeUp()
}
reduced.addEventListener('change', () => {
  tint()
  tell()
})
document.addEventListener('visibilitychange', () => tell())

// ---- timing and seeking
let windows = false,
  sync = 0,
  app: string | null = null,
  allowed: Can | null = null
// The Mac's helper gives no name, because it only knows this one.
const player = () => app ?? (windows ? 'This player' : 'Apple Music')
const whole = () => allowed?.whole ?? windows
// Screen coordinates and seek requests are in song time. The Windows offset
// is for sound that reaches the ears late, so it only counts while it plays.
const playerOffset = () => (state === 'playing' ? sync : 0)
const playhead = seeking(clock, playerOffset, window.aloud.say)
const follow = () => {
  stage.follow()
  wakeUp()
}
const ui = makeControls({
  clock: playhead,
  say: window.aloud.say,
  info: () => ({ song, nudge, whole: whole(), sync, wild: set.wild }),
  setNudge,
  setSync,
  setWild,
  seek,
  follow,
  looks: choice,
  cueAt: (t) => stage.cueAt(t - nudge),
})
function setSync(by: number) {
  sync = tenth(by, 3)
  window.aloud.say('sync', sync)
  ui.panel.sync(sync)
  wakeUp()
}
function setNudge(by: number) {
  if (song?.lyrics?.kind !== 'timed') return
  nudge = tenth(by, 9.9)
  window.aloud.say('nudge', { key: song.key, by: nudge })
  ui.panel.nudge(nudge)
  ui.note(
    nudge ? `Lyrics ${Math.abs(nudge).toFixed(1)} s ${nudge < 0 ? 'earlier' : 'later'}` : 'Lyrics as written',
  )
  wakeUp()
}
function seek(positionSeconds: number) {
  if (allowed?.seek === false) return ui.note(`${player()} can’t be moved from here`)
  playhead.seek(song, positionSeconds, windows, follow, whole())
}
const display = viewport(canvas, wakeUp)
const cover = coverPresentation(reduced, (art, img) => {
  sleeve = sample(img)
  stage.cover(art)
  looks.cover(img)
  tint()
})

function presentSong(next: Song) {
  cover.about(next)
  const prepared = prepareSong(next, can)
  score = prepared.page
  fetching = !!prepared.fonts
  prepared.fonts?.then(() => {
    if (song?.key === next.key && fetching) presentSong(song)
  })
  record = prepared.record
  shots = prepared.shots
  renderer.resetWarmup()
  stage.song(score)
  looks.song(record)
  tint()
  ui.song(next)
  tell()
}
function endFilm() {
  film?.close()
  film = null
  body.remove('filmed')
}

// With no song there is one thing in the window: what to do about it.
const invitation = (): string | undefined =>
  ({
    closed: windows && !app ? 'Open a music app' : 'Open ' + player(),
    stopped: 'Play a song',
    denied: 'Let Aloud see Apple Music',
    broken: windows ? 'Can’t see what’s playing' : 'Can’t reach Apple Music',
    playing: undefined,
    paused: undefined,
  })[state]
let idleTimer = 0
function idle(text?: string | null, press = false) {
  clearTimeout(idleTimer)
  const b = $('idle')
  if (!(b instanceof HTMLButtonElement)) return
  if (text) b.textContent = text
  b.disabled = !press
  b.hidden = !text
}

const hear: { [K in keyof MainMessages]: (payload: MainMessages[K]) => void } = {
  level(v) {
    ears.hear(v)
  },
  note(t) {
    ui.note(t)
  },
  hello(h) {
    windows = !h.mac
    sync = h.sync ?? 0
    set.look = h.look ?? set.look
    set.visual = h.visual ?? set.visual
    set.wild = h.wild ?? set.wild
    if (lookOf(set.look).kind === 'words') lastWords = set.look
    ui.panel.sync(sync)
    ui.panel.wild(set.wild)
    ui.hello(h)
    ui.state(state)
    tell()
  },
  seekFailed(s) {
    if (!playhead.recover(song, s)) return
    ui.note(`${player()} couldn’t seek here`)
    wakeUp()
  },
  full(f) {
    ui.full(f)
  },
  song(s) {
    const same = song?.key === s.key
    song = s
    nudge = s.nudge
    ui.panel.nudge(nudge)
    body.remove('empty')
    if (!same) {
      clock.reset()
      ears.reset()
      display.effort.song()
      endFilm()
      trying = null
      looks.forgive()
      // Wait a moment for the new cover, so the song doesn't open in borrowed colours.
      cover.changeSong(s, () => {
        sleeve = null
        looks.cover(null)
      })
    }
    presentSong(s)
    cover.updateCover(s)
    if (s.film && !film)
      openFilm(s.film, $('film'))
        .then((f) => {
          if (song?.key === s.key) {
            film = f
            show('lyrics')
            body.add('filmed')
          } else f.close()
        })
        .catch(() => {})
  },
  art(a) {
    if (song?.key !== a.key) return
    song.art = a.art
    cover.updateCover(song)
  },
  lyrics(s) {
    if (song?.key !== s.key) return
    Object.assign(song, s, { soon: false, art: song.art || s.art })
    presentSong(song)
    if (song.art) cover.updateCover(song)
  },
  players(all) {
    ui.players.hear(all)
  },
  state(s) {
    app = s.app
    allowed = s.can
    ui.allow(allowed)
    ui.players.source(s)
    if (state !== s.state) {
      state = s.state
      ui.state(state)
      tell()
    }
    if (s.key && song?.key === s.key) {
      if (state === 'paused' && Math.abs(clock.time() - s.pos) > 0.04) wakeUp()
      clock.hear({ state: s.state, pos: s.pos, at: onThisClock(s.at), waiting: s.waiting })
    }
    if (!s.key && song) {
      song = null
      score = null
      record = null
      shots = []
      show('lyrics')
      looks.song(null)
      stage.song(null)
      clock.reset()
      endFilm()
      ui.song(null)
    }
    if (!s.key) {
      body.add('empty')
      cover.updateCover(null)
      idle(
        invitation() ?? $('idle').textContent,
        state !== 'broken' && !(state === 'closed' && windows && !app),
      )
    } else idle()
  },
}
$('idle').addEventListener('click', () =>
  state === 'denied'
    ? window.aloud.say('access')
    : window.aloud.say('do', { cmd: state === 'closed' ? 'open' : 'toggle' }),
)

// ---- the words can be pressed, and looked through with the wheel
for (const event of ['pointermove', 'keydown', 'pointerdown']) addEventListener(event, wakeUp)
canvas.addEventListener(
  'wheel',
  (e) => {
    if (!film) stage.browse(e.deltaY * display.ratio)
    wakeUp()
  },
  { passive: true },
)
const under = (e: MouseEvent) =>
  film ? null : stage.hit(e.clientX * display.ratio, e.clientY * display.ratio)
canvas.addEventListener('click', (e) => {
  const t = under(e)
  if (t != null && e.detail === 1) seek(t + nudge)
})
canvas.addEventListener('mousemove', (e) => {
  const t = under(e)
  canvas.style.cursor = t != null ? 'pointer' : ''
  stage.hover(t)
})
canvas.addEventListener('mouseleave', () => stage.hover(null))
canvas.addEventListener('dblclick', (e) => {
  if (under(e) == null) window.aloud.say('full')
})
for (const el of [$('show'), $('cover')]) el.addEventListener('dblclick', () => window.aloud.say('full'))
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
canvas.addEventListener('webglcontextrestored', () => stage.reopen())

const renderer = drawing({
  canvas,
  display,
  ui,
  clock,
  playhead,
  ears,
  reduced,
  show,
  wanted,
  get stage() {
    return stage
  },
  get looks() {
    return looks
  },
  get film() {
    return film
  },
  get score() {
    return score
  },
  get shots() {
    return shots
  },
  get ink() {
    return ink
  },
  get wild() {
    return set.wild
  },
  get nudge() {
    return nudge
  },
  get moving() {
    return state === 'playing' && !!song
  },
  get showing() {
    return showing
  },
  get holdUntilMs() {
    return cover.holdUntilMs
  },
  get stillSinceMs() {
    return stillSince
  },
  get shouldPreload() {
    return trying == null && chosen() === 'auto' && singable()
  },
})

typeReady().then(() => {
  try {
    stage = openStage(canvas)
  } catch (e) {
    console.error('stage', e)
    $('corner').hidden = /Mac/.test(navigator.userAgent)
    return idle('Aloud needs WebGL 2 to draw')
  }
  looks = openLooks($('show'), (id) => {
    if (id) ui.note(`${lookOf(id).name} won’t run here`)
    tell()
  })
  display.size(stage)
  window.aloud.on((...message) => {
    const [type, data] = message
    switch (type) {
      case 'hello':
        hear.hello(data)
        break
      case 'song':
        hear.song(data)
        break
      case 'state':
        hear.state(data)
        break
      case 'players':
        hear.players(data)
        break
      case 'lyrics':
        hear.lyrics(data)
        break
      case 'art':
        hear.art(data)
        break
      case 'seekFailed':
        hear.seekFailed(data)
        break
      case 'level':
        hear.level(data)
        break
      case 'full':
        hear.full(data)
        break
      case 'note':
        hear.note(data)
        break
    }
  })
  window.aloud.say('ready')
  // macOS may be asking about Music just now, and the helper says nothing until it has an answer.
  idleTimer = window.setTimeout(() => idle(windows ? 'Looking for music' : 'Waiting for Apple Music'), 2500)
  requestAnimationFrame(renderer.frame)
})
// Diagnostic state exposed to npm run drive.
const inspection = {
  hear,
  clock,
  stats: renderer.stats,
  set,
  effort: display.effort,
  get song() {
    return song
  },
  get stage() {
    return stage
  },
  get looks() {
    return looks
  },
  get shots() {
    return shots
  },
  get record() {
    return record
  },
  get showing() {
    return showing
  },
  get state() {
    return state
  },
  get nudge() {
    return nudge
  },
}

declare global {
  interface Window {
    aloud: AloudBridge
    look: typeof inspection
  }
}
window.look = inspection
