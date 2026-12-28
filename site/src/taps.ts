// Input events carry performance.now() milliseconds. Word onsets use seconds.
export function completeTaps(onsetsSeconds: number[], count: number) {
  const measured = onsetsSeconds.length
  if (!measured) return
  const gap = measured > 1 ? (onsetsSeconds[measured - 1] - onsetsSeconds[0]) / (measured - 1) : 0.4
  while (onsetsSeconds.length < count) onsetsSeconds.push(onsetsSeconds[onsetsSeconds.length - 1] + gap)
}

export function finishSeconds(lastInputMs: number, finalOnsetSeconds: number) {
  const targetMs = lastInputMs + 420
  // Preserve the shipped comparison (ms against seconds). In particular, the
  // hold for extrapolated taps is later clamped to .45 s by yourSong.
  return targetMs > finalOnsetSeconds ? targetMs / 1000 : finalOnsetSeconds + 0.5
}
