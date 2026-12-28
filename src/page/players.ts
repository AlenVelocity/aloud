// Which player the song comes from, and the list of every one that is open, to pick another.
import { element as $ } from './dom.js'
import type { AloudBridge, MainMessages, PlaybackReport } from '../shared/ipc.js'
import { makeSwitch } from './scale.js'
import { playerRows, switchSays, type Row } from './player-rows.js'

const edgePx = 12,
  gapPx = 8

export function makePlayers({ say, wake }: { say: AloudBridge['say']; wake(): void }) {
  const panel = $('players'),
    label = $('player'),
    elsewhere = $('elsewhere'),
    rows = $('open'),
    buttons = new Map<string, HTMLButtonElement>()
  let all: MainMessages['players'] = { stay: null, list: [] },
    from: string | null = null
  const onOff = (yes: boolean) => (yes ? 'On' : 'Off')
  const auto = makeSwitch($('auto'), {
    stops: [false, true],
    say: onOff,
    input: (yes) => say('auto', yes),
  })
  $('autoValue').addEventListener('click', auto.next)
  const opener = () => (document.body.classList.contains('empty') ? elsewhere : label)

  function make(id: string) {
    const b = document.createElement('button')
    b.setAttribute('role', 'radio')
    b.innerHTML = '<span class="face"></span><span class="who"><b></b><small></small></span><em>Playing</em>'
    b.addEventListener('click', () => {
      panel.hidePopover()
      if (id !== from) say('player', id)
    })
    buttons.set(id, b)
    return b
  }
  function dress(b: HTMLButtonElement, { id, app, says, playing, icon, open }: Row) {
    const part = (name: string) => b.querySelector<HTMLElement>(name)!
    b.setAttribute('aria-checked', String(id === from))
    b.disabled = !open
    part('b').textContent = app
    part('small').textContent = says
    part('em').hidden = !playing
    const face = part('.face'),
      want = icon ?? ''
    if (face.dataset.icon === want && face.childNodes.length) return
    face.dataset.icon = want
    if (!icon) return face.replaceChildren(app.slice(0, 1))
    const picture = Object.assign(new Image(), { src: icon, alt: '', draggable: false })
    face.replaceChildren(picture)
  }
  function draw() {
    const list = playerRows(all),
      live = new Set(list.map((row) => row.id))
    for (const [id, b] of buttons)
      if (!live.has(id)) {
        b.remove()
        buttons.delete(id)
      }
    list.forEach((row, i) => {
      const b = buttons.get(row.id) ?? make(row.id)
      dress(b, row)
      // moving one that is in its place already would take the keyboard away from it
      if (rows.children[i] !== b) rows.insertBefore(b, rows.children[i] ?? null)
    })
    // Tab goes to the one that is on, and the arrows to the rest
    const on = from === null ? undefined : buttons.get(from),
      first = on && !on.disabled ? on : rows.querySelector('button:enabled')
    for (const b of buttons.values()) b.tabIndex = b === first ? 0 : -1
    auto.set(!all.stay)
    $('autoValue').textContent = onOff(!all.stay)
    $('autoSays').textContent = switchSays(all)
    elsewhere.hidden = !all.list.length
  }

  // Above the title of the song, so that stays readable, or below the button in an empty window.
  function place() {
    const at = opener().getBoundingClientRect(),
      { offsetWidth: w, offsetHeight: h } = panel
    const empty = opener() === elsewhere
    const left = empty ? at.left + (at.width - w) / 2 : $('name').getBoundingClientRect().left - edgePx
    const above = (empty ? at : $('title').getBoundingClientRect()).top - gapPx - h,
      below = at.bottom + gapPx
    const fits = empty && below + h <= innerHeight - edgePx
    const top = fits ? below : Math.max(edgePx, above)
    panel.style.left = Math.round(Math.max(edgePx, Math.min(innerWidth - w - edgePx, left))) + 'px'
    panel.style.top = Math.round(top) + 'px'
  }
  // The next song can move the title across the window while the list is open.
  function stay() {
    if (!panel.matches(':popover-open')) return
    place()
    requestAnimationFrame(stay)
  }
  panel.addEventListener('beforetoggle', (e) => {
    if (e instanceof ToggleEvent && e.newState === 'open') panel.style.opacity = '0'
  })
  panel.addEventListener('toggle', (e) => {
    if (e instanceof ToggleEvent && e.newState === 'open') {
      stay()
      panel.style.opacity = ''
      rows.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true })
    } else if (panel.contains(document.activeElement) || document.activeElement === opener()) {
      // So that the space bar plays and pauses again.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    }
    wake()
  })
  rows.addEventListener('keydown', (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const list = [...rows.querySelectorAll<HTMLButtonElement>('button:enabled')],
      i = list.findIndex((b) => b === document.activeElement)
    list[(i + by + list.length) % list.length].focus()
  })

  return {
    get open() {
      return panel.matches(':popover-open')
    },
    tick(dt: number) {
      if (this.open) auto.tick(dt)
    },
    /** From the keyboard. There is nothing to choose where there is no list. */
    toggle() {
      if (!opener().hidden) panel.togglePopover()
    },
    hide() {
      if (panel.matches(':popover-open')) panel.hidePopover()
    },
    hear(next: MainMessages['players']) {
      all = next
      draw()
    },
    /** The player that is followed. */
    source(report: Pick<PlaybackReport, 'from' | 'app'>) {
      if (label.dataset.app !== (report.app ?? '')) {
        label.dataset.app = report.app ?? ''
        label.hidden = !report.app
        $('playerName').textContent = 'on ' + report.app
      }
      if (from === report.from) return
      from = report.from
      draw()
    },
  }
}
