import { hash } from '/shared/text.js'
import { titleParts } from '/shared/timing.js'
import { context2d, element as $ } from './dom.js'
import type { Song } from '../shared/ipc.js'

const coverFadeMs = 800
const titleFadeMs = 180
const coverWaitMs = 400
// ---- the cover, and a stand-in made of plain colours for a song that has none
const load = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image()
    i.onload = () =>
      i.decode().then(
        () => ok(i),
        () => ok(i),
      )
    i.onerror = no
    i.src = src
  })
function plain(name: string) {
  const o = document.createElement('canvas'),
    c = context2d(o)
  const h = name === 'aloud' ? 244 : hash(name) % 360
  o.width = o.height = 800
  const dye = c.createLinearGradient(0, 0, 800, 800)
  dye.addColorStop(0, `oklch(.72 .12 ${h})`)
  dye.addColorStop(1, `oklch(.32 .08 ${h + 50})`)
  c.fillStyle = dye
  c.fillRect(0, 0, 800, 800)
  if (name === 'aloud') return o
  // A cropped record for a track with no picture.
  const vinyl = c.createConicGradient(-0.35, 460, 502)
  for (let i = 0; i <= 8; i++) vinyl.addColorStop(i / 8, i % 4 === 1 ? '#45454a' : '#101014')
  function disc(radius: number, ink: string | CanvasGradient) {
    c.beginPath()
    c.arc(460, 502, radius, 0, Math.PI * 2)
    c.fillStyle = ink
    c.fill()
  }
  disc(420, vinyl)
  c.strokeStyle = '#ffffff19'
  for (let r = 150; r < 410; r += 4) {
    c.beginPath()
    c.arc(460, 502, r, 0, Math.PI * 2)
    c.stroke()
  }
  disc(138, dye)
  disc(12, '#161619')
  return o
}
export function coverPresentation(
  reduced: MediaQueryList,
  apply: (art: HTMLImageElement | HTMLCanvasElement, image: HTMLImageElement | null) => void,
) {
  let shownArt: string | null = null,
    hold = 0,
    titleTimer = 0
  async function updateCover(s: Song | null) {
    const want = s ? s.art || s.key : 'aloud'
    if (shownArt === want) return
    shownArt = want
    let img: HTMLImageElement | null = null
    if (s?.art)
      try {
        img = await load(s.art)
      } catch {}
    if (shownArt !== want) return
    const art = img || plain(s ? s.name : 'aloud')
    hold = 0
    apply(art, img)
    for (const old of $('cover').children) {
      old.classList.add('off')
      setTimeout(() => old.remove(), coverFadeMs)
    }
    if (!s) return
    if (art instanceof HTMLImageElement) art.alt = ''
    art.className = 'off'
    $('cover').append(art)
    art.getBoundingClientRect()
    art.classList.remove('off')
  }

  function fitTitle() {
    const title = $('title')
    title.classList.remove('long')
    if (title.scrollWidth > title.clientWidth) title.classList.add('long')
  }
  new ResizeObserver(fitTitle).observe($('meta'))
  function name(s: Song) {
    $('name').classList.add('off')
    clearTimeout(titleTimer)
    titleTimer = window.setTimeout(
      () => {
        const { main, note } = titleParts(s.name)
        $('title').replaceChildren(main)
        // (Reload) and (From "Alan Wake 2") are about the song. They aren't its name.
        if (note)
          $('title').append(
            ' ',
            Object.assign(document.createElement('span'), { className: 'note', textContent: note }),
          )
        $('title').title = s.name
        $('artist').title = $('artist').textContent = s.artist
        about(s)
        fitTitle()
        $('name').classList.remove('off')
      },
      !reduced.matches && $('title').textContent ? titleFadeMs : 0,
    )
  }
  function about({ lyrics: l }: Song) {
    const label = $('about')
    if (l?.kind === 'instrumental') label.textContent = 'Instrumental'
    else if (l?.kind !== 'none') label.textContent = ''
    else if (!l.offline) label.textContent = 'No lyrics for this one'
    else label.textContent = l.online ? 'Can’t reach the lyrics right now' : 'Lyrics when you are back online'
  }

  return {
    about,
    updateCover,
    rename: name,
    get holdUntilMs() {
      return hold
    },
    changeSong(song: Song, clear: () => void) {
      if (song.art && shownArt !== song.art) hold = performance.now() + coverWaitMs
      else if (!song.art) clear()
      name(song)
    },
  }
}
