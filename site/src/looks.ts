import { loadLook, lookOf, LOOKS } from '../../src/stage/looks/index.js'
import type { LookId, LookView, LookModule } from '../../src/stage/looks/types.js'
import type { DemoSong } from './songs.js'

export type ViewId = Exclude<LookId, 'auto'>
export interface View extends LookView {
  sung?(song: DemoSong['sung']): void
}

// The desktop Lyrics page owns an entire stage. Give it the same lifetime
// as the other views so it can participate in the website tour.
export async function load(id: ViewId): Promise<(canvas: HTMLCanvasElement) => View> {
  if (id !== 'lyrics') {
    const module: LookModule = await loadLook(id)
    return (canvas) => module.open(canvas, id)
  }
  const { openStage } = await import('../../src/stage/index.js')
  return (canvas) => {
    const stage = openStage(canvas)
    let size = ''
    return {
      song() {},
      sung: (song) => stage.song(song),
      cover: (img) => {
        if (img) stage.cover(img)
      },
      draw(f) {
        const tall = f.h > f.w,
          now = [f.w, f.h].join()
        if (now !== size) {
          size = now
          stage.room({
            x: f.w * (tall ? 0.08 : 0.16),
            width: f.w * (tall ? 0.86 : 0.72),
            em: Math.round(tall ? f.w / 10 : Math.min(f.w / 15, f.h / 7.6)),
          })
        }
        stage.draw(f.t, f.dt, { moving: true, floor: 0, scrubbing: f.cut, reduced: f.still })
      },
      close() {
        canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
      },
    }
  }
}

const test = document.createElement('canvas').getContext('webgl2')
export const webgl = !!test && !/[?&]nogl\b/.test(location.search)
test?.getExtension('WEBGL_lose_context')?.loseContext()
export const can = (id: LookId) => webgl || /^(auto|dive|inkwell|paper|stretch)$/.test(id)
export { LOOKS, lookOf }
