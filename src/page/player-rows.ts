// What the list of players says. Nothing here touches the page.
import type { MainMessages } from '../shared/ipc.js'

export interface Row {
  id: string
  app: string
  says: string
  playing: boolean
  icon: string | null
  open: boolean
}

/** What the list shows, from top to bottom. */
export function playerRows({ stay, list }: MainMessages['players']): Row[] {
  const rows = list.map(({ id, app, name, artist, playing, icon }) => ({
    id,
    app,
    says: [name, artist].filter(Boolean).join(' by ') || 'Nothing chosen yet',
    playing,
    icon,
    open: true,
  }))
  const away = stay && !list.some((player) => player.id === stay.id)
  return away ? [...rows, { ...stay, says: 'Not open right now', playing: false, open: false }] : rows
}
/** What the switch under it does. */
export function switchSays({ stay, list }: MainMessages['players']) {
  if (stay) return `Stays on ${stay.app}`
  const others = list.some((player) => !player.music)
  return 'Goes to whichever music app you start' + (others ? '. Browsers only if you pick them' : '')
}
