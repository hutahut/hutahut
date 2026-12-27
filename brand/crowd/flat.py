"""The flat marks: villagers packed until they are one picture.
python flat.py <folder with flat.json> <out folder>"""
import io, json, pathlib, random, sys
from playwright.sync_api import sync_playwright
ALL = []; INK = "#2c2430"
RED, ORANGE, GREEN, TEAL, BLUE, VIOLET, PINK, LIME = "#f2734f", "#f5b13d", "#5fae7b", "#4aa7b5", "#6f8fdc", "#b583d6", "#ef8aa6", "#8fb84a"
class Pick:
    """Next villager with the wanted hat and colour; nobody looks like one of the last few."""
    def __init__(s, seed): s.r = random.Random(seed); s.pool = ALL[:]; s.r.shuffle(s.pool); s.last = []
    def __call__(s, hats=None, colours=None, eyes=("wide", "dot", "spark", "specs"), skins=None):
        best = None
        for f in s.pool:
            l = f["look"]
            if (hats and l["hat"] not in hats) or (colours and l["hatC"] not in colours) or (eyes and l["eyes"] not in eyes) or (skins and l["skin"] not in skins): continue
            same = sum((l["hat"] == q["hat"]) * 2 + (l["skin"] == q["skin"]) + (l["hatC"] == q["hatC"]) * (0 if colours and len(colours) < 3 else 1) for q in s.last[-4:])
            if best is None or same < best[0]: best = (same, f)
            if same == 0: break
        f = best[1]; s.pool.remove(f); s.last.append(f["look"]); return f
def face(f, x, y, d, turn=0):
    """head with its middle at x, y; d is the width of the head itself (116 of its own units)"""
    k = d / 116; return f'<g transform="translate({x:.1f} {y:.1f}) rotate({turn:.1f}) scale({k:.4f}) translate(-100 -95)">{f["face"]}</g>'
def filt(ink, edge): return f'<filter id="s" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feMorphology in="SourceAlpha" operator="dilate" radius="{ink}" result="a"/><feGaussianBlur in="a" stdDeviation="1.2" result="a"/><feComponentTransfer in="a" result="a"><feFuncA type="linear" slope="6" intercept="-2.5"/></feComponentTransfer><feFlood flood-color="{edge}"/><feComposite in2="a" operator="in" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
def page(body, ground, w=1024, h=1024, defs=""): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}"><defs>{defs}</defs>{f"<rect width=\"{w}\" height=\"{h}\" fill=\"{ground}\"/>" if ground else ""}{body}</svg>'

ROOFY = ["mushroom", "beanie", "bucket", "cap", "pot", "ears", "roof"]
def hut(ground="#FFC94D"):
    """eight heads: red hats are the roof, green and blue ones the walls, the gap between them is the door"""
    p, d, b = Pick(5), 230, []; cx, top, rh = 512, 250, 184
    for r in range(3):
        for i in range(r + 1): b.append(face(p(["roof"] if r == 0 else ["mushroom", "beanie", "bucket", "cap", "ears"], (RED,), ("wide", "spark", "specs")), cx + (i - r / 2) * d * .99, top + r * rh, d))
    y = top + 3 * rh + 8; door = f'<path d="M{cx-112} {y+104}V{y-70}H{cx+112}V{y+104}Z" fill="#fff1c9"/><circle cx="{cx+58}" cy="{y+34}" r="13" fill="{INK}"/>'
    for s, c, h in ((-1, TEAL, ["bucket", "beanie"]), (1, GREEN, ["cap", "beanie"])): b.append(face(p(h, (c,), ("wide", "spark")), cx + s * d * .96, y, d))
    return page(f'<g filter="url(#s)" transform="translate(512 512) scale(.93) translate(-512 -524)">{door}{"".join(b)}</g>', ground, defs=filt(12, INK))
