import type { Level } from '../shared/player.js'
type MeterReading = Level | { low: number; mid: number; high: number; value?: number }
const staleAfterMs = 350
const hitDecayMs = 160
const peakDecaySeconds = 9
const silenceFloor = 0.012
const riseSeconds = 0.016
const fallSeconds = 0.15
const baselineSeconds = 0.35
const maxIntervalSeconds = 0.2
// Turns the player's sound levels into something every look can use. Songs are
// mastered at very different volumes, so each band is measured against the
// loudest it has been lately. A band jumps up with a beat and falls back
// slowly, or everything drawn from it would flicker.
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const BANDS = ['bass', 'mid', 'high'] as const

export function makeEars(now = () => performance.now()) {
  const band = Object.fromEntries(BANDS.map((b) => [b, { top: 0.02, value: 0, slow: 0 }]))
  let heard = -Infinity,
    hit = 0,
    hitAt = 0
  return {
    reset() {
      heard = -Infinity
      hit = 0
      for (const b of BANDS) Object.assign(band[b], { top: 0.02, value: 0, slow: 0 })
    },
    /** m is { value } from an old helper, or { low, mid, high } as well. */
    hear(m: MeterReading) {
      const at = now(),
        dt = Math.min(maxIntervalSeconds, (at - heard) / 1000 || 0.016)
      const raw = {
        bass: m.low ?? m.value ?? NaN,
        mid: m.mid ?? m.value ?? NaN,
        high: m.high ?? m.value ?? NaN,
      }
      if (!BANDS.every((b) => Number.isFinite(raw[b]) && raw[b] >= 0)) return
      heard = at
      for (const b of BANDS) {
        const x = band[b]
        x.top = Math.max(raw[b], silenceFloor, x.top * Math.exp(-dt / peakDecaySeconds))
        const target = clamp(raw[b] / x.top) ** 1.25
        x.value +=
          (target - x.value) *
          (dt >= maxIntervalSeconds ? 1 : 1 - Math.exp(-dt / (target > x.value ? riseSeconds : fallSeconds)))
        x.slow += (x.value - x.slow) * (1 - Math.exp(-dt / baselineSeconds))
      }
      const jump = clamp((band.bass.value - band.bass.slow - 0.12) * 2.4)
      if (jump > hit * Math.exp(-(at - hitAt) / hitDecayMs)) {
        hit = jump
        hitAt = at
      }
    },
    levels() {
      const at = now()
      if (at - heard > staleAfterMs) return { live: false as const }
      const [bass, mid, high] = BANDS.map((b) => band[b].value)
      return {
        live: true as const,
        level: clamp(bass * 0.45 + mid * 0.4 + high * 0.15),
        bass,
        mid,
        high,
        hit: hit * Math.exp(-(at - hitAt) / hitDecayMs),
      }
    },
  }
}
