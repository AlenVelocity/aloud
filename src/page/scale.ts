import { context2d } from './dom.js'
interface ScaleInput<T> {
  say(value: T): string
  input(value: T): void
}
interface ScaleOptions extends ScaleInput<number> {
  from: number
  to: number
  step?: number
  strong?: number
  slide?: boolean
  rest?: number
}

const springStepSeconds = 0.004
const maximumFrameSeconds = 0.05
const springStrength = 420
const damping = 27
const wheelDeltaPerStep = 24
// The same tick marks as the seek dial, for a number. A scale with ends moves
// its hand. One without keeps the hand still and slides the marks under it.
// A switch is a scale with only two or three places for the hand.
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const still = matchMedia('(prefers-reduced-motion: reduce)')

// A canvas that fills its box. Returns the pen once there is something new to draw.
function sheet(host: HTMLElement) {
  const canvas = document.createElement('canvas'),
    ctx = context2d(canvas)
  let painted = ''
  host.append(canvas)
  return (...now: unknown[]) => {
    const w = host.clientWidth,
      h = host.clientHeight,
      r = devicePixelRatio,
      key = [w, h, r, ...now].join()
    if (!w || key === painted) return null
    painted = key
    if (canvas.width !== Math.round(w * r)) canvas.width = Math.round(w * r)
    if (canvas.height !== Math.round(h * r)) canvas.height = Math.round(h * r)
    ctx.setTransform(r, 0, 0, r, 0, 0)
    ctx.clearRect(0, 0, w, h)
    return (x: number, tall: number, wide: number, alpha: number, colour = 'white') => {
      ctx.fillStyle = colour
      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.roundRect(x - wide / 2, (h - tall) / 2, wide, tall, wide / 2)
      ctx.fill()
    }
  }
}

/**
 * A few places for the hand, from left to right. It is thrown across, and the
 * marks it passes light up. With two places a press anywhere throws it.
 * tint() colours the marks, left to right.
 */
export function makeSwitch<T>(
  el: HTMLElement,
  { stops, say, input }: ScaleInput<T> & { stops: readonly T[] },
) {
  const pen = sheet(el)
  let last = stops.length - 1,
    at = 0,
    x = 0,
    v = 0,
    tints: string[] | null = null,
    held = false
  el.tabIndex = 0
  el.setAttribute('role', 'slider')
  el.setAttribute('aria-valuemin', String(0))
  function put(to: number, tell = false) {
    to = clamp(to, 0, last)
    const news = to !== at
    at = to
    el.setAttribute('aria-valuemax', String(last))
    el.setAttribute('aria-valuenow', String(at))
    el.setAttribute('aria-valuetext', say(stops[at]))
    if (news && tell) input(stops[at])
  }
  const nearest = (e: PointerEvent) =>
    Math.round(clamp((e.clientX - el.getBoundingClientRect().left - 4) / (el.clientWidth - 8), 0, 1) * last)
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return
    if (last === 1) return put(1 - at, true)
    held = true
    el.setPointerCapture(e.pointerId)
    put(nearest(e), true)
  })
  el.addEventListener('pointermove', (e) => {
    if (held) put(nearest(e), true)
  })
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
    el.addEventListener(end, () => {
      held = false
    })
  el.addEventListener('keydown', (e) => {
    const to = {
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      Home: 0,
      End: last,
      Enter: (at + 1) % stops.length,
    }[e.key]
    if (to === undefined) return
    put(to, true)
    e.preventDefault()
    e.stopPropagation()
  })
  put(0)
  return {
    get value() {
      return stops[at]
    },
    set: (s: T) => put(Math.max(0, stops.indexOf(s))),
    /** Other places to go, with the hand on one of them. */
    between(list: readonly T[], s: T) {
      const moved = list.length !== stops.length
      stops = list
      last = list.length - 1
      put(Math.max(0, stops.indexOf(s)))
      if (moved) x = at / (last || 1)
    },
    next() {
      put((at + 1) % stops.length, true)
    },
    tint(list: string[]) {
      tints = list
    },
    tick(dt: number) {
      const to = at / (last || 1)
      if (still.matches) {
        x = to
        v = 0
      } else
        for (let left = Math.min(dt, maximumFrameSeconds); left > 0; left -= springStepSeconds) {
          const step = Math.min(springStepSeconds, left)
          v += ((to - x) * springStrength - v * damping) * step
          x += v * step
        }
      if (Math.abs(to - x) < 0.001 && Math.abs(v) < 0.01) {
        x = to
        v = 0
      }
      const bar = pen(x, v, last, tints)
      if (!bar) return
      const w = el.clientWidth - 8,
        hand = 4 + clamp(x, -0.01, 1.01) * w,
        rush = Math.min(1, Math.abs(v) / 6)
      // As close together as on the scales above, with a tall mark at each place.
      const each = Math.max(2, Math.round(w / (last || 1) / 9)),
        marks = each * last
      for (let i = 0; i <= marks; i++) {
        const mark = 4 + (i / marks) * w,
          lit = mark < hand
        if (Math.abs(mark - hand) < 4) continue
        bar(
          mark,
          (i % each ? 7 : 16) + 10 * rush * Math.exp(-(((mark - hand) / 16) ** 2)),
          2,
          lit ? 0.9 : 0.3,
          lit && tints ? tints[Math.floor((i / (marks + 1)) * tints.length)] : undefined,
        )
      }
      bar(hand, 24, 4, 1)
    },
  }
}

