import type { IpadicFeatures } from 'kuromoji'
// Turns Japanese words, once their readings are known, into romaji. Plain Hepburn, the way fans write it: long vowels spelled out.
const K: Record<string, string> = {
  ア: 'a',
  イ: 'i',
  ウ: 'u',
  エ: 'e',
  オ: 'o',
  カ: 'ka',
  キ: 'ki',
  ク: 'ku',
  ケ: 'ke',
  コ: 'ko',
  サ: 'sa',
  シ: 'shi',
  ス: 'su',
  セ: 'se',
  ソ: 'so',
  タ: 'ta',
  チ: 'chi',
  ツ: 'tsu',
  テ: 'te',
  ト: 'to',
  ナ: 'na',
  ニ: 'ni',
  ヌ: 'nu',
  ネ: 'ne',
  ノ: 'no',
  ハ: 'ha',
  ヒ: 'hi',
  フ: 'fu',
  ヘ: 'he',
  ホ: 'ho',
  マ: 'ma',
  ミ: 'mi',
  ム: 'mu',
  メ: 'me',
  モ: 'mo',
  ヤ: 'ya',
  ユ: 'yu',
  ヨ: 'yo',
  ラ: 'ra',
  リ: 'ri',
  ル: 'ru',
  レ: 're',
  ロ: 'ro',
  ワ: 'wa',
  ヲ: 'o',
  ン: 'n',
  ガ: 'ga',
  ギ: 'gi',
  グ: 'gu',
  ゲ: 'ge',
  ゴ: 'go',
  ザ: 'za',
  ジ: 'ji',
  ズ: 'zu',
  ゼ: 'ze',
  ゾ: 'zo',
  ダ: 'da',
  ヂ: 'ji',
  ヅ: 'zu',
  デ: 'de',
  ド: 'do',
  バ: 'ba',
  ビ: 'bi',
  ブ: 'bu',
  ベ: 'be',
  ボ: 'bo',
  パ: 'pa',
  ピ: 'pi',
  プ: 'pu',
  ペ: 'pe',
  ポ: 'po',
  ヴ: 'vu',
  ヰ: 'i',
  ヱ: 'e',
  ァ: 'a',
  ィ: 'i',
  ゥ: 'u',
  ェ: 'e',
  ォ: 'o',
  ャ: 'ya',
  ュ: 'yu',
  ョ: 'yo',
  ヮ: 'wa',
}
const V: Record<string, string> = { ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o' },
  Y: Record<string, string> = { ャ: 'a', ュ: 'u', ョ: 'o' }
export const kata = (s: string) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96))
export function spell(k: string): string {
  k = kata(k)
  let o = ''
  for (let i = 0; i < k.length; i++) {
    const c = k[i],
      n = k[i + 1]
    if (c === 'ー') {
      o += /[aiueo]/.exec(o.at(-1) || '')?.[0] || ''
      continue
    }
    if (c === 'ッ') {
      const r = n && spell(k.slice(i + 1, i + 3))
      if (r && /^[^aiueon]/.test(r)) o += r.startsWith('ch') ? 't' : r[0]
      continue
    }
    let r = K[c]
    if (r === undefined) {
      o += c
      continue
    }
    if (n && Y[n]) {
      r = /^(shi|chi|ji)$/.test(r) ? r.slice(0, -1) + Y[n] : r.slice(0, -1) + 'y' + Y[n]
      i++
    } else if (n && V[n]) {
      r =
        c === 'ウ'
          ? 'w' + V[n]
          : /^(shi|chi|ji)$/.test(r)
            ? r.slice(0, -1) + V[n]
            : (c === 'テ' || c === 'デ') && n === 'ィ'
              ? r[0] + 'i'
              : r.slice(0, -1) + V[n]
      i++
    }
    o += r
  }
  return o
}
// Words that songs nearly always sing another way than a dictionary reads them.
export const SUNG: Record<string, string> = {
  明日: 'アシタ',
  私: 'ワタシ',
  身体: 'カラダ',
  昨日: 'キノウ',
  今日: 'キョウ',
  一人: 'ヒトリ',
  独り: 'ヒトリ',
  二人: 'フタリ',
  何故: 'ナゼ',
  此処: 'ココ',
  瞬間: 'シュンカン',
  貴方: 'アナタ',
  君: 'キミ',
  僕: 'ボク',
  僕ら: 'ボクラ',
  理由: 'リユウ',
  行方: 'ユクエ',
  永久: 'トワ',
  永遠: 'エイエン',
  抱く: 'ダク',
  抱い: 'ダイ',
  空: 'ソラ',
  他: 'ホカ',
  傍: 'ソバ',
  側: 'ソバ',
  夜: 'ヨル',
  街: 'マチ',
  日々: 'ヒビ',
  故: 'ユエ',
  居場所: 'イバショ',
  声: 'コエ',
  応え: 'コタエ',
  歌: 'ウタ',
  唄: 'ウタ',
  詩: 'ウタ',
  頬: 'ホホ',
  生命: 'イノチ',
  宇宙: 'ウチュウ',
  掌: 'テノヒラ',
  眩しい: 'マブシイ',
  辛い: 'ツライ',
  描く: 'エガク',
  描い: 'エガイ',
  描き: 'エガキ',
  後: 'アト',
  中: 'ナカ',
  物: 'モノ',
  方: 'ホウ',
}
const PART: Record<string, string> = { は: 'wa', へ: 'e', を: 'o' }

