"""One picture with every part the opening needs, and where each part goes.
python brand/crowd/opening.py <flat.json>   writes web/public/opening.webp and web/src/landing/opening-data.ts"""
import io, json, pathlib, re, sys
import flat as F
from PIL import Image
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parents[2]; ALL = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")); F.ALL[:] = ALL
SRC = (R / "brand/logo/hut-source.svg").read_text(encoding="utf-8"); INK = "#2c2430"
groups = re.findall(r'<g transform="translate\(([\d.]+) ([\d.]+)\) rotate\([\d.-]+\) scale\(([\d.]+)\) translate\(-100 -95\)">(.*?)</g>(?=<g transform="translate\([\d.]+ [\d.]+\) rotate|$)', re.search(r'transform="translate\(512 512\)[^>]*>(.*)</g></svg>', SRC, re.S).group(1), re.S)
by = {f["face"]: f for f in ALL}; mark = [(float(x), float(y), by[g]) for x, y, k, g in groups]; assert len(mark) == 8, len(mark)
p = F.Pick(77); others = [p(["sprout"], None), p(["curls"], None), p(["phones"], None), p(["hard"], None), p(["bun"], None), p(["goggles"], None), p(["straw"], None), p(["pot"], (F.TEAL, F.BLUE)), p(["bucket"], (F.PINK, F.VIOLET)), p(["beanie"], (F.ORANGE, F.LIME))]
# the word, laid out again with the same people as in the picture
text = "Hutahut"; w8 = F.Pick(8); col = sum(len(F.GLYPH[c][0]) for c in text) + .75 * (len(text) - 1); lay = []; x = .5; cc = [(F.RED,), (F.ORANGE,), (F.GREEN,), (F.PINK,), (F.TEAL,), (F.VIOLET,), (F.BLUE,)]
for n, c in enumerate(text):
    for j, row in enumerate(F.GLYPH[c]):
        for i, q in enumerate(row):
            if q == "X": lay.append((j, x + i, .62 + j * .93, cc[n]))
    x += len(F.GLYPH[c][0]) + .75
word = [(a, y, w8(["beanie", "bucket", "cap", "pot", "mushroom", "ears", "phones"], c)) for j, a, y, c in sorted(lay, key=lambda q: q[0])]
cells = []   # name, svg body, view box, pixels wide and high
HB = "8 -26 190 190"   # room round a head for its hat and its ink edge; the head itself is 116 wide with its middle at 100, 95
def edge(s, r): return f'<g filter="url(#e{r})">{s}</g>'
for i, (_, _, f) in enumerate(mark): cells += [(f"m{i}", f["face"], HB, 340, 340), (f"n{i}", edge(f["face"], 6), HB, 300, 300)]
for i, f in enumerate([m[2] for m in mark] + others): cells += [(f"b{i}", f["body"], "46 128 108 104", 150, 144)]
for i, f in enumerate(others): cells += [(f"m{8 + i}", f["face"], HB, 220, 220)]
for i, (_, _, f) in enumerate(word): cells += [(f"w{i}", f["face"], HB, 104, 104), (f"v{i}", edge(f["face"], 10), HB, 52, 52)]
W, xy, x, y, row = 2040, {}, 0, 0, 0; body = ""
for n, s, vb, w, h in sorted(cells, key=lambda c: -c[4]):
    if x + w > W: x, y, row = 0, y + row + 2, 0
    xy[n] = (x, y, w, h); body += f'<svg x="{x}" y="{y}" width="{w}" height="{h}" viewBox="{vb}">{s}</svg>'; x += w + 2; row = max(row, h)
H = y + row; fl = "".join(f'<filter id="e{r}" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feMorphology in="SourceAlpha" operator="dilate" radius="{r}" result="a"/><feGaussianBlur in="a" stdDeviation=".7" result="a"/><feComponentTransfer in="a" result="a"><feFuncA type="linear" slope="5" intercept="-2"/></feComponentTransfer><feFlood flood-color="{INK}"/><feComposite in2="a" operator="in"/></filter>' for r in (6, 10))
with sync_playwright() as pw:
    b = pw.chromium.launch(); g = b.new_page(viewport={"width": W, "height": H}); g.set_content(f'<style>*{{margin:0}}svg{{display:block}}</style><svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}"><defs>{fl}</defs>{body}</svg>')
    im = Image.open(io.BytesIO(g.screenshot(omit_background=True))).convert("RGBA"); b.close()
out = R / "web/public/opening.webp"; im.save(out, quality=82, method=6, alpha_quality=90)
r1 = lambda v: round(v, 1); at = lambda k, n: [list(xy[f"{k}{i}"]) for i in range(n)]
(R / "web/src/landing/opening-data.ts").write_text(f"""// Written by brand/crowd/opening.py: where each part lies in public/opening.webp, and where it goes in the mark and in the word.
export type Cell = readonly [x: number, y: number, w: number, h: number]
/** Heads of the eight who build the hut, then of ten others. A head picture covers 190 units, the head in it is 116 wide with its middle at 92, 121. */
export const HEADS: Cell[] = {json.dumps(at("m", 18))}
export const EDGES: Cell[] = {json.dumps(at("n", 8))}
export const BODIES: Cell[] = {json.dumps(at("b", 18))}
/** The middles of the eight heads in the units of the mark, whose heads are 230 wide. */
export const HUT = {json.dumps([[r1(a), r1(b_)] for a, b_, _ in mark])} as const
export const WORD: Cell[] = {json.dumps(at("w", len(word)))}
export const WORD_EDGES: Cell[] = {json.dumps(at("v", len(word)))}
/** The middles of the heads of the word. One unit is one head. */
export const SPELL = {json.dumps([[round(a, 2), round(b_, 2)] for a, b_, _ in word])} as const
export const SPELL_WIDE = {round(col, 2)}
""", encoding="utf-8")
print(im.size, out.stat().st_size // 1024, "K", len(word), "in the word", [f["h"] for _, _, f in mark])
