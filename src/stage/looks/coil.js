// Type as a material wrapped around real 3D form: flat-shaded poster geometry
// where the lead literally IS the canted, curved front row of the turning form.
import { place, ink, letters, rgb, rand, clamp, smooth, mix, out, spring, sustain, screen, isSolid, isJoined, capitals, upright } from './kit.js'
import { FACE, TALL, faceFor } from '../faces.js'

export const context = 'webgl2'

export const FORMS = ['cylinder', 'torus', 'helix', 'flag', 'sphere', 'tunnel', 'fan']
export const ARRIVALS = ['roll', 'unspool', 'invert', 'deal']
export const LIVINGS = ['push', 'stretch', 'ripple', 'shear']
export const LEAVINGS = ['carry', 'unzip', 'foldout']

const CAM_Z = 3.2
const FOV_F = 2.45 // 1 / tan(fovY / 2), ~44 deg vertical FOV
const lim = (v, a, b) => Math.min(b, Math.max(a, v))

// Per-form typographic density & scale-contrast profile:
// rows = base row count, rep = horizontal repeat density,
// micro = 0 (uniform), 1 (interleaved micro-ticker rows), 2 (variable scale)
const FORM_SPEC = [
  { rows: 6.5, rep: 1.55, micro: 0, slit: .08, cantScale: 1.0 },  // 0: tight cylinder (huge cropped macro rows + strong top/bot foreshortening)
  { rows: 10.5, rep: 2.3, micro: 1, slit: .11, cantScale: 1.1 },  // 1: oblique torus (dramatic angle + macro/micro scale contrast)
  { rows: 8.5, rep: 2.2, micro: 1, slit: .13, cantScale: 1.15 },  // 2: helix ribbon (corkscrew with macro/micro coils)
  { rows: 15.0, rep: 3.4, micro: 0, slit: .07, cantScale: .95 },  // 3: rippling flag (dense tiny textile swarm vs giant lead)
  { rows: 11.0, rep: 2.2, micro: 2, slit: .09, cantScale: 1.05 }, // 4: latitude sphere (arched parallels + bold crescent terminator)
  { rows: 14.5, rep: 2.6, micro: 0, slit: .10, cantScale: .45 },  // 5: axial tunnel (straight down axis, lead wrapped across near ring)
  { rows: 7.5, rep: 1.85, micro: 1, slit: .06, cantScale: .85 },  // 6: folded paper fan (hard razor creases + macro/micro rhythm)
]

// Pick 3 distinct sculptural forms and structural traits from the song's seed.
export function songProfile(record) {
  const seed = record?.seed ?? 1
  const order = FORMS.map((_, i) => i)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand(seed, 10 + i) * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const verseForm = order[0]
  const hookForm = order[1]
  const breakForm = order[2]
  const flowDir = rand(seed, 31) > .5 ? 1 : -1
  // Seeded base cant direction and strength (up to ~11.5 deg, varied per form & line).
  const baseCant = (rand(seed, 32) > .5 ? 1 : -1) * (.09 + rand(seed, 36) * .09)
  const densityBias = (rand(seed, 33) - .5) * 2.0
  const slitBias = (rand(seed, 34) - .5) * .03
  const rollDir = rand(seed, 35) > .5 ? 1 : -1
  const pace = lim(record?.pace || 2.4, .7, 6)
  const baseSpeed = lim(2.15 / pace, .5, 2.3)
  return { seed, verseForm, hookForm, breakForm, flowDir, baseCant, densityBias, slitBias, rollDir, baseSpeed }
}

function hasHeldWord(scene) {
  return !!scene.words?.some(w => ((w.release ?? w.end) - w.t) > .58)
}

function vocalMap(record) {
  const byScene = new Map()
  for (const v of record?.vocals ?? []) {
    if (v.of == null) continue
    let list = byScene.get(v.of)
    if (!list) { list = []; byScene.set(v.of, list) }
    list.push(v)
  }
  return byScene
}

// Deterministic choreography for every scene: content-aware, seed-driven,
// with per-line cant angle and zero consecutive repetition.
export function planSong(record) {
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
    const hasUnder = sv.some(v => v.kind === 'under')
    const hasAnswer = sv.some(v => v.kind === 'answer')
    const hasBefore = sv.some(v => v.kind === 'before')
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
    const lineSign = r3 < .34 ? -formLean : formLean
    const rawCant = lineSign * (.085 + r3 * .125) * spec.cantScale
    const cant = s.title ? rawCant * .55 : lim(rawCant, -.21, .21)

    let arrive
    if (s.title) arrive = r0 > .5 ? 'unspool' : 'roll'
    else if (hasBefore) arrive = r0 > .45 ? 'roll' : 'unspool'
    else if (s.hook) arrive = r0 < .42 ? 'invert' : r0 < .76 ? 'roll' : 'unspool'
    else if (gapBefore >= .30 && !longLine && r0 < .62) arrive = 'deal'
    else if (shortLine && r0 < .55) arrive = 'invert'
    else if (gapBefore < .12) arrive = r0 < .55 ? 'roll' : 'unspool'
    else arrive = ARRIVALS[Math.floor(r0 * ARRIVALS.length)]

    let live
    if (s.title) live = 'ripple'
    else if (held) live = 'stretch'
    else if (s.aside) live = r1 < .6 ? 'shear' : 'ripple'
    else if (timed && s.words.length >= 3 && r1 < .62) live = 'push'
    else if (hasUnder) live = 'shear'
    else if (s.hook) live = r1 < .5 ? 'ripple' : 'push'
    else live = LIVINGS[Math.floor(r1 * LIVINGS.length)]

    let leave
    if (hasAnswer) leave = r2 < .65 ? 'carry' : 'foldout'
    else if (gapAfter < .14) leave = r2 < .55 ? 'unzip' : 'carry'
    else if (s.hook) leave = r2 < .45 ? 'foldout' : r2 < .8 ? 'unzip' : 'carry'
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

    const entry = {
      form, arrive, live, leave, cant,
      rollSign: (i % 2 === 0 ? 1 : -1) * profile.rollDir,
      hasUnder, hasAnswer, hasBefore,
    }
    plan.push(entry)
    prev = entry
  }

  return { profile, plan, byScene }
}

