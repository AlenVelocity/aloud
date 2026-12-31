# Credits

Aloud ships these typefaces under the [SIL Open Font License 1.1](fonts/OFL.txt).

- [Anton](https://github.com/googlefonts/AntonFont), The Anton Project Authors (2020). Latin, Latin Extended and Vietnamese, with the [font notice](fonts/Anton-OFL.txt).
- [DM Sans](https://github.com/googlefonts/dm-fonts), The DM Sans Project Authors (2014). The Latin and Latin Extended variable fonts come from [Fontsource](https://fontsource.org/fonts/dm-sans).
- [Sofia Sans](https://github.com/lettersoup/Sofia-Sans) and Sofia Sans Extra Condensed, The Sofia Sans Project Authors (2019). Cyrillic and Greek.
- [Noto Sans JP](https://github.com/google/fonts/tree/main/ofl/notosansjp), [KR](https://github.com/google/fonts/tree/main/ofl/notosanskr) and [SC](https://github.com/google/fonts/tree/main/ofl/notosanssc), Adobe (2014–2021). Japanese, Korean and Chinese.
- [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic), [Arabic](https://github.com/notofonts/arabic), [Devanagari](https://github.com/notofonts/devanagari) and [Thai](https://github.com/notofonts/thai) (2022) and [Hebrew](https://github.com/notofonts/hebrew) (2024), The Noto Project Authors.

`tools/fonts.py` cut all but the Latin ones down to one weight and the letters Aloud needs.

Lyrics and their times come from Apple Music’s copy on this computer, and from [LRCLIB](https://lrclib.net) and the people who write them there. Song titles in their own language, and covers that are missing, come from Apple’s public iTunes Search.

Code that ships with Aloud:

- [Electron](https://www.electronjs.org) (MIT)
- [xmldom](https://github.com/xmldom/xmldom) (MIT)
- [BudouX](https://github.com/google/budoux) by Google (Apache 2.0) finds good places to break Japanese, Chinese and Thai lines.
- [kuromoji.js](https://github.com/takuyaa/kuromoji.js) by Takuya Asano (Apache 2.0), with the mecab-ipadic dictionary from the Nara Institute of Science and Technology. Its notice is in `node_modules/kuromoji/NOTICE.md`.
- [Mediabunny](https://github.com/Vanilagy/mediabunny) by Vanilagy ([Mozilla Public License 2.0](https://www.mozilla.org/MPL/2.0/)) puts a clip together as an MP4. It is unchanged, its source is behind that link, and its licence is in `node_modules/mediabunny/LICENSE`.
- [pinyin-pro](https://github.com/zh-lx/pinyin-pro) by zh-lx (MIT)
- [to-jyutping](https://github.com/CanCLID/to-jyutping) by CanCLID (BSD 2-Clause), with words from [rime-cantonese](https://github.com/rime/rime-cantonese) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
- The table of simplified characters from [OpenCC](https://github.com/BYVoid/OpenCC) (Apache 2.0)
- [windows-rs](https://github.com/microsoft/windows-rs) by Microsoft and [serde_json](https://github.com/serde-rs/json) (MIT or Apache 2.0)

The [Apache License 2.0](licenses/Apache-2.0.txt) covers BudouX, kuromoji.js and OpenCC. The [notices for the Windows player](licenses/player-windows.txt) list what is built into it. The packed app also carries Electron’s and Chromium’s own notices.

Aloud itself is under the [MIT licence](LICENSE). Covers and lyrics belong to the people who made them. The icon and everything else on screen are drawn by code, with no generated images. An LLM helped with the code.
