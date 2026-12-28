import { context2d } from './dom.js'
// A word that fills the box it is in, pulled like rubber. It is what Stretch
// does on the stage, for everything on the page that can be pressed.
const c = context2d(document.createElement('canvas')),
  NS = 'http://www.w3.org/2000/svg'
const make = <T extends keyof SVGElementTagNameMap>(tag: T, set: Record<string, string | number>) => {
  const e = document.createElementNS(NS, tag)
  for (const k in set) e.setAttribute(k, String(set[k]))
  return e
}

/** Sets a host's words. Readers and search get the text, eyes get the letters. Call it once Anton is here. */
export function pull(host: HTMLElement, text = host.textContent.trim()) {
  const said = Object.assign(document.createElement('span'), { className: 'quiet', textContent: text })
  host.classList.add('pulled')
  host.replaceChildren(
    said,
    ...text
      .toUpperCase()
      .split(host.dataset.pull === 'words' ? ' ' : '\n')
      .map((word) => {
        c.font = '100px Anton'
        const m = c.measureText(word),
          w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
          h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
        const svg = make('svg', {
          viewBox: [-m.actualBoundingBoxLeft, -m.actualBoundingBoxAscent, w, h]
            .map((v) => v.toFixed(1))
            .join(' '),
          preserveAspectRatio: 'none',
          'aria-hidden': 'true',
        })
        const letters = make('text', { 'font-family': 'Anton', 'font-size': 100 })
        letters.textContent = word
        svg.append(letters)
        svg.style.setProperty('--wide', (w / h).toFixed(3))
        return svg
      }),
  )
  host.style.setProperty(
    '--wide',
    [...host.querySelectorAll('svg')].reduce((n, s) => n + +s.style.getPropertyValue('--wide'), 0).toFixed(3),
  )
}
export const pullAll = () => {
  for (const e of document.querySelectorAll<HTMLElement>('[data-pull]')) pull(e)
}