// Continuous morph between adjacent scenes' forms & cant angles, purely from t.
export function morphStateAt(scenes, plan, t, still) {
  if (!scenes.length) return { formA: 0, formB: 0, morph: 0, cant: 0 }
  let lo = 0, hi = scenes.length
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1
    if (scenes[m].t <= t) lo = m
    else hi = m
  }
  const cur = scenes[lo], curPlan = plan[lo]
  if (still) return { formA: curPlan.form, formB: curPlan.form, morph: 0, cant: curPlan.cant }

  const prev = scenes[lo - 1], next = scenes[lo + 1]
  // Smoothly blend cant across every scene boundary, and morph form when forms differ.
  if (prev) {
    const prevPlan = plan[lo - 1]
    const gap = Math.max(0, cur.t - prev.end)
    const leadIn = Math.min(.30, Math.max(.08, gap * .7))
    const settle = prevPlan.form !== curPlan.form ? .56 : .24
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
    const leadIn = Math.min(.30, Math.max(.08, gap * .7))
    const settle = nextPlan.form !== curPlan.form ? .56 : .24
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

// Flat 3-colour poster palette from f.ink with guaranteed separation between
// primary ground (g0), primary ink (i0), second ground (g1), and accent.
function paletteFor(inkPairs, colourIndex) {
  const c = colourIndex ?? 0
  const main = inkPairs[c] || inkPairs[0]
  const p1 = inkPairs[(c + 1) % 3] || main
  const p2 = inkPairs[(c + 2) % 3] || main
  const g0 = rgb(main.ground)
  const i0 = rgb(main.type)
  const luma = v => .2126 * v[0] + .7152 * v[1] + .0722 * v[2]
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const l0 = luma(g0)

  const cand1 = rgb(p1.ground), cand2 = rgb(p2.ground)
  const pick2 = dist(cand2, g0) >= dist(cand1, g0)
  const altG = pick2 ? cand2 : cand1
  const thirdG = pick2 ? cand1 : cand2

  let g1, i1, voidBg, accent
  if (l0 > .55) {
    g1 = dist(altG, g0) > .22 ? altG : [g0[0] * .62, g0[1] * .62, g0[2] * .66]
    i1 = luma(g1) > .52 ? [.09, .08, .11] : [.99, .97, .91]
    voidBg = [g1[0] * .52, g1[1] * .52, g1[2] * .56]
    accent = dist(thirdG, i0) > .35 && dist(thirdG, g0) > .18
      ? thirdG
      : [mix(g0[0], g1[0], .55), mix(g0[1], g1[1], .55), mix(g0[2], g1[2], .55)]
  } else {
    g1 = [altG[0] * .44 + .025, altG[1] * .44 + .02, altG[2] * .48 + .035]
    if (dist(g1, g0) < .18) g1 = [g0[0] * .45, g0[1] * .45, g0[2] * .50]
    i1 = [.99, .97, .91]
    voidBg = [g1[0] * .52, g1[1] * .52, g1[2] * .56]
    accent = dist(g1, i0) > .38 ? g1 : [g0[0] * .38, g0[1] * .38, g0[2] * .42]
  }
  return { g0, i0, g1, i1, voidBg, accent }
}

// ---- Shaders ---------------------------------------------------------------

const SURFACE_VS = `
layout(location = 0) in vec2 aUV;

uniform int uFormA, uFormB;
uniform float uMorph, uTime, uAspect, uPhase, uRoll, uWaveAmp, uCant, uFlowDir;
uniform float uFormSpin, uFormTwist, uUnspool, uInvert, uUnzip, uStretch, uHookBoost;

out vec2 vUV;
out vec3 vWorld;
out vec3 vNormal;
out float vDepth;
out float vPleat;
out float vSphereSide;

const float PI = 3.14159265359;

vec3 rotZ(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}
vec3 rotY(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}
vec3 rotX(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}

vec3 evalForm(int form, float u, float v) {
  float sx = max(uAspect, 1.12);
  float sy = max(1.0 / uAspect, 1.0);
  float wave = uWaveAmp;

  if (form == 0) {
    // 0: TIGHT CYLINDER — strong top/bottom foreshortening while cropping cleanly
    //    past all four window edges even when canted up to 12 deg.
    float R = 1.58 * sy;
    float ang = v * PI * .98 + uRoll * .52 + uFormSpin;
    float rip = sin(u * 3.8 - uPhase * 1.4) * .09 * wave;
    float rr = R + rip;
    vec3 p = vec3(u * 3.35 * sx, rr * sin(ang), rr * cos(ang) - R * .46);
    return rotZ(p, uCant);
  }
  if (form == 1) {
    // 1: OBLIQUE INSIDE TORUS — camera inside the curving tube viewed at a
    //    dramatic diagonal angle, sweeping asymmetrically across the frame.
    float Rm = 4.6 * max(sx, sy);
    float rm = 1.88 * max(sy, sx * .85);
    float depth = (v + 1.0) * .5;
    float phi = mix(.28, 1.92, depth);
    float th = -u * PI * 2.0 + uRoll * .42 + uFormSpin * .85;
    float rip = sin(phi * 8.0 + th * 2.0 - uPhase * 1.5) * .11 * wave;
    float dir = uFlowDir;
    float cx = Rm * dir * (1.0 - cos(phi));
    float cz = ${CAM_Z.toFixed(2)} - Rm * sin(phi);
    vec3 radial = vec3(-dir * cos(phi), 0.0, sin(phi));
    vec3 up = vec3(0.0, 1.0, 0.0);
    vec3 p = vec3(cx, 0.0, cz) + (radial * cos(th) + up * sin(th)) * (rm + rip);
    // Strong oblique roll & pitch so the torus curves diagonally across the poster.
    p = rotX(p, .22 * dir);
    return rotZ(p, uCant + .38 * dir);
  }
  if (form == 2) {
    // 2: SCULPTURAL HELIX RIBBON — steep corkscrew coils crossing front over back
    //    with dramatic negative-space cutouts between turns.
    float ang = u * PI * 3.1 + uPhase * .52 * uFlowDir + uFormSpin * .9;
    float twist = ang * .92 + uRoll * .35;
    float rip = sin(u * 5.0 - uPhase * 1.6) * .12 * wave;
    float x = u * 3.2 * sx + .42 * sin(ang);
    float bandY = v * 2.55 * sy;
    float y = bandY * cos(twist) + (.76 * sy + rip) * sin(ang);
    float z = bandY * sin(twist) * .88 + .72 * cos(ang) - 1.38;
    return rotZ(vec3(x, y, z), uCant + .28 * uFlowDir);
  }
  if (form == 3) {
    // 3: RIPPLING FLAG — deep billowing diagonal cloth waves with sharp shadow folds
    //    and a dense swarm of tiny rows contrasting the giant lead.
    float w1 = sin(u * 5.2 - uPhase * 1.8 + v * 2.4 + uFormSpin * 1.4);
    float w2 = cos(u * 2.8 + v * 3.6 - uPhase * 1.2);
    float amp = .74 + .62 * wave;
    float x = u * 3.15 * sx + .18 * w2 * amp;
    float y = v * 2.65 * sy + .22 * w1 * amp;
    float z = (.78 * w1 + .38 * w2) * amp - 1.05;
    return rotZ(vec3(x, y, z), uCant);
  }
  if (form == 4) {
    // 4: ARCHED LATITUDE SPHERE — steep convex globe filling past all four corners
    //    with curved latitude parallels and a bold diagonal crescent terminator.
    float R = 2.55 * max(sx, sy);
    float lat = v * PI * .49 + uFormSpin * .35;
    float lon = u * PI * .72 + uPhase * .16 * uFlowDir;
    float rip = sin(lat * 10.0 - uPhase * 1.5) * .07 * wave;
    float rr = R + rip;
    vec3 p = vec3(rr * cos(lat) * sin(lon), rr * sin(lat), rr * cos(lat) * cos(lon) - R * .54);
    p = rotX(p, .42 * uFlowDir + sin(uTime * .25) * .05);
    p = rotY(p, -.26 * uFlowDir);
    return rotZ(p, uCant);
  }
  if (form == 5) {
    // 5: AXIAL TUNNEL — looking straight down the central concentric vortex axis
    //    with tiny telescoping rings plunging deep behind the near-ring lead.
    float th = -u * PI * 2.0 + uPhase * .26 * uFlowDir + uFormSpin * .65;
    float depth = (v + 1.0) * .5;
    float R = mix(2.55 * max(sx, sy), .24, pow(depth, .68));
    float swayX = sin(depth * 3.0 - uPhase * 1.0) * (.10 + .14 * wave) * depth;
    float swayY = cos(depth * 2.6 - uPhase * .85) * (.08 + .12 * wave) * depth;
    float z = .35 - depth * 6.8;
    return rotZ(vec3(R * cos(th) + swayX, R * sin(th) + swayY, z), uCant * .5);
  }
  // 6: FOLDED PAPER FAN — 7 razor-sharp radial accordion pleats (exact on 140 grid cols)
  //    flaring outward like a graphic paper fan with hard alternating facet colours.
  float pleats = 7.0;
  float pf = fract((u * .5 + .5) * pleats);
  float tri = 1.0 - abs(pf * 2.0 - 1.0);
  float splay = mix(.78, 1.28, (v + 1.0) * .5);
  float x = u * 3.15 * sx * splay;
  float y = v * 2.70 * sy + (tri - .5) * .18 * uFlowDir;
  float foldDepth = 1.28 + .58 * wave + .22 * sin(uPhase * 1.3);
  float z = (tri - .5) * foldDepth - .98;
  vec3 p = rotX(vec3(x, y, z), .10 * uFormSpin);
  return rotZ(p, uCant);
}

vec3 evalSurface(float u, float v) {
  float vv = v * mix(1.0, .12, uUnspool);
  float split = sign(v + 1e-4) * uUnzip * .52;
  vec3 a = evalForm(uFormA, u, vv);
  vec3 b = uFormA == uFormB ? a : evalForm(uFormB, u, vv);
  vec3 p = mix(a, b, uMorph);

  // Clean depth ordering during cross-form morphs to prevent z-fighting.
  if (uMorph > .01 && uMorph < .99) {
    float midM = sin(uMorph * PI);
    p.z -= midM * .28 * (abs(u) * .5 + abs(v) * .5);
  }

  // Whole-form inside-out flip on invert arrival.
  if (uInvert > .001) {
    float ang = uInvert * PI;
    float c = cos(ang), s = sin(ang);
    float zc = p.z + 1.05;
    p = vec3(p.x, p.y * c - zc * s * .62, p.y * s * .62 + zc * c - 1.05);
  }

  // Whole-form untwist on helix deal arrival.
  if (abs(uFormTwist) > .001) {
    p = rotZ(p, uFormTwist * .35);
    p = rotY(p, uFormTwist * .45);
  }

  // Whole-form unzip peel along the canted baseline.
  if (uUnzip > .001) {
    p.y += split * 1.55;
    p.z -= uUnzip * .82;
  }

  p.x *= 1.0 + uStretch * .22;
  p.xy *= 1.0 + uHookBoost * .06;
  return p;
}

void main() {
  float u = aUV.x * 2.0 - 1.0;
  float v = aUV.y * 2.0 - 1.0;
  vec3 pos = evalSurface(u, v);

  float eps = .008;
  vec3 pu = evalSurface(min(1.0, u + eps), v) - evalSurface(max(-1.0, u - eps), v);
  vec3 pv = evalSurface(u, min(1.0, v + eps)) - evalSurface(u, max(-1.0, v - eps));
  vec3 n = normalize(cross(pu, pv) + vec3(0.0, 0.0, 1e-5));

  float pf = fract((u * .5 + .5) * 7.0);
  vPleat = step(.5, pf);
  vSphereSide = u * uFlowDir + v * .45;

  vUV = aUV;
  vWorld = pos;
  vNormal = n;
  vDepth = clamp((.55 - pos.z) / 4.4, 0.0, 1.0);

  vec3 view = pos - vec3(0.0, 0.0, ${CAM_Z.toFixed(2)});
  float z = -view.z;
  vec2 ndc = vec2(view.x * ${FOV_F.toFixed(2)} / uAspect, view.y * ${FOV_F.toFixed(2)}) / max(.15, z);
  float clipZ = (z - .15) / (12.0 - .15) * 2.0 - 1.0;
  gl_Position = vec4(ndc, clipZ, 1.0);
}
`

const SURFACE_FS = `
in vec2 vUV;
in vec3 vWorld;
in vec3 vNormal;
in float vDepth;
in float vPleat;
in float vSphereSide;

uniform sampler2D uCopyTex;
uniform sampler2D uUnderTex;
uniform vec3 uGround0, uInk0, uGround1, uInk1;
uniform float uRows, uRepeats, uScrollU, uScrollV, uSlit, uFlowDir;
uniform float uCopyDensity, uHasUnder, uUnderAlpha, uShear, uStretch, uPhase;
uniform float uFanWeight, uTunnelWeight, uSphereWeight, uMicroMode;

out vec4 outColor;

void main() {
  // Variable row scale: some forms pack dense tiny rows, others crop huge macro rows,
  // and mixed forms interleave tiny micro-ticker rows directly beside giant rows.
  float rowCoord = vUV.y * uRows + uScrollV;
  float rowIdx = floor(rowCoord);
  float rowFrac = fract(rowCoord);

  float slitHalf = uSlit * .5;
  if (rowFrac < slitHalf || rowFrac > 1.0 - slitHalf) discard;
  float bandV = (rowFrac - slitHalf) / max(.01, 1.0 - uSlit);

  // Interleaved micro-row scale contrast on selected forms (torus, helix, fan, sphere).
  float isMicro = 0.0;
  float repMult = 1.0;
  if (uMicroMode > .5 && uMicroMode < 1.5) {
    // Every 3rd row splits into 2 crisp micro-ticker rows right next to giant rows.
    if (mod(abs(rowIdx), 3.0) > 1.5 && uHasUnder < .5) {
      isMicro = 1.0;
      float sub = bandV * 2.0;
      float subFrac = fract(sub);
      if (subFrac < .06 || subFrac > .94) discard;
      bandV = (subFrac - .06) / .88;
      repMult = 2.35;
      rowIdx = rowIdx * 2.0 + floor(sub);
    }
  } else if (uMicroMode >= 1.5) {
    // Sphere latitude scale contrast: outer latitudes compress into denser fine rows.
    float latAbs = abs(vUV.y * 2.0 - 1.0);
    if (latAbs > .42 && uHasUnder < .5) {
      isMicro = 1.0;
      float sub = bandV * 2.0;
      bandV = fract(sub);
      repMult = 2.1;
    }
  }

  float odd = mod(abs(rowIdx), 2.0);
  float isUnderRow = uHasUnder * odd;

  // Under voice runs strictly the opposite way between the lead's copy rows.
  float dir = isUnderRow > .5 ? -uFlowDir : uFlowDir * (1.0 - 2.0 * odd * uShear);
  float rowOffset = fract(rowIdx * .37) * .65;
  float stretchScale = 1.0 / (1.0 + uStretch * .42);
  float uCoord = vUV.x * uRepeats * repMult * stretchScale + uScrollU * dir * (isMicro > .5 ? 1.45 : 1.0) + rowOffset;
  uCoord += (odd * 2.0 - 1.0) * sin(uPhase * 1.4) * .08 * uShear;

  vec2 texUV = vec2(uCoord, bandV);
  float mask = isUnderRow > .5 ? texture(uUnderTex, texUV).a : texture(uCopyTex, texUV).a;

  // Hard-edged flat shading: zero smooth gradients, pure flat ground0 vs ground1.
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  float facing = dot(N, normalize(vec3(.34 * uFlowDir, .22, 1.0)));
  float fw = max(fwidth(facing), .015);
  float frontFace = gl_FrontFacing ? smoothstep(.24 - fw, .24 + fw, facing) : 0.0;

  // Form-specific unmistakable flat graphic colour planes:
  // 1) Folded paper fan: razor-sharp alternating facets right on the 7 creases.
  if (uFanWeight > .4) {
    float fwp = max(fwidth(vPleat), .01);
    float fanSide = gl_FrontFacing ? smoothstep(.5 - fwp, .5 + fwp, vPleat) : 0.0;
    frontFace = mix(frontFace, fanSide, smoothstep(.4, .85, uFanWeight));
  }
  // 2) Axial tunnel: alternating concentric ground0 / ground1 depth rings.
  if (uTunnelWeight > .4) {
    float ringAlt = mod(abs(floor(rowCoord)), 2.0);
    frontFace = mix(frontFace, ringAlt, smoothstep(.4, .85, uTunnelWeight));
  }
  // 3) Latitude sphere: crisp curved diagonal crescent terminator.
  if (uSphereWeight > .4) {
    float fws = max(fwidth(vSphereSide), .015);
    float term = smoothstep(.18 - fws, .18 + fws, vSphereSide);
    frontFace = mix(frontFace, term, smoothstep(.4, .85, uSphereWeight));
  }

  vec3 paper = mix(uGround1, uGround0, frontFace);
  vec3 inkCol = mix(uInk1, uInk0, frontFace);

  // Depth shown ONLY by discrete flat ink density steps (no blur, no gradient).
  float depthTier = vDepth < .34 ? 1.0 : (vDepth < .66 ? .74 : .52);
  float density = isUnderRow > .5
    ? mix(uCopyDensity, .88, uUnderAlpha) * (frontFace > .5 ? 1.0 : .74)
    : uCopyDensity * depthTier * (isMicro > .5 ? 1.15 : 1.0) * (frontFace > .5 ? 1.0 : .82);

  vec3 col = mix(paper, inkCol, clamp(mask * density, 0.0, 1.0));
  outColor = vec4(col, 1.0);
}
`

// Hero lead shader: NO ruled slab — renders the lead directly on the front row
// of the turning form, matching its cant angle, gentle surface bow/pleat/arch,
// and whole-form arrival spin.
const HERO_VS = `
layout(location = 0) in vec2 aPos;

uniform vec4 uRect;      // world (x0, y0, w, h) at z = 0 plane
uniform vec4 uUVRect;    // texture (u0, v0, du, dv)
uniform vec2 uCenter;    // group pivot (world x, y)
uniform float uAspect;
uniform float uZOffset;
uniform float uCant;     // matches form's own cant angle (up to ~12 deg)
uniform int uBowKind;    // 0 cyl, 1 torus, 2 helix, 3 flag, 4 sphere, 5 tunnel, 6 fan
uniform float uBowAmt;   // subtle surface curvature so lead belongs to the form
uniform float uPhase;
uniform float uFlowDir;
uniform float uRollAng;  // drum roll angle around X (rad)
uniform float uRollR;    // drum roll radius
uniform float uTurnX;    // tilt away angle (answer / invert)
uniform float uTurnY;    // horizontal fold / helix deal angle
uniform float uTurnZ;    // extra Z twist
uniform vec2 uSlide;     // extra world translation (dx, dy)
uniform vec2 uScale;     // piece local scale (sx, sy)
uniform float uUnzipDir; // +1 top half, -1 bottom half, 0 none
uniform float uUnzipAmt; // 0..1 unzip peel

out vec2 vUV;
out vec2 vLocal;
out float vFoldShade;

const float PI = 3.14159265359;

void main() {
  vLocal = aPos;
  vUV = uUVRect.xy + aPos * uUVRect.zw;

  vec2 pc = uRect.xy + uRect.zw * .5;
  vec2 p2 = pc + (aPos - .5) * uRect.zw * uScale;
  vec3 p = vec3(p2 - uCenter, 0.0);

  // Gentle form-native 3D curvature so the lead IS the front row of the turning form,
  // while keeping every glyph crisp and instantly legible.
  float halfW = max(.8, ${CAM_Z.toFixed(2)} / ${FOV_F.toFixed(2)} * uAspect);
  float nx = clamp(p.x / halfW, -1.3, 1.3);
  vFoldShade = 0.0;

  if (uBowAmt > .001) {
    if (uBowKind == 0) {
      // Tight cylinder: gentle vertical drum bow matching cylinder curvature.
      float r = 1.95;
      float a = clamp(p.y / r, -.55, .55);
      p.y = r * sin(a);
      p.z += (r * cos(a) - r) * uBowAmt;
    } else if (uBowKind == 1) {
      // Oblique torus: sweeping horizontal arc bow.
      p.z -= (nx * nx) * .22 * uBowAmt;
      p.y += (nx * nx) * .06 * uFlowDir * uBowAmt;
    } else if (uBowKind == 2) {
      // Helix ribbon: gentle helical twist across X.
      p.z += sin(nx * 1.9) * .16 * uFlowDir * uBowAmt;
      p.y += sin(nx * 1.5) * .05 * uBowAmt;
    } else if (uBowKind == 3) {
      // Rippling flag: subtle cloth wave in phase with the flag surface.
      float w = sin(nx * 3.1 - uPhase * 1.6);
      p.z += w * .15 * uBowAmt;
      p.y += w * .045 * uBowAmt;
    } else if (uBowKind == 4) {
      // Latitude sphere: gentle globe arch across latitude parallel.
      p.z -= (nx * nx) * .26 * uBowAmt;
      p.y -= (nx * nx) * .075 * uBowAmt;
    } else if (uBowKind == 5) {
      // Axial tunnel: lead wraps gently across the sweeping near ring arch!
      p.y -= (nx * nx) * .115 * uBowAmt;
      p.z -= (nx * nx) * .28 * uBowAmt;
    } else if (uBowKind == 6) {
      // Folded paper fan: crisp subtle origami Z-pleats aligned with the 7 fan folds!
      float pf = fract((nx * .5 + .5) * 3.5);
      float tri = 1.0 - abs(pf * 2.0 - 1.0);
      p.z += (tri - .5) * .26 * uBowAmt;
      vFoldShade = step(.5, pf) * uBowAmt;
    }
  }

  // Unzip peel along horizontal baseline.
  if (abs(uUnzipDir) > .5 && uUnzipAmt > .001) {
    float a = uUnzipAmt * 1.15 * uUnzipDir;
    float c = cos(a), s = sin(a);
    p.y += uUnzipDir * uUnzipAmt * .42;
    p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c - uUnzipAmt * .55);
  }

  // Drum roll around horizontal cylinder axis.
  if (abs(uRollAng) > .0005) {
    float r = max(.55, uRollR);
    float ang = uRollAng + p.y / r;
    p.y = r * sin(ang);
    p.z += r * cos(ang) - r;
  }

  // 3D rotations around pivot (helix deal, invert, foldout, answer turn-away).
  if (abs(uTurnY) > .0005) {
    float c = cos(uTurnY), s = sin(uTurnY);
    p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  }
  if (abs(uTurnX) > .0005) {
    float c = cos(uTurnX), s = sin(uTurnX);
    p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
  }

  // Follow the form's own cant angle + any extra helix Z twist.
  float zAng = uCant + uTurnZ;
  if (abs(zAng) > .0005) {
    float c = cos(zAng), s = sin(zAng);
    p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
  }

  p.xy += uCenter + uSlide;
  p.z += uZOffset;

  vec3 view = p - vec3(0.0, 0.0, ${CAM_Z.toFixed(2)});
  float z = -view.z;
  vec2 ndc = vec2(view.x * ${FOV_F.toFixed(2)} / uAspect, view.y * ${FOV_F.toFixed(2)}) / max(.15, z);
  float clipZ = (z - .15) / (12.0 - .15) * 2.0 - 1.0;
  gl_Position = vec4(ndc, clipZ, 1.0);
}
`

const HERO_FS = `
in vec2 vUV;
in vec2 vLocal;
in float vFoldShade;

uniform sampler2D uTex;
uniform int uMode;       // 0 = seamless form-row backing (no rules!), 1 = crisp glyph mask
uniform vec3 uColor;
uniform vec3 uAltColor;
uniform float uAlpha;

out vec4 outColor;

void main() {
  if (uMode == 0) {
    // Seamless front row of the form — zero ruled lines, pure flat ground0.
    // On folded paper fan, inherit crisp subtle crease contrast on alternate facets.
    vec3 col = vFoldShade > .5 ? mix(uColor, uAltColor, .12) : uColor;
    outColor = vec4(col, uAlpha);
    return;
  }

  float mask = texture(uTex, vUV).a * uAlpha;
  if (mask < .01) discard;
  outColor = vec4(uColor, mask);
}
`

// ---- Geometry Helpers ------------------------------------------------------

function makeGrid(gl, cols, rows) {
  const verts = new Float32Array((cols + 1) * (rows + 1) * 2)
  let k = 0
  for (let r = 0; r <= rows; r++) {
    const v = r / rows
    for (let c = 0; c <= cols; c++) {
      verts[k++] = c / cols
      verts[k++] = v
    }
  }
  const indices = new Uint32Array(cols * rows * 6)
  let t = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i0 = r * (cols + 1) + c
      const i1 = i0 + 1
      const i2 = i0 + cols + 1
      const i3 = i2 + 1
      indices[t++] = i0; indices[t++] = i1; indices[t++] = i2
      indices[t++] = i1; indices[t++] = i3; indices[t++] = i2
    }
  }
  const vao = gl.createVertexArray()
  const vbo = gl.createBuffer()
  const ibo = gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  return {
    vao, vbo, ibo, count: indices.length,
    draw() {
      gl.bindVertexArray(vao)
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0)
    },
    free() {
      gl.deleteVertexArray(vao)
      gl.deleteBuffer(vbo)
      gl.deleteBuffer(ibo)
    },
  }
}

