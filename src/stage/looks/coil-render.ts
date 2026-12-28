import type { Texture } from './gpu.js'
import type { Choreography } from './coil-plan.js'
import { CAM_Z, FOV_F } from './coil-shaders.js'
import { FORM_SPEC, lim, planSong, morphStateAt } from './coil-plan.js'
import { rasterCopyStrip, heroBoxFor, rasterHero, safeCantFor } from './coil-raster.js'
import { SURFACE_VS, SURFACE_FS, HERO_VS, HERO_FS } from './coil-shaders.js'
import type { LookView, LookRecord, LookFrame, Scene, Line, Vocal, Ink } from './types.js'
import { rgb, clamp, smooth, mix, out, spring, sustain, screen } from './kit.js'

const maxCachedScenes = 10

interface Assets {
  copyTex?: Texture
  hero?: ReturnType<typeof rasterHero>
  leadTex?: Texture
  copyScale?: number
}
interface HeroPose {
  arriveU?: number
  leaveU?: number
  answerU?: number
  pushDownY?: number
  alphaScale?: number
  cant?: number
  bowKind?: number
  phase?: number
  flowDir?: number
  isSecondary?: boolean
  secondaryGround?: number[] | null
  secondaryInk?: number[] | null
}
// Type as a material wrapped around real 3D form: flat-shaded poster geometry
// where the lead literally IS the canted, curved front row of the turning form.

// Flat 3-colour poster palette from f.ink with guaranteed separation between
// primary ground (g0), primary ink (i0), second ground (g1), and accent.
function paletteFor(inkPairs: Ink[], colourIndex: number) {
  const c = colourIndex ?? 0
  const main = inkPairs[c] || inkPairs[0]
  const p1 = inkPairs[(c + 1) % 3] || main
  const p2 = inkPairs[(c + 2) % 3] || main
  const g0 = rgb(main.ground)
  const i0 = rgb(main.type)
  const luma = (v: number[]) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const l0 = luma(g0)

  const cand1 = rgb(p1.ground),
    cand2 = rgb(p2.ground)
  const pick2 = dist(cand2, g0) >= dist(cand1, g0)
  const altG = pick2 ? cand2 : cand1
  const thirdG = pick2 ? cand1 : cand2

  let g1, i1, voidBg, accent
  if (l0 > 0.55) {
    g1 = dist(altG, g0) > 0.22 ? altG : [g0[0] * 0.62, g0[1] * 0.62, g0[2] * 0.66]
    i1 = luma(g1) > 0.52 ? [0.09, 0.08, 0.11] : [0.99, 0.97, 0.91]
    voidBg = [g1[0] * 0.52, g1[1] * 0.52, g1[2] * 0.56]
    accent =
      dist(thirdG, i0) > 0.35 && dist(thirdG, g0) > 0.18
        ? thirdG
        : [mix(g0[0], g1[0], 0.55), mix(g0[1], g1[1], 0.55), mix(g0[2], g1[2], 0.55)]
  } else {
    g1 = [altG[0] * 0.44 + 0.025, altG[1] * 0.44 + 0.02, altG[2] * 0.48 + 0.035]
    if (dist(g1, g0) < 0.18) g1 = [g0[0] * 0.45, g0[1] * 0.45, g0[2] * 0.5]
    i1 = [0.99, 0.97, 0.91]
    voidBg = [g1[0] * 0.52, g1[1] * 0.52, g1[2] * 0.56]
    accent = dist(g1, i0) > 0.38 ? g1 : [g0[0] * 0.38, g0[1] * 0.38, g0[2] * 0.42]
  }
  return { g0, i0, g1, i1, voidBg, accent }
}

// ---- Geometry Helpers ------------------------------------------------------

