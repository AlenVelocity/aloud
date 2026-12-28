import type { VisibleLook } from './selection.js'
// How large each look is drawn, as a share of the window. A computer that can't
// keep up gets a smaller picture, for as long as that really makes it faster.
const resolutionStep = 0.8
const maxSteps = 4
const trialSteps = 2
const sampleFrames = 150
const skippedFrameMs = 300
// Late is under about 42 frames a second. How fast the screen is doesn't matter:
// a look only draws about 60 to 90 times a second, even on one that does 240.
const lateFrameMs = 24
const lateFraction = 0.3
const worthwhileGain = 0.85

interface LookEffort {
  steps: number
  /** Mean frame time at full size, to tell whether shrinking helped. */
  meanBeforeMs: number
  trying: boolean
  /** Shrinking made no difference here, so it isn't tried again. */
  pointless: boolean
}

export function makeEffort() {
  const looks = new Map<VisibleLook, LookEffort>()
  let measured: VisibleLook | undefined,
    seen = 0,
    totalMs = 0,
    late = 0
  function start(id?: VisibleLook) {
    measured = id
    seen = totalMs = late = 0
  }
  return {
    size: (id: VisibleLook) => resolutionStep ** (looks.get(id)?.steps ?? 0),
    /** gapMs is the time between two frames of a look that were really drawn. */
    judge(id: VisibleLook, gapMs: number) {
      if (id !== measured) start(id)
      if (!(gapMs <= skippedFrameMs)) return
      seen++
      totalMs += gapMs
      if (gapMs > lateFrameMs) late++
      if (seen < sampleFrames) return
      const slow = late > seen * lateFraction,
        meanMs = totalMs / seen
      start(id)
      const look = looks.get(id) ?? { steps: 0, meanBeforeMs: 0, trying: false, pointless: false }
      if (look.pointless) return
      if (look.trying && look.steps === trialSteps) {
        look.trying = false
        // Two sizes down and no faster: the size was never what held it up. It
        // may be the screen, which can be slower than this itself.
        if (slow && meanMs > look.meanBeforeMs * worthwhileGain) {
          look.steps = 0
          look.pointless = true
          return
        }
      }
      if (!slow || look.steps === maxSteps) return
      if (!look.steps) {
        look.meanBeforeMs = meanMs
        look.trying = true
      }
      look.steps++
      looks.set(id, look)
    },
    /** A new song: whatever slowed it down may be over, so everything goes one size up. */
    song() {
      for (const look of looks.values()) if (look.steps) look.steps--
    },
    /** Another window size is another question. */
    forget() {
      looks.clear()
      start()
    },
  }
}
