// npx electron tools/icon.mjs : turns build/icon.svg into build/icon.png, icon.icns (on a Mac) and icon.ico.
import { app, BrowserWindow } from 'electron'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'
process.on('unhandledRejection', e => { console.error(e); app.exit(1) }); app.dock?.hide()
const svg = fs.readFileSync('build/icon.svg', 'utf8')
const draw = (N, inset) => `(async()=>{const i=new Image();i.src='data:image/svg+xml;base64,${Buffer.from(svg.replace('stdDeviation="34"', `stdDeviation="${N <= 32 ? 12 : N <= 64 ? 22 : 34}"`)).toString('base64')}';await i.decode();
  const c=document.createElement('canvas');c.width=c.height=${N};const p=${(inset / 1024) * N};c.getContext('2d').drawImage(i,p,p,${N}-2*p,${N}-2*p);return c.toDataURL('image/png').split(',')[1]})()`
app.whenReady().then(async () => { const win = new BrowserWindow({ show: false }); await win.loadURL('data:text/html,')
  // a Mac's Dock wants 100 units of air around the tile
  const make = async (n, inset) => Buffer.from(await win.webContents.executeJavaScript(draw(n, inset)), 'base64')
  fs.mkdirSync('build/a.iconset', { recursive: true }); fs.writeFileSync('build/icon.png', await make(1024, 0))
  if (process.platform === 'darwin') { for (const n of [16, 32, 128, 256, 512]) { fs.writeFileSync(`build/a.iconset/icon_${n}x${n}.png`, await make(n, 100)); fs.writeFileSync(`build/a.iconset/icon_${n}x${n}@2x.png`, await make(n * 2, 100)) } execFileSync('iconutil', ['-c', 'icns', 'build/a.iconset', '-o', 'build/icon.icns']) }
  // an ico is a short list of sizes with a png behind each
  const sizes = [16, 24, 32, 48, 64, 128, 256], pics = []; for (const n of sizes) pics.push(await make(n, 0)); const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4); let at = head.length
  sizes.forEach((n, i) => { const o = 6 + i * 16; head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pics[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pics[i].length }); fs.writeFileSync('build/icon.ico', Buffer.concat([head, ...pics]))
  fs.rmSync('build/a.iconset', { recursive: true }); app.exit() })
