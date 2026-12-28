import { element as $ } from './dom.js'
import type { Stage } from './stage.js'
import { completeTaps, finishSeconds } from './taps.js'
import { typeFor } from './type.js'
import { yourSong, wordsOf, type DemoSong } from './songs.js'
import type { TypingLine } from './typing.js'

interface Capture extends TypingLine {
  onsetsSeconds: number[]
  lastInputMs: number
  tap: boolean
  lit: number | null
}
const tapRestartDelayMs = 900
const tapFinishDelayMs = 520
const partialTapTimeoutMs = 2200
const desktopTypingDelayMs = 1300
const touchTypingDelayMs = 4000
const releaseFocusDelayMs = 2400
interface CaptureOptions {
  stage: Stage
  own: DemoSong
  touch: boolean
  hold(): void
  byInput(): boolean
  canPlay(): boolean
  atDownload(): boolean
}
export function captureLine({ stage, own, touch, hold, byInput, canPlay, atDownload }: CaptureOptions) {
  const wordsField = $('words')
  if (!(wordsField instanceof HTMLInputElement)) throw new Error('Expected line input')
  const field = wordsField
  const html = document.documentElement
  let mine: DemoSong | null = null
  // ---- your line
  // typed is the line while the hand is still on it: when each word began, and
  // how many of them are lit if it is being tapped.
  let typed: Capture | null = null,
    wait = 0,
    began = -1e4,
    writing = false
  const blank = (): Capture => ({
    tap: false,
    lastInputMs: 0,
    lit: null,
    onsetsSeconds: [],
    text: '',
    words: [],
    caret: true,
    tongue: 'latn',
    pair: stage.pair,
  })
  const HOW = {
    rest: 'Or tap the big words in time, one tap each.',
    type: touch ? 'Press go to play it.' : 'Press Enter or stop typing to play it.',
    done: 'Played in your timing. Hollow words are a second singer.',
  }
  const tell = (s: string) => {
    if ($('how').textContent !== s) $('how').textContent = s
  }
  function stop() {
    typed = null
    clearTimeout(wait)
    stage.type(null)
  }
  function cancel() {
    stop()
    tell(mine ? HOW.done : HOW.rest)
  }
  function perform() {
    if (!typed) return
    const { text, onsetsSeconds, lastInputMs } = typed
    stop()
    if (!text.trim()) return mine ? stage.song(mine) : reset()
    mine = yourSong(
      text.trim(),
      onsetsSeconds,
      finishSeconds(lastInputMs, onsetsSeconds[onsetsSeconds.length - 1]),
    )
    if (canPlay()) stage.song(mine)
    tell(HOW.done)
    began = performance.now()
  }
  function reset() {
    mine = null
    began = -1e4
    stage.song(own)
    tell(HOW.rest)
  }
  /** A line too long for the field gets smaller, so all of it can be read. */
  function shrink() {
    const e = field
    e.style.fontSize = ''
    if (!touch && e.scrollWidth > e.clientWidth)
      e.style.fontSize =
        Math.max(32, (parseFloat(getComputedStyle(e).fontSize) * e.clientWidth) / e.scrollWidth - 0.5) + 'px'
  }
  field.addEventListener('input', () => {
    shrink()
    const text = field.value,
      words = wordsOf(text),
      now = performance.now()
    clearTimeout(wait)
    if (!text.trim()) {
      stop()
      reset()
      if (writing) {
        typed = blank()
        stage.type(typed)
      }
      return
    }
    if (!typed || typed.tap) typed = blank()
    typed.onsetsSeconds.length = Math.min(typed.onsetsSeconds.length, words.length)
    while (typed.onsetsSeconds.length < words.length) typed.onsetsSeconds.push(now / 1000)
    Object.assign(typed, { text, words, lastInputMs: now, caret: true, tongue: typeFor(text).tongue })
    stage.type(typed)
    tell(HOW.type)
    wait = window.setTimeout(done, touch ? touchTypingDelayMs : desktopTypingDelayMs)
  })
  /** The field lets go: at once if they said so, or a while after they stopped, in case it was only a pause. */
  function done(sure = false) {
    if (typed && !typed.tap) perform()
    if (sure || touch) field.blur()
    else wait = window.setTimeout(() => field.blur(), releaseFocusDelayMs)
  }
  $('say').addEventListener('submit', (e) => {
    e.preventDefault()
    clearTimeout(wait)
    done(true)
  })
  field.addEventListener('focus', () => {
    shrink()
    if (!byInput()) scrollTo({ top: 0, behavior: 'instant' })
  })
  // On a phone the keyboard covers half of the page, and the browser scrolls to
  // where it thinks the field is. So the field sits at the very top, out of sight,
  // the stage takes whatever the keyboard leaves, and the letters are typed there.
  const view = window.visualViewport
  function fit() {
    if (!writing) return
    html.style.setProperty('--seen', (view?.height ?? innerHeight) + 'px')
    html.style.setProperty('--off', (view?.offsetTop ?? 0) + 'px')
    stage.resize()
  }
  function write() {
    if (!touch) return field.focus()
    hold()
    scrollTo({ top: 0, behavior: 'instant' })
    writing = true
    html.classList.add('writing')
    field.value = ''
    typed = blank()
    stage.type(typed)
    fit()
    field.focus({ preventScroll: true })
  }
  if (touch) {
    html.classList.add('touch')
    $('stage').append(field)
  }
  // With a pointer the field lies over these words, so Tab only needs the field.
  else {
    $('start').tabIndex = -1
    $('start').setAttribute('aria-hidden', 'true')
  }
  for (const e of ['resize', 'scroll']) view?.addEventListener(e, fit)
  $('start').onclick = write
  field.addEventListener('blur', () => {
    if (!writing) return
    writing = false
    html.classList.remove('writing')
    clearTimeout(wait)
    scrollTo({ top: 0, behavior: 'instant' })
    stage.resize()
    if (typed && !typed.tap) perform()
  })
  // Any letter starts a line, wherever the page is.
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.activeElement === field) {
      field.value = ''
      stop()
      reset()
      return field.blur()
    }
    if (
      atDownload() ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.isComposing ||
      !/^[\p{L}\p{N}]$/u.test(e.key) ||
      document.activeElement?.matches('input:not([type=radio]),textarea,select')
    )
      return
    field.value = ''
    field.focus({ preventScroll: true })
  })
  function tap() {
    const now = performance.now()
    // A hand that keeps going after the last word isn't starting another line.
    if ((typed && (!typed.tap || (typed.lit ?? 0) >= typed.words.length)) || now - began < tapRestartDelayMs)
      return
    if (!typed) {
      const text = stage.text,
        words = wordsOf(text)
      typed = {
        lastInputMs: now,
        tap: true,
        text,
        words,
        onsetsSeconds: [],
        lit: 0,
        tongue: stage.tongue,
        pair: stage.pair,
      }
      field.value = ''
    }
    typed.onsetsSeconds.push(now / 1000)
    typed.lastInputMs = now
    typed.lit = typed.onsetsSeconds.length
    // The stage only has to know it is the same line still.
    stage.type(typed)
    const left = typed.words.length - typed.lit
    tell(left > 1 ? `${left} more.` : left ? 'One more.' : HOW.done)
    clearTimeout(wait)
    if (!left) wait = window.setTimeout(perform, tapFinishDelayMs)
    // Gave up halfway: the rest comes at the same pace.
    else
      wait = window.setTimeout(() => {
        if (!typed) return
        completeTaps(typed.onsetsSeconds, typed.words.length)
        perform()
      }, partialTapTimeoutMs)
  }

  return {
    tap,
    cancel,
    get mine() {
      return mine
    },
    get writing() {
      return writing
    },
    get active() {
      return !!typed
    },
  }
}
