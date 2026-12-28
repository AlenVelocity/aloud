import type { LookId, LookInfo } from '../stage/looks/types.js'

const previewDelayMs = 130
const restoreDelayMs = 160

export interface TileState {
  chosen: LookId
  on: LookId
  can(id: LookId): boolean
}
interface TileOptions {
  /** How many there are in a row, for the arrow keys. */
  across: number
  choose(id: LookId): void
  audition(id: LookId | null): void
  /** The pointer is on this one. */
  told?(id: LookId | null): void
}

/** A picture of each look to press. Rest on one to try it on, and leave to go back. The one that is set is white. */
export function makeLookTiles(
  grid: HTMLElement,
  looks: readonly LookInfo[],
  { across, choose, audition, told = () => {} }: TileOptions,
) {
  const tiles = new Map<LookId, HTMLButtonElement>()
  let state: TileState = { chosen: 'auto', on: 'lyrics', can: () => true },
    trying: LookId | null = null,
    timer = 0
  for (const look of looks) {
    const b = document.createElement('button')
    b.setAttribute('role', 'radio')
    b.setAttribute('aria-label', look.name)
    if (look.id === 'auto') b.innerHTML = '<i>Auto</i>'
    else if (look.id === 'lyrics') b.innerHTML = '<i class="lines"><s></s>Lyrics<s></s></i>'
    else {
      const pic = new Image()
      pic.src = `looks/${look.id}.webp`
      pic.alt = ''
      pic.draggable = false
      b.append(pic)
    }
    b.addEventListener('click', () => pick(look.id))
    b.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') attempt(look.id, previewDelayMs)
    })
    grid.append(b)
    tiles.set(look.id, b)
  }
  grid.addEventListener('pointerleave', () => attempt(null, restoreDelayMs))
  grid.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const at = looks.findIndex((l) => tiles.get(l.id) === document.activeElement)
    for (let i = at + by; i >= 0 && i < looks.length; i += Math.sign(by))
      if (state.can(looks[i].id)) {
        tiles.get(looks[i].id)?.focus()
        return pick(looks[i].id)
      }
  })
  function attempt(id: LookId | null, wait: number) {
    clearTimeout(timer)
    told(id)
    timer = window.setTimeout(() => {
      trying = id && state.can(id) ? id : null
      audition(trying)
    }, wait)
  }
  function stop() {
    clearTimeout(timer)
    trying = null
    audition(null)
  }
  function pick(id: LookId) {
    if (!state.can(id)) return
    stop()
    choose(id)
  }
  return {
    get trying() {
      return trying
    },
    stop,
    /** chosen: the tile that is set. on: what is on screen. can(id): whether this song can use it. */
    set(next: TileState) {
      state = next
      for (const [id, b] of tiles) {
        b.setAttribute('aria-checked', String(id === state.chosen))
        b.setAttribute('aria-disabled', String(!state.can(id)))
        b.tabIndex = id === state.chosen ? 0 : -1
        b.classList.toggle('on', id === state.on && state.chosen === 'auto')
      }
    },
  }
}
