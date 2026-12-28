// What a browser says is playing is the title of a video and the name of its channel. This makes a song of the two.
import { alike, key } from '../shared/text.js'
import type { WebTitle } from '../shared/lyrics.js'
import type { PlayerState } from '../shared/player.js'
import { sameSong, type CurrentSong } from './recording.js'

/** Shorter than this is an advert or a clip. Windows doesn't say which, and adverts can last a whole minute. */
const shortestSeconds = 61
/** Longer than this is a mix, a stream, a film or somebody talking. */
const longestSeconds = 15 * 60
const mostCredits = 10
const longestCredit = 40

export interface WebSong {
  name: string
  artist: string
  web: WebTitle
}

// \b only knows English letters, and would find "ver" in "VERÃO".
const word = (list: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, 'iu')
// Words that are about the video. The strong ones say so by themselves, the others only next to one of those.
const STRONG = new RegExp(
  '^(official\\w*|oficial|officiel(le)?|offizielle[rs]?|ufficiale|resmi|videos?|vídeo|videoclipe?|clipe?|klip|audio|áudio|lyrics?|lyrical|letras?|paroles|sözleri|testo|tekst|songtext|текст|legendado|visuali[sz]er|mv|pv|hd|hq|uhd|[248]k|\\d+fps|\\d{3,4}p|explicit|eng(lish)?sub|subtitles?|subbed|prod|wshh|가사|뮤직비디오|자막|歌詞|歌词|官方|公式|官方mv|клип|видео|премьера)$',
  'iu',
)
const WEAK =
  /^(music|full|songs?|new|latest|title|track|special|easy|with|w|the|a|and|premiere|exclusive|colou?r|coded|performance|film|upgrade|remaster(ed)?|eng|rom|han|romanized|original|musical|de|in|no|\d{4}|english|hindi|telugu|tamil|malayalam|kannada|punjabi|bengali|marathi|arabic|turkish|korean|japanese|chinese|spanish|russian)$/iu
// Another performance of a song, or another cut of it. Its words come at other times.
const TAKE =
  'live (?:at|from|in|on|version|performance|session|concert|acoustic|unplugged|video|clip|\\d{4})|unplugged|acoustic|cover(?:ed)?|remix|mix|mashup|medley|reprise|demo|sped|speed up|slowed|reverb|nightcore|lo-?fi|flip|8d|session|concert|reaction|ver|version|edit|instrumental|karaoke'
const VERSION = word(TAKE)
/** "Hold On - Remastered 2009" and "Stay - Radio Edit" are one title, not two halves. */
const SUFFIX = new RegExp(
  `^(?:live|from|remaster|${TAKE})(?![\\p{L}\\p{N}])|^remastered|^(?:\\S+ ){1,2}(?:remaster(?:ed)?|${TAKE})$`,
  'iu',
)
const COVERED = /歌ってみた|弾き語り|翻唱|カバー|ライブ|커버|라이브|现场/
const SAME_AUDIO = /remaster(ed)?|(choreography|performance|dance)\s+ver(sion|\.)?/gi
// What a search is for rather than who is in it: "New Punjabi Songs 2026".
const TOPIC = word('songs?|pop|music|hits|cover|sped|latest|new|trending|videos?|dance|viral|mix')

const wordsOf = (s: string) => s.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
const strong = (s: string) => wordsOf(s).some((w) => STRONG.test(w))
const loose = (s: string) => wordsOf(s).every((w) => STRONG.test(w) || WEAK.test(w))
/** Whether all of it is about the video. */
const about = (s: string) => strong(s) && loose(s)

