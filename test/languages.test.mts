import type { Candidate, Clue } from '../src/main/lyrics/choose.js'
import type { TimedLine } from '../src/shared/lyrics.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { scriptIn, scriptOf, sungIn, writes, isRTL, isJoined, isVietnamese } from '../src/shared/script.js'
import { inMode, joined, readingOf, spelled } from '../src/shared/reading.js'
import { choose, original } from '../src/main/lyrics/choose.js'
import { makeStore, songKey } from '../src/main/lyrics/index.js'
import { readTTML } from '../src/main/lyrics/ttml.js'
import { createReader, spellOut, tongueOf } from '../src/main/reading/index.js'
import { hangul } from '../src/main/reading/ko.js'
import { cyrillic, greek, slavic } from '../src/main/reading/letters.js'
import { indic } from '../src/main/reading/indic.js'
import { compose } from '../src/stage/kinetic/type.js'
import { FACE, filesFor, isSolid, setTongue, TALL, upright } from '../src/stage/faces.js'

const L = (...a: string[]) => a.map((text, i) => ({ text, t: 3 + i * 4 }))
const ko = L(
  '아침에 창문을 열었어',
  '고양이는 아직 자고 있어',
  '빨간 우산은 어디 있을까',
  '버스는 벌써 떠났어',
)
const ja = L('朝に窓を開けた', '猫はまだ寝ている', '赤い傘はどこかな', 'バスはもう行った')
const zh = L('早上打开窗户', '猫还在睡觉', '红色的伞在哪里', '公共汽车已经走了')
const en = L(
  'I opened the window',
  'The cat is still asleep',
  'Where is the red umbrella',
  'The bus has left already',
)
const romaja = L(
  'achime changmuneul yeoreosseo',
  'goyangineun ajik jago isseo',
  'ppalgan usaneun eodi isseulkka',
  'beoseuneun beolsseo tteonasseo',
)
let n = 0
const file = (lines: ReturnType<typeof L>, name = 'Window', dur = 30) => ({ id: ++n, name, dur, lines })
const many = (count: number, ...a: Parameters<typeof file>) => Array.from({ length: count }, () => file(...a))
const kept = (records: Candidate[], clue: Clue) =>
  [...new Set(original(records, clue).map((r) => scriptOf(r.lines).id))].join()

test('a song is in the writing most of its lines are in', () => {
  assert.deepEqual(
    [ko, ja, zh, en].map((l) => scriptOf(l).id),
    ['ko', 'ja', 'zh', 'latn'],
  )
  assert.equal(scriptOf([...L('朝', '窓', '傘'), ...ja]).id, 'ja')
  assert.equal(scriptOf([...en, ...en, ...en, ...en, ...en, ...en, ...en, ...L('안녕')]).id, 'latn')
  assert.deepEqual(
    ['Привет', 'Γειά', 'مرحبا', 'שלום', 'สวัสดี', 'नमस्ते', 'olá, você', '1, 2, 3!'].map(scriptIn),
    ['cyrl', 'grek', 'arab', 'hebr', 'thai', 'deva', null, null],
  )
  assert.deepEqual(
    ['Window -Japanese ver.-', 'Window (Korean Version)', '窓 日本語', 'Window', 'Clever Version'].map(
      sungIn,
    ),
    ['ja', 'ko', 'ja', null, null],
  )
  assert.deepEqual(['ko', 'zh-Hans', 'uk', 'pt-BR', 'zxx', undefined].map(writes), [
    'ko',
    'zh',
    'cyrl',
    'latn',
    null,
    null,
  ])
  assert.ok(
    isRTL('שלום') &&
      !isRTL('नमस्ते') &&
      isJoined('नमस्ते') &&
      !isJoined('שלום') &&
      isVietnamese('cửa sổ') &&
      !isVietnamese('fenêtre'),
  )
})

test('a Korean song keeps its Korean words, however many Japanese copies are filed', () => {
  // The case that went wrong: 16 Korean records, 9 Japanese ones.
  const records = [...many(9, ja), ...many(16, ko)]
  assert.equal(kept(records, { name: 'Window', artist: 'Four' }), 'ko')
  const selected = choose(records, 30, { name: 'Window' })
  assert.ok(selected)
  assert.equal(scriptOf(selected.lines).id, 'ko')
  assert.equal(kept([...many(9, ja), ...many(4, ko)], { name: 'Window', home: 'ko' }), 'ko')
  assert.equal(kept([...many(9, ja), ...many(4, ko)], { name: 'Window', audio: 'ko' }), 'ko')
  assert.equal(kept([...many(9, romaja), ...many(4, ko)], { name: 'Window' }), 'ko')
})

