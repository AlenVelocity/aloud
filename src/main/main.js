// Aloud: the window, the shortcuts, and the wire between the player, the lyrics and the page.
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, powerSaveBlocker, screen, session, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { declare, serve, ROOT } from './scheme.js'
import { startPlayer } from './player/index.js'
import { makeStore, fetchLyrics, searchCatalogue, songKey, Offline } from './lyrics/index.js'
import { makeApple, blend } from './lyrics/apple.js'
import { makeLighting, validPalette } from './lighting.js'
import { readTTML } from './lyrics/ttml.js'
import { spellOut, tongueOf } from './reading/index.js'
import { alike, key } from '../shared/text.js'
import { scriptIn } from '../shared/script.js'
import { joined } from '../shared/reading.js'
import { migrate, valid } from './settings.js'

const arg = n => process.argv.find(a => a.startsWith(`--${n}`)), mac = process.platform === 'darwin'
// --quiet opens without taking the keyboard from anyone. --data=folder keeps a test away from the real settings.
const quiet = !!arg('quiet'); if (arg('data=')) app.setPath('userData', path.resolve(arg('data=').slice(7)))
if (!app.requestSingleInstanceLock()) app.exit(0)
declare()

const home = app.getPath('userData'), keep = path.join(home, 'settings.json'), films = path.join(home, 'films'), covers = path.join(home, 'covers'), cover = s => path.join(covers, s.key + '.jpg'), store = makeStore(path.join(home, 'lyrics'))
const imported = makeStore(path.join(home, 'imported'))
const apple = makeApple(process.env.ALOUD_APPLE)
// look is for songs with words, visual for songs without. wild runs from 0 to 20.
// romaji is off, both (under the original) or only (in its place).
// shortcut shows and hides Aloud from anywhere. Empty turns it off.
let settings = { shift: 0, look: 'auto', visual: 'auto', wild: 10, lighting: false, romaji: 'off', nudge: {}, bounds: null, full: false, shortcut: 'Ctrl+Alt+L' }
try { settings = migrate({ ...settings, ...JSON.parse(fs.readFileSync(keep, 'utf8')) }) } catch {}
let saving = 0; const save = () => { clearTimeout(saving); saving = setTimeout(saveNow, 300) }
const saveNow = () => { clearTimeout(saving); try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(keep + '.part', JSON.stringify(settings)); fs.renameSync(keep + '.part', keep) } catch {} }

let win = null, player = null, song = null, seat = 0, job = null, last = null, blocker = -1, quitting = false, ready = false, meter = false
// moves the words of every song, for sound that reaches the ears late
const sync = () => mac ? 0 : settings.shift
const lighting = makeLighting(() => ({ song, nudge: sync() + (settings.nudge[song?.key] || 0) }))
const tell = (type, data) => { if (ready && win && !win.isDestroyed()) win.webContents.send('aloud', type, data) }

