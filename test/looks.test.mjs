import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { LOOKS, fileOf } from '../src/stage/looks/index.js'
import { cast, picture, shotAt } from '../src/stage/looks/director.js'
import { frameFor } from '../src/stage/looks/frame.js'
import { read, inks } from '../src/stage/kinetic/ink.js'
import { score } from '../src/stage/kinetic/score.js'
import { makeEars } from '../src/page/ears.js'
import { migrate, valid } from '../src/main/settings.js'

const kind = id => LOOKS.find(l => l.id === id)?.kind
const song = (key, extra = {}) => score({
  name: 'Ordinary words', artist: 'Aloud', key, dur: 240, vocals: [],
  lines: Array.from({ length: 48 }, (_, i) => ({ t: 14 + i * 4 + (i > 23 ? 22 : 0), end: 17 + i * 4 + (i > 23 ? 22 : 0), text: i % 12 > 7 ? `chorus line ${i % 12}` : `verse line number ${i}` })), ...extra,
})

test('every look has a file, a picture and one short line about it', () => {
  assert.equal(LOOKS.length, 15)
  for (const l of LOOKS) {
    assert.ok(l.says.length < 44, l.id)
    assert.ok(!l.energy || l.energy.length < 44, l.id)
    if (l.kind === 'any' || l.kind === 'page') continue
    assert.ok(fs.existsSync(new URL('../src/stage/looks/' + fileOf(l.id), import.meta.url)), l.id)
    assert.ok(fs.existsSync(new URL(`../src/page/looks/${l.id}.webp`, import.meta.url)), l.id)
  }
})

test('auto cuts on the first word of a line, never too often, and the same way every time', () => {
  const opened = new Set()
  for (let i = 0; i < 40; i++) {
    const record = song('song ' + i), shots = cast(record)
    assert.deepEqual(cast(song('song ' + i)), shots)
    const starts = new Set([0, ...record.scenes.map(s => s.t)])
    shots.forEach((s, j) => {
      assert.ok(starts.has(s.t))
      if (!j) return
      assert.notEqual(s.id, shots[j - 1].id)
      // Words never have to be read in a look that has none.
      const line = record.scenes.findLast(x => x.t <= s.t)
      assert.ok(line.title || kind(s.id) === 'words')
      if (!line.title && kind(shots[j - 1].id) === 'words') assert.ok(s.t - shots[j - 1].t >= 9)
    })
    assert.ok(shots.some(s => kind(s.id) === 'sound'), 'a picture for the long break')
    assert.ok(new Set(shots.map(s => s.id)).size >= 3)
    opened.add(shots.find(s => kind(s.id) === 'words').id)
  }
  assert.ok(opened.size >= 6, 'songs open in different looks')
})

test('auto does without a look that cannot run, and copes with a song with no words', () => {
  const shots = cast(song('a'), id => !['prism', 'melt', 'dive'].includes(id))
  assert.ok(!shots.some(s => ['prism', 'melt', 'dive'].includes(s.id)))
  const silent = cast(score({ name: 'Quiet', artist: '', key: 'q', dur: 90, lines: [], vocals: [] }))
  assert.equal(kind(silent[0].id), 'sound')
  assert.equal(picture(3, () => false), null)
  assert.deepEqual(cast(song('b'), id => id === 'paper'), [{ t: 0, id: 'paper' }])
  assert.deepEqual([0, 5, 9, 20].map(t => shotAt([{ t: 0 }, { t: 5 }, { t: 12 }], t)), [0, 1, 1, 2])
})

const fill = (...parts) => parts.flatMap(([n, ...c]) => Array.from({ length: n }, () => [...c, 255]).flat())
// Linear light, from either way ink writes a colour.
function linear(c) {
  if (c[0] === '#') return [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  const [l, k, h] = c.match(/[\d.]+/g).map(Number), a = k * Math.cos(h * Math.PI / 180), b = k * Math.sin(h * Math.PI / 180)
  const x = (l + .3963 * a + .2158 * b) ** 3, y = (l - .1056 * a - .0639 * b) ** 3, z = (l - .0895 * a - 1.2915 * b) ** 3
  return [4.0767 * x - 3.3077 * y + .231 * z, -1.2685 * x + 2.6098 * y - .3413 * z, -.0042 * x - .7034 * y + 1.7076 * z]
}
const luminance = c => linear(c).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0)

