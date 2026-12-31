import type { LookRecord, FrameOptions } from '../src/stage/looks/types.js'
import type { Transform } from '../src/stage/kinetic/moves.js'
import type { ScoreInput } from '../src/stage/kinetic/score.js'
type CanvasStub = Parameters<typeof compose>[0] & {
  [method: string]: unknown
  canvas: object
  globalAlpha: number
  fillStyle: string
  strokeStyle: string
}
import test from 'node:test'
import assert from 'node:assert/strict'
import { pieces, sceneAt, score, sustain } from '../src/stage/kinetic/score.js'
import { compose, typeset } from '../src/stage/kinetic/type.js'
import { phraseStarts, setPhrases } from '../src/stage/faces.js'
import { open } from '../src/stage/looks/paper.js'
import { frameFor } from '../src/stage/looks/frame.js'
import { inks } from '../src/stage/kinetic/ink.js'
import { arrivals, exits, direct } from '../src/stage/kinetic/moves.js'
import { rand } from '../src/stage/looks/kit.js'

const sample = {
  name: 'Exhibit 04',
  artist: 'Studio 96',
  key: 'print',
  dur: 30,
  lines: [
    {
      text: 'Blue, blue!',
      t: 4,
      end: 6,
      words: [
        { text: 'Blue', t: 4, end: 4.2, release: 5.4 },
        { text: 'blue', t: 5.5, end: 5.7 },
      ],
    },
    { text: '東京中央郵便局', t: 6, end: 10, romaji: 'toukyou chuuou yuubinkyoku' },
    { text: 'Blue, blue!', t: 18, end: 20 },
  ],
  vocals: [
    {
      kind: 'under' as const,
      of: 0,
      text: 'Group A',
      t: 4,
      end: 5,
      background: true,
      words: [{ text: 'A', t: 4.3, end: 4.7 }],
    },
    { kind: 'under' as const, of: 0, text: '大阪', romaji: 'oosaka', t: 4.25, end: 5.75 },
  ],
}

test('cuts follow the clock in both directions and reprises remember their composition', () => {
  const { scenes } = score(sample)
  const at = (t: number) => sceneAt(scenes, t)!
  assert.deepEqual(
    [0, 4, 6, 10, 13, 18, 27, 4].map((t) => at(t).text),
    [
      'Exhibit 04',
      'Blue, blue!',
      '東京中央郵便局',
      '東京中央郵便局',
      '東京中央郵便局',
      'Blue, blue!',
      'Exhibit 04',
      'Blue, blue!',
    ],
  )
  assert.equal(at(18).id, at(4).id)
  assert.ok(at(18).repeat)
  assert.equal(at(4).repeat, false)
  assert.deepEqual(score(sample), score(structuredClone(sample)))
  const styles = new Set(Array.from({ length: 16 }, (_, key) => score({ ...sample, key: String(key) }).style))
  assert.equal(styles.size, 4)
})

test('the name of the song comes up in a real break, not in a short pause or after every line of a slow verse', () => {
  const lines: ScoreInput['lines'] = []
  let t = 8
  // Each line is two seconds long, with this much silence behind it.
  const sing = (...silences: number[]) => {
    for (const wait of silences) {
      lines.push({ text: 'line ' + lines.length, t, end: t + 2 })
      t += 2 + wait
    }
  }
  sing(1, 1, 1, 8) // a verse, and a break
  sing(9, 8, 9) // three lines on their own
  sing(1, 1, 1, 1, 7.5) // the next verse, and a pause too short for the name
  sing(14) // one line, and then only the band
  sing(1, 6) // the last two, and the end
  const { scenes } = score({ name: 'Exhibit 04', key: 'slow', dur: t, lines })
  assert.deepEqual(
    scenes.flatMap((s, i) => (s.title ? [scenes[i - 1]?.text ?? 'the start'] : [])),
    ['the start', 'line 3', 'line 12', 'line 14'],
  )
  // Without it the line stays until the next one, so there is never nothing to show.
  scenes.slice(1).forEach((s, i) => assert.equal(s.t, scenes[i].until))
})

test('unmarked punctuation and unmatched text survive partial word timing', () => {
  const p = pieces(sample.lines[0])
  assert.deepEqual(
    p.map((r) => r.text),
    ['Blue,', 'blue!'],
  )
  assert.equal(p[1].space, true)
  assert.equal(p[1].word?.t, 5.5)
  const line = {
    text: '東京、大阪と京都',
    words: [
      { text: '東京', t: 0, end: 1 },
      { text: '京都', t: 2, end: 3 },
    ],
  }
  assert.equal(
    pieces(line)
      .map((p) => p.text)
      .join(''),
    line.text,
  )
  assert.equal(pieces(line).at(-1)?.word, line.words[1])
})

test('a real release outlasts the fast word fill and a short mark never swells', () => {
  const [long, short] = sample.lines[0].words!
  assert.equal(sustain(long, 3.99), 0)
  assert.equal(sustain(long, 4.92), 1)
  assert.equal(sustain(long, 5.4), 0)
  assert.equal(sustain(short, 5.65), 0)
})

