import type { CoverImage } from './types.js'
import { evictions, recentSpares } from './budget.js'
import type {
  LookInfo,
  LookId,
  LookKind,
  RendererId,
  LookModule,
  LookView,
  LookRecord,
  FrameOptions,
  Ink,
} from './types.js'
import { frameFor } from './frame.js'

// Every way Aloud can show a song, and the one place they are opened.

// words: needs timed lyrics. sound: plays under any song, or with none.
// energy says what that slider does to a look. Without it, the look sets its own.
// hears: moves with the music. The others only follow the singing.
function registry<
  const T extends {
    id: string
    kind: LookKind
    name: string
    says: string
    energy?: string
    hears?: boolean
  },
>(items: T[]) {
  const entries: (T & { energy?: string; hears?: boolean })[] = items
  return entries
}
export const LOOKS = registry([
  {
    id: 'auto',
    name: 'Auto',
    kind: 'any',
    says: 'Picks looks to suit the song',
    energy: 'How hard everything moves',
  },
  { id: 'lyrics', name: 'Lyrics', kind: 'page', says: 'The whole song, line by line' },
  {
    id: 'prism',
    name: 'Prism',
    kind: 'words',
    says: 'Printed in plates that slide apart',
    energy: 'How far the plates slide',
  },
  {
    id: 'paper',
    name: 'Paper',
    kind: 'words',
    says: 'Flat colour, heavy type',
    energy: 'How hard the words land',
  },
  { id: 'dive', name: 'Dive', kind: 'words', says: 'The next line is inside this one' },
  { id: 'stretch', name: 'Stretch', kind: 'words', says: 'Words stretch to fill the window' },
  {
    id: 'inkwell',
    name: 'Inkwell',
    kind: 'words',
    says: 'Every line in the ink of the last one',
    energy: 'How hard the words and the music land',
    hears: true,
  },
  { id: 'liquid', name: 'Liquid', kind: 'words', says: 'Words in liquid metal' },
  {
    id: 'dust',
    name: 'Dust',
    kind: 'words',
    says: 'Words made of loose grains',
    energy: 'How far the beat throws the grains',
    hears: true,
  },
  {
    id: 'trails',
    name: 'Trails',
    kind: 'words',
    says: 'Echoes fan out behind the words',
    energy: 'How fast the echoes run',
  },
  {
    id: 'melt',
    name: 'Melt',
    kind: 'sound',
    says: 'Paint that keeps flowing',
    energy: 'How hard it boils',
    hears: true,
  },
  {
    id: 'sleeve',
    name: 'Sleeve',
    kind: 'sound',
    says: 'The cover comes apart',
    energy: 'How often it breaks, and how small',
    hears: true,
  },
  {
    id: 'iris',
    name: 'Iris',
    kind: 'sound',
    says: 'A ring of folded light',
    energy: 'How wide the music opens it',
    hears: true,
  },
  {
    id: 'slipstream',
    name: 'Slipstream',
    kind: 'sound',
    says: 'A tunnel of light',
    energy: 'How much the walls bend',
    hears: true,
  },
  {
    id: 'silk',
    name: 'Silk',
    kind: 'sound',
    says: 'Ribbons of light',
    energy: 'How high the ribbons swing',
    hears: true,
  },
])
export function isLookId(value: unknown): value is LookId {
  return LOOKS.some((l) => l.id === value)
}
export function lookOf(id: LookId): LookInfo
export function lookOf(id: unknown): LookInfo | undefined
export function lookOf(id: unknown): LookInfo | undefined {
  return LOOKS.find((l) => l.id === id)
}

const FILES = { iris: 'neon', slipstream: 'neon', silk: 'neon' } as const
export const fileOf = (id: RendererId) =>
  './' + (id === 'iris' || id === 'slipstream' || id === 'silk' ? FILES[id] : id) + '.js'

const neon = () => import('./neon.js')
const loaders = {
  prism: () => import('./prism.js'),
  paper: () => import('./paper.js'),
  dive: () => import('./dive.js'),
  stretch: () => import('./stretch.js'),
  inkwell: () => import('./inkwell.js'),
  liquid: () => import('./liquid.js'),
  dust: () => import('./dust.js'),
  trails: () => import('./trails.js'),
  melt: () => import('./melt.js'),
  sleeve: () => import('./sleeve.js'),
  iris: neon,
  slipstream: neon,
  silk: neon,
} satisfies Record<RendererId, () => Promise<LookModule>>
export function loadLook<K extends RendererId>(id: K): ReturnType<(typeof loaders)[K]>
export function loadLook(id: RendererId): Promise<LookModule>
export function loadLook(id: RendererId): Promise<LookModule> {
  return loaders[id]()
}

interface OpenLook {
  canvas: HTMLCanvasElement
  view: LookView | null
  drawn?: number
  used: number
  gone?: boolean
  loading: Promise<boolean>
}
/**
 * Keeps the looks that are on, or about to be, each with a canvas of its own.
 * Opening one compiles shaders, so ready() does it ahead of time and draw()
 * only ever shows a look that has already painted a frame. spares is how many
 * it keeps after a change, for going back to them.
 */