test('ink comes from the cover, and type always reads on it', () => {
  const covers = [null, fill([90, 74, 174, 240], [10, 226, 40, 40]), fill([80, 250, 220, 30], [20, 20, 20, 20]), fill([100, 12, 12, 12]), fill([100, 240, 238, 232]),
    fill([50, 250, 140, 30], [50, 40, 30, 60]), fill([60, 30, 160, 90], [40, 200, 60, 180])]
  for (const c of covers) for (let seed = 1; seed < 5e9; seed += 387420489) {
    const three = inks(seed, c && read(c))
    assert.equal(three.length, 3)
    for (const { ground, type } of three) {
      assert.ok(linear(ground).every(v => v > -.01 && v < 1.01), `${ground} can be shown as it is`)
      const [a, b] = [luminance(ground), luminance(type)].sort((x, y) => y - x)
      assert.ok((a + .05) / (b + .05) >= 4.2, `${ground} under ${type}`)
    }
    assert.equal(new Set(three.map(p => p.ground)).size, 3)
  }
  const blue = read(covers[1])
  assert.ok(Math.abs(blue.hues[0] - 240) <= 15)
  const [r, , b] = linear(inks(9, blue)[0].ground)
  assert.ok(b > r + .2, 'a blue cover opens blue')
  assert.equal(read(fill([4, 0, 0, 0])).hues.length, 0)
  assert.equal(read([1, 2, 3, 0]), null)
})

test('a quiet recording moves the picture as much as a loud one, and silence lets go', () => {
  let at = 0
  const peak = gain => {
    const ears = makeEars(() => at)
    let top = 0, hits = 0
    for (let i = 0; i < 400; i++) {
      at += 22
      const beat = i % 25 < 4 ? 1 : .25
      ears.hear({ low: .1 * beat * gain, mid: .05 * gain, high: .02 * beat * gain })
      const l = ears.levels()
      assert.ok(l.live && ['level', 'bass', 'mid', 'high', 'hit'].every(k => l[k] >= 0 && l[k] <= 1))
      if (i > 100) { top = Math.max(top, l.bass); hits = Math.max(hits, l.hit) }
    }
    assert.ok(hits > .5)
    at += 400
    assert.equal(ears.levels().live, false)
    return top
  }
  assert.ok(Math.abs(peak(1) - peak(3)) < .05)
  const ears = makeEars(() => at)
  ears.hear({ value: .3 })
  assert.equal(ears.levels().live, true)
  ears.hear({ value: NaN })
  assert.equal(ears.levels().bass, 1)
})

test('settings from the last version carry over', () => {
  const old = { kinetic: true, prism: true, preset: 2, sync: -1, nudge: { a: .3 }, romaji: true }
  assert.deepEqual(migrate({ ...old, look: 'auto', visual: 'auto', wild: 10 }), { shift: 0, nudge: { a: .3 }, romaji: 'both', look: 'auto', visual: 'auto', wild: 10 })
  assert.equal(migrate({ ...old, kinetic: false }).look, 'lyrics')
  assert.deepEqual(migrate({ look: 'gone', visual: 'prism', wild: 99 }), { look: 'auto', visual: 'auto', wild: 10, romaji: 'off' })
  // The player now makes up for the second itself. Somebody who never moved the words gets them on time too.
  assert.equal(migrate({ shift: 0, sync: 0 }).shift, 0)
  assert.equal(migrate({ shift: 0, sync: -.8 }).shift, .2)
  assert.equal(migrate({ shift: 0, sync: 3 }).shift, 3)
  assert.deepEqual([migrate({ shift: .2 }).shift, 'sync' in migrate({ shift: 0, sync: -1 })], [.2, false])
  assert.equal(migrate({ romaji: false }).romaji, 'off')
  assert.equal(migrate({ romaji: 'only' }).romaji, 'only')
  assert.ok(valid.look('trails') && valid.visual('melt') && !valid.visual('trails') && !valid.wild(2.5) && valid.wild(20) && valid.romaji('both') && !valid.romaji(true))
})

