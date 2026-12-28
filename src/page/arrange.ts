// How to lay out some pictures of one shape so that each is as large as it can be.

interface Space {
  width: number
  height: number
  /** Width over height of a picture. */
  aspect: number
  /** What is written under each one takes this much. */
  caption: number
  gap: { across: number; down: number }
  /** Smaller than this and it scrolls instead, */
  least: number
  /** with pictures of about this size. */
  roomy: number
}

export function arrange(count: number, { width, height, aspect, caption, gap, least, roomy }: Space) {
  const across = (columns: number) => (width - gap.across * (columns - 1)) / columns
  let best = { columns: 1, width: 0, scrolls: false },
    most = 0
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.ceil(count / columns),
      tall = (height - gap.down * (rows - 1)) / rows - caption,
      fits = Math.floor(Math.min(across(columns), tall * aspect)),
      // A last row with holes in it has to make up for them. Three go side by side, and four two by two.
      holes = (columns - (count % columns || columns)) / columns,
      worth = fits * (1 - 0.45 * holes)
    if (worth > most) {
      most = worth
      best = { columns, width: fits, scrolls: false }
    }
  }
  if (best.width >= Math.min(least, across(1))) return best
  const columns = Math.max(1, Math.min(count, Math.floor((width + gap.across) / (roomy + gap.across))))
  return { columns, width: Math.floor(across(columns)), scrolls: true }
}
