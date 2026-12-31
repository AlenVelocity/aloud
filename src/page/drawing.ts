import type { openLooks } from '../stage/looks/index.js'
import type { openStage } from '../stage/index.js'
import type { openFilm } from '../stage/film.js'
import type { FrameOptions, Ink } from '../stage/looks/types.js'
import type { Shot } from '../stage/looks/director.js'
import { shotAt } from '/stage/looks/director.js'
import type { viewport } from './viewport.js'
import type { makeEars } from './ears.js'
import type { makeControls } from './controls.js'
import type { PageScore } from './prepare-song.js'
import type { VisibleLook } from './selection.js'
import type { makeVersions } from './versions.js'
import type { makeClips } from './clips.js'
import { setTongue } from '/stage/index.js'
import { element as $ } from './dom.js'

interface Drawing {
  canvas: HTMLCanvasElement
  display: ReturnType<typeof viewport>
  stage: ReturnType<typeof openStage>
  looks: ReturnType<typeof openLooks>
  film: Awaited<ReturnType<typeof openFilm>> | null
  ui: ReturnType<typeof makeControls>
  versions: ReturnType<typeof makeVersions>
  clips: ReturnType<typeof makeClips>
  /** What the words of this song are set in. Every version beside it can want something else. */
  tongue: string | undefined
  ears: ReturnType<typeof makeEars>
  clock: { time(): number }
  playhead: { time(): number }
  reduced: MediaQueryList
  moving: boolean
  showing: VisibleLook
  score: PageScore | null
  shouldPreload: boolean
  wild: number
  nudge: number
  holdUntilMs: number
  stillSinceMs: number
  shots: Shot[]
  ink: Ink[]
  show(id: VisibleLook): void
  wanted(timeSeconds: number): VisibleLook
}

const dimAfterSeconds = 60
const deepDimAfterSeconds = 600
const stopDrawingAfterSeconds = 2
const maxFrameSeconds = 0.1
const minimumLookIntervalMs = 11
const ignoreLongGapMs = 400
const maxSamples = 20_000
const preloadSeconds = 4
const warmupSeconds = 2.5

