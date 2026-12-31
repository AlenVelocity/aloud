import { isPageMessage } from './messages.js'
import { transport } from './player/transport.js'
const saveDelayMs = 300,
  coverCleanupDelayMs = 20_000
// Aloud: the window, the shortcuts, and the wire between the player, the lyrics and the page.
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, powerSaveBlocker, session, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { declare, serve, ROOT } from './scheme.js'
import { startPlayer } from './player/index.js'
import { createPlayers } from './players.js'
import { iconUrl } from './artwork.js'
import { makeLighting } from './lighting.js'
import { preferences } from './settings.js'
import { createPlayback } from './playback.js'
import { createClips } from './clips.js'
import { createWindow } from './window.js'
import { updates } from './updates/index.js'
import type { Tell } from '../shared/ipc.js'
import type { PlayerState } from '../shared/player.js'
const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}`)),
  mac = process.platform === 'darwin'
// --quiet opens without taking the keyboard from anyone. --data=folder keeps a test away from the real settings.
const quiet = !!arg('quiet')
if (arg('data=')) app.setPath('userData', path.resolve(arg('data=')!.slice(7)))
if (!app.requestSingleInstanceLock()) app.exit(0)
declare()

const home = app.getPath('userData'),
  keep = path.join(home, 'settings.json')
let settings = preferences(null)
try {
  settings = preferences(JSON.parse(fs.readFileSync(keep, 'utf8')))
} catch {}
let saving: NodeJS.Timeout | undefined
const save = () => {
  clearTimeout(saving)
  saving = setTimeout(saveNow, saveDelayMs)
}
const saveNow = () => {
  clearTimeout(saving)
  try {
    fs.mkdirSync(home, { recursive: true })
    fs.writeFileSync(keep + '.part', JSON.stringify(settings))
    fs.renameSync(keep + '.part', keep)
  } catch {}
}

let win: BrowserWindow | null = null,
  player: ReturnType<typeof startPlayer> | null = null,
  blocker = -1,
  quitting = false,
  ready = false
// Moves the words of every song, for sound that reaches the ears late.
const sync = () => (mac ? 0 : settings.shift)
const tell: Tell = (...message) => {
  if (ready && win && !win.isDestroyed()) win.webContents.send('aloud', ...message)
}
const updateKey = path.join(process.resourcesPath, 'update.pub')
const updater = updates(
  app.getVersion(),
  app.isPackaged && fs.existsSync(updateKey) ? fs.readFileSync(updateKey, 'utf8') : '',
  (state) => tell('update', state),
  () => app.quit(),
)
const playback = createPlayback(home, settings, tell, () => win)
const {
  films,
  covers,
  artwork: { tidyCovers, onArt },
} = playback
const clips = createClips(() => win, tell)
const lighting = makeLighting(() => {
  const { song } = playback
  return { song, nudge: sync() + playback.nudge }
})
function onState(state: PlayerState) {
  const accepted = playback.onState(state)
  if (!accepted) return
  const { key, report } = accepted
  lighting.hear(report, key)
  players.heard(report, !!key)
  tell('state', playback.reported(report, key))
  awake()
}
function open(focus: boolean) {
  if (win) {
    if (win.isMinimized()) win.restore()
    focus ? win.show() : win.showInactive()
    if (!focus) win.moveTop()
    return
  }
  const currentWindow = (win = createWindow(settings))
  currentWindow.webContents.on('render-process-gone', () => {
    ready = false
    if (!quitting) win?.webContents.reload()
  })
  currentWindow.loadURL('aloud://app/page/index.html')
  currentWindow.once('ready-to-show', () => {
    focus && !quiet ? currentWindow.show() : currentWindow.showInactive()
    if (settings.full && !quiet) currentWindow.setFullScreen(true)
  })
  const place = () => {
    if (
      win &&
      !currentWindow.isFullScreen() &&
      !currentWindow.isMinimized() &&
      !currentWindow.isMaximized()
    ) {
      settings.bounds = currentWindow.getBounds()
      save()
    }
  }
  currentWindow.on('resize', place)
  currentWindow.on('move', place)
  const full = () => {
    settings.full = currentWindow.isFullScreen()
    save()
    tell('full', settings.full)
    awake()
  }
  currentWindow.on('enter-full-screen', full)
  currentWindow.on('leave-full-screen', full)
  // on a Mac closing puts it away and the shortcut brings it back. elsewhere closing ends it
  currentWindow.on('close', (e) => {
    if (mac && !quitting) {
      e.preventDefault()
      const w = currentWindow
      if (w.isFullScreen()) {
        w.once('leave-full-screen', () => w.hide())
        w.setFullScreen(false)
      } else w.hide()
    }
  })
  currentWindow.on('closed', () => {
    win = null
    ready = false
    // The window that draws one would keep Aloud open with nothing to see.
    clips.stop()
  })
}
const { control, listen, seekResult, reconnect } = transport({
  mac,
  playback,
  tell,
  lighting,
  sync,
  send: (command) => player?.send(command),
})
const players = createPlayers(settings, save, tell, (command) => player?.send(command), iconUrl)
const toggle = () => {
  if (win?.isVisible() && !win.isMinimized()) {
    if (win.isFullScreen()) win.setFullScreen(false)
    else win.hide()
  } else open(false)
}

function awake() {
  const on = playback.last?.state === 'playing' && win?.isFullScreen() && win.isVisible()
  if (on && blocker < 0) blocker = powerSaveBlocker.start('prevent-display-sleep')
  else if (!on && blocker >= 0) {
    powerSaveBlocker.stop(blocker)
    blocker = -1
  }
}

ipcMain.on('aloud', async (e, ...args: unknown[]) => {
  if (e.sender !== win?.webContents || !isPageMessage(args)) return
  const [type, v] = args
  const { song, last, wire, changeLyrics, versions } = playback
  if (type === 'ready') {
    ready = true
    listen(false)
    tell('hello', {
      mac,
      sync: sync(),
      look: settings.look,
      visual: settings.visual,
      wild: settings.wild,
      heldNotes: settings.heldNotes,
      lighting: !!settings.lighting,
      romaji: settings.romaji,
      full: win.isFullScreen(),
      quiet,
    })
    if (!mac) players.show()
    void updater.ready()
    if (song) tell('song', wire(song))
    if (last) onState(last)
  } else if (type === 'update' && e.senderFrame === win.webContents.mainFrame) {
    if (v === 'approve') await updater.approve()
    else if (v === 'later') updater.later()
    else await shell.openExternal('https://github.com/AlenVelocity/aloud/releases/latest')
  } else if (type === 'do') control(v)
  else if (type === 'player') players.pick(v)
  else if (type === 'auto') players.auto(v)
  else if (type === 'nudge' && song && v.key === song.key) {
    playback.setNudge(v.by, v.id)
    save()
  } else if (type === 'sync' && !mac) {
    settings.shift = v
    save()
  } else if (type === 'meter' && !mac) listen(!!v)
  else if (type === 'look') {
    settings.look = v
    save()
  } else if (type === 'visual') {
    settings.visual = v
    save()
  } else if (type === 'wild') {
    settings.wild = v
    save()
  } else if (type === 'heldNotes') {
    settings.heldNotes = v
    save()
  } else if (type === 'lighting') {
    settings.lighting = !!v
    lighting.enable(settings.lighting)
    save()
  } else if (type === 'palette' && song && v?.key === song.key) {
    song.palette = v.colors
    song.reduced = !!v.reduced
  } else if (type === 'lyricFile' && song && v?.key === song.key) await changeLyrics(song, !!v.reset)
  else if (type === 'versions' && song && v.key === song.key) await versions.list(song)
  else if (type === 'version' && song && v.key === song.key) await versions.use(song, v.id)
  else if (type === 'clip') await clips.save(v)
  else if (type === 'clipCancel') clips.cancel()
  else if (type === 'clipSound') await clips.choose(v.key)
  else if (type === 'clipShow') clips.show()
  else if (type === 'romaji') {
    settings.romaji = v
    save()
    if (song) await playback.respell(song)
  } else if (type === 'full') win.setFullScreen(!win.isFullScreen())
  else if (type === 'chrome' && mac) win.setWindowButtonVisibility(!!v || win.isFullScreen())
  else if (type === 'close') win.close()
  else if (type === 'min') win.minimize()
  else if (type === 'access')
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation')
})

app.on('second-instance', () => open(true))
app.on('activate', () => open(true))
app.on('before-quit', () => {
  quitting = true
  updater.stop()
  clips.stop()
  lighting.enable(false)
  player?.stop()
  saveNow()
})
app.on('window-all-closed', () => {
  if (!mac || quitting) app.quit()
})
app.on('will-quit', () => globalShortcut.unregisterAll())
app.whenReady().then(() => {
  lighting.enable(settings.lighting)
  serve({ films, covers }, { sound: clips.soundFile })
  session.defaultSession.setPermissionRequestHandler((_, __, ok) => ok(false))
  let { shortcut } = settings
  try {
    if (shortcut && !globalShortcut.register(shortcut, toggle))
      console.error(shortcut, 'belongs to another app')
  } catch (e) {
    console.error('shortcut', String(e))
    shortcut = ''
  }
  const view: Electron.MenuItemConstructorOptions = {
    label: 'View',
    submenu: [
      {
        label: 'Full screen',
        accelerator: mac ? 'Ctrl+Cmd+F' : 'F11',
        click: () => win?.setFullScreen(!win.isFullScreen()),
      },
      {
        label: 'Show or hide',
        ...(shortcut ? { accelerator: shortcut, registerAccelerator: false } : {}),
        click: toggle,
      },
      ...(app.isPackaged ? [] : [{ role: 'reload' as const }, { role: 'toggleDevTools' as const }]),
    ],
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      mac
        ? [{ role: 'appMenu' }, view, { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] }]
        : [view],
    ),
  )
  open(true)
  setTimeout(tidyCovers, coverCleanupDelayMs)
  player = startPlayer(ROOT)
  player.on('state', onState)
  // The first one has begun by now. Each waits a moment for this before it looks.
  if (!mac) players.follow()
  player.on('began', () => {
    if (!mac) players.follow()
    reconnect()
  })
  player.on('players', players.hear)
  player.on('icon', players.icon)
  player.on('seek', seekResult)
  player.on('level', ({ value, low, mid, high }) => tell('level', { value, low, mid, high }))
  player.on('art', onArt)
  player.on('trouble', (t) => console.error('player:', t.trim()))
})
