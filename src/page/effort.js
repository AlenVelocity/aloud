// How large each look is drawn, as a share of the window. A computer that can't
// keep up gets a smaller picture, for as long as that really makes it faster.
// Late is under about 42 frames a second. How fast the screen is doesn't matter:
// a look only draws about 60 to 90 times a second, even on one that does 240.
const STEP = .8, MOST = 4, FRAMES = 150, LATE = 24

export function makeEffort() {
  const looks = new Map()
  let on, seen, sum, late
  const start = id => { on = id; seen = sum = late = 0 }
  return {
    size: id => STEP ** (looks.get(id)?.steps ?? 0),
    /** gap is the time in ms between two frames of a look that were really drawn. */
    judge(id, gap) {
      if (id !== on) start(id)
      if (!(gap <= 300)) return
      seen++
      sum += gap
      if (gap > LATE) late++
      if (seen < FRAMES) return
      const slow = late > seen * .3, mean = sum / seen
      start(id)
      const it = looks.get(id) ?? { steps: 0, before: 0, trial: false, vain: false }
      if (it.vain) return
      if (it.trial && it.steps === 2) {
        it.trial = false
        // Two sizes down and no faster: the size was never what held it up. It
        // may be the screen, which can be slower than this itself.
        if (slow && mean > it.before * .85) { Object.assign(it, { steps: 0, vain: true }); return }
      }
      if (!slow || it.steps === MOST) return
      if (!it.steps) Object.assign(it, { before: mean, trial: true })
      it.steps++
      looks.set(id, it)
    },
    /** A new song: whatever slowed it down may be over, so everything goes one size up. */
    song() { for (const it of looks.values()) if (it.steps) it.steps-- },
    /** Another window size is another question. */
    forget() { looks.clear(); start() },
  }
}
