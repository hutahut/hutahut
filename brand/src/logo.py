"""The chosen mark (five huts, one yard) and the wordmark, as SVG and transparent PNG.  C:/Python312/python logo.py
Every number is in units of the hut: half width 32, wall 18, roof 32 (45 degrees), door 17 wide, gap between huts 9, coin 48 across."""
import io, math, pathlib
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from PIL import Image
from playwright.sync_api import sync_playwright
B = pathlib.Path(__file__).resolve().parents[1]; L = B / "logo"
TEAL, INK, COIN = "#17C3B2", "#0B2B33", "#FFF1C9"
f = lambda v: f"{v:.2f}".rstrip("0").rstrip(".")
def huts():
    w, wall, rise, door, dh, gap = 32, 18, 32, 8.5, 27, 9; a = math.radians(72); r = (w + gap / 2 / math.cos(a / 2)) / math.tan(a / 2); T = r + wall + rise
    d = f"M{-w} {f(-r)}V{f(-r-wall)}L0 {f(-T)}L{w} {f(-r-wall)}V{f(-r)}H{door}V{f(-r-dh+door)}A{door} {door} 0 0 0 {-door} {f(-r-dh+door)}V{f(-r)}Z"
    return "".join(f'<path transform="rotate({i * 72})" d="{d}"/>' for i in range(5)), T
H, T = huts(); DY = T * (1 - math.cos(math.pi / 5)) / 2   # a five sided ring sits high in its box: move it down to the middle
def mark(ink, coin): return f'<g transform="translate(0 {f(DY)})"><g fill="{ink}">{H}</g><circle fill="{coin}" r="24"/></g>'
def svg(vb, body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{body}</svg>\n'
def word(ink, coin):
    """Paytone One as it is, with one change: the hole of the middle letter is the coin"""
    ft = TTFont(B / "fonts/PaytoneOne-Regular.ttf"); gs, cm = ft.getGlyphSet(), ft.getBestCmap(); x = 0; body = ""; caps = ft["OS/2"].sCapHeight; asc = 0
    for i, ch in enumerate("Hutahut"):
        g = cm[ord(ch)]; p = SVGPathPen(gs, ntos=lambda v: f(v)); gs[g].draw(p); body += f'<path fill="{ink}" transform="translate({x} 0) scale(1 -1)" d="{p.getCommands()}"/>'
        if ch == "a":
            rp = DecomposingRecordingPen(gs); gs[g].draw(rp); cs, cur = [], []
            for op, a in rp.value:
                if op == "moveTo": cur = []
                cur += [q for q in a if q]
                if op == "closePath": cs.append(cur)
            box = lambda c: (min(q[0] for q in c), min(q[1] for q in c), max(q[0] for q in c), max(q[1] for q in c))
            b = min((box(c) for c in cs), key=lambda b: (b[2] - b[0]) * (b[3] - b[1])); r = max(b[2] - b[0], b[3] - b[1]) / 2
            body = f'<circle fill="{coin}" cx="{f(x + (b[0] + b[2]) / 2)}" cy="{f(-(b[1] + b[3]) / 2)}" r="{f(r + 6)}"/>' + body
        x += ft["hmtx"][g][0] - 6
    top = 0
    from fontTools.pens.boundsPen import BoundsPen
    for ch in "Hutahut": bp = BoundsPen(gs); gs[cm[ord(ch)]].draw(bp); top = max(top, bp.bounds[3]); asc = min(asc, bp.bounds[1])
    return f"0 {f(-top)} {f(x)} {f(top - asc)}", body
R = 150 / 1.183   # the ring fills 80 % of the round picture
OUT = {
    "tile": svg("-127 -127 254 254", f'<rect x="-127" y="-127" width="254" height="254" fill="{TEAL}"/>{mark(INK, COIN)}'),
    "mark": svg("-104 -104 208 208", mark(INK, TEAL)), "mark-on-dark": svg("-104 -104 208 208", mark(TEAL, COIN)), "mark-one-colour": svg("-104 -104 208 208", mark("#000", "#000")),
    "wordmark": svg(*word(INK, TEAL)), "wordmark-on-dark": svg(*word(COIN, TEAL))}
L.mkdir(exist_ok=True)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    for n, s in OUT.items():
        (L / f"{n}.svg").write_text(s, encoding="utf-8"); vb = [float(v) for v in s.split('viewBox="')[1].split('"')[0].split()]; W = 1024 if "word" not in n else 2000; Hh = round(W * vb[3] / vb[2])
        pg = b.new_page(viewport={"width": W, "height": Hh}); pg.set_content(f"<style>*{{margin:0}}svg{{width:{W}px;height:{Hh}px;display:block}}</style>{s}"); pg.screenshot(path=str(L / f"{n}.png"), omit_background=True); pg.close()
    b.close()
print(*sorted(p.name for p in L.iterdir()))
