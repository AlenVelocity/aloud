import { context2d } from './dom.js'
interface Cover {
  id: string
  says: string
  art?: HTMLCanvasElement
  draw(context: CanvasRenderingContext2D): void
}
// Five covers for records that don't exist, drawn here in flat shapes. The
// page takes all of its colours from the one that is on, the way Aloud does.
// 1200 across, like the covers the app gets, on a grid of 600.
const N = 600,
  FINE = 2
const disc = (c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) => {
  c.fillStyle = fill
  c.beginPath()
  c.arc(x, y, r, 0, 7)
  c.fill()
}
const box = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) => {
  c.fillStyle = fill
  c.fillRect(x, y, w, h)
}

export const COVERS: Cover[] = [
  // Aloud's own sleeve is its mark: a lowercase a with its mouth open.
  {
    id: 'aloud',
    says: 'Red with the Aloud mark in pink',
    draw(c) {
      box(c, 0, 0, N, N, '#e2361b')
      c.save()
      c.translate(-32, 8)
      c.scale(0.655, 0.655)
      c.fillStyle = '#ff9ec2'
      c.fill(new Path2D('M668 253V194H818V830H668V771A318 318 0 1 1 668 253Z'))
      c.fillStyle = '#7a1040'
      c.fill(new Path2D('M332 424Q292 424 292 464A192 196 0 0 0 676 464Q676 424 636 424Z'))
      c.restore()
    },
  },
  {
    id: 'tide',
    says: 'Blue waves with an orange dot',
    draw(c) {
      box(c, 0, 0, N, N, '#1b3fd1')
      disc(c, 418, 176, 92, '#ff8a1f')
      for (let k = 0; k < 4; k++) {
        c.fillStyle = ['#2f6bff', '#123096', '#6fd0ff', '#0b1f66'][k]
        c.beginPath()
        c.moveTo(0, N)
        for (let x = 0; x <= N; x += 10) c.lineTo(x, 300 + k * 78 + 30 * Math.sin(x / 74 + k * 1.7))
        c.lineTo(N, N)
        c.fill()
      }
    },
  },
  {
    id: 'court',
    says: 'Green court with yellow lines',
    draw(c) {
      box(c, 0, 0, N, N, '#0d7a4b')
      box(c, 0, 330, N, 270, '#0a5f3b')
      c.strokeStyle = '#ffe23a'
      c.lineWidth = 22
      c.strokeRect(96, 96, 408, 700)
      c.beginPath()
      c.arc(300, 330, 118, 0, 7)
      c.stroke()
      disc(c, 300, 330, 34, '#ff5fa2')
    },
  },
  {
    id: 'plum',
    says: 'Violet with lime arches',
    draw(c) {
      box(c, 0, 0, N, N, '#5a1fb8')
      for (let i = 0; i < 4; i++) disc(c, 0, N, 560 - i * 120, i % 2 ? '#7a3be0' : '#c8f03c')
      disc(c, 446, 150, 82, '#ff7ad1')
    },
  },
  {
    id: 'mono',
    says: 'Black and white with one red square',
    draw(c) {
      box(c, 0, 0, N, N, '#f1f1ee')
      for (let i = 0; i < 5; i++)
        for (let k = 0; k < 5; k++) if ((i + k) % 2) box(c, i * 120, k * 120, 120, 120, '#111112')
      box(c, 240, 240, 120, 120, '#e3281f')
    },
  },
]

export function drawn(cover: Cover) {
  const o = document.createElement('canvas')
  o.width = o.height = N * FINE
  const c = context2d(o)
  c.scale(FINE, FINE)
  cover.draw(c)
  return o
}