const plain = (s: string) =>
  s
    .replace(/^[\s\-–—:,.;|]+|[\s\-–—:,;|]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
/** Takes the words about the video off the end, as in "Asku Laska - 8K Video Song". */
function trimmed(s: string, film = false) {
  // A bracket at the end, like (Telugu), stays
  const [, start, end] = /^(.*?)((?:\s*\u0001\d+\u0002)*)$/s.exec(plain(s)) ?? ['', plain(s), '']
  const words = plain(start).split(' ')
  let n = words.length
  while (n > 1 && loose(words[n - 1])) n--
  const tail = words.slice(n).join(' ')
  return strong(tail) || (film && /^songs?$/i.test(tail))
    ? plain(words.slice(0, n).join(' ')) + end
    : plain(s)
}
const outside = (s: string) => plain(s.replace(/[([][^)\]]*[)\]]?/g, ' ').replace(/[)\]]/g, ' '))
const inside = (s: string) => [...s.matchAll(/[([]([^)\]]+)[)\]]/g)].map((m) => plain(m[1]))
const persons = (s: string) =>
  s
    .split(/\s*(?:[,&/、・+|]|\sx\s|\s(?:and|y|e|und|et|feat|ft|with|by)\.?\s)\s*/)
    .map(plain)
    .filter(Boolean)

/** Whose channel it is: "LuisFonsiVEVO", "Rick Astley - Topic", "Queen Official". */
export function channel(name: string) {
  const own = name.split('|')[0].trim()
  let s = own
    .replace(/\s+-\s+topic$/i, '')
    .replace(/\s*vevo$/i, '')
    .replace(/\s+official(\s+(youtube|channel|music))*$/i, '')
  if (/\Svevo$/i.test(own) && !s.includes(' '))
    s = s.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
  return s.trim() || own
}
/** Whether these are the same people, however their channel is spelled. */
function belongs(part: string, owner: string) {
  const a = key(outside(part)),
    b = key(owner)
  if (a.length < 3 || b.length < 3) return !!a && a === b
  return alike(a, b) > 0.7 || b.includes(a) || a.startsWith(b)
}

// A title in quotes, as in "BTS (방탄소년단) 'Dynamite' Official MV". A plain ' only counts with a space before the first and
// after the last, so that "Guns N' Roses" and "Killin' It" stay whole.
const QUOTED = [
  /[「『《〈]([^」』》〉]+)[」』》〉]/,
  /“([^”]+)”/,
  /‘(.+?)’(?=\s|$)/,
  /(?<=^|\s)"([^"]+)"/,
  /(?<=\S\s*)【([^】]+)】/,
  /(?<=^|\s)'([^']{2,}(?:'\S[^']*)*)'(?=\s|$)/,
]
const DASH = /\s+[-–—]+\s*|\s*[–—]+\s*|(?<=[\p{L}\p{N})\]\u0002])-\s+|\s+:\s+/u

/**
 * The song in the title of a video. artist is the name of its channel.
 * Nobody writes these the same way, so web.credits has every other name that is in it, and web.other what it is if the title
 * came first. A proper title, as a music site gives it, stays as it is.
 */