// ---- Typography Rasterization ----------------------------------------------

// Build a seamless repeating single-row marquee mask for 3D wrapped copies.
function rasterCopyStrip(text, { hollow = false, romaji = '' } = {}) {
  const h = 256
  const raw = (text || '').trim()
  if (!raw) return new OffscreenCanvas(64, h)
  const cj = isSolid(raw)
  const display = cj ? upright(raw) : capitals(raw)
  const sep = cj ? '・' : '/'
  const weight = cj ? 900 : 400
  const face = cj ? FACE : TALL
  let size = cj ? 142 : 178

  const ruler = new OffscreenCanvas(16, 16).getContext('2d')
  ruler.font = `${weight} ${size}px ${face}`
  ruler.letterSpacing = isJoined(raw) ? '0px' : cj ? '2px' : '3px'
  let textW = Math.max(40, ruler.measureText(display).width)
  let sepW = Math.max(24, ruler.measureText(sep).width)
  const minPad = Math.max(44, size * .34)

  const w = textW + sepW + minPad * 2 > 1880 ? 4096 : 2048
  const maxSlot = w * .92
  if (textW + sepW + minPad * 2 > maxSlot) {
    const shrink = maxSlot / (textW + sepW + minPad * 2)
    size = Math.max(82, Math.floor(size * shrink))
    ruler.font = `${weight} ${size}px ${face}`
    textW = Math.max(40, ruler.measureText(display).width)
    sepW = Math.max(20, ruler.measureText(sep).width)
  }

  const minUnit = textW + sepW + minPad * 2
  const reps = Math.max(1, Math.floor(w / minUnit))
  const slotW = w / reps
  const gapTotal = Math.max(sepW + 24, slotW - textW)
  const scaleX = slotW < textW + sepW + 16 ? slotW / (textW + sepW + 32) : 1

  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')
  ctx.font = `${weight} ${size}px ${face}`
  ctx.letterSpacing = isJoined(raw) ? '0px' : cj ? '2px' : '3px'
  const metrics = ctx.measureText(display)
  const asc = metrics.actualBoundingBoxAscent || size * .78
  const desc = metrics.actualBoundingBoxDescent || size * .18
  const baseY = h * .5 + (asc - desc) * .5

  ctx.save()
  ctx.scale(scaleX, 1)
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  ctx.lineJoin = 'round'
  const step = slotW / scaleX
  const sepX = textW + (gapTotal / scaleX - sepW) * .5
  const paintPass = fn => {
    for (let i = 0; i < reps; i++) {
      const ox = i * step
      fn(display, ox, baseY)
      fn(sep, ox + sepX, baseY)
    }
  }
  if (hollow) {
    ctx.lineWidth = Math.max(6, 9 / Math.sqrt(scaleX))
    paintPass((s, x, y) => ctx.strokeText(s, x, y))
    ctx.globalCompositeOperation = 'destination-out'
    paintPass((s, x, y) => ctx.fillText(s, x, y))
  } else {
    paintPass((s, x, y) => ctx.fillText(s, x, y))
  }
  ctx.restore()

  if (romaji?.trim() && !hollow) {
    ctx.font = `600 30px ${faceFor(romaji)}`
    ctx.fillStyle = '#ffffff'
    const ru = romaji.trim().toUpperCase()
    const rw = Math.max(40, ctx.measureText(ru).width)
    const rReps = Math.max(1, Math.floor(w / (rw + 70)))
    const rSlot = w / rReps
    ctx.save()
    ctx.globalAlpha = .72
    for (let i = 0; i < rReps; i++) {
      ctx.fillText(ru, i * rSlot, h - 14)
      ctx.fillText('·', i * rSlot + rw + (rSlot - rw) * .45, h - 14)
    }
    ctx.restore()
  }
  return canvas
}

