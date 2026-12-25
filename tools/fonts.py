# uv run --with fonttools --with brotli python3 tools/fonts.py <folder with the downloaded .ttf files> fonts
# Makes the font files the app ships: one weight each, renamed, plus a small extra file per Japanese font
# whose characters are the upright-column forms (long marks, brackets, small kana), because a canvas can't ask for them.
import sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.subset import Subsetter, Options
src, out = sys.argv[1:3]; os.makedirs(out, exist_ok=True)
JOBS = [
    # file, new file, axes, japanese
    ('Bricolage.ttf', 'plain', dict(wght=800, wdth=92, opsz=48), 0), ('ZenKaku.ttf', 'plain-ja', None, 1),
    ('Bagel.ttf', 'round', None, 0), ('MPlusR.ttf', 'round-ja', None, 1),
    ('Fraunces.ttf', 'slow', dict(wght=850, SOFT=100, WONK=0, opsz=72), 0), ('ShipMin.ttf', 'slow-ja', None, 1),
    ('Anybody.ttf', 'loud', dict(wght=900, wdth=82), 0), ('RocknRoll.ttf', 'loud-ja', None, 1),
    ('Rubik.ttf', 'other', dict(wght=900), 0), ('NotoJP.ttf', 'other-ja', dict(wght=900), 1),
]
def keep(font, cps, hint=False):
    o = Options(); o.layout_features = ['kern', 'liga', 'calt', 'ccmp', 'locl', 'mark', 'mkmk', 'palt']; o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]; o.hinting = hint; o.notdef_outline = True
    s = Subsetter(o); s.populate(unicodes=cps); s.subset(font)
for f, name, axes, ja in JOBS:
    font = TTFont(f'{src}/{f}')
    if axes: font = instantiateVariableFont(font, axes)
    if ja and 'GSUB' in font:
        v = TTFont(f'{src}/{f}')
        if axes: v = instantiateVariableFont(v, axes)
        swap, g = {}, v['GSUB'].table
        for fr in g.FeatureList.FeatureRecord:
            if fr.FeatureTag in ('vert', 'vrt2'):
                for li in fr.Feature.LookupListIndex:
                    for st in g.LookupList.Lookup[li].SubTable:
                        st = getattr(st, 'ExtSubTable', st); swap.update({k: x for k, x in getattr(st, 'mapping', {}).items() if k not in swap})
        cps = []
        for t in v['cmap'].tables:
            if not hasattr(t, 'cmap') or not t.isUnicode(): continue
            t.cmap = {c: swap[n] for c, n in t.cmap.items() if n in swap}; cps += t.cmap
        cps = [c for c in set(cps) if c > 0x7f]; keep(v, cps); v.flavor = 'woff2'; v.save(f'{out}/{name}-column.woff2'); print(name, 'column', len(cps))
    cps = [c for c in font.getBestCmap() if not 0xE000 <= c <= 0xF8FF]
    keep(font, cps); font.flavor = 'woff2'; font.save(f'{out}/{name}.woff2'); print(name, len(cps), os.path.getsize(f'{out}/{name}.woff2') // 1024, 'kB')
