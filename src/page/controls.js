// The controls: a flap along the bottom edge that lies folded away until the mouse moves.
import { isCJ } from '/shared/text.js'
import { schemes, contrast } from '/shared/colour.js'
import { hash } from '/shared/text.js'
const $ = q => document.getElementById(q), clockText = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const PLAY = 'M7 4v16l13-8z', PAUSE = 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z', IN = 'M4 4h7v2.8H6.8V11H4zM13 17.2h4.2V13H20v7h-7z', OUT = 'M11 11H4V8.2h4.2V4H11zM13 13h7v2.8h-4.2V20H13z'

export function makeControls({ clock, say, info, setNudge, seek }) {
  let timer = 0, open = false, held = false, noteTimer = 0, full = false, edges = [], cols = [], shape = '', hover = null, last = ''
  const set = v => { if (open === v) return; open = v; document.body.classList.toggle('open', v); document.body.classList.toggle('still', !v && full); say('chrome', v) }
  const wake = (ms = 2200) => { set(true); clearTimeout(timer); timer = setTimeout(() => { if (held || document.querySelector('.flap:hover') || document.activeElement?.matches?.('.flap :focus-visible')) wake(1200); else set(false) }, ms) }
  let mx = -1, my = -1
  addEventListener('mousemove', e => { if (mx < 0 || Math.abs(e.screenX - mx) + Math.abs(e.screenY - my) > 3) { if (mx >= 0) wake(); mx = e.screenX; my = e.screenY } })
  document.documentElement.addEventListener('mouseleave', () => { if (!held) { clearTimeout(timer); timer = setTimeout(() => set(false), 500) } })
  const act = { play: () => say('do', { cmd: 'toggle' }), next: () => say('do', { cmd: 'next' }), back: () => say('do', { cmd: 'back' }), early: () => setNudge(info().nudge - 0.1), late: () => setNudge(info().nudge + 0.1), off: () => setNudge(0), full: () => say('full'), roma: roma, close: () => say('close'), min: () => say('min') }
  for (const [id, f] of Object.entries(act)) $(id).addEventListener('click', e => { f(); if (e.detail) e.currentTarget.blur() })
  let rom = false; function roma() { rom = !rom; $('roma').setAttribute('aria-pressed', rom); say('romaji', rom); note(rom ? 'romaji on' : 'romaji off') }
  function note(t) { $('line').innerHTML = ''; const b = document.createElement('b'); b.textContent = t; $('line').append(b); $('line').classList.add('show'); clearTimeout(noteTimer); noteTimer = setTimeout(() => $('line').classList.remove('show'), 1100) }

  const fold = $('fold'), at = e => { const r = fold.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) }
  fold.addEventListener('pointerdown', e => { const s = info().song; if (!s) return; held = true; fold.setPointerCapture(e.pointerId); hover = at(e) })
  fold.addEventListener('pointermove', e => { if (held) hover = at(e) })
  fold.addEventListener('pointerup', e => { if (!held) return; held = false; const s = info().song; if (s) seek(at(e) * s.dur); hover = null; wake() }); fold.addEventListener('pointercancel', () => { held = false; hover = null })
  addEventListener('dblclick', e => { if (e.target.id === 'stage') say('full') })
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

  // the pleated strip: one panel for each part of the song, in that part's own colours
  function pleats(p) {
    const n = edges.length - 1; if (n < 1) return
    const w = fold.clientWidth, id = Math.round(p * w) + '|' + w; if (id === shape) return; shape = id
    let s = ''
    for (let i = 0; i < n; i++) {
      const a = edges[i], b = edges[i + 1], per = Math.max(1, Math.round(((b - a) * w) / 13)), col = cols[i]
      const cut = Math.max(a, Math.min(b, p)); if (cut > a) s += `<rect x="${a * w}" y="0" width="${(cut - a) * w + 0.6}" height="30" fill="${col[0]}"/>`
      if (cut < b) for (let k = 0; k < per; k++) { const x0 = a + ((b - a) * k) / per, x1 = a + ((b - a) * (k + 1)) / per; if (x1 <= cut) continue; const u0 = Math.max(x0, cut), dip = k % 2, y = x => { const f = (x - x0) / (x1 - x0); return dip ? 7 * (1 - f) : 7 * f }; s += `<path d="M${u0 * w} ${y(u0)}L${x1 * w + 0.6} ${y(x1)}V${30 - y(x1)}L${u0 * w} ${30 - y(u0)}z" fill="${col[dip]}"/>` }
    }
    $('folds').innerHTML = `<svg preserveAspectRatio="none">${s}</svg>`
  }
  return {
    note,
    hello(h) { rom = h.romaji; $('roma').setAttribute('aria-pressed', rom); $('corner').hidden = h.mac; this.full(h.full) },
    full(f) { full = f; $('fullshape').setAttribute('d', f ? OUT : IN); $('full').setAttribute('aria-label', f ? 'Leave full screen' : 'Full screen'); document.body.classList.toggle('still', !open && f) },
    state(s) { const on = s === 'playing'; $('playshape').setAttribute('d', on ? PAUSE : PLAY); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play') },
    nudge(n) { $('off').textContent = (n > 0 ? '+' : n < 0 ? '\u2212' : '') + Math.abs(n).toFixed(1) },
    song(s, stage, p) {
      for (const id of ['back', 'next', 'early', 'late', 'off', 'fold']) $(id).style.visibility = s ? '' : 'hidden'; $('time').style.visibility = s ? '' : 'hidden'
      if (!s) { $('roma').hidden = true; edges = []; $('folds').innerHTML = ''; return }
      $('roma').hidden = !s.lyrics?.lines.some(l => isCJ(l.text)); shape = ''
      const C = schemes(p, hash(s.name + '|' + s.artist)), root = document.documentElement.style
      root.setProperty('--paper', p.pale); root.setProperty('--ink', p.deep); root.setProperty('--mark', [p.a, p.b, p.c].sort((a, b) => contrast(b, p.pale) - contrast(a, p.pale))[0])
      const own = [p.a, p.b, p.c], seq = []; let prev = -1; stage.look?.order.forEach(o => { if (o.si !== prev) { seq.push([Math.max(0, o.t) / s.dur, o.si]); prev = o.si } }); if (!seq.length) seq.push([0, 0]); seq[0][0] = 0
      edges = [...seq.map(x => x[0]), 1]; cols = seq.map(([, si]) => { const sc = C[si % C.length], k = own.includes(sc.ground) ? sc.ground : own[si % 3]; return [k, shadeOf(k)] })
      fold.setAttribute('aria-valuemax', Math.round(s.dur))
    },
    tick() {
      if (!open) return
      const { song } = info(); if (!song) return
      const t = held && hover != null ? hover * song.dur : Math.min(song.dur, Math.max(0, clock.time())), text = clockText(t); pleats(t / song.dur)
      $('here').style.transform = `translateX(${(t / song.dur) * fold.clientWidth}px)`
      if (text !== last) { last = text; $('time').textContent = text; fold.setAttribute('aria-valuenow', Math.round(t)); fold.setAttribute('aria-valuetext', text) }
    },
  }
}
const shadeOf = k => '#' + [1, 3, 5].map(i => Math.round(parseInt(k.slice(i, i + 2), 16) * 0.8).toString(16).padStart(2, '0')).join('')
