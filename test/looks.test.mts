import type { Levels, LookId, LookRecord } from '../src/stage/looks/types.js'
import type { TestContext } from 'node:test'
type OnWord = (text: string, size: number) => void
interface Eyes {
  /** Every word that is drawn, and how large the camera has made it. */
  said?: OnWord
  ring?: () => void
}
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { LOOKS, fileOf, loadLook } from '../src/stage/looks/index.js'
import { cast, picture, shotAt } from '../src/stage/looks/director.js'
import { plan } from '../src/stage/looks/dive-plan.js'
import { frameFor } from '../src/stage/looks/frame.js'
import { read, inks } from '../src/stage/kinetic/ink.js'
import { score } from '../src/stage/kinetic/score.js'
import { makeEars } from '../src/page/ears.js'
import { migrate, preferences, valid } from '../src/main/settings.js'

const kind = (id: LookId) => LOOKS.find((l) => l.id === id)?.kind
const song = (key: string, extra = {}) =>
  score({
    name: 'Ordinary words',
    artist: 'Aloud',
    key,
    dur: 240,
    vocals: [],
    lines: Array.from({ length: 48 }, (_, i) => ({
      t: 14 + i * 4 + (i > 23 ? 22 : 0),
      end: 17 + i * 4 + (i > 23 ? 22 : 0),
      text: i % 12 > 7 ? `chorus line ${i % 12}` : `verse line number ${i}`,
    })),
    ...extra,
  })

test('every look has a file, a picture and one short line about it', async () => {
  assert.equal(LOOKS.length, 15)
  for (const l of LOOKS) {
    assert.ok(l.says.length < 44, l.id)
    assert.ok(!l.energy || l.energy.length < 44, l.id)
    if (l.kind === 'any' || l.kind === 'page') continue
    const mod = await loadLook(l.id)
    assert.equal(typeof mod.open, 'function', l.id)
    assert.equal(mod, await import('../src/stage/looks/' + fileOf(l.id)), l.id)
    assert.ok(fs.existsSync(new URL('../src/stage/looks/' + fileOf(l.id), import.meta.url)), l.id)
    assert.ok(fs.existsSync(new URL(`../src/page/looks/${l.id}.webp`, import.meta.url)), l.id)
  }
})

test('auto cuts on the first word of a line, never too often, and the same way every time', () => {
  const opened = new Set<string>()
  for (let i = 0; i < 40; i++) {
    const record = song('song ' + i),
      shots = cast(record)
    assert.deepEqual(cast(song('song ' + i)), shots)
    const starts = new Set([0, ...record.scenes.map((s) => s.t)])
    shots.forEach((s, j) => {
      assert.ok(starts.has(s.t))
      if (!j) return
      assert.notEqual(s.id, shots[j - 1].id)
      // Words never have to be read in a look that has none.
      const line = record.scenes.findLast((x) => x.t <= s.t)
      assert.ok(line)
      assert.ok(line.title || kind(s.id) === 'words')
      if (!line.title && kind(shots[j - 1].id) === 'words') assert.ok(s.t - shots[j - 1].t >= 9)
    })
    assert.ok(
      shots.some((s) => kind(s.id) === 'sound'),
      'a picture for the long break',
    )
    assert.ok(new Set(shots.map((s) => s.id)).size >= 3)
    const first = shots.find((s) => kind(s.id) === 'words')
    assert.ok(first)
    opened.add(first.id)
  }
  assert.ok(opened.size >= 6, 'songs open in different looks')
})

test('auto does without a look that cannot run, and copes with a song with no words', () => {
  const shots = cast(song('a'), (id) => !['prism', 'melt', 'dive'].includes(id))
  assert.ok(!shots.some((s) => ['prism', 'melt', 'dive'].includes(s.id)))
  const silent = cast(score({ name: 'Quiet', artist: '', key: 'q', dur: 90, lines: [], vocals: [] }))
  assert.equal(kind(silent[0].id), 'sound')
  assert.equal(
    picture(3, () => false),
    null,
  )
  assert.deepEqual(
    cast(song('b'), (id) => id === 'paper'),
    [{ t: 0, id: 'paper' }],
  )
  assert.deepEqual(
    [0, 5, 9, 20].map((t) => shotAt([{ t: 0 }, { t: 5 }, { t: 12 }], t)),
    [0, 1, 1, 2],
  )
})

