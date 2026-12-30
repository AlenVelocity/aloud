# How Aloud finds the words and decides when to light them

[Guide](README.md) / [Native players](players.md) / Words and timing / [The stage](looks.md)

One line can have three contributors. Apple Music might supply the spelling and the singer, an LRCLIB upload might supply the moment each syllable begins, and a local dictionary might supply a Latin reading. The app keeps these decisions separate. A more detailed clock can improve a line without changing what the listener reads.

An example from [the Apple tests](../test/apple.test.mts) makes the distinction concrete. Apple's line is `one two three` from 9 to 12 seconds. An upload says `One, two, three` and starts its words at 9.2, 9.7 and 10.2. The merged line keeps Apple's lowercase wording, moves its start to 9.2, keeps the end at 12 and gains three word marks. Put the first word at 11 instead and Aloud leaves Apple's line alone. A plausible match in text can still be the wrong occurrence of a repeated phrase.

[Sources](#which-copy-wins) / [Caching](#what-survives-a-restart) / [Formats](#the-three-parsers) / [Selection](#from-a-pile-of-uploads-to-one-performance) / [Timing and voices](#turn-source-times-into-a-lead-and-other-voices) / [Languages](#spell-the-same-performance-in-latin-letters) / [Tradeoffs and tests](#alternatives-and-their-costs)

## Follow a track through the app

| Step | Code | What comes out |
| --- | --- | --- |
| Identify the recording | [`take` in playback.ts](../src/main/playback.ts) and [`songKey`](../src/main/lyrics/index.ts) | A song key, a cancellation signal and a generation number for this playback |
| Resolve the source | [Apple cache reader](../src/main/lyrics/apple.ts), [search and stores](../src/main/lyrics/index.ts) | Timed cues, untimed lines, an instrumental classification or a miss |
| Reconcile uploads | [`choose` and `fitWords`](../src/main/lyrics/choose.ts) | Clean text with as much trustworthy timing as the records support |
| Spell it out | [Reading worker](../src/main/reading/worker.ts) and [reading modes](../src/shared/reading.ts) | Original text, original plus a reading, or a replacement line with aligned times |
| Prepare for drawing | [`put` in app.js](../src/page/app.ts), [`voices` in timing.js](../src/shared/timing.ts) | Lead lines and independently timed secondary vocals, in song seconds |

A timed result has `kind: 'timed'` and a sorted `lines` array. Each line carries `text`, start `t` and `end`. It may also carry `words`, `agent`, `background`, `explicitEnd`, `romaji` and `read`. A word carries `text`, `t`, an optional `end` and sometimes a measured `release`. **The meaning of a word's `end` changes at the drawing boundary.** In the source it describes a time interval. After `voices` it tells the renderer when the highlight has finished travelling across the word. A long vowel can keep glowing after that.

A song-level `sync: 'word'` says that word timing is available somewhere. An individual line may have no usable marks. [The panel](../src/page/panel.ts) reports the source and the overall level of detail. The renderer makes the final decision for each line.

<details>
<summary>Run the opening example locally with Node, without a player or network</summary>

From the repository root, pass this short synthetic example to Node.

```sh
npm run build
node --input-type=module <<'JS'
import { blend } from './.compiled/src/main/lyrics/apple.js'
import { voices } from './.compiled/src/shared/timing.js'

const apple = { kind: 'timed', source: 'apple', timingVersion: 3, sync: 'line',
  lines: [{ text: 'one two three', t: 9, end: 12, explicitEnd: true }] }
const words = ['One,', 'two,', 'three'].map((text, i) => ({
  text, t: 9.2 + i * 0.5, end: 9.6 + i * 0.5, release: 9.6 + i * 0.5
}))
const merged = blend(apple, { kind: 'timed', lines: [{ words, end: 11 }] })
console.table(voices(merged, 20).lines[0].words)
JS
```

The first word starts at 9.2, finishes filling at roughly 9.416 and releases at 9.6. Change the donor start from 9.2 to 11 and move its ends forward by the same amount. The line loses its marks because the donor arrives too late.

</details>

## Which copy wins

[The main process](../src/main/playback.ts) checks three stores inside Electron's `userData` directory, then Apple Music's files, then the network. A hit can be displayed while a better copy is still being checked.

1. **A version chosen by hand.** It is saved in `picked/` and nothing that is found later replaces it. Choosing Aloud's pick, or a file, removes it.
2. **Imported TTML.** A user-selected file is parsed once and saved as JSON in `imported/`. It comes before anything found. Undo removes this parsed copy and restarts resolution. The chosen file stays in place. If somebody turns the file down for Aloud's pick, the copy stays with an `unused` mark, so it can be chosen again.
3. **Aloud's cache.** `lyrics/` holds previous results. A cached Apple sheet ends the lyric search, with [one exception for older blends](#what-survives-a-restart). Other cached results appear immediately and still get an Apple check.
4. **Apple Music's local cache.** A matching sheet wins. If Aloud already has a timed copy, it tries to borrow matching words from it. If there was no Aloud cache hit and the new Apple sheet has only line times, the network gets a chance to add detail. A fresh Apple sheet already containing multiword timing needs no such request.
5. **LRCLIB.** On a miss, the app waits 350 ms before beginning the online lyric search, so a quick skip can avoid it. When Apple had no sheet, the app also retries the local scan after successive waits of 2.5, 5, 12 and 30 seconds. Those waits accumulate. Apple Music may write its copy after playback starts. If it arrives first, a later network result can still lend it word timings. A song that another player is playing gets the first look and no retries, because nothing new will be written for it.

`take` increments `playbackGeneration` and aborts the previous job. Fetches see that signal. File reads and dictionary work can still complete, so the app checks the generation before publishing and compares the current lyrics object when a delayed reading returns. The distinction matters when someone skips away and back to the same song key. An old request can belong to the right recording and the wrong playback.

**Network boundary.** The Apple cache scan only reads local files. The lyric search can send title and artist variants to LRCLIB and Apple's public catalogue, then request records by ID. The artwork search runs separately and may contact Apple even when the lyrics came from a file. Local pronunciation work needs no service. These paths never derive word boundaries from captured audio.

### The other versions

Aloud's pick can combine several uploads. [The version search](../src/main/lyrics/versions.ts) keeps them apart, for somebody who wants to choose. It runs only when the versions view asks for it, with the same requests as an ordinary search.

- Uploads count as the same version if at least 94% of their lines pair up, the wording is at least 97% alike, the usual offset is at most 0.15 s and nine in ten lines stay within 0.25 s of that offset. One with word times stands in for the ones without.
- The version with the most copies comes first, after Aloud's pick and an imported file. Nine is the limit, and the one in use is never cut.
- `difference` in [choose.ts](../src/main/lyrics/choose.ts) supplies those numbers and the ones behind the captions. For an upload of another cut, where hardly any lines pair up nearby, it measures the offset on lines that occur once in both.
- Words without times are offered only when no version has them.

### What the Apple scan actually trusts

[`makeApple`](../src/main/lyrics/apple.ts) accepts an alternate root through `ALOUD_APPLE` in the main process. It uses the host platform's layout by default.

| Platform | Default root | Enumeration |
| --- | --- | --- |
| macOS | `~/Library/Caches/com.apple.Music/fsCachedData` | Regular files directly inside the directory |
| Windows | `%LOCALAPPDATA%/Packages/AppleInc.AppleMusicWin_nzyj5cx40ttqa/AC/INetCache` | JSON files one directory down, skipping names beginning with `profile`, `badging-map` or `recommendations` |

A scan drops vanished paths, stats current files and skips unchanged modification times. It skips files over 3,000,000 bytes and checks for a leading opening brace and song or lyric markers before parsing. The iterative object walk collects song metadata, nested `syllable-lyrics` relationships and standalone entries whose type ends in `lyrics`. It takes the first string from `ttmlLocalizations` or the fallback `ttml` field and expects it to start with `<tt`. The persistent in-memory index keeps song descriptions, sheet IDs, durations and modification times. It reopens a matching file for the XML. A half-written file that fails to parse can be tried on the next scan.

For a named recording the duration must be present and within 1.6 seconds. The title must match after normalization, after removing annotations, or with similarity above 0.85. The artist can match by containment, similarity above 0.45 or a listed collaborator. An exact normalized title with duration error below 0.15 seconds lets the artist use a different script. Sheet IDs link a song description in one file to words in another. Newer matching sheets are tried first.

When no ID matches, the reader considers unnamed sheets modified from four seconds before this playback began onward, with duration error below 1.2 seconds. Exactly one distinct eligible ID must remain. Two plausible IDs mean a miss. This helps on Windows where Music can write the words separately. It also explains why a cache full of similarly sized entries cannot be searched by duration alone.

The index can provide an `audioLocale` clue even when no sheet works. A sheet marked `itunes:timing="None"` is ignored. The file layout, byte checks and expected JSON fields are conventions observed in Music's cache. A new layout, leading whitespace or different serialization can defeat the scan. The online route still works independently.

### How online search broadens

[`find` and `fetchLyrics`](../src/main/lyrics/index.ts) start a US iTunes catalogue query alongside two to four LRCLIB searches. They try structured title and artist fields, a free-text query, a title stripped of annotations when different, and a second credited artist when present. The first batch uses `Promise.allSettled` so one failed query can leave useful results. The catalogue returns up to 12 candidates and the app keeps durations within a strict 2.5 seconds.

LRCLIB records are deduplicated by ID. The normal duration tolerance is 2.6 seconds. A credited name must contain or be contained in the returned artist key, or score above 0.6 in similarity. A title explicitly labelled instrumental, karaoke, off vocal or an `inst` variant short-circuits `fetchLyrics` to `none`. A provider's instrumental flag can separately produce `instrumental` after unsuccessful text selection.

Fewer than two synchronized records, or only likely romanizations, count as weak evidence. When the records cannot settle the script, the code may search again with a version label and wait up to four seconds for the already running catalogue request. Genre hints select Korea, Japan, Hong Kong, Taiwan, Russia, Thailand, the UAE, Israel or Greece. A lookup by track ID or another catalogue search can reveal a local title. With weak evidence and no shop hint, the fallback shop is Japan. Up to two alternate titles feed further LRCLIB searches. The final title-only attempt drops the artist requirement but requires equal normalized bare titles, a search title longer than five code units and duration error below 1.2 seconds.

After language filtering, the nearest 24 synchronized records by duration survive. Up to seven advertising `hasWordSync` get individual `/api/get/{id}` requests for `lyricsfile`. The selector can still use ordinary LRC if these fail. If no timed result survives, the first eligible language-matched record with more than 20 trimmed characters of plain lyrics can supply `untimed` text. [The Lyrics layout](../src/stage/focus/lines.ts) can display that text for manual reading. It has no moving cue schedule.

The HTTP helper uses `aloud/0.1` as its user agent and a nine-second timeout per attempt. A 404 returns a miss. The default allows two retries with 400 and 800 ms waits. Catalogue and detailed word requests allow one retry. Exhausted requests can raise `Offline`, including persistent server or JSON errors. For an uncached song the outer loop waits 4 seconds, multiplies by 1.6 each time and caps at 60 seconds while the playback remains current. A temporary failure can produce a transient status without writing a three-day negative result.

### A video is not a record

For a song in a browser, [the title is taken apart first](players.md#a-song-in-the-title-of-a-video), and the search is wider. It asks again under each of up to six credits, under one half of a title in two scripts, and with the title as it was. In return a record has to match by name, not only by singer: `named` wants the title and one of the people.

Records of the same length still come first. If there are none, the biggest group of uploads that agree on another length is used, up to 75 s or 40% away. The result then carries `length`, which is how the page knows to say that the words are for another cut. A live version, a cover or a slowed one never gets times from the record, only its words.

If the title left open who sings, `as` has the name most records agree on, and the page shows that one.

### What survives a restart

Both [stores](../src/main/lyrics/index.ts) use the first 16 hexadecimal characters of SHA-1 over `key(name) | key(artist) | round(duration)`, joined with literal pipes and no surrounding spaces. The album is absent. Two editions with the same normalized identity and rounded duration share overrides, and a duration crossing a rounding boundary can produce another key. The filename hides punctuation and path separators. The JSON contents are readable on disk.

Each write puts a timestamp and `format: 4` into a sibling `.part` file and renames it. Missing or unparsable entries are misses. The current store has no lyric count or size eviction policy. Three separate rules govern reuse.

- **File compatibility.** Format 3 is still accepted for imports, Apple results and timed records whose script is neither Japanese nor Chinese. The migration targets a selection bug that allowed a Japanese copy to displace the original. [The language tests](../test/languages.test.mts) exercise the exception.
- **Expiry.** Untimed, instrumental and empty results expire after three days. Timed results remain readable. Imports and Apple entries skip the regular community refresh.
- **Quality refresh.** For timed community records, `timingVersion: 2` permits 14 days before the next check. Older timing is eligible immediately unless checked in the previous day. A replacement must still be timed, cover at least as many lines with multiple words and include normalized matches for at least 70% of the cached lines. A weaker timed result records `checked` on the old copy. An abort or untimed response leaves it alone. The overlap check uses a set, so repeated choruses count repeatedly and order is irrelevant.

Apple timing version 2 saved native word timings and blends under the same label. A blend could mistake the next start for a measured release. Aloud shows the cached copy immediately and checks possible blends against the local Apple sheet. Only a line-timed sheet needs another community lookup. If the words, starts and word boundaries match, Aloud updates the releases and saves Apple timing version 3. Missing or mismatched sources leave the old copy in place.

## The three parsers

### LRC and enhanced LRC

[`readLrc`](../src/main/lyrics/parse.ts) expands multiple bracket timestamps on one row into repeated cues, sorts them, removes recognized credit prefixes and treats an empty timed row as a closing boundary. A positive millisecond offset moves subsequent timestamps earlier, clamped to zero. A line with one bracket timestamp can also contain increasing angle-bracket marks starting before any nonblank text.

```text
[offset:100]
[00:01]<00:01>A <00:01.5>B<00:02>
[00:03]C
[00:04]D
```

The first line begins at 0.9 s. B begins at 1.4 s and the empty marker closes the phrase at 1.9 s. There is no measured release for B. That difference matters when drawing held notes. Invalid inline timing can fall back to the bracketed line. This exact case runs in [the vocal tests](../test/vocals.test.mts).

### LRCLIB word files

[`readWords`](../src/main/lyrics/parse.ts) reads a narrow YAML-like shape. It looks for a top-level `lines` section, uses the indentation of `- text` to distinguish a row from its words, handles quoted scalars and converts integer `start_ms` and `end_ms` to seconds. A word end also becomes its `release`. Blank or untimed pieces and recognized credit lines drop out. The small parser avoids a general YAML dependency, at the cost of reliance on field order, indentation and scalar syntax.

### TTML, including Apple and imported files

[`readTTML`](../src/main/lyrics/ttml.ts) uses `@xmldom/xmldom`. The import dialog caps files at 2,000,000 bytes. The parser separately limits input length to 2,000,000 JavaScript string units, rejects DTD and entity declarations, throws on XML errors and expects a `tt` root. It extracts data from paragraphs and spans. The renderer never receives XML to execute.

- Times can be bare seconds, seconds with `s`, milliseconds with `ms`, or two- and three-field clock times. A duration can supply an end given a start. Times are absolute. Frame counts, relative nested timelines and TTML styling are outside this parser.
- Text and CDATA accumulate, and a line break becomes a space. An inner timed span takes precedence over a wrapping span to avoid counting a syllable twice. A paragraph can inherit its interval from its first and last timed pieces. A backing span can fall back to its enclosing interval.
- `ttm:role="x-bg"` creates a separate cue. Lead agents declared as groups become `all`. Inline `x-roman` supplies a reading. The parser skips `x-translation` and `x-romanization`. In the head, the first transliteration tagged `-Latn` maps `text[for]` to a paragraph's `itunes:key`. It can supply separate timed readings for lead and backing voices when an inline reading is absent.
- Cue traversal rejects nesting deeper than 24, lines longer than 1,000 units and nonpositive or missing intervals. There must be a lead, at most 3,000 lines, no starts at or beyond the song duration and no ends more than three seconds past it. A different song of similar length can still pass. Local imports have no title fingerprint check.

The parser returns `local: true` for imports. [Apple's adapter](../src/main/lyrics/apple.ts) repackages the parsed lines with `source: 'apple'`, marks ends explicit, and classifies a sheet as word-synced if any line has multiple words. That distinction lets Undo apply solely to the user's own file.

## From a pile of uploads to one performance

### Keep the spelling, compare a simpler string

[`tidy`](../src/shared/text.ts) applies NFC, straightens selected quotation marks, removes invisible controls and music-note decorations and collapses whitespace. It repairs selected Cyrillic lookalikes within tokens containing ASCII letters while leaving fully Cyrillic words alone. `key` goes further with compatibility normalization, lowercase and removal of everything except Unicode letters and numbers. This discards spacing, punctuation and some combining marks. Two texts can share a key while deserving different typography. Aloud keeps the original cleaned text for display.

`alike` compares multisets of adjacent two-unit substrings using the Dice coefficient. For example, `moon` and `moons` share three pairs out of three and four, giving 6/7. Repeated pairs can only be matched as many times as they occur. This is cheap and tolerates punctuation and edits after keying, but a high score cannot identify a recording. Other helpers in the same file include a 32-bit FNV-1a-style hash for grouping and deterministic visual seeds, and a median that averages the middle pair for even samples.

### Pick the script before counting votes

[`scriptIn` and `scriptOf`](../src/shared/script.ts) classify writing systems. Kana wins, then a fixed priority list of scripts, then Han alone counts as Chinese. Latin-only text returns `null` at line level. If kana-bearing lines make up at least 10% of the Japanese-plus-Han lines, the song classifier folds Han-only lines into Japanese. A script needs at least three lines or all lines of a shorter song, and at least 8% of the total. Otherwise the song defaults to `latn`. The runner-up share helps detect mixed versions. A bilingual line gets one vote, regardless of how many characters appear in each script.

[`original`](../src/main/lyrics/choose.ts) first uses an explicit version in the playing title, then a non-Latin audio-locale clue. If that script is missing, it keeps only plausible ordinary Latin text, potentially leaving nothing. Without that strong clue it prefers records without their own version label when available. A non-Latin candidate gets its fraction of non-Latin records plus up to 2 points for the title script, 0.5 for the artist and 0.6 for the home shop. Han-only titles or credits give Japanese half credit.

A matching title script can settle the choice. Otherwise the winning script must reach 25% of its own count plus plausible Latin records, lowered to 15% for a matching shop or raised to 50% for Latin audio. To avoid treating a transcription as an English translation, the code checks samples of at least 12 Latin words. Japanese-like syllable patterns must account for over 82%, or Korean-like clusters such as `eo`, `eu` or `ae` for over 30%, with fewer than 5% common English words in either test. These are spelling heuristics. Two languages using the same alphabet remain difficult to distinguish.

[One regression case](../test/languages.test.mts) uses nine Japanese uploads and four Korean uploads. A Korean shop hint gives Korean roughly `4/13 + 0.6 = 0.91` against Japanese `9/13 = 0.69`. An explicit Japanese version in the playing title instead selects Japanese directly. Resolving this first stops a carefully timed translation from winning on timing alone.

### Pick a base line track, then correct its clock

[`choose`](../src/main/lyrics/choose.ts) requires at least three parsed rows per candidate and drops rows with empty keys. It saves useful word tracks before collapsing duplicate line uploads. A duplicate fingerprint hashes the sequence of normalized text and starts rounded to tenths. The first 14 distinct fingerprints enter pairwise comparison.

1. Pair lines in order. For each line take the nearest unused later-in-sequence match less than eight seconds away. Keys must be equal or both at least four units long with similarity of at least 0.72. Agreement is twice the pair count divided by the two line counts added together.
2. Compute mean agreement against the others, weighted by the square root of their copy counts. A lone candidate starts at 0.6. Add 0.04 per copy up to four copies. Deduct 0.08 per second of duration error up to three seconds, 0.3 when a second script exceeds 25%, and 0.35 for suspicious labels such as covers, translations or speed changes.
3. Keep records agreeing with the winner above 0.5. With at least three in this group, a winning line needs support from at least a quarter of the other records. Apply that pruning only if at least 70% of the winner's lines survive.
4. Pool starts per matched line, one per distinct record. With at least three starts, a strict majority within 200 ms of the median can establish a new center. Correct individual differences of at least 400 ms. For smaller errors, apply the median whole-track drift only when its absolute value exceeds 150 ms. Reject moves below zero or across an original neighbor. Shift ends, embedded words and releases by the same amount.

**Why copies matter less than independent timings.** In [the timing regression](../test/lyrics-cache.test.mts), two copies put a line at 8.10 and one independent record puts it at 7.00. There are only two distinct votes, so 8.10 stays. Add a fourth upload at 7.12. The independent times are now 7.00, 7.12 and 8.10. Two agree around the median, and their midpoint is 7.06. The line's original 9.10 end shifts with it to 8.06. Neighboring starts remain at 11 and 15.

### Borrow only the word boundaries that fit

`realWords` screens detailed LRCLIB word files for mechanical spacing. For each line of at least four words, it divides successive start differences by the preceding word length and measures the coefficient of variation. More than three qualifying lines and a median coefficient above 0.2 are required. This can reject genuinely regular performances and short songs. Inline enhanced LRC and Apple TTML have separate paths.

`fitWords` flattens timed pieces and scans forward for the next clean line near its cue, starting within roughly three seconds and accumulating less than 25 seconds of pieces. It compares concatenated keys to tolerate different word breaks. Similarity must reach 0.86, with a length difference of at most one unit or 12%, whichever is larger. Each second of distance costs 0.1 in match ranking. A selected span is consumed in order. That makes repeated hooks tractable, although a greedy early choice can steal a later match.

`spread` transfers those starts onto the displayed wording. Exact Han or kana matches and finer syllable splits are cut back out of the displayed string, preserving punctuation. Equal word counts can align by individual similarity. An exact match with different boundaries must still supply a measured start for each needed display word. A missing boundary can cost the entire fit.

In a raw word file, an explicit word end can supply a missing release. In finished lyrics, `end` may come from the next start or a line estimate, so only `release` carries evidence of a hold into an Apple blend. A measured release stays valid even if it coincides with the next start.

A candidate needs at least 50% fitted lines and an absolute median offset below 600 ms. Ranking rewards coverage and measured releases and penalizes offset. Even on the winning track, a start at least 600 ms away from a center supported by two close votes is withheld. If no detailed file fits well enough, an alternate can bring its own wording if at least a quarter of the base lines match within 600 ms and it has at least 70% as many lines. The result's `from`, `words`, `records` and `agree` fields describe the base ID, optional timing donor ID, distinct candidate count and rounded agreement.

[`blend` for Apple](../src/main/lyrics/apple.ts) uses the same alignment routine with tighter rules. It skips sheets already classified as word-synced, ignores backing lines, accepts start differences up to 700 ms and bounds word starts by the Apple end, with up to 600 ms of extra room before the next line. It keeps Apple's spelling and extends the end if needed to give the final start at least 100 ms. The stored source still reads Apple Music.

## Turn source times into a lead and other voices

At the end of community selection, `finish` rounds line times to milliseconds and retains valid explicit ends. Otherwise it estimates a span of at least 1.4 seconds using normalized length times 0.32 seconds for Japanese or Chinese, 0.24 for Korean and 0.13 elsewhere. It allows at least 250 ms beyond the last word start where possible, capped at the next distinct line start or track duration. It can fill a missing word interval from the following onset without asserting that a vowel lasted that long.

[`voices`](../src/shared/timing.ts) then prepares a copy for presentation. Its checks explain why the panel can say “word by word” while one line lights all at once.

- Every line gets at least 80 ms. Legacy nonlocal results without a timing version get special handling for older synthetic 200 ms tails and short, independently ending intervals.
- A single mark without a release is too little information. Invalid, out-of-order or excessively late starts can discard every mark on the line. The late check compares the start to the fraction of text already sung when the previous word has no release. A delay exceeding the larger of 400 ms and 23.5% of the line span triggers the fallback. The proportion is a rejection test, never a source of new word times.
- A measured release is capped at the next onset or line end. The travelling fill lasts at most `120 ms + min(220 ms, 32 ms × normalized word length)`, also limited by that boundary and any earlier release. A four-letter word beginning at 1.0 s can finish filling at 1.248 s while its measured hold persists until 2.6 s. [The focus layout](../src/stage/focus/lines.ts) maps that fill onto actual row widths.

Separate vocals come from two places. First, `parts` detects parenthesized text, including full-width brackets. It excludes repeat counts and kana pronunciation hints immediately after Han. A fully bracketed line stays a line marked `aside`. An inline aside becomes a `before` or `answer` cue with at least 600 ms on screen. The split assigns timed words by normalized lengths. A word crossing the bracket boundary invalidates that assignment. With no usable marks, the split estimates when each **part** starts by its share of the line. For example, in `One two (three four)` with the third word timed at 2.6, the lead ends at 2.6 and the answer starts there.

Second, an explicit background flag, a simultaneous start, or substantial containment in the previous lead can make a cue an `under` vocal. Containment needs over 80 ms of overlap and over 55% of the incoming duration, with local lyrics or an explicit previous end. A brief overlap remains a new lead. Equal-start duplicates with the same key are suppressed. Agent IDs become singer numbers in first-appearance order, with `all` preserved. The sorted vocals refer back to leads by index. [Kinetic scoring](../src/stage/kinetic/score.ts) can subsequently attach short runs of aside lines to an earlier lead.

The same module's `titleParts` handles another use of brackets. It separates trailing edition notes, paired dashes, tildes and recognized suffixes for the title and credits. A bare `A - B` or `(Untitled)` stays intact. Search normalization and display title parsing solve different problems.

## Spell the same performance in Latin letters

[`addMissingReadings`](../src/main/playback.ts) skips work when the mode is off. It requests lines lacking a structured reading if they contain a detected script and either lack a reading string or have word timings to align. It preserves an existing `romaji` string when adding generated ranges. When initially publishing lyrics, the app lets the worker run for up to 60 ms in the ordinary path or 1.5 seconds in Only mode before sending what it has. A late successful result can trigger a second update.

[`spellOut`](../src/main/reading/index.ts) sends the worker the line strings, a language hint and a request ID. A map resolves the right promise on reply. A worker error rejects outstanding jobs. The worker and timer are unreferenced so they do not keep the app open. A new request resets the two-minute termination timer, releasing dictionaries with the worker. [The worker](../src/main/reading/worker.ts) memoizes dictionary initialization promises. A kana-bearing line can request Japanese independently of its song. A Han-only line follows Japanese, Mandarin or Cantonese context where available, otherwise it uses Chinese.

| Writing | What the implementation does | Example |
| --- | --- | --- |
| [Japanese](../src/main/reading/ja.ts) | Kuromoji tokenizes the phrase. A table overrides readings common in songs. Particles, auxiliary endings, small kana, doubled consonants and prolonged vowels get specific treatment. Explicit kana in parentheses after Han can supply the pronunciation directly. | `今日は駅まで歩いた` → `kyou wa eki made aruita` |
| [Korean](../src/main/reading/ko.ts) | Offsets from U+AC00 decompose each Hangul block into one of 19 initials, 21 vowels and 28 final states. A carry between syllables models liaison, aspiration, nasalization and liquid changes. | `한국말` → `hangungmal`, `같이` → `gachi` |
| [Mandarin](../src/main/reading/read.ts) | A bundled [OpenCC-derived character map](../src/main/reading/simplified.ts) simplifies dictionary input. `pinyin-pro` gets the whole phrase for context. Chinese word boundaries from `Intl.Segmenter` decide which toned syllables join. Vowel-initial syllables can need an apostrophe. | `今日` → `jīnrì`, `重新開始` → `chóngxīn kāishǐ` |
| [Cantonese](../src/main/reading/index.ts) | A `yue` hint or characteristic characters on more than one line select `to-jyutping`. The worker strips tone digits and spaces syllables individually. | `我哋今日去` → `ngo dei gam jat heoi` |
| [Cyrillic](../src/main/reading/letters.ts) | Whole-song letter counts choose Russian, Ukrainian, Belarusian, Bulgarian, Serbian or Kazakh tables. Russian and Belarusian е can gain an initial y. Short samples can choose the wrong table. | `Стефанія` → `Stefaniya` with the Ukrainian table |
| [Greek](../src/main/reading/letters.ts) | Decomposition preserves vowel separations before accent removal. Pairs and neighboring consonants change the reading of αυ, ευ, ηυ and μπ. | `ευχαριστώ` → `efcharisto` |
| [Indic scripts](../src/main/reading/indic.ts) | Shared block offsets serve Devanagari, Bengali, Gurmukhi, Gujarati, Tamil, Telugu, Kannada and Malayalam. Units track consonant, vowel, whether it was written, and tail. Rules handle vowel signs, virama, nukta, nasals, digits and regional schwa deletion. | `प्यार` → `pyaar`, `ഞാൻ` → `njaan`, `കാറ്റ്` → `kaattu` |

The Malayalam spellings are a documented choice. [Commit 63abc95](https://github.com/AlenVelocity/aloud/commit/63abc95) specifically moved toward everyday typing, including final `u` after a cut vowel and contextual consonant changes. These outputs are practical reading aids. Names, stylized singing and ambiguous characters can defeat any of the tables.

**Recognizing a script and generating a reading are separate capabilities.** [The script utilities](../src/shared/script.ts) additionally recognize Arabic, Hebrew, Thai, Sinhala, Lao, Khmer, Myanmar, Georgian, Armenian, Ethiopic and Tibetan. No general local transliterator is registered for those scripts. A supplied reading can still enable the control. Unsupported remnants in a generated line can cause [`read`](../src/main/reading/read.ts) to return `null`. Separate flags identify right-to-left, joined and unspaced writing, and Vietnamese marks. [Desktop type setup](../src/page/type-setup.ts) uses these clues for fonts and BudouX phrase breaks. Breaking a line for layout does not tell the worker how to pronounce it.

### Why Only mode can highlight two words at once

[`inMode` and `spelled`](../src/shared/reading.ts) distinguish three representations. Off keeps the original and hides the reading. Both retains the original and the reading string. Only replaces the text where a reading is available. A supplied string alone loses word marks because their positions are unknown. A supplied list of timed `{text, t, end}` objects carries its own clock. A generated reading uses tuples of `[text, from, to, joined?]` in the original JavaScript string's UTF-16 offsets. The optional fourth field suppresses a space before a syllable.

Take the [alignment fixture](../test/languages.test.mts) `今日は駅まで`. The first two timed pieces are `今` at 1.0–1.2 s and `日は` at 1.2–1.6 s. The reading splits as `kyou` for `今日` and `wa` for `は`. Neither split agrees with the other. The code consumes overlapping ranges on both sides until they reach a common boundary. It emits one highlight for `kyou wa` at 1.0–1.6 s. Conversely, `朋友` can appear as the joined spelling `péngyou` while keeping two independent timed syllables. The display can change length dramatically without changing the song clock.

## Alternatives and their costs

These are engineering alternatives inferred from the implementation, with no assumption that they were previously tried.

| Change | What it would improve | What it would cost |
| --- | --- | --- |
| Pick the nearest-duration upload | Fewer searches and a simpler explanation of provenance | One bad timestamp, translation or duplicated version could determine the whole result |
| Replace greedy pairing with sequence alignment | Repeated hooks and omitted verses could be evaluated globally | More work per pair of records, a gap penalty to tune and a larger test corpus |
| Derive syllables from audio with a local alignment model | Potential timing on recordings with only plain text | A model, language coverage, audio access and processing latency on both platforms |
| Save generated readings alongside every cache entry | Faster repeated cold starts for dictionary-heavy songs | Additional data and invalidation when a pronunciation table or dictionary changes |
| Use an indexed database for all scores | Better inspection of duplicates, bulk cleanup and migration queries | Schema and migration machinery for a workload usually fetching a single known key |

The most useful debugging question is where detail disappeared. For the wrong language, inspect the clues and `original` before tweaking timing. For the right line at the wrong time, compare the distinct votes, donor fit and cached timing version. For a line that lights together, inspect `voices` and then the row marks. For a problem exclusive to Only mode, inspect the original ranges and the output of `spelled`.

Run the offline fixtures from the repository root with `npm run build && node --test .compiled/test/apple.test.mjs .compiled/test/lyrics-cache.test.mjs .compiled/test/languages.test.mjs .compiled/test/vocals.test.mjs`. They cover synthetic cache layouts, timing correction, parsing, voices, real local dictionaries and reading alignment. They do not exercise live service availability or a particular user's Music cache. [The optional library tool](../tools/lyrics.mts) calls the online resolver directly for JSON rows of `[name, artist, album, durationSeconds]`. Extra arguments filter by title or artist substring. It prints identifiers and timing statistics without printing lyric lines, and bypasses the desktop's import and Apple-file precedence.

[Continue with the stage and every look](looks.md) / [Guide](README.md)
