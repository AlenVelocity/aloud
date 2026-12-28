// The text people read: no separators or arrows standing in for words, and no
// number that has stopped being true.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { LOOKS } from '../src/stage/looks/index.js'

import { HEADINGS } from '../site/src/headings.js'

const read = (file: string) => fs.readFileSync(file, 'utf8')
const page = read('site/index.html'),
  script = fs
    .readdirSync('site/src')
    .filter((name) => name.endsWith('.ts'))
    .map((name) => read('site/src/' + name))
    .join('\n')

test('facts are joined with words, not with dots, dashes or arrows', () => {
  const says = LOOKS.map((l) => l.says + ' ' + (l.energy ?? '')).join('\n')
  for (const [name, text] of [
    ['the page', page],
    ['its script', script],
    ['its songs', read('site/src/songs.ts')],
    ['README.md', read('README.md')],
    ['CREDITS.md', read('CREDITS.md')],
    ['site/README.md', read('site/README.md')],
    ['the looks', says],
  ]) {
    assert.equal(text.match(/.{0,30}[·•→←↗—✨].{0,30}/u)?.[0], undefined, name)
  }
})

test('the page counts the looks right, and says each heading the same way twice', () => {
  const many = ['Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen'][
    LOOKS.filter((l) => l.id !== 'auto').length - 12
  ]
  const headings = HEADINGS.filter(Boolean)
  assert.equal(headings[0], many + ' looks')
  for (const h of headings) assert.match(page, new RegExp(`<h2[^>]*>${h}</h2>`))
})
