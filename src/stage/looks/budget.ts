const pixelBudget = 2560 * 1440
export const recentSpares = 2

/** Scale both axes equally. The caller owns device ratio and adaptive quality. */
export function fitPixels(width: number, height: number) {
  return Math.min(1, Math.sqrt(pixelBudget / (width * height)))
}

/** The visible look and the one being prepared stay alive through a cut. */
export function evictions<T extends string>(
  open: ReadonlyMap<T, { used: number }>,
  active: T | null,
  requested: T,
  spares = recentSpares,
): T[] {
  return [...open]
    .filter(([id]) => id !== requested && id !== active)
    .sort((a, b) => b[1].used - a[1].used)
    .slice(spares)
    .map(([id]) => id)
}
