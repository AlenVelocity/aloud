// On macOS performance.now stops during sleep. Measure the wall-clock offset anew on every report.
export const onThisClock = (reportedAtUnixMs: number) => performance.now() + reportedAtUnixMs - Date.now()
interface ClockReport {
  state: string
  /** Seconds from the start of the recording. */
  pos: number
  /** Local monotonic milliseconds, after onThisClock. */
  at: number
  /** It says it plays, but there is no sound yet. */
  waiting?: boolean
}
const jumpThresholdSeconds = 0.25
const confirmationToleranceSeconds = 0.15
const bufferingThresholdMs = 90
const pausedDriftSeconds = 0.04
const defaultSeekGraceMs = 400
const seekToleranceSeconds = 1
const smoothingTimeMs = 140
const jitterThresholdSeconds = 0.02

function confirmsJump(errorSeconds: number, previousErrorSeconds: number | null) {
  return (
    previousErrorSeconds !== null &&
    Math.abs(errorSeconds - previousErrorSeconds) < confirmationToleranceSeconds
  )
}
export type PlaybackClock = ReturnType<typeof makeClock>
export function makeClock(now = () => performance.now()) {
  let playing = false,
    baseSeconds = 0,
    measuredAtMs = now()
  let lastPosition = -1,
    lastReportMs = 0,
    pendingJumpErrorSeconds: number | null = null
  let correctionSeconds = 0,
    correctedAtMs = 0,
    soughtAtMs = -Infinity,
    seekGraceMs = defaultSeekGraceMs
  function predicted(atMs: number) {
    return playing ? baseSeconds + Math.max(0, atMs - measuredAtMs) / 1000 : baseSeconds
  }
  function resetEstimate(positionSeconds: number, atMs: number) {
    baseSeconds = positionSeconds
    measuredAtMs = atMs
    correctionSeconds = 0
    pendingJumpErrorSeconds = null
  }
  function time(atMs = now()) {
    return predicted(atMs) + correctionSeconds * Math.exp(-(atMs - correctedAtMs) / smoothingTimeMs)
  }
  function acceptsReport(report: ClockReport) {
    if (report.at < soughtAtMs) return false
    if (report.at - soughtAtMs >= seekGraceMs) return true
    // During buffering the player may report the requested point or an advancing playhead.
    return (
      Math.min(Math.abs(report.pos - baseSeconds), Math.abs(report.pos - predicted(report.at))) <=
      seekToleranceSeconds
    )
  }
  function correctGradually(errorSeconds: number) {
    const atMs = now(),
      shownSeconds = time(atMs)
    const gain = Math.abs(errorSeconds) > jitterThresholdSeconds ? 0.7 : 0.2
    baseSeconds += errorSeconds * gain
    // Keep the displayed time continuous at the instant of correction.
    correctionSeconds = shownSeconds - predicted(atMs)
    correctedAtMs = atMs
  }
  return {
    time,
    get on() {
      return playing
    },
    error: 0,
    jumps: 0,
    reset() {
      soughtAtMs = -Infinity
      playing = false
      resetEstimate(0, now())
      lastPosition = -1
    },
    hear(report: ClockReport) {
      if (!acceptsReport(report)) return
      soughtAtMs = -Infinity
      if (report.state !== 'playing') {
        if (playing || Math.abs(report.pos - baseSeconds) > pausedDriftSeconds) {
          playing = false
          resetEstimate(report.pos, report.at)
        }
        lastPosition = report.pos
        lastReportMs = report.at
        return
      }
      if (report.waiting) {
        playing = false
        resetEstimate(report.pos, report.at)
        lastPosition = report.pos
        lastReportMs = report.at
        return
      }
      if (report.pos === lastPosition && report.at - lastReportMs > bufferingThresholdMs) {
        if (playing) {
          playing = false
          resetEstimate(report.pos, report.at)
        }
        return
      }
      const first = !playing || lastPosition < 0
      lastPosition = report.pos
      lastReportMs = report.at
      if (first) {
        resetEstimate(report.pos, report.at)
        playing = true
        return
      }
      const errorSeconds = report.pos - predicted(report.at)
      this.error = errorSeconds
      // A single late report can look like a seek. Wait for a second matching error.
      if (Math.abs(errorSeconds) > jumpThresholdSeconds) {
        if (confirmsJump(errorSeconds, pendingJumpErrorSeconds)) {
          this.jumps++
          resetEstimate(report.pos, report.at)
        } else pendingJumpErrorSeconds = errorSeconds
        return
      }
      pendingJumpErrorSeconds = null
      correctGradually(errorSeconds)
    },
    /** soundDelayMs is how long the sound takes to get there. Time stands still until then. */
    jump(positionSeconds: number, graceMs = defaultSeekGraceMs, soundDelayMs = 0) {
      seekGraceMs = graceMs
      soughtAtMs = now()
      resetEstimate(Math.max(0, positionSeconds), soughtAtMs + soundDelayMs)
      lastPosition = -1
    },
  }
}
