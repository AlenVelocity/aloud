import type { AloudBridge, Offer, Song, Versions } from '../shared/ipc.js'
import type { FrameOptions, Ink, LookId } from '../stage/looks/types.js'
import type { VisibleLook } from './selection.js'
import { LOOKS, lookOf } from '/stage/looks/index.js'
import { shotAt } from '/stage/looks/director.js'
import { fitPixels } from '/stage/looks/budget.js'
import { versionOf } from '/shared/versions.js'
import { element as $ } from './dom.js'
import { arrange } from './arrange.js'
import { describe } from './version-text.js'
import { makeEffort } from './effort.js'
import { makeFlight } from './flight.js'
import { makeLookTiles } from './look-tiles.js'
import { makeMiniature, type Cover } from './miniature.js'
import { makeSwitch } from './scale.js'

// Every version of the words of this song, side by side, singing along in the look that is set. Press one to try it
// over the whole window, and keep it or go back.

interface VersionHost {
  say: AloudBridge['say']
  reduced: MediaQueryList
  can(id: LookId): boolean
  /** What is set for songs with words, or being tried on. */
  look(): LookId
  choose(id: LookId): void
  audition(id: LookId | null): void
  /** Puts these words over the whole window, or the ones in use again. */
  tryOn(offer: Offer | null): void
  /** They have been chosen. They are on the screen already. */
  use(offer: Offer): void
  /** The window's own picture has painted what it should be showing. */
  ready(): boolean
  /** Something about what is on the screen has changed. */
  changed(): void
}
interface Moment extends Pick<FrameOptions, 'wild' | 'levels' | 'still' | 'heldNotes'> {
  timeSeconds: number
  nowMs: number
  moving: boolean
  ink: Ink[]
}
interface Tile {
  offer: Offer
  button: HTMLButtonElement
  picture: HTMLElement
  what: HTMLElement
  from: HTMLElement
  mini: ReturnType<typeof makeMiniature>
  /** Its words have to be set again. */
  stale: boolean
}

const captionPx = 30
const gapPx = { across: 14, down: 10 }
const leastPx = 164
const roomyPx = 196
const widest = 16 / 9
const narrowest = 4 / 3
// Main sends the versions it has at once. Whatever takes longer than this can join later.
const firstAnswerMs = 150
const openingMs = 900
const settleAfterMs = 140
const skipDelayMs = 450
const moveMs = 460
const moveEasing = 'cubic-bezier(.32, .72, 0, 1)'