/** Words as { text, from, to }: what is said, and which letters of the line it stands for. */
export function romaji(tokens: IpadicFeatures[]) {
  const words: { text: string; from: number; to: number }[] = []
  let at = 0
  const push = (text: string, from: number) => words.push({ text, from, to: at }),
    join = (text: string) => {
      const w = words[words.length - 1]
      w.text += text
      w.to = at
    }
  tokens.forEach((t, i) => {
    const s = t.surface_form,
      prev = tokens[i - 1],
      from = at
    at += s.length
    if (!s.trim()) {
      return
    }
    if (t.pos === '記号' && !/[\p{L}\p{N}]/u.test(s)) {
      if (/^[!?！？…~〜]+$/.test(s) && words.length) join(s.normalize('NFKC').replace(/[〜]/g, '~'))
      return
    }
    if (/^[\p{Script=Latin}\p{N}\p{P}\s]+$/u.test(s)) {
      const w = s.normalize('NFKC')
      if (
        words.length &&
        prev?.surface_form.trim() &&
        (/^[^\p{L}\p{N}(\[]+$/u.test(w) || /[A-Za-z0-9'’]$/.test(prev.surface_form))
      )
        join(w)
      else push(w, from)
      return
    }
    let r = t.pos === '助詞' && PART[s] ? PART[s] : null,
      read = null
    if (!r) {
      read = SUNG[s] || (/^[ぁ-ゖァ-ヺー]+$/.test(s) ? s : t.reading && t.reading !== '*' ? t.reading : s)
      if (s === '何') {
        const nextKana = tokens[i + 1]?.reading?.[0]
        const n = nextKana ? spell(nextKana)[0] : ''
        read = /[tdn]/.test(n) && !/^(に|を|が|も)$/.test(tokens[i + 1].surface_form) ? 'ナン' : 'ナニ'
      }
      r = spell(read)
    }
    // endings belong to the word they end
    const joins =
      (prev &&
        prev.surface_form.trim() &&
        ((t.pos === '助動詞' && !/^(だ|です|だろ|でしょ|なら|みたい|な)$/.test(s)) ||
          (t.pos_detail_1 === '接続助詞' && /^(て|で|ちゃ|じゃ|ば)$/.test(s)) ||
          t.pos_detail_1 === '接尾' ||
          (t.pos === '動詞' &&
            t.pos_detail_1 === '非自立' &&
            /^(てる|ちゃ|ちまう|とく|てく|でる|れ|られ|せ|させ)/.test(s)) ||
          /[っッ]$/.test(prev.surface_form))) ||
      prev?.pos === '接頭詞'
    if (joins && words.length)
      join(
        /[っッ]$/.test(prev.surface_form) && /^[a-z]/.test(r) && !/^[aiueon]/.test(r)
          ? (r.startsWith('ch') ? 't' : r[0]) + r
          : r,
      )
    else push(r, from)
  })
  return words.filter((w) => (w.text = w.text.replace(/\s+/g, ' ').trim()))
}
