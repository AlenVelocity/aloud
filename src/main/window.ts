import { BrowserWindow, screen } from 'electron'
import path from 'node:path'
import { ROOT, COMPILED } from './scheme.js'
import type { Preferences } from './settings.js'
export function createWindow(settings: Preferences) {
  const mac = process.platform === 'darwin'
  const b = settings.bounds,
    seen =
      b &&
      screen
        .getAllDisplays()
        .map((d) => d.workArea)
        .find(
          (a) =>
            b.x < a.x + a.width - 80 &&
            b.x + b.width > a.x + 80 &&
            b.y >= a.y - 10 &&
            b.y < a.y + a.height - 80,
        )
  const area = screen.getPrimaryDisplay().workArea,
    w = Math.min(1280, Math.round(area.width * 0.8)),
    h = Math.round((w * 9) / 16)
  const win = new BrowserWindow({
    ...(seen ? inside(b, seen) : { width: w, height: h }),
    minWidth: 480,
    minHeight: 300,
    show: false,
    title: 'Aloud',
    backgroundColor: '#0b0b0d',
    ...(mac
      ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 16 } }
      : { frame: false, icon: path.join(ROOT, 'build/icon.png') }),
    webPreferences: {
      preload: path.join(COMPILED, 'src/main/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: true,
      spellcheck: false,
    },
  })
  if (mac) win.setWindowButtonVisibility(false)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  return win
}
// The screen may be smaller than it was last time. The whole window has to fit, or its buttons can't be reached.
function inside(b: Electron.Rectangle, a: Electron.Rectangle) {
  const width = Math.min(b.width, a.width),
    height = Math.min(b.height, a.height)
  return {
    width,
    height,
    x: Math.max(a.x, Math.min(b.x, a.x + a.width - width)),
    y: Math.max(a.y, Math.min(b.y, a.y + a.height - height)),
  }
}