test('the version somebody plays is the version they get', () => {
  const records = [...many(16, ko), ...many(3, ja, 'Window -Japanese ver.-')]
  assert.equal(kept(records, { name: 'Window -Japanese ver.-' }), 'ja')
  assert.equal(kept(records, { name: 'Window' }), 'ko')
  assert.equal(kept([...many(3, ko), ...many(9, ja)], { name: '창문' }), 'ko')
  // No words are better than words in a language nobody is singing.
  assert.equal(kept(many(9, ja), { name: 'Window (Korean ver.)' }), '')
  assert.equal(kept([...many(9, ja), ...many(2, romaja)], { name: 'Window', audio: 'ko' }), '')
  assert.equal(kept([...many(9, ja), file(en)], { name: 'Window', audio: 'ko' }), 'latn')
})

test('an English song keeps its English words', () => {
  assert.equal(kept([...many(12, en), ...many(2, ja), file(ko)], { name: 'Window' }), 'latn')
  assert.equal(kept([...many(4, en), ...many(3, zh)], { name: 'Window', audio: 'latn' }), 'latn')
  assert.equal(kept([...many(4, en), ...many(9, ja)], { name: '窓' }), 'ja')
})

test('only songs that could have gone wrong are asked about again', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aloud-format-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const store = makeStore(dir),
    song = { name: 'Window', artist: 'Four', dur: 30 }
  const from3 = (r: Partial<Candidate> & { local?: boolean; source?: string }) =>
    fs
      .writeFile(
        path.join(dir, songKey(song) + '.json'),
        JSON.stringify({ kind: 'timed', format: 3, saved: Date.now(), ...r }),
      )
      .then(() => store.read(song))
  assert.equal(await from3({ lines: ja }), null)
  assert.ok(await from3({ lines: en }))
  assert.ok(await from3({ lines: ko }))
  assert.ok(await from3({ lines: ja, local: true }))
  assert.ok(await from3({ lines: ja, source: 'apple' }))
})

test('Korean is spelled the way it sounds', () => {
  const said = {
    했다: 'haetda',
    좋아해: 'joahae',
    없어: 'eopseo',
    같이: 'gachi',
    한국말: 'hangungmal',
    신라: 'silla',
    독립: 'dongnip',
    않고: 'anko',
    읽다: 'ikda',
    꽃잎: 'kkochip',
    감사합니다: 'gamsahamnida',
    학교: 'hakgyo',
  }
  for (const [word, sound] of Object.entries(said)) assert.equal(hangul(word), sound)
})

test('Cyrillic, Greek and Indian writing are spelled letter by letter', () => {
  assert.deepEqual(
    ['Привет', 'ещё', 'подъезд', 'хлеб'].map((w) => cyrillic(w)),
    ['Privet', 'yeshchyo', 'podyezd', 'khleb'],
  )
  assert.equal(cyrillic('Стефанія', 'uk'), 'Stefaniya')
  assert.deepEqual(
    ['Де твій ніж і де їжа', 'Где твой зонт', 'Къде е моят чадър, къде е съседът'].map(slavic),
    ['uk', 'ru', 'bg'],
  )
  assert.deepEqual(['ευχαριστώ', 'μπορώ', 'άγγελος', 'μαϊμού'].map(greek), [
    'efcharisto',
    'boro',
    'angelos',
    'maimou',
  ])
  assert.deepEqual(
    [
      ['प्यार', 'deva'],
      ['ज़िंदगी', 'deva'],
      ['പ്രേമം', 'mlym'],
      ['ਪਿਆਰ', 'guru'],
    ].map(([text, script]) => indic(text, script)),
    ['pyaar', 'zindagi', 'premam', 'piaar'],
  )
  const said = {
    ആണ്: 'aanu',
    അത്: 'athu',
    ഞാൻ: 'njaan',
    എന്റെ: 'ente',
    കാറ്റ്: 'kaattu',
    വീട്: 'veedu',
    പാട്ട്: 'paattu',
    ഉണ്ട്: 'undu',
    നെഞ്ചിൽ: 'nenjil',
    കൊച്ചി: 'kochi',
    മുത്ത്: 'muthu',
    തങ്കം: 'thankam',
    അമ്പലം: 'ambalam',
    സംഗീതം: 'sangeetham',
    വെള്ളം: 'vellam',
    മഴ: 'mazha',
    ഇഷ്ടം: 'ishtam',
  }
  for (const [word, sound] of Object.entries(said)) assert.equal(indic(word, 'mlym'), sound)
})