export function makeVersions(host: VersionHost) {
  const { say, reduced } = host
  const body = document.body.classList,
    page = $('versions'),
    sheet = $('sheet'),
    flight = makeFlight([$('stage'), $('show')], reduced),
    effort = makeEffort()
  /** opening: waiting for the first list. sheet: side by side. trial: one of them over the whole window. */
  let mode: 'away' | 'opening' | 'sheet' | 'trial' = 'away',
    song: Song | null = null,
    cover: Cover = { art: null, img: null },
    using = '',
    state: Versions['state'] = 'searching',
    trial: string | null = null,
    tiles = new Map<string, Tile>(),
    columns = 1,
    // Whether the window's own picture is on top of the sheet, on its way somewhere.
    flying = false,
    turn = 0,
    timer = 0,
    sizeTimer = 0,
    share = 1,
    ratio = 0,
    // More of them came while one was on its way to its place.
    late = false,
    painted = false,
    before = 0,
    on: VisibleLook = 'lyrics'

  const words = LOOKS.filter((l) => l.kind !== 'sound')
  const looks = makeLookTiles($('lineup'), words, {
    across: words.length,
    choose: host.choose,
    audition: host.audition,
  })
  const pick = makeSwitch<string>($('steps'), {
    stops: [''],
    say: (id) => tiles.get(id)?.what.textContent ?? '',
    input: tryOn,
  })

  const offerOf = (id: string | null) => (id === null ? undefined : tiles.get(id)?.offer)
  const nextFrame = () => new Promise(requestAnimationFrame)
  async function until(done: () => boolean, limitMs: number) {
    for (const from = performance.now(); !done() && performance.now() - from < limitMs;) await nextFrame()
  }

  // ---- the tiles
  function make(offer: Offer): Tile {
    const button = document.createElement('button'),
      picture = document.createElement('span'),
      caption = document.createElement('span'),
      what = document.createElement('b'),
      from = document.createElement('span')
    button.className = 'version'
    picture.className = 'picture'
    caption.className = 'caption'
    caption.append(what, from)
    button.append(picture, caption)
    button.addEventListener('click', () => tryOn(offer.id))
    const mini = makeMiniature(picture, host.can)
    mini.cover(cover)
    return { offer, button, picture, what, from, mini, stale: true }
  }
  function drop(tile: Tile) {
    tile.mini.close()
    tile.button.remove()
  }
  function caption() {
    const mine = offerOf(using)
    for (const { offer, button, what, from } of tiles.values()) {
      const text = describe(offer, mine)
      // One that has no room goes as a whole, not in the middle of a word.
      what.replaceChildren(
        ...text.parts.map((part) => {
          const i = document.createElement('i')
          i.textContent = part
          return i
        }),
      )
      from.textContent = text.from
      from.classList.toggle('usual', text.from === 'LRCLIB')
      button.setAttribute('aria-label', `${text.what}, ${text.from}`)
      button.classList.toggle('used', offer.id === using)
      if (offer.id === using) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    }
    const n = tiles.size,
      { tally, nothing } = { tally: $('tally'), nothing: $('nothing') }
    const status =
      state === 'searching'
        ? n
          ? 'Looking for more'
          : 'Looking for lyrics'
        : state === 'offline'
          ? 'Can’t reach LRCLIB'
          : n > 1
            ? `${n} versions`
            : n
              ? 'No others found'
              : 'No lyrics found'
    tally.textContent = n ? status : ''
    $('again').hidden = state !== 'offline' || !n
    nothing.hidden = !!n
    $('nothingSays').textContent = status
    $('nothingDo').hidden = state === 'searching'
    $('nothingDo').textContent = state === 'offline' ? 'Try again' : 'Use a file…'
    bar()
  }
  function bar() {
    const offer = offerOf(trial)
    if (!offer) return
    const { what, from } = describe(offer, offerOf(using))
    $('trialWhat').textContent = what
    $('trialFrom').textContent = from
    $('use').textContent = offer.id === using ? 'In use' : 'Use this'
    $('use').setAttribute('aria-disabled', String(offer.id === using))
    $('steps').hidden = tiles.size < 2
    pick.between([...tiles.keys()], offer.id)
  }

  /** Puts the tiles where they go. The ones that were there already slide over. */
  function layout(slide = true, resize = size) {
    if (page.hidden) return
    late = false
    const old = new Map(
      [...tiles]
        .filter(([, t]) => t.picture.isConnected)
        .map(([id, t]) => [id, t.picture.getBoundingClientRect()]),
    )
    const { clientWidth: w, clientHeight: h } = sheet,
      style = getComputedStyle(sheet)
    const aspect = Math.min(widest, Math.max(narrowest, innerWidth / innerHeight)),
      fit = arrange(tiles.size, {
        width: w - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        height: h - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
        aspect,
        caption: captionPx,
        gap: gapPx,
        least: leastPx,
        roomy: roomyPx,
      })
    columns = fit.columns
    sheet.style.setProperty('--w', fit.width + 'px')
    sheet.style.setProperty('--h', Math.round(fit.width / aspect) + 'px')
    $('deal').style.width = columns * fit.width + (columns - 1) * gapPx.across + 'px'
    const deal = $('deal')
    ;[...tiles.values()].forEach(({ button }, i) => {
      if (deal.children[i] !== button) deal.insertBefore(button, deal.children[i] ?? null)
    })
    if (slide && !reduced.matches)
      for (const [id, tile] of tiles) {
        const was = old.get(id)
        if (!was?.width || !tile.button.classList.contains('up')) continue
        for (const a of [...tile.button.getAnimations(), ...tile.picture.getAnimations()]) a.finish()
        const now = tile.picture.getBoundingClientRect(),
          x = was.left - now.left,
          y = was.top - now.top
        if (Math.abs(x) + Math.abs(y) + Math.abs(was.width - now.width) < 1) continue
        const timing = { duration: moveMs, easing: moveEasing }
        tile.button.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], timing)
        tile.picture.animate([{ scale: String(was.width / now.width) }, { scale: '1' }], timing)
      }
    resize()
  }
  function size() {
    clearTimeout(sizeTimer)
    const r = (ratio = devicePixelRatio || 1),
      w = parseFloat(sheet.style.getPropertyValue('--w')) * r,
      h = parseFloat(sheet.style.getPropertyValue('--h')) * r
    if (!(w > 0) || !tiles.size) return
    share = effort.size(on)
    // All of them together are as many pixels as one that fills the window may have.
    const k = fitPixels(w * tiles.size, h) * share
    // A look keeps clear of the controls by so many pixels. Counted in the pixels of the window, a tile comes out as
    // the same picture, only smaller.
    const dpr = (w * k) / innerWidth
    for (const { mini } of tiles.values()) mini.room({ w: Math.round(w * k), h: Math.round(h * k), dpr })
    painted = false
  }
  new ResizeObserver(() => {
    if (mode !== 'sheet') return
    // The pictures stretch along until the window has stopped changing.
    layout(false, () => {
      clearTimeout(sizeTimer)
      sizeTimer = window.setTimeout(size, settleAfterMs)
    })
  }).observe(sheet)

  // ---- from one place to another
  const rectOf = (tile: Tile) => {
    for (const a of [...tile.button.getAnimations(), ...tile.picture.getAnimations()]) a.finish()
    tile.button.scrollIntoView({ block: 'nearest' })
    return tile.picture.getBoundingClientRect()
  }
  function dress() {
    const sheetUp = !page.hidden
    body.toggle('sheet', sheetUp)
    body.toggle('trial', mode === 'trial')
    body.toggle('covered', sheetUp && !flying)
    host.changed()
  }
  /** The window's picture goes into this tile, and the sheet is there. */
  async function land(tile: Tile | undefined) {
    const mine = ++turn
    page.hidden = false
    flying = true
    mode = 'sheet'
    dress()
    layout(false)
    page.classList.add('shown')
    if (tile) {
      // It is under the picture that lands on it, so it has to be there already.
      tile.button.classList.add('first')
      await flight.go(rectOf(tile))
      if (mine !== turn) return
      await until(() => tile.button.classList.contains('up') || mine !== turn, openingMs)
      if (mine !== turn) return
    }
    await flight.fade()
    if (mine !== turn) return
    flying = false
    trial = null
    dress()
    flight.clear()
    tile?.button.classList.remove('first')
    host.tryOn(null)
    if (late) layout()
  }
  /** The window's picture grows out of this tile, until there is nothing else. */
  async function lift(tile: Tile | undefined, to: 'away' | 'trial') {
    const mine = ++turn,
      covered = !flying
    mode = to
    flying = true
    if (covered) {
      host.changed()
      await until(() => host.ready() || mine !== turn, openingMs)
      if (mine !== turn) return
      if (tile) flight.place(rectOf(tile))
    }
    dress()
    page.classList.remove('shown')
    if (tile) await flight.go(null)
    if (mine !== turn) return
    flight.clear()
    flying = false
    page.hidden = true
    if (to === 'away') clear()
    dress()
  }
  function clear() {
    for (const tile of tiles.values()) drop(tile)
    tiles = new Map()
    trial = null
  }
  /** Gone at once, because the song or the words are other ones now. */
  function vanish() {
    if (mode === 'away') return
    clearTimeout(timer)
    turn++
    mode = 'away'
    flying = false
    flight.clear()
    page.classList.remove('shown')
    page.hidden = true
    clear()
    looks.stop()
    dress()
  }

  function ask() {
    clearTimeout(timer)
    state = 'searching'
    if (song) say('versions', { key: song.key })
  }
  function open() {
    if (mode !== 'away' || !song || song.film) return
    mode = 'opening'
    using = versionOf(song.lyrics)
    effort.forget()
    ask()
    timer = window.setTimeout(begin, firstAnswerMs)
  }
  function begin() {
    if (mode !== 'opening') return
    clearTimeout(timer)
    page.hidden = false
    caption()
    land(tiles.get(using))
  }
  function leave() {
    if (mode === 'opening') return vanish()
    if (mode !== 'sheet') return
    looks.stop()
    host.tryOn(null)
    lift(tiles.get(using), 'away')
  }
  function tryOn(id: string) {
    const offer = offerOf(id)
    if (!offer || mode === 'away' || mode === 'opening') return
    const lifting = mode === 'sheet'
    trial = id
    if (lifting) looks.stop()
    host.tryOn(offer)
    bar()
    if (lifting) lift(tiles.get(id), 'trial')
  }
  function back(byKey: boolean) {
    if (mode !== 'trial') return
    const tile = tiles.get(trial ?? using)
    land(tile)
    if (byKey) tile?.button.focus()
  }
  function use() {
    const offer = offerOf(trial)
    if (mode !== 'trial' || !offer) return
    if (offer.id !== using) host.use(offer)
    else host.tryOn(null)
    vanish()
  }

  // ---- pressing things
  $('leave').addEventListener('click', leave)
  $('all').addEventListener('click', (e) => back(!e.detail))
  $('use').addEventListener('click', use)
  $('again').addEventListener('click', () => {
    ask()
    caption()
  })
  // So that the space bar plays and pauses again, instead of pressing the same thing.
  for (const el of [page, $('trial')])
    el.addEventListener('click', (e) => {
      if (e.detail && document.activeElement instanceof HTMLElement) document.activeElement.blur()
    })
  $('nothingDo').addEventListener('click', () => {
    if (state === 'offline') {
      ask()
      caption()
    } else if (song) say('lyricFile', { key: song.key })
  })
  sheet.addEventListener('keydown', (e) => {
    const list = [...tiles.values()].map((t) => t.button),
      at = list.findIndex((b) => b === document.activeElement)
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key]
    if (!by || at < 0 || e.shiftKey) return
    e.preventDefault()
    e.stopPropagation()
    list[Math.max(0, Math.min(list.length - 1, at + by))]?.focus()
  })
  /** The keys that mean something else in here. True if this was one of them. */
  function key(e: KeyboardEvent) {
    const pressing = e.target instanceof HTMLButtonElement
    if (e.key === 's' && !e.repeat) {
      if (mode === 'away') open()
      else if (mode === 'trial') back(true)
      else leave()
    } else if (mode === 'away') return false
    else if (e.key === 'Escape') {
      if (mode === 'trial') back(true)
      else leave()
    } else if (mode === 'trial') {
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (by) {
        const ids = [...tiles.keys()]
        tryOn(ids[(ids.indexOf(trial ?? '') + by + ids.length) % ids.length])
      } else if (e.key === 'Enter' && !pressing) use()
      else return false
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
      (tiles.get(using) ?? [...tiles.values()][0])?.button.focus()
    // There is a row of looks at the top already, and none of them is only for looking at.
    else if (e.key !== 'l' && e.key !== 'v') return false
    return true
  }

  return {
    open,
    vanish,
    key,
    get mode() {
      return mode
    },
    /** The sheet is there, whether or not it is the only thing. */
    get up() {
      return !page.hidden
    },
    /** Nothing of the window's own picture can be seen, and it doesn't have to be ready for anything. */
    get covers() {
      return !page.hidden && !flying
    },
    /** What most of the tiles are showing. */
    get look() {
      return on
    },
    /** For a pause: there is nothing left to paint. */
    get settled() {
      return painted
    },
    looks: looks.set,
    song(next: Song | null) {
      const same = song?.key === next?.key
      song = next
      if (mode === 'away') return
      if (!next || same || mode !== 'sheet') return vanish()
      // The next song comes on while the sheet is up, so this is the sheet of the next song.
      clear()
      using = versionOf(next.lyrics)
      state = 'searching'
      caption()
      layout(false)
      clearTimeout(timer)
      timer = window.setTimeout(ask, skipDelayMs)
    },
    cover(next: Cover) {
      cover = next
      for (const { mini } of tiles.values()) mini.cover(next)
      painted = false
    },
    /** The readings have come or gone. */
    respell() {
      for (const tile of tiles.values()) tile.stale = true
      painted = false
    },
    nudge(id: string, by: number) {
      const offer = offerOf(id)
      if (offer) offer.nudge = by
      painted = false
      caption()
    },
    hear(v: Versions) {
      if (!song || v.key !== song.key || mode === 'away') return
      using = v.using
      state = v.state
      const next = new Map<string, Tile>()
      for (const offer of v.list) {
        const had = tiles.get(offer.id),
          tile = had ?? make(offer)
        if (had && JSON.stringify(had.offer.lyrics) !== JSON.stringify(offer.lyrics)) had.stale = true
        tile.offer = offer
        next.set(offer.id, tile)
      }
      for (const [id, tile] of tiles) if (!next.has(id)) drop(tile)
      const arrived = [...next.keys()].join() !== [...tiles.keys()].join()
      tiles = next
      painted = false
      caption()
      if (mode === 'opening') begin()
      else if (arrived && flying) late = true
      else if (arrived) layout()
      if (mode !== 'trial') return
      const offer = offerOf(trial)
      if (offer) host.tryOn(offer)
      else vanish()
    },
    tick(dt: number) {
      if (mode === 'trial') pick.tick(dt)
    },
    draw({ timeSeconds, nowMs, moving, ink, ...options }: Moment) {
      if (!song) return
      if (devicePixelRatio !== ratio) size()
      const list = [...tiles.values()],
        first = tiles.get(trial ?? using) ?? list[0]
      // The one everybody is looking at first.
      list.sort((a, b) => Number(b === first) - Number(a === first))
      const words = song,
        set = (tile: Tile) => {
          tile.mini.song({ ...words, lyrics: tile.offer.lyrics })
          tile.stale = false
        }
      if (first?.stale) set(first)
      const at = ({ offer }: Tile) =>
        Math.max(0, timeSeconds - (offer.lyrics.kind === 'timed' ? offer.nudge : 0))
      // Auto cuts between looks. One version decides when, and the others cut along with it.
      const lead = list.find((t) => t.mini.shots.length),
        chosen = host.look()
      const auto = lead?.mini.shots[shotAt(lead.mini.shots, at(lead))]?.id ?? 'lyrics'
      const look: VisibleLook = chosen === 'auto' ? auto : host.can(chosen) ? chosen : 'lyrics'
      if (look !== on) {
        on = look
        host.changed()
        if (effort.size(on) !== share) size()
      }
      let opening = false,
        done = true
      for (const tile of list) {
        const { mini, offer, button } = tile
        // One at a time, and none of the others before the first one has landed.
        if (tile.stale) {
          done = false
          if (!opening && !flying) set(tile)
          else if (!mini.on) continue
        }
        const id =
          offer.lyrics.kind === 'timed' && lookOf(look).kind === 'words' && !mini.broken(look)
            ? look
            : 'lyrics'
        const want = mini.on === id || !opening ? id : mini.on
        if (!want) {
          done = false
          continue
        }
        if (mini.on !== id) opening = true
        if (!mini.draw(want, at(tile), nowMs, ink, { ...options, moving }) || want !== id) done = false
        else if (!button.classList.contains('up')) button.classList.add('up')
        if (mini.restless) done = false
      }
      painted = done
      if (moving && !opening && before) {
        effort.judge(on, nowMs - before)
        if (effort.size(on) !== share) size()
      }
      before = nowMs
    },
  }
}
