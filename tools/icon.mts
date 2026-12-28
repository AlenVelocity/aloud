// npm run icon : turns build/icon.svg into build/icon.png, icon.icns (on a Mac) and icon.ico.
import { app, BrowserWindow } from 'electron'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

process.on('unhandledRejection', (e) => {
  console.error(e)
  app.exit(1)
})
app.dock?.hide()
const svg = fs.readFileSync('build/icon.svg').toString('base64')
async function draw(svg: string, n: number, inset: number) {
  const i = new Image()
  i.src = 'data:image/svg+xml;base64,' + svg
  await i.decode()
  const c = document.createElement('canvas'),
    p = (inset / 1024) * n
  c.width = c.height = n
  c.getContext('2d')!.drawImage(i, p, p, n - 2 * p, n - 2 * p)
  return c.toDataURL('image/png').split(',')[1]
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  await win.loadURL('data:text/html,')
  const make = async (n: number, inset = 0) =>
    Buffer.from(
      await win.webContents.executeJavaScript(`(${draw.toString()})(${JSON.stringify(svg)},${n},${inset})`),
      'base64',
    )
  fs.writeFileSync('build/icon.png', await make(1024))
  if (process.platform === 'darwin') {
    const set = 'build/a.iconset'
    fs.mkdirSync(set, { recursive: true })
    // The Dock wants 100 units of air around the tile.
    for (const n of [16, 32, 128, 256, 512]) {
      fs.writeFileSync(`${set}/icon_${n}x${n}.png`, await make(n, 100))
      fs.writeFileSync(`${set}/icon_${n}x${n}@2x.png`, await make(n * 2, 100))
    }
    execFileSync('iconutil', ['-c', 'icns', set, '-o', 'build/icon.icns'])
    fs.rmSync(set, { recursive: true })
  }
  // An ico is a short list of sizes with a png behind each.
  const sizes = [16, 24, 32, 48, 64, 128, 256],
    pics: Buffer[] = []
  for (const n of sizes) pics.push(await make(n))
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(sizes.length, 4)
  let at = head.length
  sizes.forEach((n, i) => {
    const o = 6 + i * 16
    head[o] = head[o + 1] = n % 256
    head.writeUInt16LE(1, o + 4)
    head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(pics[i].length, o + 8)
    head.writeUInt32LE(at, o + 12)
    at += pics[i].length
  })
  fs.writeFileSync('build/icon.ico', Buffer.concat([head, ...pics]))
  app.exit()
})