export function fromWeb(name: string, artist: string): WebSong {
  const owner = channel(artist),
    credits: string[] = [],
    kept: string[] = []
  const show = (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[+i])
  const credit = (...names: string[]) => {
    for (const s of names.map(show))
      for (const n of [...persons(s).map(outside), ...inside(s)])
        if (n && n.length <= longestCredit && !loose(n) && !/^\d+ more$/.test(n)) credits.push(n)
  }

  let text = name
    .replace(/【([^】]*(?:official|video|mv|公式|官方)[^】]*)】/gi, '[$1]')
    .replace(/［/g, '[')
    .replace(/］/g, ']')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/[｜￨]/g, '|')
    .replace(/m\/v(?!\p{L})/giu, 'MV')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200d\ufe0e\ufe0f]/gu, ' ')
  text = text.replace(/^\s*【([^】]+)】\s*(?=\S)/, (_, said: string) => {
    credit(said)
    return ''
  })
  // ( s l o w e d + r e v e r b )
  text = text.replace(/(?<![\p{L}\p{N}])(?:\p{L} ){3,}\p{L}(?![\p{L}\p{N}])/gu, (all) => {
    const joined = all.replace(/ /g, '')
    return VERSION.test(joined) ? joined : all
  })
  // Some use a capital I for a line
  if (/\sI\s+(official|full|video|lyrical)/i.test(text)) text = text.replace(/\sI\s/g, ' | ')
  // Who else is in it
  text = text
    .replace(/[([]\s*(?:feat|ft|featuring|with)\b\.?\s+([^()[\]]+)[)\]]/gi, (all, names: string) => {
      if (strong(names)) return all
      credit(names)
      return ' '
    })
    .replace(/\s(?:feat|ft|featuring)\b\.?\s+((?:(?!\s[-–—]\s)[^()[\]|])+)/gi, (_, names: string) => {
      credit(names)
      return ' '
    })
    .replace(/\s(?:prod\.?|produced)\s+(?:by|von)\s(?:(?!\s[-–—]\s)[^()[\]|])+/gi, ' ')
  // Brackets are put away first, because anything can be in them. What is only about the video is gone for good, but it
  // leaves a mark: what comes after it is about the people in it.
  text = text.replace(/\s*[([]([^()[\]]*)[)\]]/g, (all: string, said: string) => {
    if (strong(said)) {
      if (!VERSION.test(said)) return ' \u0000 '
      const rest = said.split(/\s+/).filter((w) => !strong(w) && !/^music$/i.test(w))
      all = ` (${plain(rest.join(' '))})`
    }
    return `\u0001${kept.push(all) - 1}\u0002`
  })

  const pieces = text
    .split(/\s*\|+\s*|\s+\/\/+\s+/)
    .map(plain)
    .filter((s) => wordsOf(s.replace(/\u0001\d+\u0002/g, '')).length && !about(s))
  const film = pieces.length > 1
  let [head = plain(name), ...others] = pieces,
    song = '',
    by = '',
    guess = false,
    other: WebTitle['other']
  const marked = head.split('\u0000').map(plain).filter(Boolean)
  let [front = '', ...rest] = marked
  let behind = plain(rest.join(' '))
  const about1 = head.includes('\u0000') || trimmed(front, true) !== front
  if (behind && !DASH.test(front) && key(front) === key(owner)) [front, behind] = [`${front} - ${behind}`, '']
  behind = loose(behind) ? '' : trimmed(behind)

  const q = QUOTED.map((r) => r.exec(front)).find((m) => m && wordsOf(m[1]).length && !about(m[1]))
  // "Artist - Title", "Title - Artist", "Film - Song", and sometimes three of them
  const split = (q ? front.slice(0, q.index) : front).split(DASH).filter((s) => wordsOf(s).length)
  const parts: string[] = []
  for (const [i, s] of split.entries()) {
    // Anything after "Video Song" or "MV" is about the people. But a song can be called "Audio".
    if (i && about(s) && !(i === 1 && split.length === 2 && belongs(split[0], owner))) {
      credit(...split.slice(i + 1))
      break
    }
    parts.push(i && about(s) ? s : trimmed(s, film))
  }
  // "Hardy Sandhu: HORNN BLOW Video Song", but "Re: Stacks" is all title
  const colon = !q && parts.length === 1 && (film || about1) && /^(.+?):\s+(\S.*)$/.exec(parts[0])
  if (colon) parts.splice(0, 1, colon[1], colon[2])
  const after = q ? plain(front.slice(q.index + q[0].length)) : ''
  const mine = parts.length > 0 && belongs(parts[0], owner)

  if (q) {
    song = q[1]
    const named = /^by\s+(.+)/i.exec(after)
    by = named ? trimmed(named[1]) : (parts[0] ?? '')
    credit(...parts, after)
  } else if (parts.length > 1 && (mine || !SUFFIX.test(parts[1]))) {
    const names = parts.filter((s, i) => i < 2 || !SUFFIX.test(s)),
      last = names[names.length - 1]
    const several = /[,&]/,
      cast = colon && several.test(last) && !several.test(names[0])
    const reversed = !mine && (/\s:\s/.test(front) || belongs(last, owner) || cast)
    ;[by, song] = reversed ? [last, names[0]] : [names[0], last]
    if (!mine && (!reversed || cast)) {
      other = { name: outside(show(by)), artist: outside(show(song)) }
      guess = true
    }
    credit(...names.slice(1, -1))
  } else {
    song = trimmed(front, film)
    const own = key(owner),
      words = song.split(' ')
    // "ARASHI Five" on ARASHI's own channel
    const n = words.findIndex((_, i) => key(words.slice(0, i + 1).join('')) === own) + 1
    if (own.length > 2 && n > 0 && n < words.length) [by, song] = [owner, words.slice(n).join(' ')]
    else if (behind) by = plain(behind.split(DASH)[0])
    else if (!about1 && film) {
      // The film came first: "Maheshinte Prathikaaram | Idukki Song Video, Fahadh Faasil"
      const at = others.findIndex((s) => {
        const [first = ''] = persons(s)
        return !loose(first.split(' ')[0]) && strong(first) && trimmed(first) !== first
      })
      if (at >= 0) {
        by = song
        song = trimmed(persons(others[at])[0], true)
        credit(...persons(others[at]).slice(1))
        others = others.filter((_, i) => i !== at)
        guess = true
      }
    }
  }
  // Of the names after a film song, the first is mostly its film.
  if (!by && others.length) {
    by = others.find((s) => !TOPIC.test(show(s)) && !/[,&]/.test(s)) ?? ''
    if (others.some((s) => key(s) === key(owner))) by = owner
    guess = true
  }
  credit(by, behind, ...others, owner, ...artist.split('|').slice(1))
  song = plain(show(song)).replace(/^["'“”‘’](.+)["'“”‘’]$/, '$1') || plain(name)
  const another =
    [name, text, ...kept].some((s) => VERSION.test(s.replace(SAME_AUDIO, ''))) ||
    /[([|]\s*live(?!\p{L})/iu.test(name) ||
    COVERED.test(name)
  const who = outside(show(by)) || owner,
    seen = new Set([key(who), key(song), ''])
  return {
    name: song,
    artist: who,
    web: {
      title: plain(name),
      credits: credits.filter((c) => !seen.has(key(c)) && seen.add(key(c))).slice(0, mostCredits),
      ...(other && { other }),
      ...(guess && { guess }),
      ...(another && { version: true }),
    },
  }
}

/** An advert before or in the middle of a video, or a clip. */
export const tooShort = (dur: number) => dur > 0 && dur < shortestSeconds
/** What to make of one: the song before it waits for it to end, like it does in the browser. */
export function meanwhile(
  { from, app }: PlayerState,
  last: PlayerState | null,
  song: CurrentSong | null,
  now = Date.now(),
): PlayerState {
  if (!song || !last || last.from !== from || !sameSong(last, song)) return { state: 'stopped', from, app }
  const since = last.state === 'playing' ? (now - (last.at ?? now)) / 1000 : 0
  return { ...last, state: 'paused', pos: Math.min(song.dur, (last.pos ?? 0) + since), at: now }
}
// Only what no song is called. "Chain Reaction" and "Trailer Trash" are songs.
const TALK =
  /\b(official|theatrical|final|teaser|movie) ([\w']+ )?(trailer|teaser)\b|\b(title|first) (glimpse|look)\b|\bmaking of\b|\btrailer( \d+)?\s*($|[|([])|\b(episode|podcast|ep\.?) ?#?\d+|\bs\d+ ?e\d+\b|\bfull (movie|episode|match|interview)\b|\b(reaction video|first reaction|reacts to|gameplay|walkthrough|tutorial)\b/i
/** Whether this can be a song at all. If it can't, nobody is asked about it. */
export const couldBeSong = ({ name, artist, dur }: { name: string; artist: string; dur: number }) =>
  dur >= shortestSeconds &&
  dur <= longestSeconds &&
  !TALK.test(name) &&
  // A page that doesn't say what it plays goes by its own title and address.
  artist.trim() !== '' &&
  !/^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(artist.trim())
