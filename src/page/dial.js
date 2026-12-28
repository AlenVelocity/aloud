// One mark per time interval. The hand follows playback until a drag takes over.
export const clockText = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const bounded = (t, duration) => Math.max(0, Math.min(duration, t))

// Apple Music's Windows slider accepts only whole seconds. Show the
// position it will actually accept in the preview, including near the end.
export function seekTarget(t, duration, whole) {
  const last = Math.max(0, duration - .5)
  return whole ? bounded(Math.round(t), Math.floor(last)) : bounded(t, last)
}

// Shift slows the hand down to a tenth of a second per pixel, even on a long recording.
export function finePosition(previous, dx, width, duration) {
  return bounded(previous + dx * Math.min(1 / width, .1 / duration), 1)
}

// A press this close to the hand takes hold of it.
export const holds = (at, hand, width) => Math.abs(at - hand) * width < 7
// A click can slip this many pixels and still be a click.
const SLIP = 3

export function makeDial({ clock, info, seek, wake, cueAt }) {
  const track = document.getElementById('track'), canvas = document.getElementById('dial')
  const stamp = document.getElementById('stamp'), cue = document.getElementById('cue'), ctx = canvas.getContext('2d')
  const elapsed = document.getElementById('time'), remaining = document.getElementById('left')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let pointer = null, downX = 0, lastX = 0, offset = 0, sent = null, over = null, near = 0, lift = 0, last = -1, painted = -1
  const position = e => {
    const rect = track.getBoundingClientRect()
    return bounded((e.clientX - rect.left) / rect.width, 1)
  }
  const target = () => { const { song, windows } = info(); return seekTarget(over * song.dur, song.dur, windows) }
  function hover(value, fine = false) {
    over = value
    track.classList.toggle('over', over !== null)
    if (over == null || !info().song) return
    near = over
    const { windows } = info(), time = target()
    const text = cueAt(time)
    if (cue.textContent !== text) cue.textContent = text
    stamp.textContent = clockText(time) + (fine && !windows ? '.' + Math.floor(time * 10) % 10 : '')
    track.style.setProperty('--pos', over * 100 + '%')
  }
  function drag(e) {
    const { width } = track.getBoundingClientRect()
    const point = position(e)
    if (e.shiftKey) offset = finePosition(over, e.clientX - lastX, width, info().song.dur) - point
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
  track.addEventListener('pointerdown', e => {
    if (!info().song || e.button !== 0 || pointer !== null) return
    pointer = e.pointerId
    downX = lastX = e.clientX
    offset = 0
    track.classList.add('held')
    track.setPointerCapture(pointer)
    hover(position(e), e.shiftKey)
    // It goes there on the press, as Apple Music's own slider does. Taking hold of the hand, or moving it finely, waits
    // for the release.
    sent = e.shiftKey || holds(over, clock.time() / info().song.dur, track.clientWidth) ? null : target()
    if (sent !== null) seek(sent)
    wake()
  })
  track.addEventListener('pointermove', e => {
    if (pointer === null) hover(position(e))
    else if (pointer === e.pointerId) drag(e)
  })
  track.addEventListener('pointerleave', () => { if (pointer === null) hover(null) })
  track.addEventListener('pointerup', e => {
    if (pointer !== e.pointerId) return
    drag(e)
    const t = target(), moved = Math.abs(e.clientX - downX) > SLIP
    cancel()
    if (sent === null || moved && t !== sent) seek(t)
    wake()
  })
  for (const event of ['pointercancel', 'lostpointercapture']) {
    track.addEventListener(event, e => { if (pointer === e.pointerId) cancel() })
  }
  window.addEventListener('blur', cancel)
  new ResizeObserver(() => { painted = -1 }).observe(track)

  function paint(fraction, dur, dt) {
    const target = over === null ? 0 : 1
    if (target === lift && !lift && painted === fraction) return
    lift += (target - lift) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 22))
    if (Math.abs(target - lift) < .005) lift = target
    painted = fraction
    const r = devicePixelRatio, w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
      canvas.width = Math.round(w * r)
      canvas.height = Math.round(h * r)
    }
    ctx.setTransform(r, 0, 0, r, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const step = [1, 2, 5, 10, 15, 30, 60, 120].find(n => n * w / dur >= 4.4) || Math.ceil(5 * dur / w)
    const hand = 2 + (w - 4) * fraction
    ctx.fillStyle = 'white'
    for (let i = 0; i * step <= dur; i++) {
      const x = 2 + (w - 4) * i * step / dur
      const rise = lift * Math.exp(-(((x - near * w) / 26) ** 2))
      const height = (i % 5 ? 10 : 18) + 13 * rise
      if (Math.abs(x - hand) < 4) continue
      ctx.globalAlpha = (x < hand ? .88 : .31) + rise * .12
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
    get held() { return pointer !== null },
    get preview() {
      return pointer === null ? null : target()
    },
    song(s) {
      cancel()
      last = painted = -1
      if (s) track.setAttribute('aria-valuemax', Math.ceil(s.dur))
    },
    tick(dt) {
      const s = info().song
      if (!s) return
      const time = bounded(this.preview ?? clock.time(), s.dur), n = Math.floor(time)
      paint(time / s.dur, s.dur, dt)
      if (last === n) return
      last = n
      elapsed.textContent = clockText(n)
      remaining.textContent = '−' + clockText(Math.ceil(s.dur) - n)
      track.setAttribute('aria-valuenow', n)
      track.setAttribute('aria-valuetext', clockText(n) + ' of ' + clockText(s.dur))
    },
  }
}