def roof(ground="#7FD0F2"):
    """one roof, and the walls are the people under it"""
    p, d, b = Pick(16), 262, []; W = 13
    for x, y, h, c in ((388, 590, ["curls"], None), (636, 590, ["bun"], None)): b.append(face(p(h, c, ("wide",)), x, y, 236))
    for x, y, h, c in ((266, 760, ["goggles"], (GREEN, ORANGE, PINK)), (758, 760, ["phones"], (TEAL, BLUE)), (512, 776, ["sprout"], None)): b.append(face(p(h, c, ("wide", "spark", "dot")), x, y, d))
    r = f'<path d="M708 300V128H796V400" fill="#e9ddc8" stroke="{INK}" stroke-width="{W}" stroke-linejoin="round"/><path d="M512 146L846 470H178Z" fill="#fff3da" stroke="{INK}" stroke-width="{W}" stroke-linejoin="round"/><circle cx="512" cy="336" r="46" fill="#ffc861" stroke="{INK}" stroke-width="{W}"/><path d="M512 50Q533 50 549 66L934 440Q956 462 934 484L896 522Q874 542 852 522L512 196L172 522Q150 542 128 522L90 484Q68 462 90 440L475 66Q491 50 512 50Z" fill="{RED}" stroke="{INK}" stroke-width="{W}" stroke-linejoin="round"/>'
    return page(f'<g filter="url(#s)" transform="translate(512 512) scale(.86) translate(-512 -480)">{"".join(b)}{r}</g>', ground, defs=filt(8, INK))
GLYPH = {"H": ["X..X", "X..X", "XXXX", "X..X", "X..X", "X..X"], "u": ["....", "....", "X..X", "X..X", "X..X", "XXXX"], "t": [".X.", ".X.", "XXX", ".X.", ".X.", ".XX"], "a": ["....", "....", "XXXX", "X..X", "X..X", "XXXX"], "h": ["X...", "X...", "XXXX", "X..X", "X..X", "X..X"]}
def tiles(ground="#17303a"):
    """squares like the photos of the reference: every tile is somebody, all of them are the H"""
    p, s, g, b = Pick(3), 122, 7, []; grid = ["XX.XX", "XX.XX", "XXXXX", "XXXXX", "XX.XX", "XX.XX"]; r = random.Random(4)
    x0, y0 = 512 - (5 * s + 4 * g) / 2, 512 - (6 * s + 5 * g) / 2; c = ["#ffd9b4", "#ffe7a1", "#d3ecbf", "#9ee0d8", "#a9cdf8", "#cfc0f7", "#fbb8cc", "#ffb27a"]; before = None; n = 0
    for j, row in enumerate(grid):
        for i, q in enumerate(row):
            if q != "X": continue
            t = r.choice([k for k in c if k != before]); before = t; x, y = x0 + i * (s + g), y0 + j * (s + g); n += 1
            b.append(f'<clipPath id="t{n}"><rect x="{x:.1f}" y="{y:.1f}" width="{s}" height="{s}" rx="14"/></clipPath><g clip-path="url(#t{n})"><rect x="{x:.1f}" y="{y:.1f}" width="{s}" height="{s}" fill="{t}"/>{face(p(), x + s / 2, y + s * .63, s * .74)}</g>')
    return page("".join(b), ground)
def word(ground="#FFC94D", text="Hutahut", w=1500, h=500):
    p, b = Pick(8), []; col = sum(len(GLYPH[c][0]) for c in text) + .75 * (len(text) - 1); d = (w - 150) / col; rh = d * .93; x = 75 + d / 2; y0 = (h - rh * 5) / 2 + d * .12
    cc = [(RED,), (ORANGE,), (GREEN,), (PINK,), (TEAL,), (VIOLET,), (BLUE,)]
    lay = []
    for n, c in enumerate(text):
        g = GLYPH[c]
        for j, row in enumerate(g):
            for i, q in enumerate(row):
                if q == "X": lay.append((j, x + i * d, y0 + j * rh, cc[n]))
        x += (len(g[0]) + .75) * d
    for j, a, y, c in sorted(lay, key=lambda q: q[0]): b.append(face(p(["beanie", "bucket", "cap", "pot", "mushroom", "ears", "phones"], c), a, y, d * .98))
    return page(f'<g filter="url(#s)">{"".join(b)}</g>', ground, w, h, filt(5, INK))
if __name__ == "__main__":
    src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True); ALL[:] = json.loads((src / "flat.json").read_text(encoding="utf-8"))
    made = {"hut": hut(), "roof": roof(), "tiles": tiles(), "word": word()}
    with sync_playwright() as pw:
        b = pw.chromium.launch(); 
        for k, s in made.items():
            (out / f"{k}.svg").write_text(s, encoding="utf-8"); w, h = (1500, 500) if k == "word" else (1024, 1024)
            g = b.new_page(viewport={"width": w, "height": h}); g.set_content(f"<style>*{{margin:0}}svg{{display:block}}</style>{s}"); g.screenshot(path=str(out / f"{k}.png")); g.close()
        b.close()
