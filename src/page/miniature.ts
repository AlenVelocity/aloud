import type { Song } from '../shared/ipc.js'
import type { CoverImage, FrameOptions, Ink, RendererId } from '../stage/looks/types.js'
import type { VisibleLook } from './selection.js'
import { openStage, setTongue } from '/stage/index.js'
import { openLooks } from '/stage/looks/index.js'
import { prepareSong } from './prepare-song.js'

type Stage = ReturnType<typeof openStage>
export interface Cover {
  art: HTMLImageElement | HTMLCanvasElement | null
  img: CoverImage | null
}
interface Size {
  w: number
  h: number
  dpr: number
}
// Lyrics in a small window: the same share of it as on a phone-sized page.
const sideShare = 0.075,
  lettersAcross = 11.8,
  lettersDown = 7.5

/**
 * One version of a song in a box of its own, in whichever look is asked for.
 * It has at most one look open, because nine of these are on the screen at once.
 */
export function makeMiniature(host: HTMLElement, can: (id: RendererId) => boolean = () => true) {
  const looks = openLooks(host, () => {}, 0)
  let prepared: ReturnType<typeof prepareSong> | null = null,
    page: { canvas: HTMLCanvasElement; stage: Stage } | null = null,
    cover: Cover = { art: null, img: null },
    size: Size = { w: 1, h: 1, dpr: 1 },
    on: VisibleLook | null = null,
    before: number | undefined,
    closed = false

  function openPage() {
    const canvas = document.createElement('canvas')
    canvas.className = 'look'
    canvas.hidden = true
    host.append(canvas)
    page = { canvas, stage: openStage(canvas) }
    if (cover.art) page.stage.cover(cover.art)
    page.stage.song(prepared?.page ?? null)
    fitPage()
  }
  function closePage() {
    page?.stage.close()
    page?.canvas.remove()
    page = null
  }
  function fitPage() {
    if (!page) return
    const { w, h } = size
    page.canvas.width = w
    page.canvas.height = h
    const width = w * (1 - 2 * sideShare)
    page.stage.room({
      x: w * sideShare,
      width,
      em: Math.round(Math.min(width / lettersAcross, h / lettersDown)),
    })
  }
  return {
    get on() {
      return on
    },
    get timed() {
      return prepared?.page?.kind === 'timed'
    },
    get shots() {
      return prepared?.shots ?? []
    },
    /** Something is moving by itself, so it has to be drawn even in a pause. */
    get restless() {
      return !!page && on === 'lyrics' && !page.stage.resting
    },
    has: (id: VisibleLook) => (id === 'lyrics' ? !!page : looks.has(id)),
    broken: (id: VisibleLook) => looks.broken(id),
    song(song: Song) {
      const next = (prepared = prepareSong(song, can))
      next.fonts?.then(() => {
        if (!closed && prepared === next) this.song(song)
      })
      page?.stage.song(next.page)
      looks.song(next.record)
    },
    cover(next: Cover) {
      cover = next
      if (next.art) page?.stage.cover(next.art)
      looks.cover(next.img)
    },
    room(next: Size) {
      if (next.w === size.w && next.h === size.h && next.dpr === size.dpr) return
      size = next
      setTongue(prepared?.tongue)
      fitPage()
      looks.room(next.w, next.h, next.dpr)
    },
    /** Draws one moment. False while the look is still opening. What was up stays up until then. */
    draw(id: VisibleLook, t: number, nowMs: number, ink: Ink[], options: FrameOptions & { moving: boolean }) {
      setTongue(prepared?.tongue)
      const dt = before === undefined ? 0 : Math.min(0.1, (nowMs - before) / 1000)
      before = nowMs
      if (id === 'lyrics') {
        if (!page) openPage()
        page!.stage.draw(t, dt, {
          moving: options.moving,
          floor: 0,
          scrubbing: !!options.still,
          reduced: !!options.still,
        })
        page!.canvas.hidden = false
        looks.close()
      } else {
        if (!looks.draw(id, t, ink, options)) {
          if (on && on !== id) {
            if (on === 'lyrics')
              page?.stage.draw(t, dt, {
                moving: options.moving,
                floor: 0,
                scrubbing: false,
                reduced: !!options.still,
              })
            else looks.draw(on, t, ink, options)
          }
          return false
        }
        closePage()
      }
      on = id
      return true
    },
    close() {
      closed = true
      closePage()
      looks.close()
    },
  }
}