const fill = (...parts: [count: number, r: number, g: number, b: number][]) =>
  parts.flatMap(([n, ...c]) => Array.from({ length: n }, () => [...c, 255]).flat())
// Linear light, from either way ink writes a colour.
function linear(c: string) {
  if (c[0] === '#')
    return [1, 3, 5]
      .map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const [l, k, h] = c.match(/[\d.]+/g)!.map(Number),
    a = k * Math.cos((h * Math.PI) / 180),
    b = k * Math.sin((h * Math.PI) / 180)
  const x = (l + 0.3963 * a + 0.2158 * b) ** 3,
    y = (l - 0.1056 * a - 0.0639 * b) ** 3,
    z = (l - 0.0895 * a - 1.2915 * b) ** 3
  return [
    4.0767 * x - 3.3077 * y + 0.231 * z,
    -1.2685 * x + 2.6098 * y - 0.3413 * z,
    -0.0042 * x - 0.7034 * y + 1.7076 * z,
  ]
}
const luminance = (c: string) => linear(c).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0)

test('ink comes from the cover, and type always reads on it', () => {
  const covers = [
    null,
    fill([90, 74, 174, 240], [10, 226, 40, 40]),
    fill([80, 250, 220, 30], [20, 20, 20, 20]),
    fill([100, 12, 12, 12]),
    fill([100, 240, 238, 232]),
    fill([50, 250, 140, 30], [50, 40, 30, 60]),
    fill([60, 30, 160, 90], [40, 200, 60, 180]),
  ]
  for (const c of covers)
    for (let seed = 1; seed < 5e9; seed += 387420489) {
      const three = inks(seed, c && read(c))
      assert.equal(three.length, 3)
      for (const { ground, type } of three) {
        assert.ok(
          linear(ground).every((v) => v > -0.01 && v < 1.01),
          `${ground} can be shown as it is`,
        )
        const [a, b] = [luminance(ground), luminance(type)].sort((x, y) => y - x)
        assert.ok((a + 0.05) / (b + 0.05) >= 4.2, `${ground} under ${type}`)
      }
      assert.equal(new Set(three.map((p) => p.ground)).size, 3)
    }
  const blue = read(covers[1]!)
  assert.ok(blue)
  assert.ok(Math.abs(blue.hues[0] - 240) <= 15)
  const [r, , b] = linear(inks(9, blue)[0].ground)
  assert.ok(b > r + 0.2, 'a blue cover opens blue')
  assert.equal(read(fill([4, 0, 0, 0]))!.hues.length, 0)
  assert.equal(read([1, 2, 3, 0]), null)
})

test('a quiet recording moves the picture as much as a loud one, and silence lets go', () => {
  let at = 0
  const peak = (gain: number) => {
    const ears = makeEars(() => at)
    let top = 0,
      hits = 0
    for (let i = 0; i < 400; i++) {
      at += 22
      const beat = i % 25 < 4 ? 1 : 0.25
      ears.hear({ low: 0.1 * beat * gain, mid: 0.05 * gain, high: 0.02 * beat * gain })
      const l = ears.levels()
      assert.ok(l.live)
      assert.ok((['level', 'bass', 'mid', 'high', 'hit'] as const).every((k) => l[k] >= 0 && l[k] <= 1))
      if (i > 100) {
        top = Math.max(top, l.bass)
        hits = Math.max(hits, l.hit)
      }
    }
    assert.ok(hits > 0.5)
    at += 400
    assert.equal(ears.levels().live, false)
    return top
  }
  assert.ok(Math.abs(peak(1) - peak(3)) < 0.05)
  const ears = makeEars(() => at)
  ears.hear({ value: 0.3 })
  assert.equal(ears.levels().live, true)
  ears.hear({ value: NaN })
  assert.equal(ears.levels().bass, 1)
})