// Monumental hero lead framing: short lines take 50–68% of box height and run
// across the full width of the window; long lines pack cleanly over 2–3 rows.
function heroBoxFor(line, box, aspect) {
  const len = line.text?.length || 0
  const long = len > 40
  const short = len <= 16
  const hasReading = !!line.romaji?.trim()
  const hook = !!line.hook && !line.aside
  const portrait = aspect < .95

  let hFrac = line.title ? .52 : hook ? .68 : short ? .64 : .58
  if (long) hFrac = Math.max(hFrac, .72)
  else if (hasReading && !line.title) hFrac = Math.max(hFrac, .60)
  if (portrait) hFrac = Math.min(hFrac, long ? .58 : .48)

  const wFrac = portrait ? .96 : .98
  const w = box.w * wFrac
  const h = box.h * hFrac
  return {
    x: box.x + (box.w - w) * .5,
    y: box.y + (box.h - h) * .5,
    w, h,
  }
}

// Rasterize a lead line or second voice once at native pixel resolution, and
// compute non-overlapping piece/letter bounding boxes for per-word/letter 3D motion.
function rasterHero(line, box, dpr, { voice = 1, hollow = false, style = 'press', splitLetters = false } = {}) {
  const pad = Math.ceil(Math.max(18, 22 * dpr))
  const tw = Math.max(64, Math.ceil(box.w + pad * 2))
  const th = Math.max(64, Math.ceil(box.h + pad * 2))
  const canvas = new OffscreenCanvas(tw, th)
  const ctx = canvas.getContext('2d')
  const localBox = { x: pad, y: pad, w: box.w, h: box.h }
  const set = place(ctx, line, localBox, { voice, style, align: .5 })

  const outline = hollow ? Math.max(2, (voice === 2 ? 2.8 : 3.6) * dpr) : 0
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#ffffff'
  for (const p of set.pieces) ink(ctx, p, outline)
  for (const p of set.reading) ink(ctx, p)

  const rows = new Map()
  for (const p of set.pieces) {
    let list = rows.get(p.row)
    if (!list) { list = []; rows.set(p.row, list) }
    list.push(p)
  }
  const rowKeys = [...rows.keys()].sort((a, b) => a - b)
  const rowBounds = new Map()
  for (const r of rowKeys) {
    const list = rows.get(r)
    const top = Math.min(...list.map(p => p.y - p.top))
    const bot = Math.max(...list.map(p => p.y + (p.bottom ?? 0) * p.sy))
    rowBounds.set(r, { top, bot })
  }

  const slices = []
  const strokePad = outline + 4 * dpr
  const totalChars = set.pieces.reduce((n, p) => n + p.text.length, 0)
  const doLetters = splitLetters && totalChars <= 34

  rowKeys.forEach((rk, rIdx) => {
    const list = rows.get(rk).slice().sort((a, b) => a.x - b.x)
    const rb = rowBounds.get(rk)
    const prevRb = rIdx > 0 ? rowBounds.get(rowKeys[rIdx - 1]) : null
    const nextRb = rIdx < rowKeys.length - 1 ? rowBounds.get(rowKeys[rIdx + 1]) : null
    const y0 = Math.max(0, prevRb ? (prevRb.bot + rb.top) * .5 : rb.top - strokePad - 6)
    const y1 = Math.min(th, nextRb ? (rb.bot + nextRb.top) * .5 : rb.bot + strokePad + 6)

    const items = []
    if (doLetters) {
      for (const p of list) {
        const ls = letters(ctx, p)
        if (ls.length) {
          for (const ch of ls) items.push({ ...ch, word: p.word, onset: p.onset, release: p.release, row: p.row })
        } else items.push(p)
      }
      items.sort((a, b) => a.x - b.x)
    } else {
      items.push(...list)
    }

    for (let i = 0; i < items.length; i++) {
      const p = items[i]
      const prev = items[i - 1], next = items[i + 1]
      const leftEdge = prev ? (prev.x + prev.w + p.x) * .5 : p.x - strokePad - 6
      const rightEdge = next ? (p.x + p.w + next.x) * .5 : p.x + p.w + strokePad + 6
      const x0 = lim(leftEdge, 0, tw)
      const x1 = lim(rightEdge, x0 + 1, tw)
      slices.push({
        x0, y0, x1, y1,
        u0: x0 / tw, u1: x1 / tw,
        v0: 1 - y1 / th, v1: 1 - y0 / th,
        onset: p.onset ?? line.t,
        word: p.word,
        row: p.row,
        idx: slices.length,
      })
    }
  })

  if (set.reading.length) {
    const lastRow = rowKeys.length ? rowBounds.get(rowKeys.at(-1)) : null
    const rx0 = Math.max(0, Math.min(...set.reading.map(p => p.x)) - strokePad - 6)
    const rx1 = Math.min(tw, Math.max(...set.reading.map(p => p.x + p.w)) + strokePad + 6)
    const rTop = Math.min(...set.reading.map(p => p.y - p.top))
    const rBot = Math.max(...set.reading.map(p => p.y + (p.bottom ?? 0) * p.sy))
    const ry0 = Math.max(0, lastRow ? Math.max((lastRow.bot + rTop) * .5, rTop - strokePad - 4) : rTop - strokePad - 4)
    const ry1 = Math.min(th, rBot + strokePad + 6)
    slices.push({
      x0: rx0, y0: ry0, x1: rx1, y1: ry1,
      u0: rx0 / tw, u1: rx1 / tw,
      v0: 1 - ry1 / th, v1: 1 - ry0 / th,
      onset: line.t,
      word: null,
      row: rowKeys.length,
      reading: true,
      idx: slices.length,
    })
  }

  const minY = slices.length ? Math.min(...slices.map(s => s.y0)) : pad
  const maxY = slices.length ? Math.max(...slices.map(s => s.y1)) : th - pad
  const minX = slices.length ? Math.min(...slices.map(s => s.x0)) : pad
  const maxX = slices.length ? Math.max(...slices.map(s => s.x1)) : tw - pad

  return {
    canvas, tw, th, pad, box,
    slices,
    bounds: { x0: minX, y0: minY, x1: maxX, y1: maxY },
    timed: !!line.words?.length,
  }
}

