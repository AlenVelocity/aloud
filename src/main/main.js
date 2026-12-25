// Aloud: the window, the shortcuts, and the wire between the player, the lyrics and the page.
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, powerSaveBlocker, screen, session, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { declare, serve, ROOT } from './scheme.js'
import { startPlayer } from './player/index.js'
import { makeStore, searchCatalogue, songKey, Offline } from './lyrics/index.js'
import { addRomaji } from './romaji.js'
import { isCJ, alike, key } from '../shared/text.js'

const arg = n => process.argv.find(a => a.startsWith(`--${n}`)), mac = process.platform === 'darwin'
// --quiet opens without taking the keyboard from anyone. --data=folder keeps a test away from the real settings.
const quiet = !!arg('quiet'); if (arg('data=')) app.setPath('userData', path.resolve(arg('data=').slice(7)))
if (!app.requestSingleInstanceLock()) app.exit(0)
declare()

const home = app.getPath('userData'), keep = path.join(home, 'settings.json'), films = path.join(home, 'films'), covers = path.join(home, 'covers'), cover = s => path.join(covers, s.key + '.jpg'), store = makeStore(path.join(home, 'lyrics'))
let settings = { romaji: false, nudge: {}, bounds: null, full: false }
try { settings = { ...settings, ...JSON.parse(fs.readFileSync(keep, 'utf8')) } } catch {}
let saving = 0; const save = () => { clearTimeout(saving); saving = setTimeout(saveNow, 300) }
const saveNow = () => { clearTimeout(saving); try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(keep + '.part', JSON.stringify(settings)); fs.renameSync(keep + '.part', keep) } catch {} }

let win = null, player = null, song = null, seat = 0, job = null, last = null, blocker = -1, quitting = false, ready = false
const tell = (type, data) => { if (ready && win && !win.isDestroyed()) win.webContents.send('aloud', type, data) }

function open(focus) {
  if (win) { if (win.isMinimized()) win.restore(); focus ? win.show() : win.showInactive(); if (!focus) win.moveTop(); return }
  const b = settings.bounds, seen = b && screen.getAllDisplays().some(d => b.x < d.workArea.x + d.workArea.width - 80 && b.x + b.width > d.workArea.x + 80 && b.y >= d.workArea.y - 10 && b.y < d.workArea.y + d.workArea.height - 80)
  const area = screen.getPrimaryDisplay().workArea, w = Math.min(1280, Math.round(area.width * 0.8)), h = Math.round((w * 9) / 16)
  win = new BrowserWindow({
    ...(seen ? b : { width: w, height: h }), minWidth: 480, minHeight: 300, show: false, title: 'Aloud', backgroundColor: '#0b0b0d', ...(mac ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 16 } } : { frame: false, icon: path.join(ROOT, 'build/icon.png') }),
    webPreferences: { preload: path.join(ROOT, 'src/main/preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: true, spellcheck: false },
  })
  if (mac) win.setWindowButtonVisibility(false)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('render-process-gone', () => { ready = false; if (!quitting) win?.webContents.reload() })
  win.loadURL('aloud://app/page/index.html')
  win.once('ready-to-show', () => { focus && !quiet ? win.show() : win.showInactive(); if (settings.full && !quiet) win.setFullScreen(true) })
  const place = () => { if (win && !win.isFullScreen() && !win.isMinimized() && !win.isMaximized()) { settings.bounds = win.getBounds(); save() } }
  win.on('resize', place); win.on('move', place)
  const full = () => { settings.full = win.isFullScreen(); save(); tell('full', settings.full); awake() }
  win.on('enter-full-screen', full); win.on('leave-full-screen', full)
  // on a Mac closing puts it away and the shortcut brings it back. elsewhere closing ends it
  win.on('close', e => { if (mac && !quitting) { e.preventDefault(); const w = win; if (w.isFullScreen()) { w.once('leave-full-screen', () => w.hide()); w.setFullScreen(false) } else w.hide() } })
  win.on('closed', () => { win = null; ready = false })
}
const toggle = () => { if (win?.isVisible() && !win.isMinimized()) { if (win.isFullScreen()) win.setFullScreen(false); else win.hide() } else open(false) }

