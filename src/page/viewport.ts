import { fitPixels } from '/stage/looks/budget.js'
import type { openLooks } from '../stage/looks/index.js'
import type { openStage } from '../stage/index.js'
import type { VisibleLook } from './selection.js'
import { makeEffort } from './effort.js'
export function viewport(canvas: HTMLCanvasElement, wakeUp: () => void) {
  const body = document.body.classList
  let deck = 0,
    ratio = 0
  let previous: { fit: number; w: number; h: number } | undefined
  // ---- where things go. the stage is told in its own pixels
  // A look gets every pixel up to 1440p. If this computer can't keep up with
  // one of them, that one is drawn a little smaller.
  const effort = makeEffort()
  function sizeLooks(looks: ReturnType<typeof openLooks>, showing: VisibleLook) {
    const fit = fitPixels(canvas.width, canvas.height) * effort.size(showing)
    if (previous?.fit === fit && previous.w === canvas.width && previous.h === canvas.height) return
    previous = { fit, w: canvas.width, h: canvas.height }
    looks.room(Math.round(canvas.width * fit), Math.round(canvas.height * fit), ratio * fit)
  }
  function size(stage: ReturnType<typeof openStage>) {
    const cssWidth = innerWidth,
      cssHeight = innerHeight,
      deviceRatio = devicePixelRatio || 1,
      canvasWidth = Math.round(cssWidth * deviceRatio),
      canvasHeight = Math.round(cssHeight * deviceRatio)
    if (canvas.width === canvasWidth && canvas.height === canvasHeight && ratio === deviceRatio) return
    ratio = deviceRatio
    effort.forget()
    canvas.width = canvasWidth
    canvas.height = canvasHeight
    const short = cssHeight < 440,
      small = cssWidth < 840 || cssWidth / cssHeight < 1.15 || cssHeight < 500
    body.toggle('small', small)
    body.toggle('short', short)
    deck = small ? parseFloat(getComputedStyle(document.body).getPropertyValue('--deck')) : 0
    const coverSize = Math.round(
      small
        ? Math.min(cssWidth * 0.68, cssHeight - 240, 480)
        : Math.min(cssWidth * 0.31, cssHeight * 0.55, cssHeight - 252),
    )
    const coverLeft = Math.round((cssWidth * 0.47 - coverSize) / 2)
    const left = small ? cssWidth * 0.075 : cssWidth * 0.48
    const width = (small ? cssWidth * 0.925 : cssWidth * 0.94) - left
    const em = small
      ? Math.min(width / 11.8, (cssHeight - deck) / 7.5, 56)
      : Math.min(width / 12.65, cssHeight / 13.8)
    const style = document.documentElement.style
    style.setProperty('--s', Math.max(140, coverSize) + 'px')
    style.setProperty('--x', coverLeft + 'px')
    style.setProperty('--center', left + width / 2 + 'px')
    stage.room({ x: left * deviceRatio, width: width * deviceRatio, em: Math.round(em * deviceRatio) })
    wakeUp()
  }

  return {
    size,
    sizeLooks,
    effort,
    get ratio() {
      return ratio
    },
    get floor() {
      return deck * ratio
    },
  }
}
