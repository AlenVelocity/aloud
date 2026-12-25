// npx electron tools/icon.mjs : draws the icon and writes build/icon.png, icon.icns (on a Mac) and icon.ico.
// A sheet of paper with a word on it. One corner is folded out, and that makes it speak.
import { app, BrowserWindow, nativeImage } from 'electron'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import { declare, serve } from '../src/main/scheme.js'
process.on('unhandledRejection', e => { console.error(e); app.exit(1) }); declare(); app.dock?.hide()
const draw = (N, inset) => `(async()=>{const {typeReady}=await import('/page/type-setup.js');await typeReady();const N=${N},o=new OffscreenCanvas(N,N),c=o.getContext('2d'),q=N/1024;c.scale(q,q);
  const i=${inset},W=1024-2*i;c.beginPath();c.roundRect(i,i,W,W,W*0.225);c.clip();c.fillStyle='#e8553f';c.fillRect(0,0,1024,1024)
  const u=W/100,X=x=>i+x*u;c.save()
  const p=(k,...a)=>{c.fillStyle=k;c.beginPath();a.forEach(([x,y],n)=>n?c.lineTo(X(x),X(y)):c.moveTo(X(x),X(y)));c.closePath();c.fill()}
  // the sheet, open in two panels, and the corner that has been folded out below it
  p('#fdf0e0',[18,17],[60,17],[60,71],[18,71]);p('#2f6fd6',[59.8,17],[82,17],[82,71],[59.8,71])
  p('#f5b92e',[26,70.8],[50,70.8],[26,88])
  c.font=100*u+'px round';c.textAlign='left';c.fillStyle='#1b1a40';const put=(t,x,y,w,h)=>{const m=c.measureText(t),mw=m.actualBoundingBoxRight+m.actualBoundingBoxLeft,mh=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent,z=Math.min(w*u/mw,h*u/mh);c.save();c.translate(X(x+w/2),X(y+h/2));c.scale(z,z);c.fillText(t,-mw/2+m.actualBoundingBoxLeft,mh/2-m.actualBoundingBoxDescent);c.restore()}
  put('a',22.5,22,33,44);c.fillStyle='#fdf0e0';put('!',64,23,14,42);c.restore()
  const b=new Uint8Array(await(await o.convertToBlob({type:'image/png'})).arrayBuffer());let s='';for(let k=0;k<b.length;k+=32768)s+=String.fromCharCode(...b.subarray(k,k+32768));return btoa(s)})()`
app.whenReady().then(async () => { serve(); const win = new BrowserWindow({ show: false }); await win.loadURL('aloud://app/tools/look.html')
  const make = async (n, inset) => Buffer.from(await win.webContents.executeJavaScript(draw(n, inset)), 'base64')
  fs.mkdirSync('build/a.iconset', { recursive: true }); fs.writeFileSync('build/icon.png', await make(1024, 0))
  if (process.platform === 'darwin') { for (const n of [16, 32, 128, 256, 512]) { fs.writeFileSync(`build/a.iconset/icon_${n}x${n}.png`, await make(n, 100)); fs.writeFileSync(`build/a.iconset/icon_${n}x${n}@2x.png`, await make(n * 2, 100)) } execFileSync('iconutil', ['-c', 'icns', 'build/a.iconset', '-o', 'build/icon.icns']) }
  // an ico is a short list of sizes with a png behind each
  const sizes = [16, 24, 32, 48, 64, 128, 256], pics = []; for (const n of sizes) pics.push(await make(n, 0)); const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4); let at = head.length
  sizes.forEach((n, i) => { const o = 6 + i * 16; head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pics[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pics[i].length }); fs.writeFileSync('build/icon.ico', Buffer.concat([head, ...pics]))
  fs.rmSync('build/a.iconset', { recursive: true }); app.exit() })