// ---- the song
const sameSong = (a, b) => a && b && a.name === b.name && a.artist === b.artist && Math.abs(a.dur - b.dur) < 1
let blank = 0
function onState(s) {
  // between songs a player can say it is playing without knowing what yet. wait for it, but not for ever: radio never gives a length
  if (s.state === 'playing' || s.state === 'paused') { if (s.name && s.dur > 0) blank = 0; else { blank ||= Date.now(); if (Date.now() - blank < 2500) return; s = s.name ? { ...s, dur: 600 } : { state: 'stopped' } } }
  last = s
  const has = s.name && s.dur > 0 && (s.state === 'playing' || s.state === 'paused')
  if (!has) { if (s.state === 'closed' || s.state === 'stopped' || s.state === 'denied') { if (song) { song = null; seat++; job?.abort() } } }
  else if (!sameSong(s, song)) take({ name: s.name, artist: s.artist || '', album: s.album || '', dur: s.dur })
  tell('state', { state: s.state, pos: s.pos ?? 0, at: s.at ?? Date.now(), key: has && song ? song.key : null }); awake()
}
function take(next) {
  song = { ...next, key: songKey(next) }; const mine = ++seat, me = song; job?.abort(); job = new AbortController(); const { signal } = job
  const here = () => mine === seat
  // a kept song is there at once, with its cover. a new one waits a moment, so skipping through ten songs asks for one
  store.read(me).then(async had => {
    if (!here()) return
    if (fs.existsSync(cover(me))) { me.art = picture(me); me.sharp = nativeImage.createFromPath(cover(me)).getSize().width >= SHARP }
    me.film = film(me); tell('song', wire(me, !!had))
    if (had) return finish(had)
    await new Promise(r => setTimeout(r, 350)); if (!here()) return
    for (let wait = 4000; here(); wait = Math.min(wait * 1.6, 60000)) {
      try { const got = await store.load(me, signal); if (here()) finish(got); return }
      catch (e) { if (!here()) return; if (!(e instanceof Offline)) { console.error('lyrics', e); return finish({ kind: 'none', lines: [] }) } if (!me.lyrics) finish({ kind: 'none', lines: [], offline: true }); await new Promise(r => setTimeout(r, wait)) }
    }
  })
  const finish = async got => { me.lyrics = got; await dress(me); if (here()) tell('lyrics', wire(me)) }
  // a song that isn't in the library has no cover here, or one the size of a stamp. Apple's public search has it
  const get = async u => { const r = await fetch(u, { signal }); if (!r.ok) throw new Error('cover ' + r.status); return Buffer.from(await r.arrayBuffer()) }
  const ask = async (waits = [300, 4000, 15000, 60000]) => {
    for (const w of waits) {
      await new Promise(r => setTimeout(r, w)); if (!here() || me.sharp) return
      try {
        const hits = await searchCatalogue(me, 'us', '', signal), near = h => alike(key(h.collectionName || ''), key(me.album)); if (!hits.length) return
        const urls = [...new Set(hits.sort((a, b) => near(b) - near(a)).map(h => h.artworkUrl100))].slice(0, 8); let url = me.art ? null : urls[0]
        // one song can be on several records. if there is a small cover, only a bigger copy of that same picture will do
        if (me.art) { const mine = nativeImage.createFromPath(cover(me)); for (const u of urls) if (unlike(mine, nativeImage.createFromBuffer(await get(u))) < 14) { url = u; break } }
        if (!url) return; const data = await get(url.replace('100x100', '1200x1200')); if (here() && !me.sharp) onArt({ name: me.name, artist: me.artist, data }); return
      } catch {}
    }
  }
  ask()
}
async function dress(s) { if (settings.romaji && s.lyrics?.lines.some(l => isCJ(l.text)) && !s.lyrics.lines.some(l => l.romaji)) { try { const r = await addRomaji(s.lyrics.lines); s.lyrics.lines.forEach((l, i) => { if (r[i]) l.romaji = r[i] }) } catch (e) { console.error('romaji', e.message) } } }
// how different two pictures are, 0 to 255
function unlike(a, b) { if (a.isEmpty() || b.isEmpty()) return 255; const [p, q] = [a, b].map(i => i.resize({ width: 16, height: 16, quality: 'best' }).toBitmap()); let d = 0; for (let i = 0; i < p.length; i++) d += Math.abs(p[i] - q[i]); return d / (p.length * 0.75) }
const SHARP = 500; let shots = 0
function onArt(a) {
  if (!song || a.name !== song.name || song.sharp) return
  const i = nativeImage.createFromBuffer(Buffer.isBuffer(a.data) ? a.data : Buffer.from(a.data, 'base64')); if (i.isEmpty()) return
  const { width: w, height: h } = i.getSize(), n = Math.min(1200, w, h); if (song.art && n < SHARP) return
  // square, and no bigger than it is ever shown
  const pic = i.crop({ x: (w - Math.min(w, h)) >> 1, y: (h - Math.min(w, h)) >> 1, width: Math.min(w, h), height: Math.min(w, h) }).resize({ width: n, height: n, quality: 'best' })
  try { fs.mkdirSync(covers, { recursive: true }); fs.writeFileSync(cover(song), pic.toJPEG(92)) } catch (e) { return console.error('cover', e.message) }
  song.sharp = n >= SHARP; song.art = picture(song); tell('art', { key: song.key, art: song.art })
}
const picture = s => `aloud://app/covers/${s.key}.jpg?${++shots}`
const wire = (s, soon) => ({ key: s.key, name: s.name, artist: s.artist, album: s.album, dur: s.dur, art: s.art || null, film: s.film || null, nudge: settings.nudge[s.key] || 0, romaji: settings.romaji, lyrics: s.lyrics || null, soon })
// a finished film for this song, if one was put in the films folder. see src/stage/README.md
function film(s) { try { for (const d of fs.readdirSync(films)) { const f = JSON.parse(fs.readFileSync(path.join(films, d, 'film.json'), 'utf8')); if (new RegExp(f.name, 'i').test(s.name) && s.dur >= f.min && s.dur <= f.max) return `aloud://app/films/${encodeURIComponent(d)}/${f.page || 'index.html'}` } } catch {} return null }
function awake() { const on = last?.state === 'playing' && win?.isFullScreen() && win.isVisible(); if (on && blocker < 0) blocker = powerSaveBlocker.start('prevent-display-sleep'); else if (!on && blocker >= 0) { powerSaveBlocker.stop(blocker); blocker = -1 } }

