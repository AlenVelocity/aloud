import { rand, clamp, mix, smooth } from './kit.js'
import type { LookRecord, Scene, Vocal } from './types.js'

export interface Choreography {
  form: number
  arrive: string
  live: string
  leave: string
  cant: number
  rollSign: number
  hasUnder: boolean
  hasAnswer: boolean
  hasBefore: boolean
}
export const FORMS = ['cylinder', 'torus', 'helix', 'flag', 'sphere', 'tunnel', 'fan']
export const ARRIVALS = ['roll', 'unspool', 'invert', 'deal']
export const LIVINGS = ['push', 'stretch', 'ripple', 'shear']
export const LEAVINGS = ['carry', 'unzip', 'foldout']

export const lim = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

// Per-form typographic density & scale-contrast profile:
// rows = base row count, rep = horizontal repeat density,
// micro = 0 (uniform), 1 (interleaved micro-ticker rows), 2 (variable scale)
export const FORM_SPEC = [
  { rows: 6.5, rep: 1.55, micro: 0, slit: 0.08, cantScale: 1.0 }, // 0: tight cylinder (huge cropped macro rows + strong top/bot foreshortening)
  { rows: 10.5, rep: 2.3, micro: 1, slit: 0.11, cantScale: 1.1 }, // 1: oblique torus (dramatic angle + macro/micro scale contrast)
  { rows: 8.5, rep: 2.2, micro: 1, slit: 0.13, cantScale: 1.15 }, // 2: helix ribbon (corkscrew with macro/micro coils)
  { rows: 15.0, rep: 3.4, micro: 0, slit: 0.07, cantScale: 0.95 }, // 3: rippling flag (dense tiny textile swarm vs giant lead)
  { rows: 11.0, rep: 2.2, micro: 2, slit: 0.09, cantScale: 1.05 }, // 4: latitude sphere (arched parallels + bold crescent terminator)
  { rows: 14.5, rep: 2.6, micro: 0, slit: 0.1, cantScale: 0.45 }, // 5: axial tunnel (straight down axis, lead wrapped across near ring)
  { rows: 7.5, rep: 1.85, micro: 1, slit: 0.06, cantScale: 0.85 }, // 6: folded paper fan (hard razor creases + macro/micro rhythm)
]

// Pick 3 distinct sculptural forms and structural traits from the song's seed.
export function songProfile(record: Pick<LookRecord, 'seed' | 'pace'>) {
  const seed = record?.seed ?? 1
  const order = FORMS.map((_, i) => i)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand(seed, 10 + i) * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const verseForm = order[0]
  const hookForm = order[1]
  const breakForm = order[2]
  const flowDir = rand(seed, 31) > 0.5 ? 1 : -1
  // Seeded base cant direction and strength (up to ~11.5 deg, varied per form & line).
  const baseCant = (rand(seed, 32) > 0.5 ? 1 : -1) * (0.09 + rand(seed, 36) * 0.09)
  const densityBias = (rand(seed, 33) - 0.5) * 2.0
  const slitBias = (rand(seed, 34) - 0.5) * 0.03
  const rollDir = rand(seed, 35) > 0.5 ? 1 : -1
  const pace = lim(record?.pace || 2.4, 0.7, 6)
  const baseSpeed = lim(2.15 / pace, 0.5, 2.3)
  return {
    seed,
    verseForm,
    hookForm,
    breakForm,
    flowDir,
    baseCant,
    densityBias,
    slitBias,
    rollDir,
    baseSpeed,
  }
}

function hasHeldWord(scene: Scene) {
  return !!scene.words?.some((w) => (w.release ?? w.end) - w.t > 0.58)
}

function vocalMap(record: LookRecord) {
  const byScene = new Map<number, Vocal[]>()
  for (const v of record?.vocals ?? []) {
    if (v.of == null) continue
    let list = byScene.get(v.of)
    if (!list) {
      list = []
      byScene.set(v.of, list)
    }
    list.push(v)
  }
  return byScene
}

