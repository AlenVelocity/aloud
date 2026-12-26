// Turns the player's sound levels into something every look can use. Songs are
// mastered at very different volumes, so each band is measured against the
// loudest it has been lately. A band jumps up with a beat and falls back
// slowly, or everything drawn from it would flicker.
const clamp = x => Math.min(1, Math.max(0, x))
const BANDS = ['bass', 'mid', 'high']

export function makeEars(now = () => performance.now()) {
  const band = Object.fromEntries(BANDS.map(b => [b, { top: .02, value: 0, slow: 0 }]))
  let heard = -Infinity, hit = 0, hitAt = 0
  return {
    reset() { heard = -Infinity; hit = 0; for (const b of BANDS) Object.assign(band[b], { top: .02, value: 0, slow: 0 }) },
    /** m is { value } from an old helper, or { low, mid, high } as well. */
    hear(m) {
      const at = now(), dt = Math.min(.2, (at - heard) / 1000 || .016)
      const raw = { bass: m.low ?? m.value, mid: m.mid ?? m.value, high: m.high ?? m.value }
      if (!BANDS.every(b => Number.isFinite(raw[b]) && raw[b] >= 0)) return
      heard = at
      for (const b of BANDS) {
        const x = band[b]
        x.top = Math.max(raw[b], .012, x.top * Math.exp(-dt / 9))
        const now = clamp(raw[b] / x.top) ** 1.25
        x.value += (now - x.value) * (dt >= .2 ? 1 : 1 - Math.exp(-dt / (now > x.value ? .016 : .15)))
        x.slow += (x.value - x.slow) * (1 - Math.exp(-dt / .35))
      }
      const jump = clamp((band.bass.value - band.bass.slow - .12) * 2.4)
      if (jump > hit * Math.exp(-(at - hitAt) / 160)) { hit = jump; hitAt = at }
    },
    levels() {
      const at = now()
      if (at - heard > 350) return { live: false }
      const [bass, mid, high] = BANDS.map(b => band[b].value)
      return { live: true, level: clamp(bass * .45 + mid * .4 + high * .15), bass, mid, high, hit: hit * Math.exp(-(at - hitAt) / 160) }
    },
  }
}
