import { element as $ } from './dom.js'
import type { Update } from '../shared/ipc.js'

export function showUpdate(update: Update) {
  const notice = $('update'),
    text = $('updateText'),
    action = $('updateNow'),
    later = $('updateLater')
  notice.hidden = update.state === 'hidden'
  if (notice.hidden) return
  const failed = update.state === 'failed'
  action.hidden = later.hidden = update.state !== 'available' && !failed
  action.textContent = failed ? 'View releases' : 'Update and restart'
  later.textContent = failed ? 'Dismiss' : 'Later'
  action.onclick = (event) => {
    if (event.isTrusted) window.aloud.say('update', failed ? 'releases' : 'approve')
  }
  later.onclick = () => window.aloud.say('update', 'later')
  switch (update.state) {
    case 'available':
      text.textContent = `Aloud ${update.version} is available`
      break
    case 'downloading':
      text.textContent = update.percent ? `Downloading Aloud… ${update.percent}%` : 'Downloading Aloud…'
      break
    case 'installing':
      text.textContent = 'Preparing to restart…'
      break
    case 'failed':
      text.textContent = 'Couldn’t update Aloud'
      break
  }
}