test('settings from the last version carry over', () => {
  const old = { kinetic: true, prism: true, preset: 2, sync: -1, nudge: { a: 0.3 }, romaji: true }
  assert.deepEqual(migrate({ ...old, look: 'auto', visual: 'auto', wild: 10 }), {
    shift: 0,
    nudge: { a: 0.3 },
    romaji: 'both',
    look: 'auto',
    visual: 'auto',
    wild: 10,
  })
  // The player now makes up for the second itself. Somebody who never moved the words gets them on time too.
  const shift = (input: Record<string, unknown>) => preferences(input).shift
  assert.equal(shift({ shift: 0, sync: 0 }), 0)
  assert.equal(shift({ shift: 0, sync: -0.8 }), 0.2)
  assert.equal(shift({ shift: 0, sync: 3 }), 3)
  assert.equal(shift({ shift: 0.2 }), 0.2)
  assert.equal('sync' in preferences({ sync: -1 }), false)
  assert.equal(migrate({ ...old, kinetic: false }).look, 'lyrics')
  assert.deepEqual(migrate({ look: 'gone', visual: 'prism', wild: 99 }), {
    look: 'auto',
    visual: 'auto',
    wild: 10,
    romaji: 'off',
  })
  assert.equal(migrate({ romaji: false }).romaji, 'off')
  assert.equal(migrate({ romaji: 'only' }).romaji, 'only')
  assert.ok(
    valid.look('trails') &&
      valid.visual('melt') &&
      !valid.visual('trails') &&
      !valid.wild(2.5) &&
      valid.wild(20) &&
      valid.romaji('both') &&
      !valid.romaji(true),
  )
})

// A canvas that only checks that everything has a place to go. Inside a letter there is always ink.
function sheet(width: number, height: number, { said, ring }: Eyes = {}) {
  let size = 1
  const ctx = new Proxy(
    { canvas: { width, height } },
    {
      get: (o, k) =>
        k in o
          ? Reflect.get(o, k)
          : k === 'measureText'
            ? (s: string) => ({
                width: s.length * 60,
                actualBoundingBoxLeft: 0,
                actualBoundingBoxRight: s.length * 60,
                actualBoundingBoxAscent: 90,
                actualBoundingBoxDescent: 0,
              })
            : k === 'getImageData'
              ? (x: number, y: number, w: number, h: number) => ({
                  data: new Uint8ClampedArray(w * h * 4).fill(255),
                })
              : (...args: unknown[]) => {
                  assert.ok(
                    args.every((v) => typeof v !== 'number' || Number.isFinite(v)),
                    `${String(k)}(${args})`,
                  )
                  if (k === 'setTransform') size = Math.hypot(Number(args[0]), Number(args[1]))
                  if (k === 'fillText') said?.(String(args[0]), size)
                  if (k === 'arc') ring?.()
                },
    },
  )
  return { width, height, getContext: () => ctx as CanvasRenderingContext2D }
}
async function openLook(t: TestContext, id: 'dive' | 'inkwell', { said, ring }: Eyes = {}) {
  const { OffscreenCanvas } = globalThis
  Object.assign(globalThis, {
    OffscreenCanvas: class {
      constructor(w: number, h: number) {
        return sheet(w, h, { ring })
      }
    },
  })
  t.after(() => {
    Object.assign(globalThis, { OffscreenCanvas })
  })
  const { open } = await loadLook(id),
    canvas = sheet(960, 540, { said, ring }),
    look = open(canvas as unknown as HTMLCanvasElement)
  return {
    song: (r: LookRecord) => look.song(r),
    draw: (record: LookRecord, at: number, still = false, levels?: Levels) =>
      look.draw(frameFor(record, inks(1, null), canvas, at, at - 1 / 60, { still, levels })),
  }
}

test('a backing line keeps its size across a word cue in Dive and Inkwell', async (t) => {
  const record = score({
    name: 'Soundcheck',
    dur: 8,
    lines: [
      {
        t: 2.5,
        end: 6,
        aside: true,
        text: 'quiet here',
        words: [
          { text: 'quiet', t: 2.5, end: 4, release: 4 },
          { text: 'here', t: 4, end: 6, release: 6 },
        ],
      },
    ],
  })
  for (const id of ['dive', 'inkwell'] as const) {
    const sizes = new Map<string, number>()
    const look = await openLook(t, id, { said: (word, size) => sizes.set(word.toLowerCase(), size) })
    look.song(record)
    for (const at of [4.03, 4.2, 4, 4.06]) {
      sizes.clear()
      look.draw(record, at)
      assert.ok(sizes.get('quiet') && sizes.get('here'))
      assert.equal(sizes.get('quiet'), sizes.get('here'), id)
    }
  }
})