test('a whole line is spelled out in its own language', async (t) => {
  const awake = setInterval(() => {}, 1000)
  t.after(() => clearInterval(awake))
  const say = async (lang: string, ...a: string[]) =>
    (
      await spellOut(
        a.map((text) => ({ text })),
        lang,
      )
    ).map((w, i) => {
      for (const [, from, to] of w ?? []) assert.ok(from < to && to <= a[i].length, a[i])
      return w && joined(w)
    })
  assert.deepEqual(await say('ja', '今日は駅まで歩いた', 'Hello'), ['kyou wa eki made aruita', null])
  assert.deepEqual(await say('zh', '今日', '重新開始', '我們還會長大，銀行'), [
    'jīnrì',
    'chóngxīn kāishǐ',
    'wǒmen háihuì zhǎngdà, yínháng',
  ])
  assert.deepEqual(await say('yue', '我哋今日去'), ['ngo dei gam jat heoi'])
  // A Japanese line in a Korean song is still Japanese.
  assert.deepEqual(await say('ko', "Oh my 친구야, let's go", '今日は楽しい'), [
    "Oh my chinguya, let's go",
    'kyou wa tanoshii',
  ])
  assert.deepEqual(await say('arab', 'صباح الخير'), [null])
  assert.equal(tongueOf({ lines: zh }), 'zh')
  assert.equal(tongueOf({ lines: L('我哋今日去食飯', '佢仲未瞓', '紅色嘅遮喺邊') }), 'yue')
})

test('a spelled out line keeps the times of the original', () => {
  const line: TimedLine = {
    text: '今日は駅まで',
    t: 1,
    end: 4,
    romaji: 'kyou wa eki made',
    words: [
      { text: '今', t: 1, end: 1.2 },
      { text: '日は', t: 1.2, end: 1.6 },
      { text: '駅', t: 2, end: 2.3 },
      { text: 'まで', t: 2.3, end: 3, release: 3.5 },
    ],
    read: [
      ['kyou', 0, 2],
      ['wa', 2, 3],
      ['eki', 3, 4],
      ['made', 4, 6],
    ],
  }
  const got = spelled(line)
  assert.equal(got.text, 'kyou wa eki made')
  // 今日 is one word in Latin letters, so it can't be cut where the original was.
  assert.deepEqual(got.words, [
    { text: 'kyou wa', t: 1, end: 1.6, release: undefined },
    { text: 'eki', t: 2, end: 2.3, release: undefined },
    { text: 'made', t: 2.3, end: 3, release: 3.5 },
  ])
  const [off] = inMode([line], 'off'),
    [both] = inMode([line], 'both'),
    [only] = inMode([line], 'only')
  assert.deepEqual(
    [off.text, off.romaji, both.text, both.romaji, only.text, only.romaji],
    [line.text, '', line.text, 'kyou wa eki made', 'kyou wa eki made', ''],
  )
  assert.equal(inMode([{ text: 'Hello', t: 1 }], 'only')[0].text, 'Hello')
  const pinyin = spelled({
    text: '朋友',
    t: 1,
    end: 2,
    romaji: 'péngyou',
    read: [
      ['péng', 0, 1],
      ['you', 1, 2, true],
    ],
    words: [
      { text: '朋', t: 1, end: 1.5 },
      { text: '友', t: 1.5, end: 2 },
    ],
  })
  assert.equal(pinyin.text, 'péngyou')
  assert.deepEqual(
    pinyin.words?.map((w) => w.text),
    ['péng', 'you'],
  )
})

test('the panel knows what a reading is called, and when there is none', () => {
  assert.deepEqual(
    [ko, ja, zh].map((lines) => readingOf({ lines })),
    ['Romaja', 'Romaji', 'Pinyin'].map((name) => ({ can: true, foreign: true, name })),
  )
  assert.equal(readingOf({ lines: zh, lang: 'yue' }).name, 'Jyutping')
  assert.equal(readingOf({ lines: L('Доброе утро', 'Ещё один день', 'Где зонт') }).name, 'Latin')
  assert.equal(readingOf({ lines: en }).can, false)
  assert.deepEqual(readingOf({ lines: L('صباح الخير', 'أين المظلة', 'ذهبت الحافلة') }), {
    can: false,
    foreign: true,
    name: 'Romaji',
  })
  assert.equal(readingOf(null).can, false)
})

