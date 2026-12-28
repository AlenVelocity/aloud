// Small text helpers used on both sides of the app.
const LOOK: Record<string, string> = {
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  х: 'x',
  у: 'y',
  ѕ: 's',
  і: 'i',
  ј: 'j',
  А: 'A',
  Е: 'E',
  О: 'O',
  Р: 'P',
  С: 'C',
  Х: 'X',
  М: 'M',
  Т: 'T',
  К: 'K',
  В: 'B',
  Н: 'H',
}

export const hasKana = (s: string) => /[぀-ヿ]/.test(s)
export const hasHan = (s: string) => /[㐀-鿿々]/.test(s)
export const isCJ = (s: string) => hasKana(s) || hasHan(s)
export const hasHangul = (s: string) => /[가-힯]/.test(s)
export const isCyrillic = (s: string) => /[Ѐ-ӿ]/.test(s)

// Cyrillic letters that only look Latin turn up inside Latin words. Real Cyrillic words are left alone.
const latin = (s: string) =>
  s.replace(/\S+/g, (w) => (/[A-Za-z]/.test(w) ? w.replace(/[Ѐ-ӿ]/g, (c) => LOOK[c] || c) : w))

export function tidy(s: unknown) {
  return latin(String(s ?? '').normalize('NFC'))
    .replace(/[’‘ʼ`´]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[\u00a0\u3000\s]+/g, ' ')
    .replace(/[♪♫♬♩]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// What a line says, without case, punctuation or spacing. Used to compare lines.
export const key = (s: string) =>
  tidy(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')

// 0 to 1: how alike two strings are, by shared pairs of letters.
export function alike(a: string, b: string) {
  if (a === b) return a ? 1 : 0
  if (a.length < 2 || b.length < 2) return 0
  const m = new Map<string, number>()
  let hit = 0
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2)
    m.set(g, (m.get(g) || 0) + 1)
  }
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2),
      n = m.get(g)
    if (n) {
      hit++
      m.set(g, n - 1)
    }
  }
  return (2 * hit) / (a.length + b.length - 2)
}

export function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export const median = (a: number[]) => {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y),
    n = s.length >> 1
  return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2
}
