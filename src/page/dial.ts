import { element as $, canvasById, context2d } from './dom.js'
import type { Song } from '../shared/ipc.js'
import type { DialOptions } from './controls-types.js'

const endMarginSeconds = 0.5
const fineSecondsPerPixel = 0.1
const minimumTickSpacingPx = 4.4
const hoverRadiusPx = 26
// One mark per time interval. The hand follows playback until a drag takes over.
export const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const bounded = (t: number, duration: number) => Math.max(0, Math.min(duration, t))

// Apple Music's Windows slider accepts only whole seconds. Show the
// position it will actually accept in the preview, including near the end.
export function seekTarget(t: number, duration: number, whole: boolean) {
  const last = Math.max(0, duration - endMarginSeconds)
  return whole ? bounded(Math.round(t), Math.floor(last)) : bounded(t, last)
}

// Shift slows the hand down to a tenth of a second per pixel, even on a long recording.
export function finePosition(previous: number, dx: number, width: number, duration: number) {
  return bounded(previous + dx * Math.min(1 / width, fineSecondsPerPixel / duration), 1)
}

// A press this close to the hand takes hold of it.
const holdDistancePx = 7
export const holds = (at: number, hand: number, width: number) => Math.abs(at - hand) * width < holdDistancePx
// A click can slip this far and still be a click.
const clickSlipPx = 3

export function makeDial({ clock, info, seek, wake, cueAt }: DialOptions) {
  const track = $('track'),
    canvas = canvasById('dial')
  const stamp = $('stamp'),
    cue = $('cue'),
    ctx = context2d(canvas)
  const elapsed = $('time'),
    remaining = $('left')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let pointer: number | null = null,
    downX = 0,
    lastX = 0,
    offset = 0,
    // Where the press itself already went, in seconds.
    sent: number | null = null,
    over: number | null = null,
    near = 0,
    lift = 0,
    last = -1,
    painted = -1
  const position = (e: PointerEvent) => {
    const rect = track.getBoundingClientRect()
    return bounded((e.clientX - rect.left) / rect.width, 1)
  }
  function target() {
    const { song, whole } = info()
    return song && over !== null ? seekTarget(over * song.dur, song.dur, whole) : null
  }
  function hover(value: number | null, fine = false) {
    over = value
    track.classList.toggle('over', over !== null)
    const { whole } = info(),
      time = target()
    if (over === null || time === null) return
    near = over
    const text = cueAt(time)
    if (cue.textContent !== text) cue.textContent = text
    stamp.textContent = clockText(time) + (fine && !whole ? '.' + (Math.floor(time * 10) % 10) : '')
    track.style.setProperty('--pos', over * 100 + '%')
  }
  function drag(e: PointerEvent) {
    const { song } = info()
    if (!song || over == null) return
    const { width } = track.getBoundingClientRect()
    const point = position(e)
    if (e.shiftKey) offset = finePosition(over, e.clientX - lastX, width, song.dur) - point
    hover(bounded(point + offset, 1), e.shiftKey)
    lastX = e.clientX
  }
  function cancel() {
    const id = pointer
    pointer = null
    track.classList.remove('held')
    if (id !== null && track.hasPointerCapture(id)) track.releasePointerCapture(id)
    hover(null)
  }
  track.addEventListener('pointerdown', (e) => {
    const { song } = info()
    if (!song || e.button !== 0 || pointer !== null) return
    pointer = e.pointerId
    downX = lastX = e.clientX
    offset = 0
    track.classList.add('held')
    track.setPointerCapture(pointer)
    const pressed = position(e)
    hover(pressed, e.shiftKey)
    // It goes there on the press, as Apple Music's own slider does. Taking hold of the hand, or moving it finely, waits
    // for the release.
    sent = e.shiftKey || holds(pressed, clock.time() / song.dur, track.clientWidth) ? null : target()
    if (sent !== null) seek(sent)
    wake()
  })
  track.addEventListener('pointermove', (e) => {
    if (pointer === null) hover(position(e))
    else if (pointer === e.pointerId) drag(e)
  })
  track.addEventListener('pointerleave', () => {
    if (pointer === null) hover(null)
  })
  track.addEventListener('pointerup', (e) => {
    if (pointer !== e.pointerId) return
    drag(e)
    const time = target(),
      moved = Math.abs(e.clientX - downX) > clickSlipPx
    cancel()
    if (time !== null && (sent === null || (moved && time !== sent))) seek(time)
    wake()
  })
  for (const event of ['pointercancel', 'lostpointercapture'] as const) {
    track.addEventListener(event, (e) => {
      if (pointer === e.pointerId) cancel()
    })
  }
  window.addEventListener('blur', cancel)
  new ResizeObserver(() => {
    painted = -1
  }).observe(track)

  function paint(fraction: number, dur: number, dt: number) {
    const target = over === null ? 0 : 1
    if (target === lift && !lift && painted === fraction) return
    lift += (target - lift) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 22))
    if (Math.abs(target - lift) < 0.005) lift = target
    painted = fraction
    const r = devicePixelRatio,
      w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
      canvas.width = Math.round(w * r)
      canvas.height = Math.round(h * r)
    }
    ctx.setTransform(r, 0, 0, r, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const step =
      [1, 2, 5, 10, 15, 30, 60, 120].find((n) => (n * w) / dur >= minimumTickSpacingPx) ||
      Math.ceil((5 * dur) / w)
    const hand = 2 + (w - 4) * fraction
    ctx.fillStyle = 'white'
    for (let i = 0; i * step <= dur; i++) {
      const x = 2 + ((w - 4) * i * step) / dur
      const rise = lift * Math.exp(-(((x - near * w) / hoverRadiusPx) ** 2))
      const height = (i % 5 ? 10 : 18) + 13 * rise
      if (Math.abs(x - hand) < 4) continue
      ctx.globalAlpha = (x < hand ? 0.88 : 0.31) + rise * 0.12
      ctx.beginPath()
      ctx.roundRect(x - 1, (h - height) / 2, 2, height, 1)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.beginPath()
    ctx.roundRect(hand - 2, h / 2 - 14 - lift * 3, 4, 28 + lift * 6, 2)
    ctx.fill()
  }
  return {
    cancel,
    /** A player that can't be moved still says where it is. */
    fix(fixed: boolean) {
      if (track.classList.contains('fixed') === fixed) return
      cancel()
      track.classList.toggle('fixed', fixed)
      track.setAttribute('aria-disabled', String(fixed))
      track.tabIndex = fixed ? -1 : 0
    },
    get held() {
      return pointer !== null
    },
    get preview() {
      return pointer === null ? null : target()
    },
    song(s: Song | null) {
      cancel()
      last = painted = -1
      if (s) track.setAttribute('aria-valuemax', String(Math.ceil(s.dur)))
    },
    tick(dt: number) {
      const s = info().song
      if (!s) return
      const time = bounded(this.preview ?? clock.time(), s.dur),
        n = Math.floor(time)
      paint(time / s.dur, s.dur, dt)
      if (last === n) return
      last = n
      elapsed.textContent = clockText(n)
      remaining.textContent = '−' + clockText(Math.ceil(s.dur) - n)
      track.setAttribute('aria-valuenow', String(n))
      track.setAttribute('aria-valuetext', clockText(n) + ' of ' + clockText(s.dur))
    },
  }
}