function makeGrid(gl: WebGL2RenderingContext, cols: number, rows: number) {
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
      indices[t++] = i0
      indices[t++] = i1
      indices[t++] = i2
      indices[t++] = i1
      indices[t++] = i3
      indices[t++] = i2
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
    vao,
    vbo,
    ibo,
    count: indices.length,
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

// ---- Look Implementation ---------------------------------------------------

export function open(canvas: HTMLCanvasElement): LookView {
  const scr = screen(canvas, { antialias: true, depth: true })
  const { gl } = scr
  const aniso =
    gl.getExtension('EXT_texture_filter_anisotropic') ||
    gl.getExtension('WEBKIT_EXT_TEXTURE_FILTER_ANISOTROPIC')
  const maxAniso = aniso ? Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1

  const drawSurface = scr.program(SURFACE_FS, SURFACE_VS)
  const drawHero = scr.program(HERO_FS, HERO_VS)

  // 140 columns = 7 * 20 so folded paper fan creases land exactly on vertex columns.
  const surfMesh = makeGrid(gl, 140, 72)
  // Subdivided front-row mesh (56x10) so the lead bends smoothly with cylinder/tunnel/fan/flag curvature.
  const bandMesh = makeGrid(gl, 56, 10)
  const pieceMesh = makeGrid(gl, 8, 4)

  let songData: ({ record: LookRecord } & ReturnType<typeof planSong>) | null = null
  let sizeKey = ''
  const cache = new Map<string, Assets>()
  const blankTex = scr.texture(4, 4, { format: 'rgba8', wrap: 'repeat', data: new Uint8Array(64) })

  function uploadMipTex(tex: Texture, source: OffscreenCanvas) {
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

  function getCached<T extends Assets>(key: string, build: () => T): T {
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      return hit as T
    }
    const created = build()
    cache.set(key, created)
    if (cache.size > maxCachedScenes) {
      const oldestKey = cache.keys().next().value!
      const old = cache.get(oldestKey)!
      old.copyTex?.free()
      old.leadTex?.free()
      cache.delete(oldestKey)
    }
    return created
  }

  function sceneAssets(scene: Scene, choreo: Choreography, f: LookFrame) {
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
      const copyTex = scr.texture(copyCanvas.width, copyCanvas.height, {
        format: 'rgba8',
        filter: 'linear',
        wrap: 'repeat',
      })
      uploadMipTex(copyTex, copyCanvas)

      return { hero, leadTex, copyTex, copyScale: copyCanvas.width > 2048 ? 0.52 : 1 }
    })
  }

  function vocalAssets(v: Vocal, f: LookFrame) {
    const key = `v:${v.kind}:${v.t.toFixed(3)}:${sizeKey}`
    return getCached(key, () => {
      if (v.kind === 'under') {
        const strip = rasterCopyStrip(v.text, { hollow: true })
        const copyTex = scr.texture(strip.width, strip.height, {
          format: 'rgba8',
          filter: 'linear',
          wrap: 'repeat',
        })
        uploadMipTex(copyTex, strip)
        return { copyTex }
      }
      const hFrac = v.kind === 'answer' ? 0.38 : 0.5
      const box = {
        x: f.box.x + f.box.w * 0.04,
        y: v.kind === 'answer' ? f.box.y + f.box.h * 0.56 : f.box.y + f.box.h * (0.5 - hFrac * 0.5),
        w: f.box.w * 0.92,
        h: f.box.h * hFrac,
      }
      const hero = rasterHero(v, box, f.dpr, { voice: 2, hollow: true, style: 'orbit' })
      const leadTex = scr.texture(hero.tw, hero.th, { format: 'rgba8', filter: 'linear', wrap: 'clamp' })
      leadTex.from(hero.canvas)
      return { hero, leadTex }
    })
  }

  function pxToWorld(px: number, py: number, w: number, h: number) {
    const aspect = w / Math.max(1, h)
    const halfH = CAM_Z / FOV_F
    const halfW = halfH * aspect
    return [((px / w) * 2 - 1) * halfW, (1 - (py / h) * 2) * halfH]
  }

  function rectToWorld(x0: number, y0: number, x1: number, y1: number, w: number, h: number) {
    const [wx0, wyTop] = pxToWorld(x0, y0, w, h)
    const [wx1, wyBot] = pxToWorld(x1, y1, w, h)
    return [wx0, wyBot, wx1 - wx0, wyTop - wyBot]
  }

  // Render the lead directly as the canted, bowed front row of the turning 3D form.
  function renderHeroLine(
    assets: Assets,
    scene: Line,
    choreo: Pick<Choreography, 'arrive' | 'live' | 'leave' | 'rollSign'>,
    f: LookFrame,
    pal: ReturnType<typeof paletteFor>,
    {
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
    }: HeroPose = {},
  ) {
    const { hero, leadTex } = assets
    if (!hero || !leadTex) return
    const { w, h, t, still } = f
    const aspect = w / Math.max(1, h)
    const halfH = CAM_Z / FOV_F

    const originX = hero.box.x - hero.pad
    const originY = hero.box.y - hero.pad
    const bTop = originY + hero.bounds.y0
    const bBot = originY + hero.bounds.y1
    // Tight vertical hug so copy rows above & below pack right up against the lead!
    const bandPadY = Math.max(6 * f.dpr, (bBot - bTop) * 0.045)

    // Wide seamless front-row strip extending past rotated viewport corners.
    const beltRect = rectToWorld(-w * 0.36, bTop - bandPadY, w * 1.36, bBot + bandPadY, w, h)
    const centerX = 0
    const centerY = beltRect[1] + beltRect[3] * 0.5

    const arrive = still ? 1 : clamp(arriveU)
    const leave = still ? 0 : clamp(leaveU)
    const invArr = 1 - arrive
    const bandAlpha = alphaScale > 0.01 ? 1.0 : 0.0
    if (bandAlpha <= 0.01 || leave >= 0.98) return

    let rollAng = 0,
      rollR = 1.25,
      turnX = 0,
      turnY = 0,
      slideX = 0,
      slideY = pushDownY,
      zOff = 0
    let scaleX = 1,
      scaleY = 1,
      unzipAmt = 0
    const dir = choreo.rollSign || 1

    if (!still && invArr > 0.001) {
      if (choreo.arrive === 'roll') {
        // Whole drum spins the lead rapidly from below/above and stops dead with overshoot!
        const sp = spring(arrive, 0.44)
        rollAng = (1 - sp) * 1.75 * dir
        rollR = 1.24
        zOff = -0.18 * (1 - clamp(sp))
      } else if (choreo.arrive === 'unspool') {
        const sp = spring(arrive, 0.36)
        scaleX = mix(1.26, 1.0, sp)
        scaleY = mix(0.72, 1.0, sp)
        slideX = (1 - sp) * 0.68 * dir
      } else if (choreo.arrive === 'invert') {
        const sp = spring(arrive, 0.36)
        turnX = (1 - sp) * 1.62 * dir
        zOff = -0.24 * (1 - clamp(sp))
      } else if (choreo.arrive === 'deal') {
        const e = out(arrive)
        scaleY = mix(0.38, 1.0, e)
      }
    }

    if (!still && leave > 0.001) {
      const lv = smooth(leave)
      if (choreo.leave === 'carry') {
        rollAng += -lv * 1.85 * dir
        rollR = 1.24
        zOff -= lv * 0.68
      } else if (choreo.leave === 'unzip') {
        unzipAmt = lv
        zOff -= lv * 0.25
      } else if (choreo.leave === 'foldout') {
        turnY += lv * 1.62 * dir
        zOff -= lv * 0.65
      }
    }

    // When `answer` arrives, turn/lift the lead upward along the form's own slope to open a clean gap.
    if (answerU > 0.001) {
      const au = still ? 1 : smooth(answerU)
      if (!still) turnX -= au * 0.42
      slideY += au * halfH * 0.42
      zOff -= au * 0.26
      scaleX *= mix(1, 0.68, au)
      scaleY *= mix(1, 0.68, au)
    }

    const bandBg = secondaryGround || pal.g0
    const bandInk = secondaryInk || pal.i0
    const bowAmt = isSecondary ? 0.45 : still ? 0.65 : 1.0
    const useCant = isSecondary ? cant * 0.85 : safeCantFor(cant, hero, f.box)

    // 1) Seamless front-row surface strip (NO rule lines, NO dark slab border!).
    //    Curved and canted identically to the form so copies never cross the lead.
    const drawBeltHalf = (uDir: number, rectY: number, rectH: number) => {
      drawHero({
        uTex: blankTex,
        uMode: 0,
        uRect: [beltRect[0], rectY, beltRect[2], rectH],
        uUVRect: [0, 0, 1, 1],
        uCenter: [centerX, centerY],
        uAspect: aspect,
        uZOffset: zOff - 0.025,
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

    if (unzipAmt > 0.001) {
      drawBeltHalf(1, centerY, beltRect[3] * 0.5)
      drawBeltHalf(-1, beltRect[1], beltRect[3] * 0.5)
    } else {
      drawBeltHalf(0, beltRect[1], beltRect[3])
    }

    // 2) Row-aware horizontal reflow for held-note stretching (zero neighbor overlap).
    const nSlices = hero.slices.length
    const holdVals = new Float32Array(nSlices)
    const reflowRect = new Array<[number, number, number, number]>(nSlices)
    const byRow = new Map<number, number[]>()
    for (let i = 0; i < nSlices; i++) {
      const sl = hero.slices[i]
      if (!still && hero.timed && !sl.reading && !isSecondary) {
        holdVals[i] = sustain(sl.word ?? undefined, t)
      }
      let rlist = byRow.get(sl.row)
      if (!rlist) {
        rlist = []
        byRow.set(sl.row, rlist)
      }
      rlist.push(i)
    }

    for (const idxs of byRow.values()) {
      let maxH = 0
      for (const i of idxs) if (holdVals[i] > maxH) maxH = holdVals[i]
      if (maxH <= 0.001) {
        for (const i of idxs) {
          const sl = hero.slices[i]
          reflowRect[i] = [sl.x0, sl.y0, sl.x1, sl.y1]
        }
        continue
      }
      const rowLeft = hero.slices[idxs[0]].x0
      const rowRight = hero.slices[idxs.at(-1)!].x1
      const rowSpan = Math.max(1, rowRight - rowLeft)
      const stretchPower = 0.51
      let totalNew = 0
      const widths = idxs.map((i) => {
        const sl = hero.slices[i]
        const nw = (sl.x1 - sl.x0) * (1 + holdVals[i] * stretchPower)
        totalNew += nw
        return nw
      })
      const maxAllow = Math.min(hero.tw - 8, rowSpan * 1.06)
      const norm = totalNew > maxAllow ? maxAllow / totalNew : 1
      const finalTotal = totalNew * norm
      let cursor = (rowLeft + rowRight) * 0.5 - finalTotal * 0.5
      idxs.forEach((i, k) => {
        const sl = hero.slices[i]
        const wNow = widths[k] * norm
        reflowRect[i] = [cursor, sl.y0, cursor + wNow, sl.y1]
        cursor += wNow
      })
    }

    // 3) Draw each word / letter slice printed directly onto the bowed, canted front row.
    const leadDim = answerU > 0.001 ? mix(1, 0.45, still ? 1 : smooth(answerU)) : 1
    const baseZ = zOff + 0.01

    for (let i = 0; i < nSlices; i++) {
      const sl = hero.slices[i]
      const rr = reflowRect[i]
      const wr = rectToWorld(originX + rr[0], originY + rr[1], originX + rr[2], originY + rr[3], w, h)
      const isTimedWord = hero.timed && !sl.reading && !isSecondary

      let onsetPop = 0,
        wordHold = holdVals[i],
        wordContrast = 1
      if (!still && isTimedWord) {
        const dtW = t - sl.onset
        if (dtW < 0) {
          wordContrast = 0.34
        } else {
          const snap = clamp(dtW / 0.042)
          wordContrast = mix(0.34, 1.0, snap)
          const pushStrength = choreo.live === 'push' ? 1.0 : 0.6
          onsetPop = Math.exp(-dtW * 7.5) * Math.sin(Math.min(1, dtW / 0.055) * Math.PI * 0.5) * pushStrength
        }
      }

      let pSlideX = slideX,
        pSlideY = slideY,
        pZ = baseZ
      let pTurnX = turnX,
        pTurnY = turnY,
        pTurnZ = 0
      let pScaleX = scaleX,
        pScaleY = scaleY
      if (!still && choreo.arrive === 'deal' && invArr > 0.001) {
        const frac = nSlices > 1 ? i / (nSlices - 1) : 0
        const localU = clamp((arrive - frac * 0.42) / 0.58)
        const sp = spring(localU, 0.34)
        const rem = 1 - sp
        const hAng = rem * (2.8 + frac * 1.4) * dir
        pSlideX += Math.sin(hAng) * 0.45 * rem
        pSlideY += (Math.cos(hAng) - 1) * 0.3 * rem + rem * 0.26 * dir
        pZ += Math.sin(hAng) * 0.5 * rem - rem * 0.36
        pTurnY += hAng * 0.85
        pTurnZ += rem * 0.4 * dir
      }

      // Moderate perspective push on dense multi-word lines so adjacent words never crowd.
      const densityDamp = nSlices > 8 ? 0.52 : 1.0
      const pushZ = onsetPop * 0.33 * densityDamp
      pZ += pushZ
      pScaleY *= 1 + onsetPop * 0.05 * densityDamp - wordHold * 0.04

      const sliceMidY = wr[1] + wr[3] * 0.5
      const uDir = unzipAmt > 0.001 ? (sliceMidY >= centerY ? 1 : -1) : 0

      // Hard-edged flat geometric 3D block step behind pushed words (distinct accent).
      if (!still && onsetPop > 0.16 && !isSecondary) {
        const ext = 0.018 + onsetPop * 0.022
        drawHero({
          uTex: leadTex,
          uMode: 1,
          uRect: wr,
          uUVRect: [sl.u0, sl.v0, sl.u1 - sl.u0, sl.v1 - sl.v0],
          uCenter: [centerX, centerY],
          uAspect: aspect,
          uZOffset: baseZ - 0.004,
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
          uSlide: [pSlideX + ext * dir, pSlideY - ext * 0.65],
          uScale: [pScaleX, pScaleY],
          uUnzipDir: uDir,
          uUnzipAmt: unzipAmt,
          uColor: pal.accent,
          uAltColor: pal.accent,
          uAlpha: leadDim * 0.88,
        })
        pieceMesh.draw()
      }

      const glyphColor =
        wordContrast >= 0.99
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

      const underV = f.voices.find((v) => v.kind === 'under')
      const answerV = f.voices.find((v) => v.kind === 'answer')
      const activeBeforeV = f.voices.find((v) => v.kind === 'before')
      const pushedBeforeV = !activeBeforeV
        ? (byScene.get(line.index) || []).find((v) => v.kind === 'before' && t >= line.t && t < line.t + 0.28)
        : null

      const prev = f.last
      const next = f.next
      const gapBefore = prev ? Math.max(0, line.t - prev.end) : 0.35
      const preRoll = Math.min(0.24, Math.max(0.06, gapBefore * 0.72))
      const arriveDur = preRoll + 0.055
      const arriveU = still || (!prev && t <= line.t + 0.01) ? 1 : clamp((t - (line.t - preRoll)) / arriveDur)

      const sceneAnswers = (byScene.get(line.index) || []).filter((v) => v.kind === 'answer')
      const lastAnswerEnd = sceneAnswers.reduce((m, v) => Math.max(m, v.end), 0)
      let leaveU = 0
      if (!still && next && !answerV) {
        const voiceDone = Math.max(line.end, lastAnswerEnd)
        const gapAfter = Math.max(0, next.t - voiceDone)
        const nextBefore = (byScene.get(next.index) || []).find((v) => v.kind === 'before')
        const cutTarget = nextBefore ? nextBefore.t : next.t - Math.min(0.1, gapAfter * 0.35)
        const leaveDur = Math.min(0.2, Math.max(0.1, gapAfter * 0.45 + 0.08))
        if (t > cutTarget - leaveDur) {
          leaveU = clamp((t - (cutTarget - leaveDur)) / leaveDur)
        }
      }

      let preNext = null
      if (!still && next && !activeBeforeV && !answerV) {
        const nextChoreo = plan[next.index]
        const voiceDone = Math.max(line.end, lastAnswerEnd)
        const nextGap = Math.max(0, next.t - voiceDone)
        const nextPre = Math.min(0.22, Math.max(0.055, nextGap * 0.68))
        if (t >= next.t - nextPre && t < next.t) {
          const nextArrU = clamp((t - (next.t - nextPre)) / (nextPre + 0.055))
          preNext = { scene: next, choreo: nextChoreo, arriveU: nextArrU }
        }
      }

      // Continuous surface morph + cant angle purely from t.
      const { formA, formB, morph, cant } = morphStateAt(record.scenes, plan, t, still)
      const activeForm = morph > 0.5 ? formB : formA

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
      const roll = still ? 0 : t * speed * 0.9 * profile.flowDir

      let heldNow = 0
      if (!still && line.words?.length) {
        for (const wd of line.words) heldNow = Math.max(heldNow, sustain(wd, t))
      }
      const stretchAmt = heldNow * 0.955
      const waveAmp = still ? 0.22 : 0.28 * (choreo.live === 'ripple' ? 1.38 : 1.0)
      const shearAmt = !still && choreo.live === 'shear' ? 0.855 : 0

      // Whole-form arrival & departure coupling: the ENTIRE 3D form spins/unspools/inverts/unzips!
      const dir = choreo.rollSign || 1
      let formSpin = 0,
        formTwist = 0,
        surfUnspool = 0,
        surfInvert = 0,
        surfUnzip = 0,
        spinScrollV = 0
      if (!still) {
        if (arriveU < 0.999) {
          const sp = spring(arriveU, 0.44)
          if (choreo.arrive === 'roll') {
            formSpin += (1 - sp) * 1.95 * dir
            spinScrollV += (1 - sp) * 2.2 * dir
          } else if (choreo.arrive === 'unspool') {
            surfUnspool = 1 - out(arriveU)
          } else if (choreo.arrive === 'invert') {
            surfInvert = 1 - spring(arriveU, 0.36)
          } else if (choreo.arrive === 'deal') {
            formTwist = (1 - sp) * 0.72 * dir
          }
        }
        if (leaveU > 0.001) {
          const lv = smooth(leaveU)
          if (choreo.leave === 'carry') {
            formSpin -= lv * 1.65 * dir
            spinScrollV -= lv * 1.8 * dir
          } else if (choreo.leave === 'unzip') {
            surfUnzip = lv
          } else if (choreo.leave === 'foldout') {
            formTwist += lv * 0.85 * dir
          }
        }
      }

      // Per-form scale-contrast parameters blended smoothly across morphs.
      const specA = FORM_SPEC[formA],
        specB = FORM_SPEC[formB]
      const rowsCount =
        mix(specA.rows, specB.rows, morph) + profile.densityBias * 0.55 + (line.hook ? 1.5 : 0)
      const baseRep =
        mix(specA.rep, specB.rep, morph) * (aspect > 1 ? 1.0 : 0.72) * (mainAssets.copyScale ?? 1)
      const slitNow = lim(mix(specA.slit, specB.slit, morph) + profile.slitBias, 0.04, 0.18)
      const microMode = morph > 0.5 ? specB.micro : specA.micro

      const fanWeight = (formA === 6 ? 1 - morph : 0) + (formB === 6 ? morph : 0)
      const tunnelWeight = (formA === 5 ? 1 - morph : 0) + (formB === 5 ? morph : 0)
      const sphereWeight = (formA === 4 ? 1 - morph : 0) + (formB === 4 ? morph : 0)
      const underAlpha = underV
        ? still
          ? 1
          : smooth((t - underV.t) / 0.14) * smooth((underV.end - t) / 0.14)
        : 0
      const scrollScale = line.title ? 0.48 : 1.0
      const copyDensity = line.hook ? 0.46 : line.title ? 0.35 : 0.38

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
        uUnderTex: underAssets?.copyTex ?? blankTex,
        uGround0: pal.g0,
        uInk0: pal.i0,
        uGround1: pal.g1,
        uInk1: pal.i1,
        uRows: Math.max(4.5, rowsCount),
        uRepeats: baseRep,
        uScrollU: still ? 0 : t * speed * 0.28 * scrollScale,
        uScrollV: still ? 0 : t * speed * 0.36 * scrollScale * profile.rollDir + spinScrollV,
        uSlit: slitNow,
        uCopyDensity: copyDensity,
        uHasUnder: underV ? 1.0 : 0.0,
        uUnderAlpha: underAlpha,
        uShear: shearAmt,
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
        const fadeIn = still ? 1 : clamp((t - answerV.t) / 0.14)
        const fadeOut = still ? 1 : clamp((answerV.end - t) / 0.14)
        answerU = still ? 1 : smooth(fadeIn) * smooth(fadeOut)
        const ansChoreo = { arrive: 'roll', live: 'ripple', leave: 'carry', rollSign: -choreo.rollSign }
        renderHeroLine(answerAssets, answerV, ansChoreo, f, pal, {
          ...commonHero,
          arriveU: still ? 1 : clamp((t - answerV.t) / 0.12),
          leaveU: still ? 0 : clamp(1 - (answerV.end - t) / 0.14),
          alphaScale: answerU,
          isSecondary: true,
          secondaryGround: pal.g1,
          secondaryInk: pal.i1,
        })
      } else if (!still && lastAnswerEnd > 0 && t >= lastAnswerEnd && next && next.t - lastAnswerEnd < 0.45) {
        answerU = 1 - smooth(clamp((t - lastAnswerEnd) / Math.max(0.08, next.t - lastAnswerEnd)))
      }

      // 2b. `before`: hollow front-row band pushed out of the way by the incoming lead.
      if (beforeV && beforeAssets) {
        let pushY = 0,
          bAlpha = 1
        if (pushedBeforeV && !still) {
          const p = clamp((t - line.t) / 0.24)
          const sp = out(p)
          pushY = sp * halfH * 1.75 * choreo.rollSign
          bAlpha = p < 0.94 ? 1 : 0
        } else if (activeBeforeV && !still) {
          const prePush = clamp((t - (activeBeforeV.end - 0.1)) / 0.1)
          pushY = smooth(prePush) * halfH * 0.22 * choreo.rollSign
        }
        const bChoreo = { arrive: 'unspool', live: 'ripple', leave: 'carry', rollSign: choreo.rollSign }
        renderHeroLine(beforeAssets, beforeV, bChoreo, f, pal, {
          ...commonHero,
          arriveU: still ? 1 : clamp((t - beforeV.t) / 0.1),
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
      const handedOff = preNext && preNext.arriveU > 0.28
      if (!handedOff && (!activeBeforeV || leaveU < 0.98)) {
        const mainAlpha = activeBeforeV && !still ? 1 - smooth(clamp((t - activeBeforeV.t) / 0.12)) : 1
        if (mainAlpha > 0.01) {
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
      if (preNext && (leaveU >= 0.45 || preNext.arriveU > 0.28)) {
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