export function openLooks(
  host: HTMLElement,
  trouble: (id: RendererId | null) => void = () => {},
  spares = recentSpares,
) {
  const open = new Map<RendererId, OpenLook>(),
    broken = new Set<LookId>()
  let record: LookRecord | null = null,
    cover: CoverImage | null = null,
    on: RendererId | null = null,
    last: number | undefined,
    size = { w: 1, h: 1, dpr: 1 }

  function drop(id: RendererId) {
    const it = open.get(id)
    if (!it) return
    open.delete(id)
    it.gone = true
    try {
      it.view?.close()
    } catch {}
    it.canvas.remove()
    it.canvas.width = it.canvas.height = 1
    // A browser only allows sixteen of these, and takes away the oldest one when there are more.
    if (it.view) it.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
    if (on === id) on = null
  }
  function fail(id: RendererId, e: unknown) {
    console.warn(id, 'unavailable', e)
    drop(id)
    broken.add(id)
    trouble(id)
  }
  /** Loads a look and gives it the song. Resolves to true once it can draw. */
  function ready(id: RendererId) {
    if (broken.has(id)) return Promise.resolve(false)
    const had = open.get(id)
    if (had) {
      had.used = performance.now()
      return had.loading
    }
    const canvas = document.createElement('canvas')
    canvas.hidden = true
    canvas.className = 'look'
    host.append(canvas)
    const it: OpenLook = {
      loading: Promise.resolve(false),
      canvas,
      view: null,
      drawn: undefined,
      used: performance.now(),
    }
    open.set(id, it)
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      if (!it.gone) {
        drop(id)
        trouble(null)
      }
    })
    it.loading = loadLook(id)
      .then((mod) => {
        if (it.gone) return false
        canvas.width = size.w
        canvas.height = size.h
        it.view = mod.open(canvas, id)
        it.view.cover?.(cover)
        it.view.song(record)
        return true
      })
      .catch((e) => {
        fail(id, e)
        return false
      })
    // Two on the go and one to come back to. The rest give their memory back.
    for (const k of evictions(open, on, id, spares)) drop(k)
    return it.loading
  }
  function each(f: (it: OpenLook, view: LookView) => void) {
    for (const [id, it] of [...open])
      if (it.view)
        try {
          f(it, it.view)
        } catch (e) {
          fail(id, e)
        }
  }
  return {
    ready,
    get on() {
      return on
    },
    has: (id: RendererId) => !!open.get(id)?.view,
    broken: (id: LookId) => broken.has(id),
    forgive() {
      broken.clear()
    },
    song(r: LookRecord | null) {
      record = r
      last = undefined
      each((it, view) => {
        view.song(r)
        it.drawn = undefined
      })
    },
    cover(img: CoverImage | null) {
      cover = img
      each((_, view) => view.cover?.(img))
    },
    /** The size everything is drawn at, in pixels. */
    room(w: number, h: number, dpr: number) {
      size = { w, h, dpr }
      each((it) => {
        it.canvas.width = w
        it.canvas.height = h
        it.drawn = undefined
      })
    },
    hide() {
      if (on) {
        const it = open.get(on)
        if (it) it.canvas.hidden = true
      }
      on = null
    },
    /** Draws one moment. False if the look isn't ready, in which case what was up stays up. */
    draw(id: RendererId, t: number, ink: Ink[], options: FrameOptions) {
      const it = open.get(id)
      if (!it?.view) {
        ready(id)
        return false
      }
      const turned = on !== id
      try {
        it.view.draw(
          frameFor(record, ink, it.canvas, t, it.drawn, {
            ...options,
            levels: lookOf(id).hears ? options.levels : undefined,
            dpr: size.dpr,
            cut: options.cut || (turned && it.drawn === undefined),
          }),
        )
      } catch (e) {
        fail(id, e)
        return false
      }
      it.drawn = last = t
      it.used = performance.now()
      if (turned) {
        it.canvas.hidden = false
        const before = on,
          old = before && open.get(before)
        if (old) old.canvas.hidden = true
        on = id
        if (before && !spares) drop(before)
      }
      return true
    },
    /** Paints one hidden frame, so the first one on screen isn't the slow one. */
    warm(id: RendererId, t: number, ink: Ink[], options: FrameOptions) {
      const it = open.get(id)
      if (!it?.view || on === id) return
      try {
        it.view.draw(
          frameFor(record, ink, it.canvas, t, undefined, {
            ...options,
            levels: lookOf(id).hears ? options.levels : undefined,
            dpr: size.dpr,
            cut: true,
          }),
        )
        it.drawn = undefined
      } catch (e) {
        fail(id, e)
      }
    },
    get last() {
      return last
    },
    /** Gives back the memory of everything but the one that is on. */
    trim() {
      for (const id of [...open.keys()]) if (id !== on) drop(id)
    },
    close() {
      for (const id of [...open.keys()]) drop(id)
    },
  }
}
