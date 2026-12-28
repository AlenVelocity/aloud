import { loadLook } from '../../src/stage/looks/index.js'
import type { Ink, LookRecord, LookId, FrameOptions, LookView } from '../../src/stage/looks/types.js'
import { fitPixels, evictions } from '../../src/stage/looks/budget.js'
import type { View, ViewId } from './looks.js'
import type { TypingLine } from './typing.js'
import type { DemoSong } from './songs.js'

export type Stage = ReturnType<typeof openStage>
interface StageOptions {
  still(): boolean
  onLook?(id: ViewId): void
  onLoop?(laps: number): void
}
interface Slot {
  canvas: HTMLCanvasElement
  view: View | null
  song: DemoSong | null
  drawn?: number
  used: number
  k: number
  gone?: boolean
  loading?: Promise<void>
}
type DiveModule = typeof import('../../src/stage/looks/dive.js')
interface Fall {
  tongue: string
  record: LookRecord
  shots?: ReturnType<DiveModule['plan']>
}
interface ScrollPosition {
  n: number
  p: number
  rest?: number
}

const maxDeviceRatio = 2.5
const skippedFrameMs = 250
const lateFrameMs = 26
const sampleFrames = 90
const maxFrameSeconds = 0.05
const minimumPaintGapMs = 11
// The stage: everything that happens above the dock. One of three things has
// it at a time.
//   the show    a song in a look, the app's own code
//   the typing  a line that is being typed or tapped
//   the fall    Dive, from the line that is up into the next room, moved by the scrollbar
import { frameFor } from '../../src/stage/looks/frame.js'
import { shotAt } from '../../src/stage/looks/director.js'
import { score } from '../../src/stage/kinetic/score.js'
import { voices } from '../../src/shared/timing.js'
import { setTongue } from './type.js'
import { can, load } from './looks.js'
import { loadView } from './loader.js'
import { openTyping } from './typing.js'

const smooth = (x: number) => x * x * (3 - 2 * x)

