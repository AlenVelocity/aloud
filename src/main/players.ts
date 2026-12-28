import type { Tell } from '../shared/ipc.js'
import type { OpenPlayer, PlayerCommand, PlayerIcon, PlayerState } from '../shared/player.js'
import type { Preferences } from './settings.js'

// The players that are open, and the one that is on. The helper goes to the music app that starts last, unless it is
// told to stay with one. What the others play is only shown in the list and goes nowhere else.
export function createPlayers(
  settings: Pick<Preferences, 'stay' | 'last'>,
  save: () => void,
  tell: Tell,
  send: (command: PlayerCommand) => void,
  /** An icon as a data URL. */
  draw: (icon: PlayerIcon) => string | null,
) {
  let open: OpenPlayer[] = [],
    on: Preferences['stay'] = null
  const icons = new Map<string, string>()
  const pictured = <T extends { id: string }>(player: T) => ({
    ...player,
    icon: icons.get(player.id) ?? null,
  })
  const show = () =>
    tell('players', { stay: settings.stay && pictured(settings.stay), list: open.map(pictured) })
  const follow = () => send({ cmd: 'follow', stay: settings.stay?.id ?? null, last: settings.last || null })
  return {
    show,
    /** Tells a helper that has just started. */
    follow,
    hear(list: OpenPlayer[]) {
      open = list
      show()
    },
    icon(icon: PlayerIcon) {
      const drawn = draw(icon)
      if (drawn) icons.set(icon.id, drawn)
      if (open.some((player) => player.id === icon.id)) show()
    },
    /** Turns to another player, and stays with that one if it stayed with one before. */
    pick(id: string) {
      const found = open.find((player) => player.id === id)
      // it can close between the list and the press
      if (!found) return show()
      if (settings.stay) {
        settings.stay = { id, app: found.app }
        save()
      }
      send({ cmd: 'turn', to: id })
      show()
    },
    auto(yes: boolean) {
      if (yes || on) {
        settings.stay = yes ? null : on
        save()
        follow()
      }
      show()
    },
    /** A report from the player that is on. With a song, a music app is also the one to open next time. */
    heard({ from, app, web }: Pick<PlayerState, 'from' | 'app' | 'web'>, song: boolean) {
      if (!from) return
      on = { id: from, app: app ?? from }
      if (!song || web || from === settings.last) return
      settings.last = from
      save()
    },
  }
}
