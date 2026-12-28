import { element as $ } from './dom.js'
import type { Stage } from './stage.js'
import { button } from './buttons.js'
import { languages, type Language } from './languages.js'
import { languageSong } from './songs.js'
import { typeFor } from './type.js'
import { MODES, type Mode } from '../../src/shared/reading.js'

export function languagePicker(stage: Stage, arrive: () => void, active: () => boolean) {
  // Spanish is first, but already uses Latin letters. Open on Malayalam.
  let language = languages.findIndex((l) => l.id === 'ml')
  let mode: Mode = 'both',
    held = false,
    turns = 0
  const how = (l: Language) =>
    l.read
      ? `Aloud spells out ${l.english} by itself.`
      : l.tongue === 'latn'
        ? `${l.english} is in Latin letters already.`
        : `${l.english} needs a reading from Apple Music.`
  async function speak() {
    const l = languages[language],
      song = languageSong(l, mode, turns)
    for (const b of $('tongues').querySelectorAll('button')) {
      b.classList.toggle('on', b.dataset.id === l.id)
      b.setAttribute('aria-checked', String(b.dataset.id === l.id))
    }
    $('roman').textContent = { ja: 'Romaji', ko: 'Romaja', zh: 'Pinyin', yue: 'Jyutping' }[l.id] ?? 'Latin'
    $('roma').classList.toggle('off', !l.read)
    for (const r of $('roma').querySelectorAll('input')) r.disabled = !l.read
    $('spelled').textContent = how(l)
    await typeFor(l.text + (l.romaji ?? '')).ready
    if (active() && languages[language] === l) stage.song(song)
  }
  function turn() {
    if (!active()) return
    turns++
    if (!held) language = (language + 1) % languages.length
    speak()
  }
  $('tongues').replaceChildren()
  for (const [i, l] of languages.entries()) {
    const b = button($('tongues'), l.id, l.name, { title: l.english, lang: l.id })
    b.setAttribute('role', 'radio')
    b.onclick = () => {
      language = i
      held = true
      turns++
      arrive()
      speak()
    }
  }
  $('roma').addEventListener('change', (e) => {
    if (!(e.target instanceof HTMLInputElement)) return
    const value = e.target.value
    const selection = MODES.find((mode) => mode === value)
    if (!selection) return
    mode = selection
    held = true
    arrive()
    speak()
  })

  $('spelled').textContent = how(languages[language])
  function next() {
    language = (language + 1) % languages.length
    held = true
    turns++
    speak()
  }
  return { next, turn, speak }
}