test('Dive keeps the letters it is in, right to the end of a song', async (t) => {
  for (let key = 0; key < 6; key++) {
    const look = await openLook(t, 'dive')
    const record = score({
      key: 'end' + key,
      name: 'Soundcheck',
      artist: 'Aloud',
      dur: 16 + key * 6,
      lines: ['Check one two', 'The kettle is on', 'Leave the light on'].map((text, i) => ({
        t: 1 + i * 3,
        end: 3 + i * 3,
        text,
      })),
    })
    look.song(record)
    for (let at = 0; at < 18 + key * 6; at += 0.1) {
      look.draw(record, at)
      look.draw(record, at, true)
    }
  }
})

test('with time to spare Dive falls in one go, even out of a held note', async (t) => {
  const word = (text: string, t: number, end: number) => ({ text, t, end, release: end })
  for (let key = 0; key < 12; key++) {
    let size = 0
    const look = await openLook(t, 'dive', {
      said: (text, k) => {
        if (/one/i.test(text)) size = k
      },
    })
    const record = score({
      key: 'fall' + key,
      name: 'Soundcheck',
      artist: 'Aloud',
      dur: 16,
      vocals: [],
      lines: [
        { t: 0.2, end: 2, text: 'Check' },
        { t: 2.2, end: 5, text: 'number one', words: [word('number', 2.2, 2.6), word('one', 2.6, 5)] },
        { t: 8, end: 10, text: 'The kettle' },
        { t: 10.2, end: 15, text: 'is on' },
      ],
    })
    look.song(record)
    const way: number[] = []
    for (let at = 5.02; at < 7.9; at += 1 / 60) {
      look.draw(record, at)
      way.push(Math.log(size))
    }
    // It may dive in or pull out. Either way it speeds up once.
    const speed = way.slice(1).map((v, i) => (v - way[i]) * 60 * Math.sign(way.at(-1)! - way[0])),
      top = speed.indexOf(Math.max(...speed))
    let most = 0
    for (const v of speed.slice(0, top)) {
      assert.ok(v > most - 0.06, `song ${key} slows from ${most.toFixed(2)} to ${v.toFixed(2)}`)
      most = Math.max(most, v)
    }
    assert.ok(most > 1)
  }
})

test('while a line waits in silence Dive does not show the next one, and at a normal pace it does', async (t) => {
  for (let key = 0; key < 12; key++) {
    const said = new Set<string>()
    const look = await openLook(t, 'dive', { said: (word) => said.add(word.toLowerCase()) })
    const record = score({
      key: 'wait' + key,
      name: 'Soundcheck',
      dur: 40,
      lines: [
        { t: 0.2, end: 2, text: 'kettle' },
        { t: 2.2, end: 4, text: 'lantern' },
        { t: 13, end: 15, text: 'harbour' },
        { t: 24, end: 26, text: 'thunder' },
      ],
    })
    look.song(record)
    const { go } = plan(record).find((s) => s.line.text === 'lantern')!
    const sees = (at: number, word: string, still = false) => {
      said.clear()
      look.draw(record, at, still)
      return said.has(word)
    }
    for (let at = 2.3; at < go - 0.02; at += 0.1) {
      assert.ok(sees(at, 'lantern') && !said.has('harbour'), `song ${key} at ${at.toFixed(1)}s`)
      assert.ok(!sees(at, 'harbour', true), 'nor while it holds still')
    }
    // From there on it is up all the way down, and long before it is sung.
    for (let at = go + 0.5; at < 15; at += 0.1)
      assert.ok(sees(at, 'harbour'), `song ${key} at ${at.toFixed(1)}s`)
    // Unless the camera pulls out to it, a line that comes right after is in the letters from the start.
    if (!plan(record).find((s) => s.line.text === 'lantern')!.way.pull) assert.ok(sees(1, 'lantern'))
  }
})

