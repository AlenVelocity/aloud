import { element as $ } from './dom.js'
import type { Stage } from './stage.js'
import { HEADINGS } from './headings.js'
import type { DemoSong } from './songs.js'
export const LINE = 0,
  NAMES = 1,
  TONGUES = 2,
  COVER = 3
interface Navigation {
  stage: Stage
  reduced: MediaQueryList
  room(): number
  enter(room: number): void
  song(): DemoSong
  writing(): boolean
  cancelInput(): void
  clearPreview(): void
}
export function navigation({
  stage,
  reduced,
  room,
  enter,
  song,
  writing,
  cancelInput,
  clearPreview,
}: Navigation) {
  const html = document.documentElement
  // ---- where the page is
  const landingHoldMs = 900,
    edgeFraction = 0.07,
    settleDelayMs = 140
  const STOPS = [...document.querySelectorAll<HTMLAnchorElement>('#track a')]
  let roomHeightPx = 1,
    base = -1,
    landedAtMs = 0,
    near = -1,
    spread = '',
    hand = -1
  $('ticks').innerHTML = '<i></i>'.repeat(61)
  function measure() {
    html.style.setProperty('--under', $('dock').offsetHeight + 'px')
    roomHeightPx = $('page').offsetHeight / 4
    stage.resize()
  }
  /** Says what the stage has to do now: nothing to add, or how far down the fall is. */
  function where(now: number) {
    if (writing()) return null
    const y = Math.min(3, Math.max(0, scrollY / roomHeightPx)),
      closest = Math.round(y)
    const far =
        y < 3
          ? y
          : 3 +
            Math.min(
              1,
              (scrollY - 3 * roomHeightPx) / Math.max(1, html.scrollHeight - innerHeight - 3 * roomHeightPx),
            ),
      wide = STOPS.map((_, i) => (1 + 1.7 * Math.max(0, 1 - Math.abs(far - i))).toFixed(2))
    if (wide.join() !== spread) {
      spread = wide.join()
      STOPS.forEach((a, i) => a.style.setProperty('--w', wide[i]))
    }
    if (far !== hand) $('hand').style.setProperty('--at', (hand = far).toFixed(4))
    if (closest !== near) {
      near = closest
      // What was started in one room is not carried on in another.
      if (near !== LINE) {
        $('words').blur()
        cancelInput()
      }
      $('words').tabIndex = near === LINE ? 0 : -1
      if (near !== NAMES) {
        clearPreview()
      }
      $('tap').setAttribute(
        'aria-label',
        ['Tap the words in time', 'Next look', 'Next language', 'Next cover'][near],
      )
      document.querySelectorAll('.panel').forEach((p, i) => p.classList.toggle('on', i === near))
    }
    const at = scrollY > 3.3 * roomHeightPx ? 4 : near
    STOPS.forEach((a, k) =>
      k === at ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'),
    )
    if (reduced.matches) {
      enter(closest)
      return null
    }
    // At a room, or between two of them.
    if (Math.abs(y - closest) <= edgeFraction) {
      if (base >= 0 && closest > Math.max(room(), base)) {
        landedAtMs ||= now
        if (now - landedAtMs < landingHoldMs)
          return { n: closest - 1 - base, p: 1, rest: (now - landedAtMs) / 1000 }
      }
      enter(closest)
      base = -1
      return null
    }
    landedAtMs = 0
    cancelInput()
    const r = Math.floor(y)
    if (base < 0) {
      // Down, it goes through the words that are up. Back up, it comes out through every heading.
      const current = song(),
        down = room() === r,
        from = down ? stage : { text: current.lead(0).text, tongue: current.tongue }
      base = down ? r : 0
      stage.aim([from.text, ...HEADINGS.slice(base + 1)], 'fall ' + base, from.tongue)
    }
    return { n: r - base, p: (y - r - edgeFraction) / (1 - 2 * edgeFraction) }
  }
  // The heading has its moment, unless somebody wants something first.
  const arrive = () => {
    if (Math.abs(scrollY / roomHeightPx - near) <= edgeFraction) enter(near)
  }

  // Halfway down a letter is nowhere to stop. Let go and it lands. Any hand on
  // the wheel, the screen or the keys takes it back.
  let was = 0,
    way = 1,
    finger = false,
    settleTimer = 0,
    flight = 0
  const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2)
  function hold() {
    clearTimeout(settleTimer)
    cancelAnimationFrame(flight)
    flight = 0
  }
  function fly(to: number, ms = 900) {
    hold()
    if (reduced.matches) return scrollTo({ top: to, behavior: 'instant' })
    const from = scrollY,
      t0 = performance.now(),
      step = (now: number) => {
        const k = Math.min(1, (now - t0) / ms)
        scrollTo({ top: from + (to - from) * ease(k), behavior: 'instant' })
        flight = k < 1 ? requestAnimationFrame(step) : 0
      }
    flight = requestAnimationFrame(step)
  }
  function settle() {
    const y = scrollY / roomHeightPx,
      to = way > 0 ? Math.ceil(y) : Math.floor(y)
    if (
      writing() ||
      reduced.matches ||
      finger ||
      flight ||
      y >= 3 ||
      Math.abs(y - Math.round(y)) <= edgeFraction * 0.6
    )
      return
    fly(to * roomHeightPx, 350 + 650 * Math.abs(to - y))
  }
  const soon = () => {
    clearTimeout(settleTimer)
    if (!flight) settleTimer = window.setTimeout(settle, settleDelayMs)
  }
  const ends = 'onscrollend' in window
  addEventListener(
    'scroll',
    () => {
      if (scrollY !== was) way = Math.sign(scrollY - was)
      was = scrollY
      if (ends) clearTimeout(settleTimer)
      else soon()
    },
    { passive: true },
  )
  addEventListener('scrollend', soon)
  addEventListener('wheel', hold, { passive: true })
  for (const a of document.querySelectorAll('a[href^="#"]')) a.addEventListener('click', hold)
  addEventListener(
    'touchstart',
    () => {
      finger = true
      hold()
    },
    { passive: true },
  )
  for (const e of ['touchend', 'touchcancel'])
    addEventListener(
      e,
      () => {
        finger = false
        soon()
      },
      { passive: true },
    )
  // The keys that scroll go a room at a time.
  addEventListener('keydown', (e) => {
    const on = document.activeElement,
      y = scrollY / roomHeightPx
    if (
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.defaultPrevented ||
      (on !== document.body && on !== html && (e.key === ' ' || on?.matches('input:not(#words)')))
    )
      return
    const by =
      e.key === ' ' ? (e.shiftKey ? -1 : 1) : { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[e.key]
    if (!by) return
    const to = by > 0 ? Math.floor(y + 0.01) + 1 : Math.ceil(y - 0.01) - 1
    if (y > 3.01 || to < 0 || (y >= 2.99 && by > 0)) return
    e.preventDefault()
    if (!flight) fly(to * roomHeightPx, 1000)
  })

  return {
    where,
    measure,
    arrive,
    hold,
    reset: () => {
      base = -1
    },
    atDownload: () => scrollY > 3.3 * roomHeightPx,
    get near() {
      return near
    },
    get height() {
      return roomHeightPx
    },
  }
}
