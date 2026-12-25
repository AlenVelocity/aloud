// Lets a finished film stand in for the drawn stage. A film is a web page with window.app = {seek(t), play(), stop(), t, dur},
// whose picture depends only on t. It is shown in a frame over the canvas and is never started: it is only told the time.
export async function openFilm(url, host) {
  const f = document.createElement('iframe'); f.src = url; f.className = 'film'; f.setAttribute('sandbox', 'allow-scripts allow-same-origin'); host.append(f)
  await new Promise((ok, no) => { f.onload = ok; f.onerror = no; setTimeout(no, 8000) })
  for (let i = 0; i < 200 && !f.contentWindow?.app?.seek; i++) await new Promise(r => setTimeout(r, 25))
  const a = f.contentWindow?.app; if (!a?.seek) { f.remove(); throw new Error('not a film') } a.stop?.()
  let last = -1; return { dur: a.dur, info: { film: true }, draw(_, __, ___, t) { if (t !== last) a.seek((last = t)) }, close() { f.remove() } }
}