// Record draw commands to compare the same instant before and after a seek.
// The Electron visual checks use the actual variable fonts.
function surface(width = 1920, height = 1080) {
  const calls: unknown[][] = []
  // Hollow letters are painted once off to the side and kept, so only the screen itself is compared.
  const make = (screen = false) => {
    const ctx = {
      font: '',
      letterSpacing: '',
      fillStyle: '',
      strokeStyle: '',
      canvas: {},
      globalAlpha: 1,
      createLinearGradient: () => ({ addColorStop() {} }),
    } as unknown as CanvasStub
    const kept: [number, string, string][] = []
    ctx.measureText = (text: string) => ({
      actualBoundingBoxAscent: 95,
      actualBoundingBoxDescent: 20,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: Array.from(text).length * 76,
      width: Array.from(text).length * 76,
    })
    ctx.save = () => kept.push([ctx.globalAlpha, ctx.fillStyle, ctx.strokeStyle])
    ctx.restore = () => {
      ;[ctx.globalAlpha, ctx.fillStyle, ctx.strokeStyle] = kept.pop()!
    }
    for (const method of [
      'translate',
      'scale',
      'rotate',
      'transform',
      'setTransform',
      'beginPath',
      'rect',
      'clip',
      'fill',
      'stroke',
      'fillRect',
      'clearRect',
      'fillText',
      'strokeText',
      'drawImage',
    ]) {
      ctx[method] = (...args: unknown[]) => {
        assert.ok(
          args.every((v) => typeof v !== 'number' || Number.isFinite(v)),
          method,
        )
        if (screen)
          calls.push([
            method,
            ...args.map((a) => (a && typeof a === 'object' && 'says' in a ? a.says : a)),
            ctx.globalAlpha,
          ])
      }
    }
    return ctx
  }
  class CanvasDouble {
    ctx?: CanvasStub
    says?: string
    constructor(w: number, h: number) {
      Object.assign(this, { width: w, height: h })
    }
    getContext() {
      const c = (this.ctx ??= make())
      c.canvas = this
      c.strokeText = (text: unknown) => {
        this.says = 'hollow ' + text
      }
      return c
    }
  }
  Object.assign(globalThis, { OffscreenCanvas: CanvasDouble })
  const canvas = { width, height, getContext: () => ctx },
    ctx = make(true),
    look = open(canvas as unknown as HTMLCanvasElement)
  let record: LookRecord | null = null
  return {
    ctx,
    canvas,
    song(s: ScoreInput | null) {
      look.song((record = s && score(s)))
    },
    get record() {
      return record
    },
    draw(t: number, options?: FrameOptions) {
      calls.length = 0
      look.draw(frameFor(record, inks(1, null), canvas, t, undefined, options))
      return calls.slice()
    },
  }
}
const said = (calls: unknown[][]) =>
  calls
    .filter((c) => Number(c.at(-1)) > 0 && (c[0] === 'fillText' || String(c[1]).startsWith('hollow')))
    .map((c) => String(c[1]))

test('both voices show at once, the second one hollow, and a seek rebuilds the exact picture', () => {
  const s = surface()
  for (let i = 0; i < 8; i++) {
    s.song({ ...sample, key: String(i) })
    const frame = s.draw(4.6)
    assert.ok(
      said(frame).some((t) => /^BLUE|^B$/i.test(t)),
      'lead',
    )
    assert.ok(
      said(frame).some((t) => /^hollow (group|g)/i.test(t)),
      'second voice',
    )
    assert.ok(!said(s.draw(5.2)).some((t) => /group/i.test(t)))
    s.draw(9)
    assert.deepEqual(s.draw(4.6), frame)
  }
  s.song(null)
  assert.deepEqual(said(s.draw(4)), [])
})

test('reduced motion and scrubbing hold still for as long as a line is up', () => {
  const s = surface()
  for (let i = 0; i < 8; i++) {
    s.song({ ...sample, vocals: [], key: String(i) })
    const fixed = s.draw(7, { still: true })
    assert.deepEqual(s.draw(8, { still: true }), fixed)
    assert.ok(said(fixed).length)
    // All of the line is there, sung or not.
    assert.deepEqual(
      said(s.draw(4.1, { still: true })).map((x) => x.toUpperCase()),
      ['BLUE,', 'BLUE!'],
    )
  }
})

test('words wait for their own time', () => {
  const s = surface()
  for (let i = 0; i < 8; i++) {
    s.song({ ...sample, vocals: [], key: String(i) })
    const count = (t: number) =>
      said(s.draw(t))
        .join('')
        .replace(/[^a-z]/gi, '').length
    assert.equal(count(5.2), 4, 'one word sung')
    assert.equal(count(5.7), 8, 'both sung')
  }
})