test("Apple's own reading brings its own times, and the second voice has one too", () => {
  const xml = `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xml:lang="ko"><head><metadata>
<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal"><transliterations><transliteration xml:lang="ko-Latn"><text for="L1"><span begin="1.1" end="2">go</span><span begin="2" end="2.5">yangi</span> <span begin="2.6" end="3">neun</span> <span ttm:role="x-bg"><span begin="3.1" end="3.6">(ajik)</span></span></text></transliteration></transliterations></iTunesMetadata></metadata></head>
<body><div><p begin="1" end="4" itunes:key="L1"><span begin="1.1" end="2.5">고양이</span> <span begin="2.6" end="3">는</span> <span ttm:role="x-bg"><span begin="3.1" end="3.6">(아직)</span></span></p></div></body></tt>`
  const { lines } = readTTML(xml, 20),
    [lead, back] = lines
  assert.deepEqual([lead.romaji, back.romaji, back.background], ['goyangi neun', '(ajik)', true])
  const only = spelled(lead)
  assert.equal(only.text, 'goyangi neun')
  assert.deepEqual(
    only.words?.map((w) => [w.text, w.t, w.release]),
    [
      ['go', 1.1, 2],
      ['yangi', 2, 2.5],
      ['neun', 2.6, 3],
    ],
  )
  assert.deepEqual(
    spelled(back).words?.map((w) => w.text),
    ['(ajik)'],
  )
})

const ctx = {
  font: '',
  letterSpacing: '',
  measureText: (s: string) => {
    const w = [...s.replace(/\u200f/g, '')].length * 60
    return {
      width: w,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: w,
      actualBoundingBoxAscent: 90,
      actualBoundingBoxDescent: 10,
    }
  },
}
test('Arabic and Hebrew run from the right, and Latin words inside them do not', () => {
  const rows = (text: string) =>
    compose(ctx, { text, t: 1, end: 5 }, 'orbit', 9).rows.map((r) =>
      r.runs.map((p) => p.text.replace(/\u200f/g, '')).join(' '),
    )
  assert.deepEqual(rows('איפה המטרייה'), ['המטרייה איפה'])
  // The last word is set on its own.
  assert.deepEqual(rows('שלום good morning חברים'), ['GOOD MORNING שלום', 'חברים'])
  assert.equal(upright('מה?'), '\u200fמה?\u200f')
  assert.equal(upright('what?'), 'what?')
})

test('a song only loads the typefaces it needs', () => {
  for (const id of [
    'latn',
    'marks',
    'cyrl',
    'grek',
    'ko',
    'zh',
    'arab',
    'hebr',
    'thai',
    'deva',
    'ja',
    'geor',
  ]) {
    setTongue(id)
    assert.ok(FACE.endsWith('sans-serif') && TALL.endsWith('sans-serif'))
  }
  setTongue('ko')
  assert.ok(FACE.includes('Noto KR') && filesFor('ko').join() === 'noto-kr' && filesFor('latn').length === 0)
  setTongue()
  assert.ok(
    isSolid('고양이') && isSolid('नमस्ते') && !isSolid('Привет') && !isSolid('Γειά') && !isSolid('déjà vu'),
  )
})

test('a crashed dictionary worker rejects all outstanding requests', async (t) => {
  const awake = setInterval(() => {}, 1000)
  t.after(() => clearInterval(awake))
  const reader = createReader(new URL('./missing-reading-worker.js', import.meta.url))
  const first = reader.spellOut(ja, 'ja')
  const second = reader.spellOut(ko, 'ko')
  await Promise.all([
    assert.rejects(first, /missing-reading-worker/),
    assert.rejects(second, /missing-reading-worker/),
  ])
})

test('stopping a reader settles pending work and a replacement can start', async (t) => {
  const awake = setInterval(() => {}, 1000)
  t.after(() => clearInterval(awake))
  const reader = createReader()
  t.after(async () => {
    await reader.stop()
  })
  const pending = assert.rejects(reader.spellOut(ja, 'ja'), /stopped/)
  const stopping = reader.stop()
  const [reading] = await reader.spellOut(L('한국말'), 'ko')
  assert.ok(reading)
  assert.equal(joined(reading), 'hangungmal')
  await Promise.all([pending, stopping])
})

test('a Japanese line with Han and Hangul cannot invalidate the rest of a reading batch', async (t) => {
  // Previously the character reader tried to use a Kuromoji token as a
  // pronunciation string. Its replace() call threw away both lines.
  const awake = setInterval(() => {}, 1000)
  t.after(() => clearInterval(awake))
  const [mixed, japanese] = await spellOut(L('今 + 오늘', '今日は楽しい'), 'ja')
  assert.equal(mixed, null)
  assert.ok(japanese)
  assert.equal(joined(japanese), 'kyou wa tanoshii')
})
