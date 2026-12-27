"""The mark (a hut that eight villagers build) and the word, as SVG and transparent PNG.   C:/Python312/python brand/src/logo.py

brand/logo/hut-source.svg is the master and is not made again: the faces in it were picked once. This file bakes its ink edge into a
path (no filter, so it may stand anywhere and any number of times), draws the short form for small places, and writes every version."""
import io, pathlib, re
import numpy as np
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from PIL import Image
from playwright.sync_api import sync_playwright
from skimage import measure
from scipy import ndimage as nd
B = pathlib.Path(__file__).resolve().parents[1]; L = B / "logo"
AMBER, INK, CREAM, RED, TEAL, GREEN, DOOR = "#FFC94D", "#2C2430", "#FFF9EC", "#F2734F", "#4AA7B5", "#5FAE7B", "#FFF1C9"
f = lambda v: f"{v:.1f}".rstrip("0").rstrip(".")
SRC = (L / "hut-source.svg").read_text(encoding="utf-8"); G = re.search(r'<g filter="url\(#s\)" transform="[^"]*">(.*)</g></svg>', SRC, re.S).group(1)
VB = (150, 48, 744, 872)   # the box of the heads in the units of the source
def png(pg, s, w, h): pg.set_viewport_size({"width": w, "height": h}); pg.set_content(f"<style>*{{margin:0}}svg{{width:{w}px;height:{h}px;display:block}}</style>{s}"); return Image.open(io.BytesIO(pg.screenshot(omit_background=True))).convert("RGBA")
def edge(alpha, r, x0, y0, k):
    """outline of everything that lies within r of the picture, without holes, as one smooth path"""
    far = nd.distance_transform_edt(alpha < 128) / k; a = nd.gaussian_filter((r - far).clip(-9, 9), 2.0 * k); a[nd.binary_fill_holes(a > 0)] = 9; a = nd.gaussian_filter(a, 1.2 * k) if False else a; out = ""
    for c in measure.find_contours(a, 0):
        c = measure.approximate_polygon(c, .45 * k)
        if len(c) > 20: out += "M" + "L".join(f"{f(x / k + x0)} {f(y / k + y0)}" for y, x in c) + "Z"
    return out
def svg(vb, body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{body}</svg>\n'
HEADS = re.findall(r'<g transform="translate\([^"]*translate\(-100 -95\)">.*?(?=<g transform="translate\([^"]*translate\(-100 -95\)">|$)', G, re.S)   # one group for each villager, the one with the roof on first
def lines(s): return re.sub(r'(fill|stroke)="#(?!2c2430)[0-9A-Fa-f]{3,6}"', r'\1="#fff"', s.replace("#2C2430", "#2c2430")).replace('fill="rgb(58 20 52 / .15)"', 'fill="none"').replace("#2c2430", "#000")
def word(ink, lit):
    """Paytone One as it is, with one change: the hole of the middle letter is a lit window"""
    ft = TTFont(B / "fonts/PaytoneOne-Regular.ttf"); gs, cm = ft.getGlyphSet(), ft.getBestCmap(); x = 0; body = ""; asc = top = 0
    from fontTools.pens.boundsPen import BoundsPen
    for ch in "Hutahut":
        g = cm[ord(ch)]; p = SVGPathPen(gs, ntos=lambda v: f(v)); gs[g].draw(p); body += f'<path fill="{ink}" transform="translate({x} 0) scale(1 -1)" d="{p.getCommands()}"/>'
        if ch == "a":
            rp = DecomposingRecordingPen(gs); gs[g].draw(rp); cs, cur = [], []
            for op, a in rp.value:
                if op == "moveTo": cur = []
                cur += [q for q in a if q]
                if op == "closePath": cs.append(cur)
            box = lambda c: (min(q[0] for q in c), min(q[1] for q in c), max(q[0] for q in c), max(q[1] for q in c)); b = min((box(c) for c in cs), key=lambda b: (b[2] - b[0]) * (b[3] - b[1])); r = max(b[2] - b[0], b[3] - b[1]) / 2
            body = f'<circle fill="{lit}" cx="{f(x + (b[0] + b[2]) / 2)}" cy="{f(-(b[1] + b[3]) / 2)}" r="{f(r + 6)}"/>' + body
        bp = BoundsPen(gs); gs[g].draw(bp); top = max(top, bp.bounds[3]); asc = min(asc, bp.bounds[1]); x += ft["hmtx"][g][0] - 6
    return f"0 {f(-top)} {f(x)} {f(top - asc)}", body
if __name__ == "__main__":
    with sync_playwright() as pw:
        b = pw.chromium.launch(); pg = b.new_page(); k = 1.5; X, Y, Wd, Hh = VB[0] - 80, VB[1] - 80, VB[2] + 160, VB[3] + 160
        def alpha(body): return np.asarray(png(pg, svg(f"{X} {Y} {Wd} {Hh}", body), int(Wd * k), int(Hh * k)))[:, :, 3]
        full, top = alpha(G), alpha(HEADS[0]); inkE = edge(full, 12, X, Y, k); creamE = edge(full, 30, X, Y, k); topE = edge(top, 7, X, Y, k)
        def box(al): ys, xs = np.where(al > 128); return xs.min() / k + X, xs.max() / k + X, ys.min() / k + Y, ys.max() / k + Y
        x0, x1, y0, y1 = box(full); cx, cy, H = (x0 + x1) / 2, (y0 + y1) / 2, y1 - y0; print("heads", len(HEADS), round(x0), round(x1), round(y0), round(y1)); a0, a1, b0, b1 = box(top); tx, ty, th = (a0 + a1) / 2, (b0 + b1) / 2, max(a1 - a0, b1 - b0) / 2 + 8
        big = f'<path fill="{INK}" d="{inkE}"/>{G}'; sq = lambda half, x=cx, y=cy: f"{f(x - half)} {f(y - half)} {f(2 * half)} {f(2 * half)}"; one_ = f'<path fill="{INK}" d="{topE}"/>{HEADS[0]}'
        t = H / 2 / .74   # the pile fills 74 % of the height of the round picture
        OUT = {"mark": svg(sq(H / 2 + 14), big), "mark-on-dark": svg(sq(H / 2 + 32), f'<path fill="{CREAM}" d="{creamE}"/>{big}'), "tile": svg(sq(t), f'<rect x="{f(cx - t)}" y="{f(cy - t)}" width="{f(2 * t)}" height="{f(2 * t)}" fill="{AMBER}"/>{big}'),
               "small": svg(sq(th, tx, ty), one_), "small-tile": svg(sq(th * 1.13, tx, ty), f'<rect x="{f(tx - th * 1.13)}" y="{f(ty - th * 1.13)}" width="{f(th * 2.26)}" height="{f(th * 2.26)}" rx="{f(th * .5)}" fill="{AMBER}"/>{one_}'),
               "mark-one-colour": svg(sq(H / 2 + 14), lines(big)), "wordmark": svg(*word(INK, AMBER)), "wordmark-on-dark": svg(*word(CREAM, AMBER))}
        for n, s in OUT.items():
            (L / f"{n}.svg").write_text(s, encoding="utf-8"); vb = [float(v) for v in s.split('viewBox="')[1].split('"')[0].split()]; W = 1024 if "word" not in n else 2000
            png(pg, s, W, round(W * vb[3] / vb[2])).save(L / f"{n}.png")
        b.close()
    print(*(f"{p.name}:{p.stat().st_size // 1024}K" for p in sorted(L.iterdir())))