ipcMain.on('aloud', async (e, type, v) => {
  if (e.sender !== win?.webContents) return
  if (type === 'ready') { ready = true; tell('hello', { mac, romaji: settings.romaji, full: win.isFullScreen(), quiet }); if (song) tell('song', wire(song)); if (last) onState(last) }
  else if (type === 'do' && ['toggle', 'next', 'back', 'seek', 'open'].includes(v.cmd)) player?.send({ cmd: v.cmd, ...(v.cmd === 'seek' ? { at: Math.max(0, +v.at || 0) } : {}) })
  else if (type === 'nudge' && song && v.key === song.key) { if (v.by) settings.nudge[v.key] = v.by; else delete settings.nudge[v.key]; save() }
  else if (type === 'romaji') { settings.romaji = !!v; save(); if (song) { await dress(song); tell('lyrics', wire(song)) } }
  else if (type === 'full') win.setFullScreen(!win.isFullScreen())
  else if (type === 'chrome' && mac) win.setWindowButtonVisibility(!!v || win.isFullScreen())
  else if (type === 'close') win.close()
  else if (type === 'min') win.minimize()
  else if (type === 'access') shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation')
})

app.on('second-instance', () => open(true)); app.on('activate', () => open(true))
app.on('before-quit', () => { quitting = true; player?.stop(); saveNow() }); app.on('window-all-closed', () => { if (!mac || quitting) app.quit() }); app.on('will-quit', () => globalShortcut.unregisterAll())
app.whenReady().then(() => {
  serve({ films, covers }); session.defaultSession.setPermissionRequestHandler((_, __, ok) => ok(false))
  const view = { label: 'View', submenu: [{ label: 'Full screen', accelerator: mac ? 'Ctrl+Cmd+F' : 'F11', click: () => win?.setFullScreen(!win.isFullScreen()) }, { label: 'Show or hide', accelerator: 'Ctrl+Alt+L', registerAccelerator: false, click: toggle }, ...(app.isPackaged ? [] : [{ role: 'reload' }, { role: 'toggleDevTools' }])] }
  Menu.setApplicationMenu(Menu.buildFromTemplate(mac ? [{ role: 'appMenu' }, view, { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] }] : [view]))
  globalShortcut.register('Ctrl+Alt+L', toggle)
  open(true)
  player = startPlayer(ROOT); player.on('state', onState); player.on('art', onArt); player.on('trouble', t => console.error('player:', t.trim()))
})
