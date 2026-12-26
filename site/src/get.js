// How to get it: the right system first, and the newest release if GitHub answers.
import { pull } from './pull.js'

const $ = id => document.getElementById(id)
const REPO = 'AlenVelocity/aloud', FALLBACK = '0.1.2'
const FILES = { mac: v => `Aloud-${v}-mac-arm64.zip`, windows: v => `Aloud-${v}-windows-x64.zip` }

function point(version) {
  $('version').textContent = version
  for (const a of document.querySelectorAll('[data-file]')) a.href = `https://github.com/${REPO}/releases/download/v${version}/${FILES[a.dataset.file](version)}`
}
point(FALLBACK)
// Nobody needs the newest version before they get to it.
new IntersectionObserver((seen, eye) => {
  if (!seen.some(s => s.isIntersecting)) return
  eye.disconnect()
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`).then(r => r.ok ? r.json() : null).then(r => {
    const version = r?.tag_name?.match(/^v(\d+\.\d+\.\d+)$/)?.[1], names = r?.assets?.map(a => a.name) ?? []
    if (version && Object.values(FILES).every(f => names.includes(f(version)))) point(version)
  }).catch(() => {})
}).observe($('get'))

const agent = navigator.userAgent, phone = /Android|iPhone|iPod/.test(agent) || /Macintosh/.test(agent) && navigator.maxTouchPoints > 1
$('address').textContent = location.host
if (phone) { $('phone').hidden = false; document.documentElement.classList.add('phone') }
if (/Windows/.test(agent)) $('ways').prepend(document.querySelector('[data-os="windows"]'))

// The line works on whatever address this page is on.
if (location.protocol === 'https:') $('curl').textContent = `curl -fsSL ${location.origin}/install.sh | sh`

function copies(button, text, shown) {
  const label = button.textContent.trim()
  let back = 0
  button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text()); pull(button, 'Copied') }
    catch {
      // No clipboard here, so select it for them.
      const range = document.createRange()
      range.selectNodeContents(shown)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      pull(button, 'Selected')
    }
    clearTimeout(back)
    back = setTimeout(() => { pull(button, label) }, 1800)
  })
}
copies($('copy'), () => $('curl').textContent, $('curl'))
if (navigator.share && phone) {
  $('send').textContent = 'Send the link'
  $('send').addEventListener('click', () => navigator.share({ title: 'Aloud', url: location.origin + '/' }).catch(() => {}))
} else copies($('send'), () => location.origin + '/', $('address'))