// Clamp desired cant so the rotated corners of the giant lead stay inside f.box.
function safeCantFor(desired, hero, box) {
  if (Math.abs(desired) < .002) return 0
  const inkW = Math.max(1, hero.bounds.x1 - hero.bounds.x0)
  const inkH = Math.max(1, hero.bounds.y1 - hero.bounds.y0)
  // Leave a small breathing margin inside f.box so rotated corners never clip.
  const roomY = Math.max(6, box.h * .50 - inkH * .5)
  const maxSin = lim(roomY / Math.max(1, inkW * .5), .055, .21)
  return Math.sign(desired) * Math.min(Math.abs(desired), Math.asin(maxSin))
}

// ---- Look Implementation ---------------------------------------------------

export function open(canvas) {
  const scr = screen(canvas, { antialias: true, depth: true })
  const { gl } = scr
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_TEXTURE_FILTER_ANISOTROPIC')
  const maxAniso = aniso ? Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1

  const drawSurface = scr.program(SURFACE_FS, SURFACE_VS)
  const drawHero = scr.program(HERO_FS, HERO_VS)

  // 140 columns = 7 * 20 so folded paper fan creases land exactly on vertex columns.
  const surfMesh = makeGrid(gl, 140, 72)
  // Subdivided front-row mesh (56x10) so the lead bends smoothly with cylinder/tunnel/fan/flag curvature.
  const bandMesh = makeGrid(gl, 56, 10)
  const pieceMesh = makeGrid(gl, 8, 4)

  let songData = null
  let sizeKey = ''
  const cache = new Map()
  const blankTex = scr.texture(4, 4, { format: 'rgba8', wrap: 'repeat', data: new Uint8Array(64) })

  function uploadMipTex(tex, source) {
    tex.from(source)
    gl.activeTexture(gl.TEXTURE15)
    gl.bindTexture(gl.TEXTURE_2D, tex.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso)
  }

  function clearCache() {
    for (const entry of cache.values()) {
      entry.copyTex?.free()
      entry.leadTex?.free()
    }
    cache.clear()
  }

  function getCached(key, build) {
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      return hit
    }
    const created = build()
    cache.set(key, created)
    if (cache.size > 10) {
      const oldestKey = cache.keys().next().value
      const old = cache.get(oldestKey)
      old.copyTex?.free()
      old.leadTex?.free()
      cache.delete(oldestKey)
    }
    return created
  }

  function sceneAssets(scene, choreo, f) {
    const key = `s:${scene.index}:${choreo.arrive === 'deal' ? 1 : 0}:${sizeKey}`
    return getCached(key, () => {
      const aspect = f.w / Math.max(1, f.h)
      const hbox = heroBoxFor(scene, f.box, aspect)
      // Use tall condensed press lockups for huge DIA presence; orbit on wide single-word hooks.
      const style = scene.text.length <= 8 ? 'orbit' : 'press'
      const hero = rasterHero(scene, hbox, f.dpr, {
        voice: 1,
        hollow: !!scene.aside,
        style,
        splitLetters: choreo.arrive === 'deal',
      })
      const leadTex = scr.texture(hero.tw, hero.th, { format: 'rgba8', filter: 'linear', wrap: 'clamp' })
      leadTex.from(hero.canvas)

      const copyCanvas = rasterCopyStrip(scene.text, { hollow: !!scene.aside, romaji: scene.romaji })
      const copyTex = scr.texture(copyCanvas.width, copyCanvas.height, { format: 'rgba8', filter: 'linear', wrap: 'repeat' })
      uploadMipTex(copyTex, copyCanvas)

      return { hero, leadTex, copyTex, copyScale: copyCanvas.width > 2048 ? .52 : 1 }
    })
  }

  function vocalAssets(v, f) {
    const key = `v:${v.kind}:${v.t.toFixed(3)}:${sizeKey}`
    return getCached(key, () => {
      if (v.kind === 'under') {
        const strip = rasterCopyStrip(v.text, { hollow: true })
        const copyTex = scr.texture(strip.width, strip.height, { format: 'rgba8', filter: 'linear', wrap: 'repeat' })
        uploadMipTex(copyTex, strip)
        return { copyTex }
      }
      const hFrac = v.kind === 'answer' ? .38 : .50
      const box = {
        x: f.box.x + f.box.w * .04,
        y: v.kind === 'answer'
          ? f.box.y + f.box.h * .56
          : f.box.y + f.box.h * (.5 - hFrac * .5),
        w: f.box.w * .92,
        h: f.box.h * hFrac,
      }
      const hero = rasterHero(v, box, f.dpr, { voice: 2, hollow: true, style: 'orbit' })
      const leadTex = scr.texture(hero.tw, hero.th, { format: 'rgba8', filter: 'linear', wrap: 'clamp' })
      leadTex.from(hero.canvas)
      return { hero, leadTex }
    })
  }

  function pxToWorld(px, py, w, h) {
    const aspect = w / Math.max(1, h)
    const halfH = CAM_Z / FOV_F
    const halfW = halfH * aspect
    return [
      ((px / w) * 2 - 1) * halfW,
      (1 - (py / h) * 2) * halfH,
    ]
  }

  function rectToWorld(x0, y0, x1, y1, w, h) {
    const [wx0, wyTop] = pxToWorld(x0, y0, w, h)
    const [wx1, wyBot] = pxToWorld(x1, y1, w, h)
    return [wx0, wyBot, wx1 - wx0, wyTop - wyBot]
  }

  // Render the lead directly as the canted, bowed front row of the turning 3D form.
  function renderHeroLine(assets, scene, choreo, f, pal, {
    arriveU = 1,
    leaveU = 0,
    answerU = 0,
    pushDownY = 0,
    alphaScale = 1,
    cant = 0,
    bowKind = 0,
    phase = 0,
    flowDir = 1,
    isSecondary = false,
    secondaryGround = null,
    secondaryInk = null,
  } = {}) {
    const { hero, leadTex } = assets
    const { w, h, t, still } = f
    const aspect = w / Math.max(1, h)
    const halfH = CAM_Z / FOV_F

    const originX = hero.box.x - hero.pad
    const originY = hero.box.y - hero.pad
    const bTop = originY + hero.bounds.y0
    const bBot = originY + hero.bounds.y1
    // Tight vertical hug so copy rows above & below pack right up against the lead!
    const bandPadY = Math.max(6 * f.dpr, (bBot - bTop) * .045)

    // Wide seamless front-row strip extending past rotated viewport corners.
    const beltRect = rectToWorld(-w * .36, bTop - bandPadY, w * 1.36, bBot + bandPadY, w, h)
    const centerX = 0
    const centerY = beltRect[1] + beltRect[3] * .5

    const arrive = still ? 1 : clamp(arriveU)
    const leave = still ? 0 : clamp(leaveU)
    const invArr = 1 - arrive
    const bandAlpha = alphaScale > .01 ? 1.0 : 0.0
    if (bandAlpha <= .01 || leave >= .98) return

    let rollAng = 0, rollR = 1.25, turnX = 0, turnY = 0, slideX = 0, slideY = pushDownY, zOff = 0
    let scaleX = 1, scaleY = 1, unzipAmt = 0
    const dir = choreo.rollSign || 1

    if (!still && invArr > .001) {
      if (choreo.arrive === 'roll') {
        // Whole drum spins the lead rapidly from below/above and stops dead with overshoot!
        const sp = spring(arrive, .44)
        rollAng = (1 - sp) * 1.75 * dir
        rollR = 1.24
        zOff = -.18 * (1 - clamp(sp))
      } else if (choreo.arrive === 'unspool') {
        const sp = spring(arrive, .36)
        scaleX = mix(1.26, 1.0, sp)
        scaleY = mix(.72, 1.0, sp)
        slideX = (1 - sp) * .68 * dir
      } else if (choreo.arrive === 'invert') {
        const sp = spring(arrive, .36)
        turnX = (1 - sp) * 1.62 * dir
        zOff = -.24 * (1 - clamp(sp))
      } else if (choreo.arrive === 'deal') {
        const e = out(arrive)
        scaleY = mix(.38, 1.0, e)
      }
    }

    if (!still && leave > .001) {
      const lv = smooth(leave)
      if (choreo.leave === 'carry') {
        rollAng += -lv * 1.85 * dir
        rollR = 1.24
        zOff -= lv * .68
      } else if (choreo.leave === 'unzip') {
        unzipAmt = lv
        zOff -= lv * .25
      } else if (choreo.leave === 'foldout') {
        turnY += lv * 1.62 * dir
        zOff -= lv * .65
      }
    }

    // When `answer` arrives, turn/lift the lead upward along the form's own slope to open a clean gap.
    if (answerU > .001) {
      const au = still ? 1 : smooth(answerU)
      if (!still) turnX -= au * .42
      slideY += au * halfH * .42
      zOff -= au * .26
      scaleX *= mix(1, .68, au)
      scaleY *= mix(1, .68, au)
    }

    const bandBg = secondaryGround || pal.g0
    const bandInk = secondaryInk || pal.i0
    const bowAmt = isSecondary ? .45 : (still ? .65 : 1.0)
    const useCant = isSecondary ? cant * .85 : safeCantFor(cant, hero, f.box)

    // 1) Seamless front-row surface strip (NO rule lines, NO dark slab border!).
    //    Curved and canted identically to the form so copies never cross the lead.
    const drawBeltHalf = (uDir, rectY, rectH) => {
      drawHero({
        uTex: blankTex,
        uMode: 0,
        uRect: [beltRect[0], rectY, beltRect[2], rectH],
        uUVRect: [0, 0, 1, 1],
        uCenter: [centerX, centerY],
        uAspect: aspect,
        uZOffset: zOff - .025,
        uCant: useCant,
        uBowKind: bowKind,
        uBowAmt: bowAmt,
        uPhase: phase,
        uFlowDir: flowDir,
        uRollAng: rollAng,
        uRollR: rollR,
        uTurnX: turnX,
        uTurnY: turnY,
        uTurnZ: 0,
        uSlide: [slideX, slideY],
        uScale: [scaleX, scaleY],
        uUnzipDir: uDir,
        uUnzipAmt: unzipAmt,
        uColor: bandBg,
        uAltColor: pal.g1,
        uAlpha: 1.0,
      })
      bandMesh.draw()
    }

    if (unzipAmt > .001) {
      drawBeltHalf(1, centerY, beltRect[3] * .5)
      drawBeltHalf(-1, beltRect[1], beltRect[3] * .5)
    } else {
      drawBeltHalf(0, beltRect[1], beltRect[3])
    }

    // 2) Row-aware horizontal reflow for held-note stretching (zero neighbor overlap).
    const nSlices = hero.slices.length
    const holdVals = new Float32Array(nSlices)
    const reflowRect = new Array(nSlices)
    const byRow = new Map()
    for (let i = 0; i < nSlices; i++) {
      const sl = hero.slices[i]
      if (!still && hero.timed && !sl.reading && !isSecondary) {
        holdVals[i] = sustain(sl.word, t)
      }
      let rlist = byRow.get(sl.row)
      if (!rlist) { rlist = []; byRow.set(sl.row, rlist) }
      rlist.push(i)
    }

    for (const idxs of byRow.values()) {
      let maxH = 0
      for (const i of idxs) if (holdVals[i] > maxH) maxH = holdVals[i]
      if (maxH <= .001) {
        for (const i of idxs) {
          const sl = hero.slices[i]
          reflowRect[i] = [sl.x0, sl.y0, sl.x1, sl.y1]
        }
        continue
      }
      const rowLeft = hero.slices[idxs[0]].x0
      const rowRight = hero.slices[idxs.at(-1)].x1
      const rowSpan = Math.max(1, rowRight - rowLeft)
      const stretchPower = .51
      let totalNew = 0
      const widths = idxs.map(i => {
        const sl = hero.slices[i]
        const nw = (sl.x1 - sl.x0) * (1 + holdVals[i] * stretchPower)
        totalNew += nw
        return nw
      })
      const maxAllow = Math.min(hero.tw - 8, rowSpan * 1.06)
      const norm = totalNew > maxAllow ? maxAllow / totalNew : 1
      const finalTotal = totalNew * norm
      let cursor = (rowLeft + rowRight) * .5 - finalTotal * .5
      idxs.forEach((i, k) => {
        const sl = hero.slices[i]
        const wNow = widths[k] * norm
        reflowRect[i] = [cursor, sl.y0, cursor + wNow, sl.y1]
        cursor += wNow
      })
    }

    // 3) Draw each word / letter slice printed directly onto the bowed, canted front row.
    const leadDim = answerU > .001 ? mix(1, .45, still ? 1 : smooth(answerU)) : 1
    const baseZ = zOff + .01

    for (let i = 0; i < nSlices; i++) {
      const sl = hero.slices[i]
      const rr = reflowRect[i]
      const wr = rectToWorld(originX + rr[0], originY + rr[1], originX + rr[2], originY + rr[3], w, h)
      const isTimedWord = hero.timed && !sl.reading && !isSecondary

      let onsetPop = 0, wordHold = holdVals[i], wordContrast = 1
      if (!still && isTimedWord) {
        const dtW = t - sl.onset
        if (dtW < 0) {
          wordContrast = .34
        } else {
          const snap = clamp(dtW / .042)
          wordContrast = mix(.34, 1.0, snap)
          const pushStrength = choreo.live === 'push' ? 1.0 : .6
          onsetPop = Math.exp(-dtW * 7.5) * Math.sin(Math.min(1, dtW / .055) * Math.PI * .5) * pushStrength
        }
      }

      let pSlideX = slideX, pSlideY = slideY, pZ = baseZ
      let pTurnX = turnX, pTurnY = turnY, pTurnZ = 0
      let pScaleX = scaleX, pScaleY = scaleY
      if (!still && choreo.arrive === 'deal' && invArr > .001) {
        const frac = nSlices > 1 ? i / (nSlices - 1) : 0
        const localU = clamp((arrive - frac * .42) / .58)
        const sp = spring(localU, .34)
        const rem = 1 - sp
        const hAng = rem * (2.8 + frac * 1.4) * dir
        pSlideX += Math.sin(hAng) * .45 * rem
        pSlideY += (Math.cos(hAng) - 1) * .30 * rem + rem * .26 * dir
        pZ += Math.sin(hAng) * .50 * rem - rem * .36
        pTurnY += hAng * .85
        pTurnZ += rem * .40 * dir
      }

      // Moderate perspective push on dense multi-word lines so adjacent words never crowd.
      const densityDamp = nSlices > 8 ? .52 : 1.0
      const pushZ = onsetPop * .33 * densityDamp
      pZ += pushZ
      pScaleY *= 1 + onsetPop * .05 * densityDamp - wordHold * .04

      const sliceMidY = wr[1] + wr[3] * .5
      const uDir = unzipAmt > .001 ? (sliceMidY >= centerY ? 1 : -1) : 0

      // Hard-edged flat geometric 3D block step behind pushed words (distinct accent).
      if (!still && onsetPop > .16 && !isSecondary) {
        const ext = .018 + onsetPop * .022
        drawHero({
          uTex: leadTex,
          uMode: 1,
          uRect: wr,
          uUVRect: [sl.u0, sl.v0, sl.u1 - sl.u0, sl.v1 - sl.v0],
          uCenter: [centerX, centerY],
          uAspect: aspect,
          uZOffset: baseZ - .004,
          uCant: useCant,
          uBowKind: bowKind,
          uBowAmt: bowAmt,
          uPhase: phase,
          uFlowDir: flowDir,
          uRollAng: rollAng,
          uRollR: rollR,
          uTurnX: pTurnX,
          uTurnY: pTurnY,
          uTurnZ: pTurnZ,
          uSlide: [pSlideX + ext * dir, pSlideY - ext * .65],
          uScale: [pScaleX, pScaleY],
          uUnzipDir: uDir,
          uUnzipAmt: unzipAmt,
          uColor: pal.accent,
          uAltColor: pal.accent,
          uAlpha: leadDim * .88,
        })
        pieceMesh.draw()
      }

      const glyphColor = wordContrast >= .99
        ? bandInk
        : [
            mix(bandBg[0], bandInk[0], wordContrast),
            mix(bandBg[1], bandInk[1], wordContrast),
            mix(bandBg[2], bandInk[2], wordContrast),
          ]

      drawHero({
        uTex: leadTex,
        uMode: 1,
        uRect: wr,
        uUVRect: [sl.u0, sl.v0, sl.u1 - sl.u0, sl.v1 - sl.v0],
        uCenter: [centerX, centerY],
        uAspect: aspect,
        uZOffset: pZ,
        uCant: useCant,
        uBowKind: bowKind,
        uBowAmt: bowAmt,
        uPhase: phase,
        uFlowDir: flowDir,
        uRollAng: rollAng,
        uRollR: rollR,
        uTurnX: pTurnX,
        uTurnY: pTurnY,
        uTurnZ: pTurnZ,
        uSlide: [pSlideX, pSlideY],
        uScale: [pScaleX, pScaleY],
        uUnzipDir: uDir,
        uUnzipAmt: unzipAmt,
        uColor: glyphColor,
        uAltColor: glyphColor,
        uAlpha: leadDim,
      })
      pieceMesh.draw()
    }
  }

  return {
    song(record) {
      clearCache()
      songData = record ? { record, ...planSong(record) } : null
    },

    draw(f) {
      if (scr.lost) return
      const key = `${f.w}x${f.h}@${f.dpr}`
      if (key !== sizeKey) {
        clearCache()
        sizeKey = key
      }

      const line = f.line
      const pal = paletteFor(f.ink, line?.colour ?? 0)
      scr.bind()
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.disable(gl.CULL_FACE)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

      gl.clearColor(pal.voidBg[0], pal.voidBg[1], pal.voidBg[2], 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

      if (!line || !songData) return
      const { record, profile, plan, byScene } = songData
      const choreo = plan[line.index] || plan[0]
      const { t, still } = f
      const aspect = f.w / Math.max(1, f.h)
      const halfH = CAM_Z / FOV_F

      const underV = f.voices.find(v => v.kind === 'under')
      const answerV = f.voices.find(v => v.kind === 'answer')
      const activeBeforeV = f.voices.find(v => v.kind === 'before')
      const pushedBeforeV = !activeBeforeV
        ? (byScene.get(line.index) || []).find(v => v.kind === 'before' && t >= line.t && t < line.t + .28)
        : null

      const prev = f.last
      const next = f.next
      const gapBefore = prev ? Math.max(0, line.t - prev.end) : .35
      const preRoll = Math.min(.24, Math.max(.06, gapBefore * .72))
      const arriveDur = preRoll + .055
      const arriveU = still || (!prev && t <= line.t + .01) ? 1 : clamp((t - (line.t - preRoll)) / arriveDur)

      const sceneAnswers = (byScene.get(line.index) || []).filter(v => v.kind === 'answer')
      const lastAnswerEnd = sceneAnswers.reduce((m, v) => Math.max(m, v.end), 0)
      let leaveU = 0
      if (!still && next && !answerV) {
        const voiceDone = Math.max(line.end, lastAnswerEnd)
        const gapAfter = Math.max(0, next.t - voiceDone)
        const nextBefore = (byScene.get(next.index) || []).find(v => v.kind === 'before')
        const cutTarget = nextBefore ? nextBefore.t : next.t - Math.min(.10, gapAfter * .35)
        const leaveDur = Math.min(.20, Math.max(.10, gapAfter * .45 + .08))
        if (t > cutTarget - leaveDur) {
          leaveU = clamp((t - (cutTarget - leaveDur)) / leaveDur)
        }
      }

      let preNext = null
      if (!still && next && !activeBeforeV && !answerV) {
        const nextChoreo = plan[next.index]
        const voiceDone = Math.max(line.end, lastAnswerEnd)
        const nextGap = Math.max(0, next.t - voiceDone)
        const nextPre = Math.min(.22, Math.max(.055, nextGap * .68))
        if (t >= next.t - nextPre && t < next.t) {
          const nextArrU = clamp((t - (next.t - nextPre)) / (nextPre + .055))
          preNext = { scene: next, choreo: nextChoreo, arriveU: nextArrU }
        }
      }

      // Continuous surface morph + cant angle purely from t.
      const { formA, formB, morph, cant } = morphStateAt(record.scenes, plan, t, still)
      const activeForm = morph > .5 ? formB : formA

      // Load textures (LRU cached — zero rasterization on steady frames).
      const mainAssets = sceneAssets(line, choreo, f)
      const underAssets = underV ? vocalAssets(underV, f) : null
      const answerAssets = answerV ? vocalAssets(answerV, f) : null
      const beforeV = activeBeforeV || pushedBeforeV
      const beforeAssets = beforeV ? vocalAssets(beforeV, f) : null

      // Compute exact safe cant shared by BOTH the 3D form and the front lead row!
      const sharedCant = safeCantFor(cant, mainAssets.hero, f.box)

      // It turns at the song's own pace and leans into held notes. Nothing else moves it.
      const speed = still ? 0 : profile.baseSpeed * 1.075 * (line.hook ? 1.28 : 1.0)
      const phase = still ? 0 : t * speed * 1.45
      const roll = still ? 0 : t * speed * .90 * profile.flowDir

      let heldNow = 0
      if (!still && line.words?.length) {
        for (const wd of line.words) heldNow = Math.max(heldNow, sustain(wd, t))
      }
      const stretchAmt = heldNow * .955
      const waveAmp = still ? .22 : .28 * (choreo.live === 'ripple' ? 1.38 : 1.0)
      const shearAmt = !still && choreo.live === 'shear' ? .855 : 0

      // Whole-form arrival & departure coupling: the ENTIRE 3D form spins/unspools/inverts/unzips!
      const dir = choreo.rollSign || 1
      let formSpin = 0, formTwist = 0, surfUnspool = 0, surfInvert = 0, surfUnzip = 0, spinScrollV = 0
      if (!still) {
        if (arriveU < .999) {
          const sp = spring(arriveU, .44)
          if (choreo.arrive === 'roll') {
            formSpin += (1 - sp) * 1.95 * dir
            spinScrollV += (1 - sp) * 2.2 * dir
          } else if (choreo.arrive === 'unspool') {
            surfUnspool = 1 - out(arriveU)
          } else if (choreo.arrive === 'invert') {
            surfInvert = 1 - spring(arriveU, .36)
          } else if (choreo.arrive === 'deal') {
            formTwist = (1 - sp) * .72 * dir
          }
        }
        if (leaveU > .001) {
          const lv = smooth(leaveU)
          if (choreo.leave === 'carry') {
            formSpin -= lv * 1.65 * dir
            spinScrollV -= lv * 1.8 * dir
          } else if (choreo.leave === 'unzip') {
            surfUnzip = lv
          } else if (choreo.leave === 'foldout') {
            formTwist += lv * .85 * dir
          }
        }
      }

      // Per-form scale-contrast parameters blended smoothly across morphs.
      const specA = FORM_SPEC[formA], specB = FORM_SPEC[formB]
      const rowsCount = mix(specA.rows, specB.rows, morph) + profile.densityBias * .55 + (line.hook ? 1.5 : 0)
      const baseRep = mix(specA.rep, specB.rep, morph) * (aspect > 1 ? 1.0 : .72) * (mainAssets.copyScale ?? 1)
      const slitNow = lim(mix(specA.slit, specB.slit, morph) + profile.slitBias, .04, .18)
      const microMode = morph > .5 ? specB.micro : specA.micro

      const fanWeight = (formA === 6 ? (1 - morph) : 0) + (formB === 6 ? morph : 0)
      const tunnelWeight = (formA === 5 ? (1 - morph) : 0) + (formB === 5 ? morph : 0)
      const sphereWeight = (formA === 4 ? (1 - morph) : 0) + (formB === 4 ? morph : 0)
      const underAlpha = underV ? (still ? 1 : smooth((t - underV.t) / .14) * smooth((underV.end - t) / .14)) : 0
      const scrollScale = line.title ? .48 : 1.0
      const copyDensity = line.hook ? .46 : line.title ? .35 : .38

      // ---- PASS 1: 3D Wrapped Copy Surface (follows sharedCant & whole-form spin) ----
      drawSurface({
        uFormA: formA,
        uFormB: formB,
        uMorph: morph,
        uTime: still ? 0 : t,
        uAspect: aspect,
        uPhase: phase * scrollScale,
        uRoll: roll * scrollScale,
        uWaveAmp: waveAmp,
        uCant: sharedCant,
        uFlowDir: profile.flowDir,
        uFormSpin: formSpin,
        uFormTwist: formTwist,
        uUnspool: surfUnspool,
        uInvert: surfInvert,
        uUnzip: surfUnzip,
        uStretch: stretchAmt,
        uHookBoost: line.hook ? 1.0 : 0.0,
        uCopyTex: mainAssets.copyTex,
        uUnderTex: underAssets ? underAssets.copyTex : blankTex,
        uGround0: pal.g0,
        uInk0: pal.i0,
        uGround1: pal.g1,
        uInk1: pal.i1,
        uRows: Math.max(4.5, rowsCount),
        uRepeats: baseRep,
        uScrollU: still ? 0 : t * speed * .28 * scrollScale,
        uScrollV: still ? 0 : t * speed * .36 * scrollScale * profile.rollDir + spinScrollV,
        uSlit: slitNow,
        uCopyDensity: copyDensity,
        uHasUnder: underV ? 1.0 : 0.0,
        uUnderAlpha: underAlpha,
        uShear: shearAmt,
        uStretch: stretchAmt,
        uFanWeight: fanWeight,
        uTunnelWeight: tunnelWeight,
        uSphereWeight: sphereWeight,
        uMicroMode: microMode,
      })
      surfMesh.draw()

      // ---- PASS 2: Depth-cleared front row of the form (copies NEVER cross lead) ----
      gl.clear(gl.DEPTH_BUFFER_BIT)

      const commonHero = {
        cant: sharedCant,
        bowKind: activeForm,
        phase: phase * scrollScale,
        flowDir: profile.flowDir,
      }

      // 2a. `answer`: hollow back-face revealed through the gap as the lead turns away.
      let answerU = 0
      if (answerV && answerAssets) {
        const fadeIn = still ? 1 : clamp((t - answerV.t) / .14)
        const fadeOut = still ? 1 : clamp((answerV.end - t) / .14)
        answerU = still ? 1 : smooth(fadeIn) * smooth(fadeOut)
        const ansChoreo = { arrive: 'roll', live: 'ripple', leave: 'carry', rollSign: -choreo.rollSign }
        renderHeroLine(answerAssets, answerV, ansChoreo, f, pal, {
          ...commonHero,
          arriveU: still ? 1 : clamp((t - answerV.t) / .12),
          leaveU: still ? 0 : clamp(1 - (answerV.end - t) / .14),
          alphaScale: answerU,
          isSecondary: true,
          secondaryGround: pal.g1,
          secondaryInk: pal.i1,
        })
      } else if (!still && lastAnswerEnd > 0 && t >= lastAnswerEnd && next && next.t - lastAnswerEnd < .45) {
        answerU = 1 - smooth(clamp((t - lastAnswerEnd) / Math.max(.08, next.t - lastAnswerEnd)))
      }

      // 2b. `before`: hollow front-row band pushed out of the way by the incoming lead.
      if (beforeV && beforeAssets) {
        let pushY = 0, bAlpha = 1
        if (pushedBeforeV && !still) {
          const p = clamp((t - line.t) / .24)
          const sp = out(p)
          pushY = sp * halfH * 1.75 * choreo.rollSign
          bAlpha = p < .94 ? 1 : 0
        } else if (activeBeforeV && !still) {
          const prePush = clamp((t - (activeBeforeV.end - .10)) / .10)
          pushY = smooth(prePush) * halfH * .22 * choreo.rollSign
        }
        const bChoreo = { arrive: 'unspool', live: 'ripple', leave: 'carry', rollSign: choreo.rollSign }
        renderHeroLine(beforeAssets, beforeV, bChoreo, f, pal, {
          ...commonHero,
          arriveU: still ? 1 : clamp((t - beforeV.t) / .10),
          leaveU: 0,
          pushDownY: pushY,
          alphaScale: bAlpha,
          isSecondary: true,
          secondaryGround: pal.g1,
          secondaryInk: pal.i1,
        })
      }

      // 2c. Main Hero Lead Row (huge, canted & bowed with the form, zero slab rules!).
      //     Hand off cleanly to preNext so outgoing & incoming belts never X-cross or collide.
      const handedOff = preNext && preNext.arriveU > .28
      if (!handedOff && (!activeBeforeV || leaveU < .98)) {
        const mainAlpha = activeBeforeV && !still ? 1 - smooth(clamp((t - activeBeforeV.t) / .12)) : 1
        if (mainAlpha > .01) {
          renderHeroLine(mainAssets, line, choreo, f, pal, {
            ...commonHero,
            arriveU,
            leaveU,
            answerU,
            alphaScale: mainAlpha,
          })
        }
      }

      // 2d. Pre-rolling next line in the gap right before its cue (Rule 2).
      //     Shares the smoothly morphed cant angle so handoffs never X-cross!
      if (preNext && (leaveU >= .45 || preNext.arriveU > .28)) {
        gl.clear(gl.DEPTH_BUFFER_BIT)
        const nextAssets = sceneAssets(preNext.scene, preNext.choreo, f)
        const nextPal = paletteFor(f.ink, preNext.scene.colour ?? 0)
        renderHeroLine(nextAssets, preNext.scene, preNext.choreo, f, nextPal, {
          ...commonHero,
          cant: safeCantFor(cant, nextAssets.hero, f.box),
          bowKind: activeForm,
          arriveU: preNext.arriveU,
          leaveU: 0,
          alphaScale: 1,
        })
      }
    },

    close() {
      clearCache()
      blankTex.free()
      surfMesh.free()
      bandMesh.free()
      pieceMesh.free()
      scr.close()
    },
  }
}
