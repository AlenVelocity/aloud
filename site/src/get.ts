// How to get it: the right system first, and the newest release if GitHub answers.
import { pull } from './pull.js'

import { element as $ } from './dom.js'
import { files, publishedVersion } from './release.js'
const REPO = 'AlenVelocity/aloud',
  FALLBACK = '0.2.3'
function point(version: string) {
  $('version').textContent = version
  for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-file]')) {
    const platform = a.dataset.file
    if (platform !== 'mac' && platform !== 'windows') continue
    a.href = `https://github.com/${REPO}/releases/download/v${version}/${files[platform](version)}`
  }
}
point(FALLBACK)
// Nobody needs the newest version before they get to it.
new IntersectionObserver((seen, eye) => {
  if (!seen.some((s) => s.isIntersecting)) return
  eye.disconnect()
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
    .then((r) => (r.ok ? r.json() : null))
    .then((r) => {
      const version = publishedVersion(r)
      if (version) point(version)
    })
    .catch(() => {})
}).observe($('get'))

const agent = navigator.userAgent,
  phone = /Android|iPhone|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)
$('address').textContent = location.host
if (phone) {
  $('phone').hidden = false
  document.documentElement.classList.add('phone')
}
const windows = document.querySelector('[data-os="windows"]')
if (/Windows/.test(agent) && windows) $('ways').prepend(windows)

// The line works on whatever address this page is on.
if (location.protocol === 'https:') $('curl').textContent = `curl -fsSL ${location.origin}/install.sh | sh`

function copies(button: HTMLElement, text: () => string, shown: HTMLElement) {
  const label = button.textContent.trim()
  let back = 0
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text())
      pull(button, 'Copied')
    } catch {
      // No clipboard here, so select it for them.
      const range = document.createRange()
      range.selectNodeContents(shown)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
      pull(button, 'Selected')
    }
    clearTimeout(back)
    back = window.setTimeout(() => {
      pull(button, label)
    }, 1800)
  })
}
copies($('copy'), () => $('curl').textContent, $('curl'))
if (typeof navigator.share === 'function' && phone) {
  $('send').textContent = 'Send the link'
  $('send').addEventListener('click', () =>
    navigator.share({ title: 'Aloud', url: location.origin + '/' }).catch(() => {}),
  )
} else copies($('send'), () => location.origin + '/', $('address'))