export function makeScale(
  el: HTMLElement,
  { from, to, step = 1, strong = 5, slide = false, rest = 0, say, input }: ScaleOptions,
) {
  const pen = sheet(el)
  let value = rest,
    shown = rest,
    held: { x: number; value: number } | null = null,
    over = 0
  el.tabIndex = 0
  el.setAttribute('role', 'slider')
  el.setAttribute('aria-valuemin', String(from))
  el.setAttribute('aria-valuemax', String(to))
  const tidy = (v: number) => Math.round(clamp(v, from, to) / step) * step
  function put(v: number, tell: boolean) {
    v = +tidy(v).toFixed(4)
    el.setAttribute('aria-valuenow', String(v))
    el.setAttribute('aria-valuetext', say(v))
    if (v === value) return
    value = v
    if (tell) input(v)
  }
  const gap = () => (slide ? 7 : (el.clientWidth - 8) / ((to - from) / step))
  const at = (e: PointerEvent) =>
    from + clamp((e.clientX - el.getBoundingClientRect().left - 4) / gap(), 0, (to - from) / step) * step
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return
    held = { x: e.clientX, value }
    el.setPointerCapture(e.pointerId)
    if (!slide) put(at(e), true)
  })
  el.addEventListener('pointermove', (e) => {
    if (held)
      put(slide ? held.value - ((e.clientX - held.x) / gap()) * step * (e.shiftKey ? 0.25 : 1) : at(e), true)
  })
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
    el.addEventListener(end, () => {
      held = null
    })
  el.addEventListener('dblclick', () => put(rest, true))
  let wheel = 0
  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      wheel += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : -e.deltaY) / wheelDeltaPerStep
      if (Math.abs(wheel) >= 1) {
        put(value + Math.trunc(wheel) * step, true)
        wheel %= 1
      }
    },
    { passive: false },
  )
  el.addEventListener('keydown', (e) => {
    const by = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
      PageUp: step * strong,
      PageDown: -step * strong,
    }[e.key]
    if (by) put(value + by, true)
    else if (e.key === 'Home') put(slide ? rest : from, true)
    else if (e.key === 'End') put(slide ? rest : to, true)
    else return
    e.preventDefault()
    e.stopPropagation()
  })
  return {
    get held() {
      return !!held
    },
    set: (v: number) => put(v, false),
    tick(dt: number) {
      const w = el.clientWidth
      if (!w) return
      const ease = still.matches ? 1 : 1 - Math.exp(-dt * 26),
        up = held || el.matches(':hover, :focus-visible') ? 1 : 0
      shown += (value - shown) * ease
      if (Math.abs(value - shown) < step * 0.01) shown = value
      over += (up - over) * ease
      if (Math.abs(up - over) < 0.01) over = up
      const bar = pen(shown, over)
      if (!bar) return
      const size = gap(),
        hand = slide ? w / 2 : 4 + ((shown - from) / step) * size
      const first = Math.round(from / step),
        last = Math.round(to / step)
      for (let i = first; i <= last; i++) {
        const x = slide ? w / 2 + (i - shown / step) * size : 4 + (i - first) * size
        if (x < 1 || x > w - 1 || Math.abs(x - hand) < 4) continue
        const edge = slide ? Math.min(1, x / 46, (w - x) / 46) : 1
        // On the energy scale the marks grow the further you go.
        const tall = slide
          ? i === 0
            ? 20
            : i % strong
              ? 8
              : 14
          : 6 + 18 * ((i - first) / (last - first)) ** 1.25
        bar(x, tall + over * 2, 2, edge * (slide ? (i === 0 ? 0.95 : 0.38) : x < hand ? 0.9 : 0.3))
      }
      bar(hand, slide ? 26 : 10 + 20 * Math.max(0.45, (shown - from) / (to - from)), 4, 1)
    },
  }
}

const marksPerSecond = 2

/** How long something is, out of how long it may be, and where it is playing. Press inside it to go there. */
export function makeRuler(el: HTMLElement, { longest, scrub }: { longest: number; scrub(at: number): void }) {
  const pen = sheet(el)
  let length = 0,
    held = false
  const at = (e: PointerEvent) =>
    clamp(((e.clientX - el.getBoundingClientRect().left - 4) / (el.clientWidth - 8)) * longest, 0, length)
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return
    held = true
    el.setPointerCapture(e.pointerId)
    scrub(at(e))
  })
  el.addEventListener('pointermove', (e) => {
    if (held) scrub(at(e))
  })
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
    el.addEventListener(end, () => {
      held = false
    })
  return {
    get held() {
      return held
    },
    tick(long: number, hand: number) {
      length = long
      const bar = pen(long.toFixed(2), hand.toFixed(2))
      if (!bar) return
      const w = el.clientWidth - 8,
        x = 4 + (Math.min(hand, longest) / longest) * w,
        marks = longest * marksPerSecond
      for (let i = 0; i <= marks; i++) {
        const mark = 4 + (i / marks) * w
        if (Math.abs(mark - x) < 4) continue
        bar(mark, i % (5 * marksPerSecond) ? 8 : 15, 2, i / marksPerSecond <= long ? 0.9 : 0.26)
      }
      bar(x, 26, 4, 1)
    },
  }
}