test('Dive glides through the title and lands on the next lyric', async (t) => {
  for (const until of [13, 21, 48, 180])
    for (let key = 0; key < 4; key++) {
      let size = 0
      const look = await openLook(t, 'dive', {
        said: (text, k) => {
          if (/kettle/i.test(text)) size = k
        },
      })
      const record = score({
        key: 'silence' + key,
        name: 'Soundcheck',
        artist: 'Aloud',
        dur: until + 4,
        vocals: [],
        lines: [
          { t: 1, end: 4, text: 'Check one two' },
          { t: until, end: until + 3, text: 'The kettle is on' },
        ],
      })
      look.song(record)
      const way: number[] = []
      for (let at = 3.9; at < until; at += 1 / 60) {
        size = 0
        look.draw(record, at)
        if (size) way.push(Math.log(size))
      }
      const speed = way.slice(1).map((v, i) => (v - way[i]) * 60),
        top = Math.max(...speed)
      assert.ok(
        way.length > 60 && Math.abs(way.at(-1)!) < 0.1,
        'the next line is in sight before it lands, and lands on its cue',
      )
      speed.forEach((v, i) => {
        assert.ok(v > -0.01, 'it never goes back up')
        if (i)
          assert.ok(
            Math.abs(v - speed[i - 1]) < 0.08,
            `a jump from ${speed[i - 1].toFixed(2)} to ${v.toFixed(2)}`,
          )
      })
      assert.ok(
        speed.some((v) => v < top * 0.1),
        'the camera slows so the name can be read',
      )
      assert.ok(speed.at(-1)! < top * 0.1, 'it settles on the lyric')
    }
})

// Two verses with a break between them. No two lines share a word.
const ABOUT = ['paper lantern', 'cold harbour', 'every window', 'little engine', 'slow thunder', 'open water']
const letter = () =>
  score({
    key: 'letter',
    name: 'Soundcheck',
    artist: 'Aloud',
    dur: 50,
    lines: ABOUT.map((text, i) => {
      const t = 4 + i * 3 + (i > 2 ? 14 : 0),
        [a, b] = text.split(' ')
      const words = [
        { text: a, t, end: t + 0.6, release: t + 0.6 },
        { text: b, t: t + 0.8, end: t + 2, release: t + 2 },
      ]
      return { t, end: t + 2.2, text, words }
    }),
    vocals: [{ of: 1, kind: 'answer', t: 8.4, end: 9.4, text: 'far away' }],
  })

test('Inkwell shows a word when it is sung and never before', async (t) => {
  const drawn = new Set<string>()
  const look = await openLook(t, 'inkwell', { said: (text) => drawn.add(text.toLowerCase()) }),
    record = letter()
  look.song(record)
  for (let at = 0; at < 50; at += 1 / 30) {
    drawn.clear()
    look.draw(record, at)
    for (const s of record.scenes)
      for (const w of (!s.title && s.words) || []) {
        if (at < w.t - 0.14) assert.ok(!drawn.has(w.text), `${w.text} at ${at.toFixed(2)}`)
        if (at > w.t && at < w.t + 0.3) assert.ok(drawn.has(w.text), `no ${w.text} at ${at.toFixed(2)}`)
      }
    if (at < 8.3) assert.ok(!drawn.has('far'))
    if (at > 8.5 && at < 9.4) assert.ok(drawn.has('far') && drawn.has('away'))
  }
  // A seek lands on the same picture. With reduced motion a line is there as a whole.
  for (const at of [44, 9, 23.5, 0, 30]) {
    look.draw(record, at)
    look.draw(record, at, true)
  }
  drawn.clear()
  look.draw(record, 4.1, true)
  assert.ok(drawn.has('paper') && drawn.has('lantern'))
})

test('only what is really heard makes rings in Inkwell, and only while nobody sings', async (t) => {
  let rings = 0
  const look = await openLook(t, 'inkwell', { ring: () => rings++ }),
    record = letter()
  look.song(record)
  const play = (live: boolean, from: number, to: number, still = false) => {
    rings = 0
    for (let at = from; at < to; at += 1 / 60) {
      const loud = at % 0.5 < 0.1 ? 0.9 : 0.1
      look.draw(record, at, still, { live, level: loud, bass: loud, mid: 0.2, high: 0.2, hit: loud })
    }
    return rings
  }
  assert.ok(play(true, 13, 24) > 100)
  assert.equal(play(false, 13, 24), 0)
  assert.equal(play(true, 13, 24, true), 0)
  assert.equal(play(true, 4.1, 12), 0)
})
