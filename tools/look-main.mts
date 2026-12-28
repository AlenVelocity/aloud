import type { Harness } from './look-page.js'
import type { RendererId } from '../src/stage/looks/types.js'
import { isLookId } from '../src/stage/looks/index.js'
import { recording } from './recording.js'
import { savedLyrics, object } from '../src/main/lyrics/values.js'
// The Electron half of tools/look.mjs.
import { app, BrowserWindow } from 'electron'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { declare, serve, ROOT } from '../src/main/scheme.js'
import { spellOut, tongueOf } from '../src/main/reading/index.js'
import { readable, joined } from '../src/shared/reading.js'

const [what, look, ...rest] = process.argv.slice(
  process.argv.findIndex((a) => a.endsWith('look-main.mjs')) + 1,
)
const flag = Object.fromEntries(
  rest.map((a) => {
    const m = a.match(/^--([^=]+)=?(.*)$/)
    return m ? [m[1], m[2] || true] : [a, true]
  }),
)
const num = (k: string, d: number) => (flag[k] == null ? d : Number(flag[k]))
const home = path.join(os.homedir(), 'Library/Application Support/Aloud')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'aloud-look-')))
app.commandLine.appendSwitch('disable-gpu-vsync')
declare()

async function readSong() {
  const at = String(flag.song || path.resolve(import.meta.dirname, 'looks/demo.json'))
  if (!/^[0-9a-f]{16}$/.test(at)) {
    const fixture: unknown = JSON.parse(fs.readFileSync(at, 'utf8'))
    if (!object(fixture) || !recording(fixture.song) || !fixtureLyrics(fixture.r))
      throw new Error('Invalid look fixture')
    return {
      song: { key: fixture.song.name, ...fixture.song },
      lyrics: fixture.r,
      cover: typeof fixture.cover === 'string' ? fixture.cover : undefined,
    }
  }
  const lyrics: unknown = JSON.parse(fs.readFileSync(path.join(home, 'lyrics', at + '.json'), 'utf8'))
  if (!savedLyrics(lyrics)) throw new Error('Invalid saved lyrics')
  const pic = path.join(home, 'covers', at + '.jpg')
  const end = lyrics.kind === 'timed' ? lyrics.lines.at(-1)?.end : undefined
  return {
    song: { key: at, name: 'Song title', artist: 'Artist', dur: (end || 60) + 8 },
    lyrics,
    cover: fs.existsSync(pic) ? 'data:image/jpeg;base64,' + fs.readFileSync(pic, 'base64') : undefined,
  }
}