// Deterministic choreography for every scene: content-aware, seed-driven,
// with per-line cant angle and zero consecutive repetition.
export function planSong(record: LookRecord) {
  const profile = songProfile(record)
  const scenes = record?.scenes ?? []
  const byScene = vocalMap(record)
  const plan = []
  let prev = null

  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i]
    const last = scenes[i - 1]
    const next = scenes[i + 1]
    const sv = byScene.get(s.index) || []
    const hasUnder = sv.some((v) => v.kind === 'under')
    const hasAnswer = sv.some((v) => v.kind === 'answer')
    const hasBefore = sv.some((v) => v.kind === 'before')
    const gapBefore = last ? Math.max(0, s.t - last.end) : 1
    const gapAfter = next ? Math.max(0, next.t - s.end) : 1
    const timed = !!s.words?.length
    const held = hasHeldWord(s)
    const shortLine = s.text.length <= 16
    const longLine = s.text.length >= 44
    const r0 = rand(profile.seed, 100 + i * 7)
    const r1 = rand(profile.seed, 101 + i * 7)
    const r2 = rand(profile.seed, 102 + i * 7)
    const r3 = rand(profile.seed, 103 + i * 7)

    const form = s.title ? profile.breakForm : s.hook ? profile.hookForm : profile.verseForm
    const spec = FORM_SPEC[form]

    // Per-form & per-line cant up to ~12 deg (0.21 rad), alternating lean for visual rhythm.
    const formLean = (form % 2 === 0 ? 1 : -1) * Math.sign(profile.baseCant || 1)
    const lineSign = r3 < 0.34 ? -formLean : formLean
    const rawCant = lineSign * (0.085 + r3 * 0.125) * spec.cantScale
    const cant = s.title ? rawCant * 0.55 : lim(rawCant, -0.21, 0.21)

    let arrive
    if (s.title) arrive = r0 > 0.5 ? 'unspool' : 'roll'
    else if (hasBefore) arrive = r0 > 0.45 ? 'roll' : 'unspool'
    else if (s.hook) arrive = r0 < 0.42 ? 'invert' : r0 < 0.76 ? 'roll' : 'unspool'
    else if (gapBefore >= 0.3 && !longLine && r0 < 0.62) arrive = 'deal'
    else if (shortLine && r0 < 0.55) arrive = 'invert'
    else if (gapBefore < 0.12) arrive = r0 < 0.55 ? 'roll' : 'unspool'
    else arrive = ARRIVALS[Math.floor(r0 * ARRIVALS.length)]

    let live
    if (s.title) live = 'ripple'
    else if (held) live = 'stretch'
    else if (s.aside) live = r1 < 0.6 ? 'shear' : 'ripple'
    else if (timed && s.words!.length >= 3 && r1 < 0.62) live = 'push'
    else if (hasUnder) live = 'shear'
    else if (s.hook) live = r1 < 0.5 ? 'ripple' : 'push'
    else live = LIVINGS[Math.floor(r1 * LIVINGS.length)]

    let leave
    if (hasAnswer) leave = r2 < 0.65 ? 'carry' : 'foldout'
    else if (gapAfter < 0.14) leave = r2 < 0.55 ? 'unzip' : 'carry'
    else if (s.hook) leave = r2 < 0.45 ? 'foldout' : r2 < 0.8 ? 'unzip' : 'carry'
    else leave = LEAVINGS[Math.floor(r2 * LEAVINGS.length)]

    if (prev && arrive === prev.arrive) {
      const idx = (ARRIVALS.indexOf(arrive) + 1 + Math.floor(r0 * 3)) % ARRIVALS.length
      arrive = ARRIVALS[idx]
    }
    if (prev && live === prev.live && leave === prev.leave) {
      leave = LEAVINGS[(LEAVINGS.indexOf(leave) + 1) % LEAVINGS.length]
    }
    if (prev && arrive === prev.arrive && live === prev.live && leave === prev.leave) {
      live = LIVINGS[(LIVINGS.indexOf(live) + 1) % LIVINGS.length]
    }

    const entry: Choreography = {
      form,
      arrive,
      live,
      leave,
      cant,
      rollSign: (i % 2 === 0 ? 1 : -1) * profile.rollDir,
      hasUnder,
      hasAnswer,
      hasBefore,
    }
    plan.push(entry)
    prev = entry
  }

  return { profile, plan, byScene }
}

// Continuous morph between adjacent scenes' forms & cant angles, purely from t.
export function morphStateAt(scenes: Scene[], plan: Choreography[], t: number, still: boolean) {
  if (!scenes.length) return { formA: 0, formB: 0, morph: 0, cant: 0 }
  let lo = 0,
    hi = scenes.length
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1
    if (scenes[m].t <= t) lo = m
    else hi = m
  }
  const cur = scenes[lo],
    curPlan = plan[lo]
  if (still) return { formA: curPlan.form, formB: curPlan.form, morph: 0, cant: curPlan.cant }

  const prev = scenes[lo - 1],
    next = scenes[lo + 1]
  // Smoothly blend cant across every scene boundary, and morph form when forms differ.
  if (prev) {
    const prevPlan = plan[lo - 1]
    const gap = Math.max(0, cur.t - prev.end)
    const leadIn = Math.min(0.3, Math.max(0.08, gap * 0.7))
    const settle = prevPlan.form !== curPlan.form ? 0.56 : 0.24
    if (t < cur.t + settle) {
      const u = smooth(clamp((t - (cur.t - leadIn)) / (leadIn + settle)))
      return {
        formA: prevPlan.form,
        formB: curPlan.form,
        morph: prevPlan.form !== curPlan.form ? u : 0,
        cant: mix(prevPlan.cant, curPlan.cant, u),
      }
    }
  }
  if (next) {
    const nextPlan = plan[lo + 1]
    const gap = Math.max(0, next.t - cur.end)
    const leadIn = Math.min(0.3, Math.max(0.08, gap * 0.7))
    const settle = nextPlan.form !== curPlan.form ? 0.56 : 0.24
    if (t > next.t - leadIn) {
      const u = smooth(clamp((t - (next.t - leadIn)) / (leadIn + settle)))
      return {
        formA: curPlan.form,
        formB: nextPlan.form,
        morph: nextPlan.form !== curPlan.form ? u : 0,
        cant: mix(curPlan.cant, nextPlan.cant, u),
      }
    }
  }
  return { formA: curPlan.form, formB: curPlan.form, morph: 0, cant: curPlan.cant }
}
