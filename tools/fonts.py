# uv run --with fonttools --with brotli python3 tools/fonts.py <folder with the downloaded .ttf files> fonts
# Makes the faces for everything that isn't plain Latin. The Latin files are unmodified Fontsource woff2s.
# The .ttf files are the variable fonts from github.com/google/fonts, named as below.
import sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.subset import Subsetter, Options
src, out = sys.argv[1:3]; only = sys.argv[3:]; os.makedirs(out, exist_ok=True)

def coded(c, *names):
    for n in names:
        try: return bool(chr(c).encode(n))
        except UnicodeEncodeError: pass
    return False
# Every character in daily use in Beijing, Taipei and Hong Kong, not all thirty thousand.
chinese = lambda c: c < 0x3400 or c >= 0xF900 or coded(c, 'gb2312') or coded(c, 'big5') and chr(c).encode('big5')[0] < 0xC9 or chr(c) in '嘅咗哋喺冇嚟啲嗰佢唔咁乜嘢啱咩噉嗌攞瞓嘥啩喐嘞咪嗱'
hangul = lambda c: c < 0x3400 or 0xAC00 <= c <= 0xD7A3 or c >= 0xFF00
# Vietnamese, pinyin and the rarer Cyrillic letters, which DM Sans and Sofia don't have.
marked = lambda c: c < 0x250 or 0x300 <= c < 0x370 or 0x400 <= c < 0x530 or 0x1E00 <= c < 0x1F00 or 0x2000 <= c < 0x20D0
vietnamese = lambda c: 0x1E00 <= c < 0x1F00 or 0x300 <= c < 0x340 or c == 0x20AB
wide = dict(wdth=100, wght=700)
JOBS = [
    ('NotoSansJP.ttf', 'noto-jp', dict(wght=650), None), ('NotoSansKR.ttf', 'noto-kr', dict(wght=700), hangul), ('NotoSansSC.ttf', 'noto-sc', dict(wght=700), chinese),
    ('NotoSansArabic.ttf', 'noto-arabic', wide, None), ('NotoSansHebrew.ttf', 'noto-hebrew', wide, None), ('NotoSansThai.ttf', 'noto-thai', wide, None), ('NotoSansDevanagari.ttf', 'noto-devanagari', wide, None),
    ('NotoSans.ttf', 'noto', dict(wdth=100, wght=(400, 900)), marked), ('Anton.ttf', 'anton-vi', None, vietnamese),
    ('SofiaSans.ttf', 'sofia', None, None), ('SofiaSansExtraCondensed.ttf', 'sofia-tall', dict(wght=950), None),
]
for f, name, axes, want in JOBS:
    if only and name not in only: continue
    font = TTFont(f'{src}/{f}')
    # Scripts whose letters join need all of their rules. The rest only need the everyday ones.
    o = Options(); o.layout_features = ['*'] if name in ('noto-arabic', 'noto-devanagari', 'noto-thai', 'noto-hebrew') else ['kern', 'liga', 'calt', 'ccmp', 'locl', 'mark', 'mkmk', 'tnum']; o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]; o.hinting = False; o.notdef_outline = True
    s = Subsetter(o); s.populate(unicodes=[c for c in font.getBestCmap() if not 0xE000 <= c <= 0xF8FF and (not want or want(c))]); s.subset(font)
    if axes: font = instantiateVariableFont(font, axes)
    font.flavor = 'woff2'; font.save(f'{out}/{name}.woff2'); print(name, len(font.getBestCmap()), os.path.getsize(f'{out}/{name}.woff2') // 1024, 'kB')