test('no two lines in a row come or go the same way, and a chorus always does what it did', () => {
  const lines = Array.from({ length: 60 }, (_, i) => ({
    t: 5 + i * 3,
    end: 7.5 + i * 3,
    text: i % 6 === 5 ? 'the same line again' : `line number ${i} of the song`,
  }))
  for (let key = 0; key < 12; key++) {
    const record = score({ ...sample, key: 'k' + key, dur: 200, vocals: [], lines }),
      acts = direct(record, rand)
    const plain = acts.filter((_, i) => !record.scenes[i].hook && !record.scenes[i - 1]?.hook)
    for (let i = 1; i < plain.length; i++)
      assert.ok(plain[i].enter !== plain[i - 1].enter || plain[i].leave !== plain[i - 1].leave)
    assert.ok(new Set(acts.map((a) => a.enter)).size >= 7, 'ways in')
    assert.ok(new Set(acts.map((a) => a.leave)).size >= 6, 'ways out')
    assert.deepEqual(direct(record, rand), acts)
  }
})

test('every arrival ends in place and every exit starts from it', () => {
  const box = { x: 0, y: 0, w: 1000, h: 500 },
    p = { x: 100, y: 200, w: 80, h: 100 }
  for (const dir of [-1, 1])
    for (const row of [0, 1, 2])
      for (const amp of [0.4, 1, 1.75]) {
        const u = { p, box, dir, row, amp, a: 0.2, b: 0.8, bass: 0.4, far: 1, through: 0.5 }
        const settled = (name: string, m: Transform) => {
          for (const k of ['x', 'y', 'r', 'skew'] as const)
            assert.ok(Math.abs(m[k] ?? 0) < 2.5, `${name} ${k} ${m[k]}`)
          for (const k of ['sx', 'sy', 'alpha'] as const)
            assert.ok(Math.abs((m[k] ?? 1) - 1) < 0.02, `${name} ${k} ${m[k]}`)
        }
        for (const [name, a] of Object.entries(arrivals)) settled(name, a.from({ ...u, k: 9, s: 2 }))
        for (const [name, e] of Object.entries(exits)) settled(name, e.from({ ...u, k: 0, s: 2 }))
      }
})

test('a second voice is set like the lead: in capitals, and in two rows before it gets tiny', () => {
  const { ctx } = surface()
  const lay = (text: string, caption: boolean) => compose(ctx, { text }, 'rush', 6, caption)
  const said = (text: string, caption: boolean) =>
    lay(text, caption)
      .rows.flatMap((r) => r.runs.map((p) => p.text))
      .join(' ')
  assert.equal(said('oh yeah', true), 'OH YEAH')
  assert.equal(said('Hold on (hold on)', true), said('Hold on (hold on)', false))
  assert.equal(lay('oh yeah', true).rows.length, 1)
  assert.ok(lay('on and on and on and on and on until the morning light comes in', true).rows.length > 1)
})

test('a held word takes space from its neighbours without expanding the row', () => {
  const { ctx } = surface()
  const r = compose(ctx, sample.lines[0], 'rush', 6, true).rows[0]
  let edge = 0
  typeset(
    ctx,
    r,
    (p, x, size) => {
      assert.ok(x >= edge)
      edge = x + p.w * size
    },
    (p) => (p.word?.t === 4 ? 0.4 : 0),
  )
  assert.ok(Math.abs(edge - r.w) < 0.0001)
})

test('a long label breaks on graphemes and its reading has space beyond the main type', () => {
  const { ctx } = surface()
  const label = 'A\u0301'.repeat(50)
  const plan = compose(ctx, { text: label }, 'orbit', 0.5)
  const chunks = plan.rows.flatMap((r) => r.runs.map((p) => p.text))
  assert.ok(chunks.length > 1 && chunks.every((s) => s.startsWith('A')))
  assert.equal(chunks.join(''), label)
  const ja = compose(ctx, { text: '大阪市', romaji: 'oosaka shi' }, 'fold', 2)
  assert.equal(ja.reading.length, 1)
  assert.ok(ja.reading[0].y > ja.h)
})

test('a row never starts inside a Japanese phrase or an English word', () => {
  const { ctx } = surface()
  const rows = (text: string, words: string[], aspect: number) =>
    compose(
      ctx,
      { text, t: 1, end: 5, words: words.map((w, i) => ({ text: w, t: 1 + i / 2, end: 1.5 + i / 2 })) },
      'orbit',
      aspect,
    ).rows.map((r) => r.runs.map((p, i) => (i && p.space ? ' ' : '') + p.text).join(''))
  setPhrases((s) => s.split(/(?<=[のをた])/))
  for (const aspect of [0.6, 1, 1.8, 2.4]) {
    // The times cut this line in places nobody would pause.
    const text = '隣の猫を起こした',
      starts = phraseStarts(text),
      set = rows(text, ['隣', 'の猫を起', 'こした'], aspect)
    assert.equal(set.join(''), text)
    let at = 0
    for (const r of set) {
      assert.ok(starts?.has(at), set.join(' / '))
      at += r.length
    }
    const latin = rows('Everything is breaking', ['Every', 'thing', 'is', 'break', 'ing'], aspect)
    assert.equal(latin.join(' '), 'EVERYTHING IS BREAKING')
  }
})
