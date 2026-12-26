// A local lyric file uses absolute clock times, like the TTML used by AMLL.
// Parse text and timing only. Nothing from the document is inserted as markup.
import { DOMParser } from '@xmldom/xmldom'
import { tidy } from '../../shared/text.js'

export function seconds(value) {
  if (!value) return
  if (/^\d+(\.\d+)?ms$/.test(value)) return parseFloat(value) / 1000
  if (/^\d+(\.\d+)?s?$/.test(value)) return parseFloat(value)
  if (/^(?:\d+:){1,2}\d+(\.\d+)?$/.test(value)) {
    return value.split(':').reduce((t, part) => t * 60 + Number(part), 0)
  }
}

const attr = (el, name) => el.getAttribute('ttm:' + name) || el.getAttributeNS('http://www.w3.org/ns/ttml#metadata', name)
function interval(el) {
  const t = seconds(el.getAttribute('begin')), dur = seconds(el.getAttribute('dur'))
  return { t, end: seconds(el.getAttribute('end')) ?? (dur != null && t != null ? t + dur : undefined) }
}

function readCue(el, background, out, parent = {}) {
  const words = [], range = interval(el)
  let text = '', romaji = ''
  function visit(node, depth) {
    if (depth > 24) throw new Error('Too many nested spans')
    for (const child of node.childNodes) {
      if (child.nodeType === 3 || child.nodeType === 4) { text += child.data; continue }
      if (child.localName === 'br') { text += ' '; continue }
      if (child.localName !== 'span') continue
      const role = attr(child, 'role')
      if (role === 'x-bg') {
        if (!background) readCue(child, true, out, range)
        continue
      }
      if (role === 'x-roman') { romaji = tidy(child.textContent); continue }
      if (role === 'x-translation' || role === 'x-romanization') continue
      const start = text.length, count = words.length
      visit(child, depth + 1)
      const { t, end } = interval(child), part = tidy(text.slice(start))
      if (part && t != null && words.length === count) words.push({ text: part, t, end, release: end })
    }
  }
  visit(el, 0)
  text = tidy(text)
  if (!text) return
  const t = range.t ?? words[0]?.t ?? parent.t
  const end = range.end ?? words.at(-1)?.end ?? parent.end
  if (!Number.isFinite(t) || !Number.isFinite(end) || end <= t || text.length > 1000) throw new Error('Invalid line')
  out.push({ text, t, end, background, agent: attr(el, 'agent') || undefined, romaji, words })
}

// How a line is said, and when, if the words have times of their own there. The
// backing voice has a reading of its own inside it.
function reading(el, background) {
  let text = '', aside = null
  const read = []
  function visit(node) {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { text += n.data; continue }
      if (attr(n, 'role') === 'x-bg') { if (!background) aside = reading(n, true); continue }
      const from = text.length, { t, end } = interval(n)
      visit(n)
      const part = tidy(text.slice(from))
      if (part && t != null && end > t) read.push({ text: part, t, end })
    }
  }
  visit(el)
  return { romaji: tidy(text), ...(read.length ? { read } : {}), aside }
}

export function readTTML(xml, dur) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || xml.length > 2_000_000) throw new Error('Unsupported XML')
  const doc = new DOMParser({ onError: () => { throw new Error('Invalid XML') } }).parseFromString(xml, 'application/xml')
  const lines = []
  if (doc.documentElement.localName !== 'tt') throw new Error('Expected TTML')
  const all = name => [...doc.getElementsByTagNameNS('*', name)]
  // Several people at once, rather than one of them.
  const groups = new Set(all('agent').filter(a => a.getAttribute('type') === 'group').map(a => a.getAttribute('xml:id')))
  // Apple sends the reading of each line in the head, under the line's own key.
  const latin = all('transliteration').find(t => /-Latn/i.test(t.getAttribute('xml:lang') || ''))
  const readings = new Map([...latin?.getElementsByTagNameNS('*', 'text') || []].map(t => [t.getAttribute('for'), reading(t)]))
  const body = all('body')[0]
  for (const p of body?.getElementsByTagNameNS('*', 'p') || []) {
    const from = lines.length
    readCue(p, attr(p, 'role') === 'x-bg', lines)
    const lead = lines.slice(from).find(l => !l.background)
    if (!lead) continue
    if (groups.has(lead.agent)) lead.agent = 'all'
    const { aside, ...said } = readings.get(p.getAttribute('itunes:key')) ?? {}, back = lines.slice(from).find(l => l.background)
    if (said.romaji) Object.assign(lead, lead.romaji ? {} : said)
    if (back && aside?.romaji) Object.assign(back, back.romaji ? {} : { romaji: aside.romaji, read: aside.read })
  }
  if (!lines.some(l => !l.background) || lines.length > 3000 || lines.some(l => l.t >= dur || l.end > dur + 3)) {
    throw new Error('No matching timed lyrics')
  }
  return { kind: 'timed', local: true, lines: lines.sort((a, b) => a.t - b.t) }
}
