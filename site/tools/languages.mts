// Makes src/languages.json and the small typefaces in fonts/ from the list
// below. Needs the app's own packages, so run npm install at the top first:
//   npm --prefix site run languages
// The readings come from the app's own code. The page only gets the answers,
// because the dictionaries behind them are 17 MB.
import type { Language } from '../src/sample.js'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { spellOut, tongueOf } from '../../src/main/reading/index.js'
import { joined } from '../../src/shared/reading.js'
import { scriptOf } from '../../src/shared/script.js'

// One plain sentence, the same in each: "The cat is still asleep". The part in
// brackets is a second voice, and | says where a word ends in the ones that are
// written without spaces.
const LINES = [
  ['es', 'Español', 'Spanish', 'El gato sigue dormido (sigue dormido)'],
  ['uk', 'Українська', 'Ukrainian', 'Кіт усе ще спить (усе ще спить)'],
  ['ja', '日本語', 'Japanese', '猫は|まだ|寝ている (寝ている)'],
  ['ko', '한국어', 'Korean', '고양이는 아직 자고 있어 (자고 있어)'],
  ['zh', '中文', 'Chinese', '小猫|还在|睡觉 (还在|睡觉)'],
  ['yue', '粵語', 'Cantonese', '隻貓|仲|瞓緊 (仲|瞓緊)'],
  ['el', 'Ελληνικά', 'Greek', 'Η γάτα κοιμάται ακόμα (κοιμάται ακόμα)'],
  ['ml', 'മലയാളം', 'Malayalam', 'പൂച്ച ഇപ്പോഴും ഉറക്കമാണ് (ഉറക്കമാണ്)'],
  ['hi', 'हिन्दी', 'Hindi', 'बिल्ली अभी भी सो रही है (सो रही है)'],
  ['ar', 'العربية', 'Arabic', 'القطة ما زالت نائمة (نائمة)'],
]
// One line is too short to tell these from their neighbours.
const SAID: Record<string, string> = { yue: 'yue', uk: 'cyrl-uk' }
const at = (f: string) => path.resolve(import.meta.dirname, '../../../site/tools', f),
  alive = setInterval(() => {}, 1000)
const out: Language[] = []
for (const [id, name, english, marked] of LINES) {
  const text = marked.replaceAll('|', '')
  const lines = [{ text }],
    tongue = SAID[id] ?? tongueOf({ lines }),
    [read] = await spellOut(lines, tongue)
  const match = marked.match(/^(.*?) \((.*)\)$/)
  if (!match) throw new Error('Missing reply for ' + id)
  const [lead, voice] = match.slice(1).map((s) => s.split(/[ |]/)),
    solid = marked.includes('|')
  out.push({
    id,
    name,
    english,
    tongue: scriptOf(lines).id,
    text,
    read,
    romaji: read && joined(read),
    words: [lead, voice],
    phrases: solid && { [lead.join('')]: lead, [voice.join('')]: voice },
  })
}
fs.writeFileSync(
  at('../src/languages.json'),
  '[\n' + out.map((l) => '  ' + JSON.stringify(l)).join(',\n') + '\n]\n',
)

// Only the letters the page shows. Anything a visitor types beyond them comes from their own system.
// Most looks set a line in capitals, and Greek ones lose their accents.
type Wants = (sample: Language) => boolean
const used = (f: Wants) =>
  [
    ...new Set(
      out
        .filter(f)
        .map(
          (l) =>
            l.text +
            l.text.toUpperCase() +
            l.text.toLocaleUpperCase('el') +
            l.name +
            (l.romaji ?? '') +
            (l.romaji ?? '').toUpperCase(),
        )
        .join('') + ' ()?!.,',
    ),
  ].join('')
const FACES: Record<string, Wants> = {
  'noto-jp': (l) => l.id === 'ja',
  'noto-kr': (l) => l.id === 'ko',
  'noto-sc': (l) => /zh|yue/.test(l.id),
  'noto-arabic': (l) => l.id === 'ar',
  'noto-devanagari': (l) => l.id === 'hi',
  sofia: (l) => /uk|el/.test(l.id),
  'sofia-tall': (l) => /uk|el/.test(l.id),
  // Pinyin on its own is set in this one, because most Latin faces lack its marks.
  noto: (l) => l.id === 'zh',
}
fs.mkdirSync(at('../fonts'), { recursive: true })
for (const [face, wants] of Object.entries(FACES)) {
  const to = at(`../fonts/${face}.woff2`)
  execFileSync(
    'uvx',
    [
      '--from',
      'fonttools',
      '--with',
      'brotli',
      'pyftsubset',
      at(`../../fonts/${face}.woff2`),
      `--text=${used(wants)}`,
      '--layout-features=*',
      '--flavor=woff2',
      `--output-file=${to}`,
    ],
    { stdio: 'inherit' },
  )
  console.log(face, fs.statSync(to).size, 'bytes')
}
clearInterval(alive)
process.exit(0)
