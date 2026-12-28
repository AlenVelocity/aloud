import { element as $, context2d } from './dom.js'
import type { Stage } from './stage.js'

import { button } from './buttons.js'
import { inks, sample } from '../../src/stage/kinetic/ink.js'
import { rgb } from '../../src/stage/looks/kit.js'
import { COVERS, drawn } from './covers.js'

export function coverPicker(stage: Stage, arrive: () => void) {
  const html = document.documentElement
  // ---- colours. One cover, three pairs, and everything on the page uses them.
  const SEED = 13,
    dockContrast = 8.5,
    buttonContrast = 4.5
  const shine = (c: string) =>
    rgb(c)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0)
  const contrast = (a: string, b: string) => {
    const [x, y] = [shine(a), shine(b)].sort((a, b) => b - a)
    return (x + 0.05) / (y + 0.05)
  }
  const css = (c: string) =>
    `rgb(${rgb(c)
      .map((v) => Math.round(v * 255))
      .join(' ')})`
  function dye(canvas: HTMLCanvasElement) {
    const pairs = inks(SEED, sample(canvas))
    stage.ink(pairs, canvas)
    // Small type sits on the dock, so it goes deeper until everything there reads.
    const [first, second, third] = pairs,
      type = third.type
    let l = 1,
      dock = css(third.ground)
    while (contrast(type, dock) < dockContrast && l > 0.4 && shine(type) > 0.5) {
      l -= 0.04
      dock = `rgb(${rgb(third.ground)
        .map((v) => Math.round(v * l * 255))
        .join(' ')})`
    }
    // The loud one of the other two is for what is on and what to press.
    const loud = [second, first].find((p) => contrast(p.ground, dock) >= buttonContrast) ?? {
      ground: type,
      type: dock,
    }
    for (const [k, v] of Object.entries({
      room: css(first.ground),
      dock,
      type,
      words: css(first.type),
      loud: css(loud.ground),
      on: css(loud.type),
    }))
      html.style.setProperty('--' + k, v)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dock)
    const small = Object.assign(document.createElement('canvas'), { width: 240, height: 240 })
    context2d(small).drawImage(canvas, 0, 0, 240, 240)
    $('sleeve').replaceChildren(small)
  }

  let cover = 0
  const YOURS = 'Yours can be any picture. It stays on this device.'
  const pickCover = (i: number) => {
    cover = i
    $('yours').textContent = YOURS
    const c = COVERS[i]
    dye((c.art ??= drawn(c)))
    for (const [k, b] of [...$('covers').children].entries()) b.setAttribute('aria-checked', String(k === i))
    arrive()
  }
  for (const [i, c] of COVERS.entries()) {
    const b = button($('covers'), c.id, '', { title: c.says })
    b.setAttribute('role', 'radio')
    b.setAttribute('aria-label', c.says)
    const o = Object.assign(document.createElement('canvas'), { width: 160, height: 160 })
    context2d(o).drawImage((c.art ??= drawn(c)), 0, 0, 160, 160)
    b.append(o)
    b.onclick = () => pickCover(i)
  }
  const yours = Object.assign(document.createElement('label'), {
    className: 'yours',
    innerHTML: '<input type="file" accept="image/*"><span data-pull>Yours</span>',
  })
  $('covers').append(yours)
  const fileInput = yours.querySelector('input')
  if (fileInput)
    fileInput.onchange = () => {
      use(fileInput.files?.[0])
      fileInput.value = ''
    }
  async function use(file?: File) {
    if (!file) return
    try {
      const img = await createImageBitmap(file),
        n = Math.min(img.width, img.height),
        c = document.createElement('canvas')
      c.width = c.height = Math.min(1200, n)
      context2d(c).drawImage(img, (img.width - n) / 2, (img.height - n) / 2, n, n, 0, 0, c.width, c.width)
      dye(c)
      for (const b of $('covers').children) b.setAttribute('aria-checked', String(b === yours))
      arrive()
      const small = Object.assign(document.createElement('canvas'), { width: 160, height: 160 })
      context2d(small).drawImage(c, 0, 0, 160, 160)
      yours.querySelector('canvas')?.remove()
      yours.append(small)
      $('yours').textContent = YOURS
    } catch {
      $('yours').textContent = 'That file didn’t open as a picture.'
    }
  }

  const next = () => pickCover((cover + 1) % COVERS.length)
  $('sleeve').onclick = next
  return { next, pickCover }
}