export function openStage(host: HTMLElement, { still, onLook = () => {}, onLoop = () => {} }: StageOptions) {
  const views = new Map<ViewId, Slot>(),
    broken = new Set<ViewId>(),
    effort = new Map<ViewId, number>()
  let settled = false,
    ink: Ink[] = [],
    cover: HTMLCanvasElement | null = null,
    song: DemoSong | null = null,
    fixed: LookId | null = null,
    t = 0,
    on: ViewId | null = null,
    playing = true,
    last = 0,
    laps = 0
  let size = { w: 1, h: 1, dpr: 1 }
  const sheet = (name: string) => {
    const c = document.createElement('canvas')
    c.className = name
    c.hidden = true
    host.append(c)
    return c
  }
  const paper = sheet('typing'),
    well = sheet('fall'),
    typing = openTyping(paper)
  let line: TypingLine | null = null,
    fall: Fall | null = null,
    diveView: LookView | null = null,
    dives: DiveModule | undefined,
    asked: Promise<void> | undefined

  // ---- size. The app stops at 1440p too, and draws a look that can't keep up a little smaller.
  function resize() {
    const r = host.getBoundingClientRect(),
      dpr = Math.min(devicePixelRatio || 1, maxDeviceRatio),
      W = r.width * dpr,
      H = r.height * dpr
    const fit = fitPixels(W, H)
    size = { w: Math.round(W * fit), h: Math.round(H * fit), dpr: dpr * fit }
    for (const c of [paper, well]) {
      c.width = size.w
      c.height = size.h
    }
    for (const [id, it] of views) fitView(id, it)
  }
  function fitView(id: ViewId, it: Slot) {
    const k = effort.get(id) ?? 1
    it.canvas.width = Math.round(size.w * k)
    it.canvas.height = Math.round(size.h * k)
    it.k = k
    it.drawn = undefined
  }
  const boxIn = (w: number, h: number) =>
    w > h
      ? { x: w * 0.06, y: h * 0.09, w: w * 0.88, h: h * 0.8 }
      : { x: w * 0.06, y: h * 0.08, w: w * 0.88, h: h * 0.82 }
  function frame(
    record: LookRecord,
    canvas: HTMLCanvasElement,
    at: number,
    before: number | undefined,
    k = 1,
    more: FrameOptions = {},
  ) {
    const f = frameFor(record, ink, canvas, at, before, {
      dpr: size.dpr * k,
      still: still() || settled,
      ...more,
    })
    f.box = boxIn(canvas.width, canvas.height)
    return f
  }

  // ---- the looks that are open: the one on, the one to come and one to go back to
  function drop(id: ViewId) {
    const it = views.get(id)
    if (!it) return
    views.delete(id)
    it.gone = true
    try {
      it.view?.close()
    } catch {}
    it.canvas.remove()
    it.canvas.width = it.canvas.height = 1
    if (on === id) on = null
  }
  function ready(id: ViewId) {
    if (broken.has(id) || !can(id)) return null
    const had = views.get(id)
    if (had) {
      had.used = performance.now()
      return had
    }
    const it: Slot = {
      canvas: sheet('look'),
      view: null,
      song: null,
      drawn: undefined,
      used: performance.now(),
      k: 1,
    }
    views.set(id, it)
    it.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      if (!it.gone) drop(id)
    })
    it.loading = loadView(
      load(id),
      it,
      (open) => {
        fitView(id, it)
        it.view = open(it.canvas)
        it.view.cover?.(cover)
      },
      (e) => {
        console.warn(id, 'will not run here', e)
        drop(id)
        broken.add(id)
      },
    )
    for (const key of evictions(views, on, id)) drop(key)
    return it
  }
  function put(it: Slot) {
    if (!song || !it.view) return
    if (it.song === song) return
    it.song = song
    setTongue(song.tongue)
    it.view.song(song.record)
    it.view.sung?.(song.sung)
    it.drawn = undefined
  }
  function paint(it: Slot, at: number, cut: boolean) {
    if (!song || !it.view) return
    setTongue(song.tongue)
    it.view.draw(frame(song.record, it.canvas, at, it.drawn, it.k, { cut: cut || it.drawn === undefined }))
    it.drawn = at
  }
  function show(canvas: HTMLCanvasElement) {
    for (const c of host.children) if (c instanceof HTMLElement) c.hidden = c !== canvas
  }

  const wanted = (song: DemoSong, at: number): ViewId => {
    const id = fixed && fixed !== 'auto' ? fixed : song.cast[shotAt(song.cast, at)].id
    return can(id) && !broken.has(id) ? id : 'dive'
  }
  // Lower the pixel budget only after a sustained run of late frames.
  let slow = 0,
    seen = 0
  function judge(id: ViewId, gap: number) {
    if (gap > skippedFrameMs) return
    seen++
    if (gap > lateFrameMs) slow++
    if (seen < sampleFrames) return
    const k = effort.get(id) ?? 1
    if (slow > seen * 0.3 && k > 0.5) {
      effort.set(id, k * 0.8)
      const it = views.get(id)
      if (it) fitView(id, it)
    }
    seen = slow = 0
  }

  function perform(dt: number, gap: number) {
    if (!song) return
    if (playing) t += dt
    let cut = false
    if (t >= song.dur) {
      t = 0
      cut = true
      laps++
      onLoop(laps)
    }
    // With reduced motion a line is simply there, for as long as it lasts.
    const id = wanted(song, t),
      it = ready(id)
    if (it?.view) {
      const turned = on !== id
      put(it)
      try {
        paint(it, t, cut || turned)
      } catch (e) {
        console.warn(id, e)
        drop(id)
        broken.add(id)
        return
      }
      it.used = performance.now()
      if (turned) {
        on = id
        seen = slow = 0
        onLook(id)
      }
      show(it.canvas)
      if (playing) judge(id, gap)
    } else if (on) {
      const previous = views.get(on)
      if (previous?.view) {
        put(previous)
        paint(previous, t, cut)
      }
    }
    // Open the next one early and paint it once out of sight, so its first frame isn't the slow one.
    if (!fixed || fixed === 'auto') {
      const i = shotAt(song.cast, t),
        next = song.cast[i + 1] ?? song.cast[0]
      const n = ready(can(next.id) ? next.id : 'dive')
      if (n?.view && n.song !== song && next.id !== id) {
        put(n)
        try {
          paint(n, next.t + 0.5, true)
        } catch {}
        n.drawn = undefined
      }
    }
  }

  // ---- the fall
  // The line that is up and the headings to come, one inside the other, with
  // one camera going through them. All of it is a matter of t: the scrollbar
  // says how far down it is, and t is worked back from that.
  const headingStepSeconds = 2.71
  function aim(lines: string[], key: string, tongue = 'latn') {
    const timed = lines.map((text, i) => ({
        t: 0.5 + i * headingStepSeconds,
        end: 1.9 + i * headingStepSeconds,
        text,
        words: undefined,
        explicitEnd: true,
      })),
      dur = lines.length * headingStepSeconds + 4
    fall = {
      tongue,
      record: score({
        key,
        name: '',
        artist: '',
        dur,
        ...voices({ lines: timed, local: true, timingVersion: 9 }, dur),
      }),
    }
  }
  /** Draws the way from line n to the next, p from 0 to 1. After that, rest is the seconds since it landed. */
  function dive({ n, p, rest = 0 }: ScrollPosition) {
    if (!fall) return false
    if (!diveView || !dives) {
      asked ??= loadLook('dive')
        .then((mod) => {
          dives = mod
          diveView = mod.open(well)
        })
        .catch((error) => {
          console.warn('Scroll transition unavailable', error)
        })
      return false
    }
    setTongue(fall.tongue)
    if (!fall.shots) {
      diveView.song(fall.record)
      fall.shots = dives.plan(fall.record)
    }
    // Dive speeds up and slows down by itself. unfall takes that out again, so
    // an even scroll is an even fall. The first shot is the colour before line 0.
    const { go, land } = fall.shots[n + 1],
      even = Math.min(dives.fall(1), 0.65 * p + 0.35 * smooth(p))
    const at = p >= 1 ? land + Math.min(rest, 1.4) : go + (land - go) * dives.unfall(even)
    diveView.draw(frame(fall.record, well, at, undefined, 1, { still: false }))
    show(well)
    return true
  }

  return {
    resize,
    ink(pairs: Ink[], img: HTMLCanvasElement) {
      ink = pairs
      if (img !== cover) {
        cover = img
        for (const it of views.values()) it.view?.cover?.(img)
      }
    },
    /** Puts a song on from its beginning. */
    song(s: DemoSong, at = 0) {
      if (song === s && playing) return
      song = s
      // Paused, the line is simply up.
      settled = !playing
      t = playing ? at : s.record.scenes[0].end - 0.05
      laps = 0
      for (const it of views.values()) it.drawn = undefined
    },
    look(id: LookId | null) {
      fixed = id
    },
    get song_() {
      return song
    },
    get on() {
      return on
    },
    get t() {
      return t
    },
    get views() {
      return [...views.keys()]
    },
    /** The line that is up now, without its second voice. */
    get text() {
      return song?.lead(t).text ?? ''
    },
    get tongue() {
      return song?.tongue ?? 'latn'
    },
    get pair() {
      return ink[song?.lead(t).colour ?? 0]
    },
    restart() {
      t = 0
      for (const it of views.values()) it.drawn = undefined
    },
    play(v: boolean) {
      playing = v
      if (v) settled = false
    },
    get playing() {
      return playing
    },
    /** The look that should be up hasn't been drawn yet. It may still be on its way. */
    get due() {
      const it = song && views.get(wanted(song, t))
      return !!song && (!it?.view || it.drawn === undefined)
    },
    type(l: TypingLine | null) {
      if (!l || !line) typing.reset()
      line = l
    },
    aim,
    draw(now: number, { fall: way, idle }: { fall: ScrollPosition | null; idle: boolean }) {
      const gapMs = now - last,
        dt = Math.min(maxFrameSeconds, gapMs / 1000)
      // Sixty a second is plenty for a look. The scrollbar and the keys get every frame there is.
      if (!way && !line && gapMs < minimumPaintGapMs) return
      last = now
      if (idle) return
      if (way && dive(way)) return
      if (line) {
        const { w, h } = size
        setTongue(line.tongue)
        typing.draw(line, { w, h, dpr: size.dpr, box: boxIn(w, h), pair: line.pair, dt, still: still(), now })
        return show(paper)
      }
      perform(dt, gapMs)
    },
  }
}
