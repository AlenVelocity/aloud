interface FilmWindow extends Window {
  app?: { seek(t: number): void; stop?(): void; play?(): void; t: number; dur: number }
}
const loadTimeoutMs = 8000,
  maxReadyChecks = 200,
  readyIntervalMs = 25
// Lets a finished film stand in for the drawn stage. A film is a web page with window.app = {seek(t), play(), stop(), t, dur},
// whose picture depends only on t. It is shown in a frame over the canvas and is never started: it is only told the time.
export async function openFilm(url: string, host: HTMLElement) {
  const f = document.createElement('iframe')
  f.src = url
  f.className = 'film'
  f.setAttribute('sandbox', 'allow-scripts allow-same-origin')
  host.append(f)
  await new Promise((ok, no) => {
    f.onload = ok
    f.onerror = no
    setTimeout(no, loadTimeoutMs)
  })
  for (let i = 0; i < maxReadyChecks && !(f.contentWindow as FilmWindow | null)?.app?.seek; i++)
    await new Promise((r) => setTimeout(r, readyIntervalMs))
  const a = (f.contentWindow as FilmWindow | null)?.app
  if (!a?.seek) {
    f.remove()
    throw new Error('not a film')
  }
  a.stop?.()
  let last = -1
  return {
    dur: a.dur,
    info: { film: true },
    draw(_: unknown, __: unknown, ___: unknown, t: number) {
      if (t !== last) a.seek((last = t))
    },
    close() {
      f.remove()
    },
  }
}
