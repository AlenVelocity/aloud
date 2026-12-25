// npx electron tools/look.mjs <song.json> <out.png> <from> <to> <count> [columns=4] [width=480] [aspect] : draws moments of a song without playing it.
// count 1 gives one full-size picture. song.json is {name, artist, dur, kind, lines, art?} and is made by tools/fetch.mjs. Nothing is shown on screen.
import { app, BrowserWindow, nativeImage } from 'electron'; import fs from 'node:fs'; import { declare, serve } from '../src/main/scheme.js'
process.on('unhandledRejection', e => { console.log('ERR', e); app.exit(1) }); declare(); app.dock?.hide(); app.disableHardwareAcceleration()
const [file, out, a, b, n = 12, cols = 4, w = 480, asp = 16 / 9] = process.argv.slice(process.argv.findIndex(x => x.endsWith('look.mjs')) + 1)
app.whenReady().then(async () => { serve()
const win = new BrowserWindow({ show: false, width: 800, height: 600 }), js = s => win.webContents.executeJavaScript(s)
win.webContents.on('console-message', e => console.log(e.message))
await win.loadURL('aloud://app/tools/look.html'); for (let i = 0; i < 100 && !(await js('!!window.READY')); i++) await new Promise(r => setTimeout(r, 50))
const song = JSON.parse(fs.readFileSync(file)); let px = null; if (song.art) px = [...nativeImage.createFromPath(song.art).resize({ width: 40, height: 40 }).toBitmap()].map((x, i, q) => (i % 4 === 0 ? q[i + 2] : i % 4 === 2 ? q[i - 2] : x))
try {
  console.log(JSON.stringify(await js(`stage(${JSON.stringify(song)},${JSON.stringify(px)})`)))
  const ts = +n > 1 ? [...Array(+n)].map((_, i) => +a + ((+b - a) * i) / (n - 1)) : [+a]
  fs.writeFileSync(out, Buffer.from(await js(+n > 1 ? `sheet(${JSON.stringify(ts)},${cols},${w},${asp})` : `one(${a},${+w > 700 ? w : 1600},${Math.round((+w > 700 ? w : 1600) / asp)})`), 'base64')); console.log(out)
} catch (e) { console.log('ERR', e.stack || e) }
app.exit()
})
