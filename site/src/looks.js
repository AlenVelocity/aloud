// The app's own looks, each one a file that is fetched when it is first wanted.
import { fileOf, lookOf, LOOKS } from '../../src/stage/looks/index.js'

const files = import.meta.glob('../../src/stage/looks/{prism,paper,dive,stretch,coil,liquid,dust,trails,melt,sleeve,neon}.js')
const file = id => files['../../src/stage/looks/' + fileOf(id).slice(2)]

// The Lyrics page is not a look to the app. This gives it the same handles.
async function lyrics() {
  const { openStage } = await import('../../src/stage/index.js')
  return { open(canvas) {
    const stage = openStage(canvas)
    let size = ''
    return {
      song() {}, sung: s => stage.song(s), cover: img => stage.cover(img),
      draw(f) {
        const tall = f.h > f.w, now = [f.w, f.h].join()
        if (now !== size) { size = now; stage.room({ x: f.w * (tall ? .08 : .16), width: f.w * (tall ? .86 : .72), em: Math.round(tall ? f.w / 10 : Math.min(f.w / 15, f.h / 7.6)) }) }
        stage.draw(f.t, f.dt, { moving: true, floor: 0, scrubbing: f.cut, reduced: f.still })
      },
      close() { canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext() },
    }
  } }
}
export const load = id => id === 'lyrics' ? lyrics() : file(id)()

const test = document.createElement('canvas').getContext('webgl2')
/** Dive, Paper and Stretch draw without WebGL. The others need it. */
export const webgl = !!test && !/[?&]nogl\b/.test(location.search)
test?.getExtension('WEBGL_lose_context')?.loseContext()
export const can = id => webgl || /^(auto|dive|paper|stretch)$/.test(id)
export { LOOKS, lookOf }
