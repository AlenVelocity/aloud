export const CAM_Z = 3.2
export const FOV_F = 2.45 // 1 / tan(fovY / 2), ~44 deg vertical FOV

// ---- Shaders ---------------------------------------------------------------

export const SURFACE_VS = `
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

export const SURFACE_FS = `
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
export const HERO_VS = `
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

export const HERO_FS = `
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