export function drawing(host: Drawing) {
  const { canvas, display, ui, clock, playhead, ears, reduced, show, wanted } = host
  const body = document.body.classList
  const now = () => performance.now()
  let warmed = -1,
    bright = 1,
    heldNotes = false,
    // What should be on the screen has been painted since the song or the page changed.
    fresh = false
  // ---- frames
  const stats: { gap: number[]; draw: number[]; n: number } = { gap: [], draw: [], n: 0 }
  let before = 0,
    painted = -Infinity,
    // The versions beside each other keep their own time. The Lyrics page would leave them none.
    paintedVersions = -Infinity,
    paintedClip = -Infinity
  // Left alone for long, it steps back.
  function dim(moving: boolean, rest: number, dt: number) {
    const to = moving ? 1 : rest > deepDimAfterSeconds ? 0.1 : rest > dimAfterSeconds ? 0.4 : 1
    if (bright === to) return
    bright += (to - bright) * Math.min(1, dt * 2)
    if (Math.abs(bright - to) < 0.005) bright = to
    document.documentElement.style.setProperty(
      '--dim',
      bright === 1 ? 'none' : `brightness(${bright.toFixed(3)})`,
    )
  }
  function frame(timestampMs: number) {
    requestAnimationFrame(frame)
    const elapsedMs = timestampMs - before,
      dt = Math.min(maxFrameSeconds, elapsedMs / 1000)
    before = timestampMs
    const { stage, looks, film, nudge, score, ink, moving, versions, clips } = host
    setTongue(host.tongue)
    display.size(stage)
    ui.tick(dt)
    if (heldNotes !== ui.panel.heldNotes) {
      heldNotes = ui.panel.heldNotes
      fresh = false
    }
    versions.tick(dt)
    const rest = (now() - host.stillSinceMs) / 1000
    dim(moving || clips.up, rest, dt)
    if (clips.up) {
      fresh = false
      $('follow').hidden = true
      if (timestampMs - paintedClip < minimumLookIntervalMs) return
      clips.draw(timestampMs, Math.min(maxFrameSeconds, (timestampMs - paintedClip) / 1000))
      paintedClip = timestampMs
      return
    }
    if (film) {
      $('follow').hidden = true
      film.draw(0, 0, 0, Math.max(0, clock.time() - nudge))
      return
    }
    const preview = ui.preview
    if (versions.up) {
      const due = moving || preview != null || rest <= stopDrawingAfterSeconds || !versions.settled
      if (due && timestampMs - paintedVersions >= minimumLookIntervalMs && host.holdUntilMs <= now()) {
        paintedVersions = timestampMs
        versions.draw({
          timeSeconds: preview ?? playhead.time(),
          nowMs: timestampMs,
          moving,
          ink,
          heldNotes,
          wild: host.wild / 20,
          still: reduced.matches || preview != null,
          levels: ears.levels(),
        })
        setTongue(host.tongue)
        if (versions.covers) stats.n++
      }
      if (versions.covers) {
        fresh = false
        $('follow').hidden = true
        return
      }
    }
    const floor = body.contains('full') && !ui.open ? 0 : display.floor
    const t = Math.max(0, (preview ?? playhead.time()) - (score?.kind === 'timed' ? nudge : 0))
    const id = host.holdUntilMs > now() ? host.showing : wanted(t)
    if (
      !moving &&
      preview == null &&
      rest > stopDrawingAfterSeconds &&
      id === host.showing &&
      fresh &&
      (id !== 'lyrics' || (stage.resting && stage.floor === floor))
    )
      return
    // Sixty a second is plenty for a look, even on a screen that does more.
    if (
      moving &&
      preview == null &&
      host.showing !== 'lyrics' &&
      timestampMs - painted < minimumLookIntervalMs
    )
      return
    const gapMs = timestampMs - painted,
      drawStartedMs = now()
    painted = timestampMs
    if (host.holdUntilMs > now()) return
    const options = {
      heldNotes,
      wild: host.wild / 20,
      still: reduced.matches || preview != null,
      levels: ears.levels(),
    }
    if (id !== 'lyrics') {
      display.sizeLooks(looks, host.showing)
      if (looks.draw(id, t, ink, options)) show(id)
      // Still opening. What was up stays up until it has something to show.
      else if (host.showing !== 'lyrics') looks.draw(host.showing, t, ink, options)
      if (moving) display.effort.judge(host.showing, gapMs)
      if (moving && host.shouldPreload) getReady(t, options)
    }
    if (id === 'lyrics' || host.showing === 'lyrics') {
      if (id === 'lyrics') show('lyrics')
      stage.draw(t, dt, { moving, floor, scrubbing: preview != null, reduced: reduced.matches })
    }
    fresh = id === host.showing
    const cue =
      [stage.cueAt(t), ...(score?.vocals || []).filter((v) => v.t <= t && t < v.end).map((v) => v.text)]
        .filter(Boolean)
        .join(' / ') || 'Lyrics'
    const target = host.showing === 'lyrics' ? canvas : $('show')
    if (target.ariaLabel !== cue) target.ariaLabel = cue
    const away = host.showing !== 'lyrics' || !stage.browsing
    if ($('follow').hidden !== away) $('follow').hidden = away
    if (moving && gapMs < ignoreLongGapMs) {
      stats.gap.push(gapMs)
      stats.draw.push(now() - drawStartedMs)
      if (stats.gap.length > maxSamples) {
        stats.gap.splice(0, maxSamples / 2)
        stats.draw.splice(0, maxSamples / 2)
      }
    }
    stats.n++
  }
  // Open the next shot while this one is still playing, and paint it once out of sight.
  function getReady(t: number, options: FrameOptions) {
    const { shots, looks, ink } = host
    const next = shots[shotAt(shots, t) + 1]
    if (!next || next.t - t > preloadSeconds) return
    looks.ready(next.id)
    if (warmed !== next.t && looks.has(next.id) && next.t - t < warmupSeconds) {
      warmed = next.t
      looks.warm(next.id, next.t, ink, options)
    }
  }

  return {
    stats,
    frame,
    /** Other words, or a while without drawing any. */
    reset() {
      warmed = -1
      fresh = false
    },
    get fresh() {
      return fresh
    },
  }
}