// A canvas that only checks that everything has a place to go. Inside a letter there is always ink.
// said gets every word that is drawn, and how large the camera has made it.
function sheet(width, height, said = () => {}) {
  let size = 1
  const ctx = new Proxy({ canvas: { width, height } }, {
    get: (o, k) => k in o ? o[k]
      : k === 'measureText' ? s => ({ width: s.length * 60, actualBoundingBoxLeft: 0, actualBoundingBoxRight: s.length * 60, actualBoundingBoxAscent: 90, actualBoundingBoxDescent: 0 })
      : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) })
      : (...args) => {
        assert.ok(args.every(v => typeof v !== 'number' || Number.isFinite(v)), `${String(k)}(${args})`)
        if (k === 'setTransform') size = Math.hypot(args[0], args[1])
        if (k === 'fillText') said(args[0], size)
      },
  })
  return { width, height, getContext: () => ctx }
}
async function openDive(t, said) {
  const { OffscreenCanvas, Path2D } = globalThis
  globalThis.OffscreenCanvas = class { constructor(w, h) { return sheet(w, h) } }
  globalThis.Path2D = class {}
  t.after(() => { Object.assign(globalThis, { OffscreenCanvas, Path2D }) })
  const { open } = await import('../src/stage/looks/dive.js'), canvas = sheet(960, 540, said), look = open(canvas)
  return { song: r => look.song(r), draw: (record, at, still = false) => look.draw(frameFor(record, inks(1, null), canvas, at, at - 1 / 60, { still })) }
}

test('Dive keeps the letters it is in, right to the end of a song', async t => {
  for (let key = 0; key < 6; key++) {
    const look = await openDive(t)
    const record = score({ key: 'end' + key, name: 'Soundcheck', artist: 'Aloud', dur: 16 + key * 6, lines: ['Check one two', 'The kettle is on', 'Leave the light on'].map((text, i) => ({ t: 1 + i * 3, end: 3 + i * 3, text })) })
    look.song(record)
    for (let at = 0; at < 18 + key * 6; at += .1) { look.draw(record, at); look.draw(record, at, true) }
  }
})

test('with time to spare Dive falls in one go, even out of a held note', async t => {
  const word = (text, t, end) => ({ text, t, end, release: end })
  for (let key = 0; key < 12; key++) {
    let size = 0
    const look = await openDive(t, (text, k) => { if (/one/i.test(text)) size = k })
    const record = score({ key: 'fall' + key, name: 'Soundcheck', artist: 'Aloud', dur: 16, vocals: [], lines: [
      { t: .2, end: 2, text: 'Check' }, { t: 2.2, end: 5, text: 'number one', words: [word('number', 2.2, 2.6), word('one', 2.6, 5)] }, { t: 8, end: 10, text: 'The kettle' }, { t: 10.2, end: 15, text: 'is on' }] })
    look.song(record)
    const way = []
    for (let at = 5.02; at < 7.9; at += 1 / 60) { look.draw(record, at); way.push(Math.log(size)) }
    // It may dive in or pull out. Either way it speeds up once.
    const speed = way.slice(1).map((v, i) => (v - way[i]) * 60 * Math.sign(way.at(-1) - way[0])), top = speed.indexOf(Math.max(...speed))
    let most = 0
    for (const v of speed.slice(0, top)) { assert.ok(v > most - .06, `song ${key} slows from ${most.toFixed(2)} to ${v.toFixed(2)}`); most = Math.max(most, v) }
    assert.ok(most > 1)
  }
})

test('through a silence Dive keeps one speed, sign after sign', async t => {
  for (const until of [13, 21, 48, 180]) for (let key = 0; key < 4; key++) {
    let size = 0
    const look = await openDive(t, (text, k) => { if (/kettle/i.test(text)) size = k })
    const record = score({ key: 'silence' + key, name: 'Soundcheck', artist: 'Aloud', dur: until + 4, vocals: [], lines: [{ t: 1, end: 4, text: 'Check one two' }, { t: until, end: until + 3, text: 'The kettle is on' }] })
    look.song(record)
    const way = []
    for (let at = 3.9; at < until; at += 1 / 60) { size = 0; look.draw(record, at); if (size) way.push(Math.log(size)) }
    const speed = way.slice(1).map((v, i) => (v - way[i]) * 60), top = Math.max(...speed)
    assert.ok(way.length > 60 && Math.abs(way.at(-1)) < .1, 'the next line is in sight before it lands, and lands on its cue')
    speed.forEach((v, i) => {
      assert.ok(v > -.01, 'it never goes back up')
      if (i) assert.ok(Math.abs(v - speed[i - 1]) < .08, `a jump from ${speed[i - 1].toFixed(2)} to ${v.toFixed(2)}`)
      if (i < speed.length - 110) assert.ok(v > top * .93, 'one speed until it settles')
    })
  }
})
