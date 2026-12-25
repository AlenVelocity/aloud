// The controls. They are there while the mouse is, and gone a moment later.
import { isCJ } from '/shared/text.js'
const $ = q => document.getElementById(q), clockText = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const PLAY = 'M7.5 4.8v14.4a.9.9 0 0 0 1.4.75l11-7.2a.9.9 0 0 0 0-1.5l-11-7.2a.9.9 0 0 0-1.4.75z', PAUSE = 'M7 4.5h3.2a.6.6 0 0 1 .6.6v13.8a.6.6 0 0 1-.6.6H7a.6.6 0 0 1-.6-.6V5.1a.6.6 0 0 1 .6-.6zM13.8 4.5H17a.6.6 0 0 1 .6.6v13.8a.6.6 0 0 1-.6.6h-3.2a.6.6 0 0 1-.6-.6V5.1a.6.6 0 0 1 .6-.6z'
const IN = 'M5 5h6v2H7v4H5zM13 17h4v-4h2v6h-6z', OUT = 'M11 11H5V9h4V5h2zM13 13h6v2h-4v4h-2z'

export function makeControls({ clock, say, info, setNudge, seek }) {
  let timer = 0, open = false, held = false, noteTimer = 0, full = false, hover = 0, last = -1
  const set = v => { if (open !== v) { open = v; document.body.classList.toggle('open', v); say('chrome', v) } document.body.classList.toggle('still', !v) }
  const wake = (ms = 2200) => { set(true); clearTimeout(timer); timer = setTimeout(() => { if (held || document.querySelector('.chrome button:hover, #track:hover') || document.activeElement?.matches?.('.chrome :focus-visible')) wake(1200); else set(false) }, ms) }
  let mx = null, my = 0
  addEventListener('mousemove', e => { if (mx == null) { mx = e.screenX; my = e.screenY } else if (Math.abs(e.screenX - mx) + Math.abs(e.screenY - my) > 3) { wake(); mx = e.screenX; my = e.screenY } })
  addEventListener('focusin', e => { if (e.target.matches?.('.chrome :focus-visible')) wake() })
  document.documentElement.addEventListener('mouseleave', () => { if (!held) { clearTimeout(timer); timer = setTimeout(() => set(false), 500) } })
  const act = { play: () => say('do', { cmd: 'toggle' }), next: () => say('do', { cmd: 'next' }), back: () => say('do', { cmd: 'back' }), early: () => setNudge(info().nudge - 0.1), late: () => setNudge(info().nudge + 0.1), off: () => setNudge(0), full: () => say('full'), roma, close: () => say('close'), min: () => say('min') }
  for (const [id, f] of Object.entries(act)) $(id).addEventListener('click', e => { f(); if (e.detail) e.currentTarget.blur() })
  let rom = false; function roma() { rom = !rom; $('roma').setAttribute('aria-pressed', rom); say('romaji', rom) }
  function note(t) { $('line').textContent = t; $('line').classList.add('show'); clearTimeout(noteTimer); noteTimer = setTimeout(() => $('line').classList.remove('show'), 1100) }

  const track = $('track'), at = e => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) }
  const hold = v => { held = v; track.classList.toggle('held', v) }
  track.addEventListener('pointerdown', e => { if (!info().song) return; hold(true); track.setPointerCapture(e.pointerId); hover = at(e) })
  track.addEventListener('pointermove', e => { if (held) hover = at(e) })
  track.addEventListener('pointerup', e => { if (!held) return; hold(false); const s = info().song; if (s) seek(at(e) * s.dur); wake() }); track.addEventListener('pointercancel', () => hold(false))
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const onButton = e.target.tagName === 'BUTTON', { song } = info()
    if (e.key === ' ' && !onButton) act.play()
    else if (e.key === 'ArrowRight') e.shiftKey ? act.next() : song && seek(clock.time() + 5)
    else if (e.key === 'ArrowLeft') e.shiftKey ? act.back() : song && seek(clock.time() - 5)
    else if (e.key === '.') act.late(); else if (e.key === ',') act.early()
    else if (e.key === 'f' || (e.key === 'Escape' && full)) act.full(); else if (e.key === 'r' && !$('roma').hidden) roma()
    else return
    e.preventDefault()
  })
  return {
    note, get open() { return open },
    hello(h) { rom = h.romaji; $('roma').setAttribute('aria-pressed', rom); $('corner').hidden = h.mac; this.full(h.full); this.state('stopped') },
    full(f) { full = f; $('fullshape').setAttribute('d', f ? OUT : IN); $('full').setAttribute('aria-label', f ? 'Leave full screen' : 'Full screen') },
    state(s) { const on = s === 'playing'; $('playshape').setAttribute('d', on ? PAUSE : PLAY); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play') },
    nudge(n) { $('off').textContent = (n > 0 ? '+' : n < 0 ? '\u2212' : '') + Math.abs(n).toFixed(1) + ' s' },
    song(s) { const lines = s?.lyrics?.lines || []; $('nudge').hidden = s?.lyrics?.kind !== 'timed'; $('roma').hidden = !lines.some(l => isCJ(l.text)); last = -1; if (s) track.setAttribute('aria-valuemax', Math.round(s.dur)) },
    tick() {
      const { song } = info(); if (!open || !song) return
      const t = held ? hover * song.dur : Math.min(song.dur, Math.max(0, clock.time())), n = Math.floor(t); $('done').style.transform = `scaleX(${t / song.dur})`
      if (n !== last) { last = n; $('time').textContent = clockText(t); $('left').textContent = '\u2212' + clockText(Math.max(0, song.dur - n)); track.setAttribute('aria-valuenow', n); track.setAttribute('aria-valuetext', clockText(t)) }
    },
  }
}
