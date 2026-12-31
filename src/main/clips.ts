import { app, BrowserWindow, dialog, powerSaveBlocker, shell } from 'electron'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { COMPILED } from './scheme.js'
import { fileName } from './clip-name.js'
import { SHAPES, type ClipRequest, type ClipState, type MakerMessages } from '../shared/clips.js'
import type { Message, Tell } from '../shared/ipc.js'

// Saving a few lines as a video. A window of its own draws it, so it goes on while the music, the song and the window
// that asked for it do something else. Cancelling closes that window.

const glanceMs = 5000
const stuckAfterGlances = 12
const mac = process.platform === 'darwin'
// Chromium reads the first ones by itself. macOS turns the others into something it can read.
const PLAIN = ['mp3', 'aac', 'wav', 'flac', 'ogg', 'opus'],
  APPLE = ['m4a', 'm4b', 'aif', 'aiff', 'caf']
// All of it is unpacked in memory, and an evening's mix would take gigabytes.
const megabyte = 2 ** 20,
  longestPlain = 700 * megabyte,
  longestSmall = 100 * megabyte,
  SMALL = ['mp3', 'aac', 'ogg', 'opus', ...(mac ? [] : ['m4a'])]
const tooLong = async (file: string, most: number) => (await fs.promises.stat(file)).size > most
const run = promisify(execFile)

export function createClips(window: () => BrowserWindow | null, tell: Tell) {
  let maker: BrowserWindow | null = null,
    sound: { id: number; file: string; own: boolean } | null = null,
    asking = false,
    converting = false,
    // What is on its way to the disk.
    unfinished: string | null = null,
    soundsAsked = 0,
    saved: string | null = null,
    awake = -1,
    watch: NodeJS.Timeout | undefined,
    silent = 0
  // There is only ever one, and none after a start, so a crash can't leave a pile of them.
  const converted = path.join(app.getPath('userData'), 'clip-sound.wav')
  fs.rmSync(converted, { force: true })

  function finish(state: ClipState) {
    clearInterval(watch)
    const done = maker
    maker = null
    if (awake >= 0) powerSaveBlocker.stop(awake)
    awake = -1
    if (done && !done.isDestroyed()) done.destroy()
    tell('clip', state)
  }
  function fail(why: string) {
    if (!maker) return
    console.error('clip:', why)
    finish({ state: 'failed' })
  }
  // Counted and not measured, because a computer that was asleep for an hour has only missed one.
  function guard() {
    clearInterval(watch)
    silent = 0
    watch = setInterval(() => {
      if (++silent >= stuckAfterGlances) fail('stuck')
    }, glanceMs)
  }

  // It gets its name once all of it is there, so there is never half a video.
  async function write(file: string, bytes: Uint8Array, wanted: () => boolean) {
    const part = file + '.part'
    unfinished = part
    try {
      await fs.promises.writeFile(part, bytes)
      if (wanted()) await fs.promises.rename(part, file)
      else await fs.promises.rm(part, { force: true })
    } catch (e) {
      await fs.promises.rm(part, { force: true })
      throw e
    } finally {
      unfinished = null
    }
  }
  function make(request: ClipRequest, file: string) {
    const { w, h } = SHAPES[request.shape]
    const mine = (maker = new BrowserWindow({
      show: false,
      width: Math.round(w / 4),
      height: Math.round(h / 4),
      skipTaskbar: true,
      webPreferences: {
        preload: path.join(COMPILED, 'src/main/clip-preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
        spellcheck: false,
      },
    }))
    awake = powerSaveBlocker.start('prevent-app-suspension')
    tell('clip', { state: 'making', done: 0 })
    guard()
    const page = mine.webContents
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('will-navigate', (e) => e.preventDefault())
    page.on('render-process-gone', (_, { reason }) => maker === mine && fail(reason))
    page.ipc.on('clip', async (_, ...[type, data]: Message<MakerMessages>) => {
      if (maker !== mine) return
      silent = 0
      if (type === 'ready') page.send('clip', request)
      else if (type === 'progress') tell('clip', { state: 'making', done: Number(data) || 0 })
      else if (type === 'failed') fail(String(data))
      else if (type === 'done') {
        try {
          await write(file, data, () => maker === mine)
          if (maker !== mine) return
          saved = file
          finish({ state: 'saved', at: request.at })
        } catch (e) {
          if (maker === mine) fail(String(e))
        }
      }
    })
    page.loadURL('aloud://app/page/clip-maker.html').catch((e) => maker === mine && fail(String(e)))
  }

  async function save(request: ClipRequest) {
    const win = window()
    if (!win || maker || asking) return
    asking = true
    try {
      const { filePath } = await dialog.showSaveDialog(win, {
        title: 'Save a clip',
        defaultPath: path.join(app.getPath('videos'), fileName(request.song, request.at)),
        filters: [{ name: 'Video', extensions: ['mp4'] }],
      })
      if (!filePath) return
      make(request, /\.mp4$/i.test(filePath) ? filePath : filePath + '.mp4')
    } finally {
      asking = false
    }
  }

  function forget() {
    if (sound?.own) fs.rmSync(sound.file, { force: true })
    sound = null
  }
  /** Lets somebody choose the file that the song is in. Aloud never has the sound of what plays. */
  async function choose(key: string) {
    const win = window()
    if (!win || maker || asking || converting) return
    asking = true
    let file: string | undefined
    try {
      const { filePaths } = await dialog.showOpenDialog(win, {
        title: 'The song as a file',
        ...(soundsAsked ? {} : { defaultPath: app.getPath('music') }),
        properties: ['openFile'],
        filters: [{ name: 'Sound', extensions: mac ? [...PLAIN, ...APPLE, 'm4p'] : [...PLAIN, 'm4a'] }],
      })
      file = filePaths[0]
    } finally {
      asking = false
    }
    if (!file) return
    const id = ++soundsAsked,
      name = path.basename(file),
      ending = path.extname(file).slice(1).toLowerCase(),
      apple = mac && APPLE.includes(ending),
      read = apple ? converted : file
    if (ending === 'm4p') return tell('clipSound', { key, problem: 'Apple Music downloads are locked' })
    tell('clipSound', { key, reading: true })
    forget()
    converting = true
    try {
      const long = await tooLong(file, SMALL.includes(ending) ? longestSmall : longestPlain)
      if (!long && apple) await run('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@48000', file, read])
      if (long || (await tooLong(read, longestPlain))) {
        if (apple) fs.rmSync(read, { force: true })
        return tell('clipSound', { key, problem: 'This file is too long' })
      }
    } catch (e) {
      console.error('clip sound:', String(e))
      if (apple) fs.rmSync(read, { force: true })
      return tell('clipSound', { key, problem: 'Can’t read this file' })
    } finally {
      converting = false
    }
    sound = { id, file: read, own: apple }
    tell('clipSound', { key, id, name, url: `aloud://app/sound/${id}` })
  }

  return {
    save,
    choose,
    cancel() {
      if (maker) finish({ state: 'idle' })
    },
    show() {
      if (saved) shell.showItemInFolder(saved)
    },
    /** The file behind aloud://app/sound/<id>. */
    soundFile: (id: string) => (sound && id === String(sound.id) ? sound.file : null),
    stop() {
      this.cancel()
      forget()
      try {
        if (unfinished) fs.rmSync(unfinished, { force: true })
      } catch (e) {
        // Windows doesn't let go of a file while it is being written.
        console.error('clip:', String(e))
      }
    },
  }
}