app.whenReady().then(async () => {
  let code = 0
  try {
    serve()
    const win = new BrowserWindow({
      show: false,
      width: 800,
      height: 500,
      webPreferences: { backgroundThrottling: false },
    })
    win.webContents.on('console-message', (e) => {
      if (e.level === 'error' || e.level === 'warning') console.error('page:', e.message)
    })
    await win.loadURL('aloud://app/tools/look.html')
    function run<K extends keyof Harness>(
      method: K,
      ...args: Parameters<Harness[K]>
    ): Promise<Awaited<ReturnType<Harness[K]>>> {
      return win.webContents.executeJavaScript('window.' + method + '(...' + JSON.stringify(args) + ')')
    }
    for (let i = 0; i < 200 && !(await win.webContents.executeJavaScript('!!window.ready')); i++)
      await new Promise((r) => setTimeout(r, 50))
    if (what === 'thumbs') {
      const { LOOKS } = await import('../src/stage/looks/index.js'),
        out = path.resolve(ROOT, 'src/page/looks')
      const at: Record<RendererId, number> = {
        dive: 2.2,
        stretch: 1.9,
        inkwell: 6.9,
        liquid: 3.72,
        dust: 3.82,
        trails: 2.6,
        melt: 14,
        sleeve: 23,
        iris: 12,
        slipstream: 9,
        silk: 16,
        prism: 1.6,
        paper: 2,
      }
      fs.mkdirSync(out, { recursive: true })
      for (const l of LOOKS) {
        if (l.id === 'auto' || l.id === 'lyrics' || (look && look !== l.id)) continue
        const data = await run('thumb', l.id, l.name, num('at', at[l.id]), 456, 288)
        fs.writeFileSync(path.join(out, l.id + '.webp'), Buffer.from(data, 'base64'))
      }
      return app.exit(0)
    }
    if (!isLookId(look) || look === 'lyrics' || look === 'auto') throw new Error('Choose a standalone look')
    const given = await readSong()
    if (!flag.plain) {
      const need = given.lyrics.lines.filter((l) => !l.romaji && readable(l)),
        got = need.length ? await spellOut(need, tongueOf(given.lyrics)) : []
      need.forEach((l, i) => {
        if (got[i]) l.romaji = joined(got[i])
      })
    }
    const [w, h] = String(flag.size || (what === 'bench' ? '2560x1440' : '1280x720'))
      .split('x')
      .map(Number)
    const setup: Parameters<Harness['setup']>[0] = {
      look,
      ...given,
      w,
      h,
      dpr: num('dpr', w > 1600 ? 1.5 : 1),
      wild: num('wild', 0.5),
      levels: !flag.quiet,
    }
    console.log(JSON.stringify(await run('setup', setup)))
    const hush = { live: true, level: 0, bass: 0, mid: 0, high: 0, hit: 0 }
    const extra = { still: !!flag.still, ...(flag.silent && { levels: hush }) }
    const warm = num('warm', 0.75)
    if (what === 'bench') {
      const from = num('from', 0)
      console.log(JSON.stringify(await run('bench', from, num('frames', 600))))
    } else if (what === 'film') {
      const from = num('from', 0),
        to = num('to', from + 20),
        fps = num('fps', 60),
        out = String(flag.out || `${look}.mp4`)
      const ff = spawn(
        'ffmpeg',
        [
          '-loglevel',
          'error',
          '-y',
          '-f',
          'image2pipe',
          '-framerate',
          String(fps),
          '-c:v',
          'mjpeg',
          '-i',
          '-',
          '-pix_fmt',
          'yuv420p',
          '-c:v',
          'libx264',
          '-crf',
          '17',
          '-movflags',
          '+faststart',
          out,
        ],
        { stdio: ['pipe', 'ignore', 'inherit'] },
      )
      for (let i = 0; i <= (to - from) * fps; i++) {
        const data = await run('capture', from + i / fps, 0, extra, 0.95)
        if (!ff.stdin.write(Buffer.from(data, 'base64'))) await once(ff.stdin, 'drain')
      }
      ff.stdin.end()
      await once(ff, 'exit')
      console.log(out)
    } else {
      const from = num('from', 0),
        to = num('to', 24),
        every = num('every', 1)
      const at = flag.at
        ? String(flag.at).split(',').map(Number)
        : Array.from(
            { length: Math.floor((to - from) / every) + 1 },
            (_, i) => +(from + i * every).toFixed(3),
          )
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aloud-sheet-')),
        out = String(flag.out || `${look}-sheet.jpg`)
      for (const [i, t] of at.entries()) {
        // Run up to the moment, so a look that remembers its last frame is caught mid-flight.
        const data = await run('capture', t, warm, extra, 0.92)
        fs.writeFileSync(path.join(dir, String(i).padStart(4, '0') + '.jpg'), Buffer.from(data, 'base64'))
      }
      const cols = num('cols', Math.min(4, at.length)),
        rows = Math.ceil(at.length / cols),
        cell = Math.floor(1920 / cols)
      spawnSync(
        'ffmpeg',
        [
          '-loglevel',
          'error',
          '-y',
          '-framerate',
          '1',
          '-i',
          path.join(dir, '%04d.jpg'),
          '-vf',
          `scale=${cell}:-2,tile=${cols}x${rows}:padding=4`,
          '-frames:v',
          '1',
          '-q:v',
          '3',
          out,
        ],
        { stdio: 'inherit' },
      )
      fs.rmSync(dir, { recursive: true })
      console.log(out, 'left to right, top to bottom:', at.join(' '))
    }
  } catch (e) {
    console.error(e instanceof Error ? e.stack : String(e))
    code = 1
  }
  app.exit(code)
})
function fixtureLyrics(value: unknown): value is import('../src/shared/lyrics.js').Lyrics {
  return object(value) && savedLyrics({ format: 4, ...value })
}
