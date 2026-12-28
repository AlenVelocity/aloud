// The picture that fills the window shrinks into a box on the page, or grows out of it. It goes on playing.

type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
const travelMs = 400
const easing = 'cubic-bezier(.32, .72, 0, 1)'
const cornerPx = 10

function placed(rect: Rect | null): Keyframe {
  if (!rect) return { transform: 'translate(0px, 0px) scale(1)', clipPath: 'inset(0px 0px round 0px)' }
  const w = innerWidth,
    h = innerHeight,
    // The box can have another shape than the window, so what doesn't fit is cut off.
    scale = Math.max(rect.width / w, rect.height / h),
    x = rect.left + rect.width / 2 - w / 2,
    y = rect.top + rect.height / 2 - h / 2
  const across = (w - rect.width / scale) / 2,
    down = (h - rect.height / scale) / 2
  return {
    transform: `translate(${x}px, ${y}px) scale(${scale})`,
    clipPath: `inset(${down}px ${across}px round ${cornerPx / scale}px)`,
  }
}

export function makeFlight(pictures: HTMLElement[], reduced: MediaQueryList) {
  let flights: Animation[] = []
  function hold(from: (el: HTMLElement) => Keyframe, to: Keyframe, duration: number) {
    const starts = pictures.map(from)
    for (const f of flights) f.cancel()
    flights = pictures.map((el, i) => el.animate([starts[i], to], { duration, easing, fill: 'both' }))
  }
  return {
    /** Puts it in the box at once. */
    place(rect: Rect) {
      const at = placed(rect)
      hold(() => at, at, 0)
    },
    /** From wherever it is to the box, or to the whole window. */
    async go(rect: Rect | null) {
      hold(
        (el) => {
          const { transform, clipPath } = getComputedStyle(el),
            whole = placed(null)
          return {
            transform: transform === 'none' ? whole.transform : transform,
            clipPath: clipPath === 'none' ? whole.clipPath : clipPath,
          }
        },
        placed(rect),
        reduced.matches ? 0 : travelMs,
      )
      // Turning round in the middle cancels this one, and whoever did that waits for the next.
      await Promise.all(flights.map((f) => f.finished)).catch(() => {})
    },
    async fade() {
      const fades = pictures.map((el) =>
        el.animate({ opacity: [1, 0] }, { duration: reduced.matches ? 0 : 140, fill: 'forwards' }),
      )
      flights.push(...fades)
      await Promise.all(fades.map((f) => f.finished)).catch(() => {})
    },
    /** Where it belongs, without a trace. */
    clear() {
      for (const f of flights) f.cancel()
      flights = []
    },
  }
}
