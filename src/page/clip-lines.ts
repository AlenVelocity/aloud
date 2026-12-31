import { longestClipSeconds } from '../shared/clips.js'
import { reach, type Passage } from '/stage/looks/excerpt.js'
import { cutPhrases, isUnspaced } from '/stage/faces.js'

const scrollEdgePx = 44
const scrollStepPx = 9

/** Text that breaks between phrases, in a language that has no spaces to break at. */
function phrased(text: string) {
  if (!isUnspaced(text)) return [text]
  return cutPhrases(text).flatMap((phrase, i) => (i ? [document.createElement('wbr'), phrase] : [phrase]))
}

/**
 * The lines of a song, with the ones for the clip in white. Sweep over them, or press the ones it should reach.
 * What no longer fits is dim. Pressing one of those starts over from there.
 */
export function makeClipLines(host: HTMLElement, changed: (first: number, last: number) => void) {
  let list: Passage[] = [],
    items: HTMLElement[] = [],
    range: [number, number] = [0, 0],
    nudge = 0,
    sung = -1,
    // Where the keyboard holds on to while Shift is down.
    anchor = 0,
    sweep: { from: number; moved: boolean; x: number; y: number } | null = null

  const fits = (from: number, to: number) => reach(list, from, to, longestClipSeconds, nudge)
  function paint() {
    const [a, b] = range,
      lowest = fits(b, 0)[0],
      highest = fits(a, list.length - 1)[1]
    items.forEach((item, i) => {
      const chosen = i >= a && i <= b
      item.setAttribute('aria-selected', String(chosen))
      item.classList.toggle('from', i === a)
      item.classList.toggle('to', i === b)
      item.classList.toggle('far', i < lowest || i > highest)
    })
  }
  function put(next: [number, number]) {
    if (next[0] === range[0] && next[1] === range[1]) return
    range = next
    paint()
    changed(...range)
  }
  function press(i: number) {
    const [a, b] = range
    anchor = i
    if (i >= a && i <= b) {
      if (a === b) return
      // The ones at the ends go. Anywhere else the nearer end comes up to it.
      if (i === a) put([a + 1, b])
      else if (i === b) put([a, b - 1])
      else put(i - a < b - i ? [i, b] : [a, i])
      return
    }
    const next = i < a ? fits(b, i) : fits(a, i)
    put(next[0] <= i && i <= next[1] ? next : [i, i])
  }
  function focus(i: number) {
    items.forEach((item, k) => (item.tabIndex = k === i ? 0 : -1))
    items[i]?.focus({ preventScroll: true })
    items[i]?.scrollIntoView({ block: 'nearest' })
  }

  const indexOf = (target: EventTarget | null) =>
    target instanceof Element ? items.findIndex((item) => item.contains(target)) : -1
  function pull() {
    if (!sweep) return
    const box = host.getBoundingClientRect(),
      y = Math.min(box.bottom - 2, Math.max(box.top + 2, sweep.y)),
      at = items.findIndex((item) => {
        const r = item.getBoundingClientRect()
        return y >= r.top && y < r.bottom
      })
    if (at < 0 || (at === sweep.from && !sweep.moved)) return
    sweep.moved = true
    put(fits(sweep.from, at))
  }
  host.addEventListener('pointerdown', (e) => {
    const from = indexOf(e.target)
    if (e.button || from < 0) return
    if (e.shiftKey) return put(fits(anchor, from))
    sweep = { from, moved: false, x: e.clientX, y: e.clientY }
    host.setPointerCapture(e.pointerId)
  })
  host.addEventListener('pointermove', (e) => {
    if (!sweep) return
    sweep.x = e.clientX
    sweep.y = e.clientY
    pull()
  })
  host.addEventListener('pointerup', () => {
    if (sweep && !sweep.moved) press(sweep.from)
    else if (sweep) anchor = sweep.from
    sweep = null
  })
  for (const end of ['pointercancel', 'lostpointercapture'])
    host.addEventListener(end, () => {
      sweep = null
    })
  host.addEventListener('dblclick', (e) => {
    const y = e.clientY,
      at = items.findIndex((item) => {
        const r = item.getBoundingClientRect()
        return y >= r.top && y < r.bottom
      })
    if (at >= 0) put([at, at])
  })
  host.addEventListener('keydown', (e) => {
    const at = indexOf(document.activeElement)
    if (at < 0) return
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key]
    if (to !== undefined) {
      const next = Math.max(0, Math.min(list.length - 1, to))
      if (e.shiftKey) {
        const held = fits(anchor, next)
        put(held)
        focus(next < anchor ? held[0] : held[1])
      } else {
        anchor = next
        put([next, next])
        focus(next)
      }
    } else if (e.key === 'Enter') press(at)
    else return
    e.preventDefault()
    e.stopPropagation()
  })

  return {
    get range() {
      return range
    },
    /** Another song, with these lines for a start. */
    show(next: Passage[], chosen: [number, number], later: number) {
      const at = chosen[0]
      list = next
      nudge = later
      range = chosen
      anchor = at
      sung = -1
      items = list.map(({ text, replies, opens }, i) => {
        const item = document.createElement('div')
        item.setAttribute('role', 'option')
        item.tabIndex = i === at ? 0 : -1
        item.classList.toggle('opens', opens && i > 0)
        item.dir = 'auto'
        const words = document.createElement('span')
        words.append(...phrased(text))
        for (const reply of replies) {
          const other = document.createElement('small')
          other.append(...phrased(reply))
          words.append(' ', other)
        }
        item.append(words)
        return item
      })
      host.replaceChildren(...items)
      paint()
    },
    /** Puts the chosen ones in the middle. */
    centre() {
      const first = items[range[0]],
        last = items[range[1]]
      if (first && last)
        host.scrollTop = (first.offsetTop + last.offsetTop + last.offsetHeight - host.clientHeight) / 2
    },
    focus: () => focus(range[0]),
    /** Marks the one that is sung at this moment of the lyrics. */
    at(t: number) {
      const [a, b] = range
      let now = a
      while (now < b && list[now + 1].t <= t) now++
      if (now === sung) return
      items[sung]?.classList.remove('sung')
      items[now]?.classList.add('sung')
      sung = now
    },
    /** A sweep that reaches the edge goes on beyond it. */
    tick() {
      if (!sweep?.moved) return
      const box = host.getBoundingClientRect()
      if (sweep.y < box.top + scrollEdgePx) host.scrollTop -= scrollStepPx
      else if (sweep.y > box.bottom - scrollEdgePx) host.scrollTop += scrollStepPx
      else return
      pull()
    },
  }
}