// The screen may be smaller than it was last time. The whole window has to fit, or its buttons can't be reached.
function inside(b, a) {
  const width = Math.min(b.width, a.width), height = Math.min(b.height, a.height)
  return { width, height, x: Math.max(a.x, Math.min(b.x, a.x + a.width - width)), y: Math.max(a.y, Math.min(b.y, a.y + a.height - height)) }
}
function open(focus) {
  if (win) { if (win.isMinimized()) win.restore(); focus ? win.show() : win.showInactive(); if (!focus) win.moveTop(); return }
  const b = settings.bounds, seen = b && screen.getAllDisplays().map(d => d.workArea).find(a => b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 80)
  const area = screen.getPrimaryDisplay().workArea, w = Math.min(1280, Math.round(area.width * 0.8)), h = Math.round((w * 9) / 16)
  win = new BrowserWindow({
    ...(seen ? inside(b, seen) : { width: w, height: h }), minWidth: 480, minHeight: 300, show: false, title: 'Aloud', backgroundColor: '#0b0b0d', ...(mac ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 16 } } : { frame: false, icon: path.join(ROOT, 'build/icon.png') }),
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
let pendingSeek
function seekResult({id, ok}) {
  if (!pendingSeek || pendingSeek.id !== id) return
  const { key, at, timer } = pendingSeek
  clearTimeout(timer)
  pendingSeek = null
  if (key !== song?.key) return
  if (ok) lighting.jump(at + (last?.state === 'playing' ? sync() : 0))
  else tell('seekFailed', { key, id, state: last?.state, pos: last?.pos ?? 0, at: last?.at ?? Date.now() })
}

// The level meter, on Windows. It only listens while a look on screen wants it.
function listen(on) { if (meter !== on) player?.send({ cmd: 'meter', on }); meter = on }

function control(v) {
  if (v.cmd !== 'seek') {
    if (['toggle', 'next', 'back', 'open'].includes(v.cmd)) player?.send({cmd:v.cmd})
    return
  }
  if (!song || v.key !== song.key || !Number.isFinite(v.at)) return
  const at = Math.max(0, Math.min(song.dur - .5, v.at))
  const { id, key } = v
  if (!mac) {
    clearTimeout(pendingSeek?.timer)
    const timer = setTimeout(() => seekResult({ id, ok: false }), 3500)
    pendingSeek = { key, id, at, timer }
  }
  player?.send({cmd:'seek', at, id, name:song.name, dur:song.dur})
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
  lighting.hear(s, has && song ? song.key : null)
  tell('state', { state: s.state, pos: s.pos ?? 0, at: s.at ?? Date.now(), waiting: !!s.waiting, key: has && song ? song.key : null }); awake()
}
function take(next) {
  song = { ...next, key: songKey(next) }; const mine = ++seat, me = song; job?.abort(); job = new AbortController(); const { signal } = job
  const here = () => mine === seat, began = Date.now()
  // a kept song is there at once, with its cover. a new one waits a moment, so skipping through ten songs asks for one
  imported.read(me).then(local => local || store.read(me)).then(async had => {
    if (!here()) return
    if (fs.existsSync(cover(me))) { me.art = picture(me); me.sharp = nativeImage.createFromPath(cover(me)).getSize().width >= SHARP }
    me.film = film(me); tell('song', wire(me, !!had))
    // The first position can arrive before the cache read finishes. Repeat
    // it with the song so the renderer needn't wait for a second report.
    if (sameSong(last, me)) tell('state', { state:last.state, pos:last.pos ?? 0, at:last.at ?? Date.now(), waiting:!!last.waiting, key:me.key })
    if (had) await finish(had)
    if (!here() || had?.local || had?.source === 'apple') return
    const found = await official()
    if (!here()) return
    if (!found) later()
    if (had) {
      if (found) return
      try {
        const fresh = await store.refresh(me, had, signal)
        if (fresh && here()) await settle(fresh)
      } catch (e) { if (here() && !(e instanceof Offline)) console.error('lyrics refresh', e.message) }
      return
    }
    // Apple often has a time for each line only. Somebody else may have timed the words.
    if (found && me.lyrics.sync === 'word') return
    await new Promise(r => setTimeout(r, 350)); if (!here()) return
    for (let wait = 4000; here(); wait = Math.min(wait * 1.6, 60000)) {
      try { const got = await fetchLyrics(me, signal); if (here()) await settle(got); return }
      catch (e) { if (!here()) return; if (!(e instanceof Offline)) { console.error('lyrics', e); if (!me.lyrics) finish({ kind: 'none', lines: [] }); return } if (!me.lyrics) finish({ kind: 'none', lines: [], offline: true, online: net.isOnline() }); await new Promise(r => setTimeout(r, wait)) }
    }
  }).catch(e => console.error('lyrics', e.message))
  // Apple's own words win. Anything else can only lend them its word times.
  const settle = async got => {
    const best = got.source !== 'apple' && me.lyrics?.source === 'apple' ? blend(me.lyrics, got) : got
    if (best === me.lyrics) return
    await store.write(me, best).catch(e => console.error('lyrics', e.message))
    await finish(best)
  }
  const official = async () => {
    const got = await apple.find(me, began).catch(() => null)
    me.audio = apple.audio(me)
    if (!got || !here() || me.lyrics?.local) return false
    await settle(blend(got, me.lyrics))
    return true
  }
  // Music asks for the words when the song starts, so they can land a little after it.
  const later = async () => {
    for (const w of [2500, 5000, 12000, 30000]) {
      await new Promise(r => setTimeout(r, w))
      if (!here() || me.lyrics?.local || me.lyrics?.source === 'apple' || await official()) return
    }
  }
  const finish = async got => {
    if (me.lyrics?.local) return
    me.lyrics = got
    // Loading a dictionary for the first time shouldn't hold back the original,
    // but a song that is only read in Latin letters may as well start in them.
    const ready = dress(me), late = await Promise.race([ready.then(() => false), new Promise(ok => setTimeout(ok, settings.romaji === 'only' ? 1500 : 60, true))])
    if (here() && me.lyrics === got) tell('lyrics', wire(me))
    if (late && await ready && here() && me.lyrics === got) tell('lyrics', wire(me))
  }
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
// Adds the reading of every line that hasn't got one. True if that changed anything.
async function dress(s) {
  if (settings.romaji === 'off' || !s.lyrics) return false
  const { lines } = s.lyrics, todo = lines.filter(l => !l.read && scriptIn(l.text) && (!l.romaji || l.words?.length))
  if (!todo.length) return false
  try {
    const said = await spellOut(todo, tongueOf(s.lyrics))
    todo.forEach((l, i) => { if (said[i]) { l.read = said[i]; l.romaji ||= joined(said[i]) } })
    return said.some(Boolean)
  } catch (e) { console.error('reading', e.message); return false }
}

async function changeLyrics(me, reset) {
  try {
    if (reset) {
      await imported.remove(me)
      if (me === song) take({ name: me.name, artist: me.artist, album: me.album, dur: me.dur })
      return
    }
    const result = await dialog.showOpenDialog(win, {
      title: 'Lyrics for ' + me.name, properties: ['openFile'],
      filters: [{ name: 'Timed lyrics', extensions: ['ttml'] }],
    })
    if (result.canceled) return
    if (song !== me) return tell('note', 'Song changed. No lyrics added.')
    const file = result.filePaths[0]
    if ((await fs.promises.stat(file)).size > 2000000) return tell('note', 'Choose a TTML file under 2 MB')
    const lyrics = readTTML(await fs.promises.readFile(file, 'utf8'), me.dur)
    await imported.write(me, lyrics)
    me.lyrics = lyrics
    await dress(me)
    if (song === me) tell('lyrics', wire(me))
  } catch {
    if (song === me) tell('note', reset ? 'Could not restore lyrics' : 'Could not use this TTML file for this song')
  }
}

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
// Every cover can be had again, so only the newest are kept.
function tidyCovers(most = 1500) {
  try {
    const all = fs.readdirSync(covers).filter(f => /^[0-9a-f]{16}\.jpg$/.test(f)).map(f => path.join(covers, f)).map(f => ({ f, at: fs.statSync(f).mtimeMs }))
    for (const { f } of all.sort((a, b) => b.at - a.at).slice(most)) fs.rmSync(f, { force: true })
  } catch {}
}
const picture = s => `aloud://app/covers/${s.key}.jpg?${++shots}`
const wire = (s, soon) => ({ key: s.key, name: s.name, artist: s.artist, album: s.album, dur: s.dur, art: s.art || null, film: s.film || null, nudge: settings.nudge[s.key] || 0, romaji: settings.romaji, lyrics: s.lyrics || null, soon })
// a finished film for this song, if one was put in the films folder. see src/stage/README.md
function film(s) { try { for (const d of fs.readdirSync(films)) { const f = JSON.parse(fs.readFileSync(path.join(films, d, 'film.json'), 'utf8')); if (new RegExp(f.name, 'i').test(s.name) && s.dur >= f.min && s.dur <= f.max) return `aloud://app/films/${encodeURIComponent(d)}/${f.page || 'index.html'}` } } catch {} return null }
function awake() { const on = last?.state === 'playing' && win?.isFullScreen() && win.isVisible(); if (on && blocker < 0) blocker = powerSaveBlocker.start('prevent-display-sleep'); else if (!on && blocker >= 0) { powerSaveBlocker.stop(blocker); blocker = -1 } }

ipcMain.on('aloud', async (e, type, v) => {
  if (e.sender !== win?.webContents) return
  if (type === 'ready') { ready = true; listen(false); tell('hello', { mac, sync:sync(), look: settings.look, visual: settings.visual, wild: settings.wild, lighting: !!settings.lighting, romaji: settings.romaji, full: win.isFullScreen(), quiet }); if (song) tell('song', wire(song)); if (last) onState(last) }
  else if (type === 'do') control(v)
  else if (type === 'nudge' && song && v.key === song.key) { if (v.by) settings.nudge[v.key] = v.by; else delete settings.nudge[v.key]; save() }
  else if (type === 'sync' && !mac && Number.isFinite(v) && Math.abs(v) <= 3) { settings.shift = v; save() }
  else if (type === 'meter' && !mac) listen(!!v)
  else if (['look', 'visual', 'wild'].includes(type) && valid[type](v)) { settings[type] = v; save() }
  else if (type === 'lighting') { settings.lighting = !!v; lighting.enable(settings.lighting); save() }
  else if (type === 'palette' && song && v?.key === song.key && validPalette(v.colors)) {
    song.palette = v.colors
    song.reduced = !!v.reduced
  }
  else if (type === 'lyricFile' && song && v?.key === song.key) await changeLyrics(song, !!v.reset)
  else if (type === 'romaji') {
    if (!valid.romaji(v)) return
    settings.romaji = v
    save()
    const me = song
    if (me) { await dress(me); if (me === song) tell('lyrics', wire(me)) }
  }
  else if (type === 'full') win.setFullScreen(!win.isFullScreen())
  else if (type === 'chrome' && mac) win.setWindowButtonVisibility(!!v || win.isFullScreen())
  else if (type === 'close') win.close()
  else if (type === 'min') win.minimize()
  else if (type === 'access') shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation')
})

app.on('second-instance', () => open(true)); app.on('activate', () => open(true))
app.on('before-quit', () => { quitting = true; lighting.enable(false); player?.stop(); saveNow() }); app.on('window-all-closed', () => { if (!mac || quitting) app.quit() }); app.on('will-quit', () => globalShortcut.unregisterAll())
app.whenReady().then(() => {
  lighting.enable(settings.lighting)
  serve({ films, covers }); session.defaultSession.setPermissionRequestHandler((_, __, ok) => ok(false))
  let { shortcut } = settings
  try { if (shortcut && !globalShortcut.register(shortcut, toggle)) console.error(shortcut, 'belongs to another app') } catch (e) { console.error('shortcut', e.message); shortcut = '' }
  const view = { label: 'View', submenu: [{ label: 'Full screen', accelerator: mac ? 'Ctrl+Cmd+F' : 'F11', click: () => win?.setFullScreen(!win.isFullScreen()) }, { label: 'Show or hide', ...(shortcut ? { accelerator: shortcut, registerAccelerator: false } : {}), click: toggle }, ...(app.isPackaged ? [] : [{ role: 'reload' }, { role: 'toggleDevTools' }])] }
  Menu.setApplicationMenu(Menu.buildFromTemplate(mac ? [{ role: 'appMenu' }, view, { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] }] : [view]))
  open(true)
  setTimeout(tidyCovers, 20000)
  player = startPlayer(ROOT); player.on('state', onState); player.on('began', () => { if (meter) player.send({ cmd: 'meter', on: true }) }); player.on('seek', seekResult); player.on('level', ({ value, low, mid, high }) => tell('level', { value, low, mid, high })); player.on('art', onArt); player.on('trouble', t => console.error('player:', t.trim()))
})
