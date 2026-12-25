# uv run --with fonttools --with brotli python3 tools/fonts.py <folder with the downloaded .ttf files> fonts
# Makes the two font files the app ships: one weight each, without what the app never uses.
import sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.subset import Subsetter, Options
src, out = sys.argv[1:3]; os.makedirs(out, exist_ok=True)
JOBS = [('Newsreader.ttf', 'words', dict(wght=440, opsz=72)), ('ZenOldMincho-Medium.ttf', 'words-ja', None)]
for f, name, axes in JOBS:
    font = TTFont(f'{src}/{f}')
    if axes: font = instantiateVariableFont(font, axes)
    o = Options(); o.layout_features = ['kern', 'liga', 'calt', 'ccmp', 'locl', 'mark', 'mkmk', 'tnum']; o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]; o.hinting = False; o.notdef_outline = True
    s = Subsetter(o); s.populate(unicodes=[c for c in font.getBestCmap() if not 0xE000 <= c <= 0xF8FF]); s.subset(font)
    font.flavor = 'woff2'; font.save(f'{out}/{name}.woff2'); print(name, os.path.getsize(f'{out}/{name}.woff2') // 1024, 'kB')
