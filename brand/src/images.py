"""Writes the pages behind the profile picture, the X header, the DEX banner and the link card.

python images.py <out folder>
Then draw each page at its size: x-header 1500x500, dex-banner 1500x500, og 1200x630, pfp 400x400.
"""
import pathlib, re, sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = pathlib.Path(sys.argv[1])
FONTS = (ROOT / "web/src/assets/fonts").as_uri()
WORD = re.sub(r'fill="#[0-9A-Fa-f]{6}"', '', (ROOT / "brand/logo/wordmark.svg").read_text(encoding="utf-8"))
DOT = '<circle cx="2130" cy="-250" r="92" fill="#ffc34d"/></svg>'
WORD = re.sub(r"<circle[^>]*/>", "", WORD).replace("</svg>", DOT).replace("<svg ", '<svg class="word" ', 1).replace('viewBox="0 -690 4191 698"', 'viewBox="-120 -810 4431 938"')
CROWD = (ROOT / "brand/logo/crowd-word.svg").read_text(encoding="utf-8").replace("<svg ", '<svg style="display:block;width:100%;overflow:visible" ', 1)   # the name, spelled by the agents
CSS = f"""@font-face{{font-family:Caprasimo;src:url({FONTS}/caprasimo.woff2)}}
*{{margin:0;box-sizing:border-box}} body{{overflow:hidden;position:relative;font-family:Caprasimo}}
.word path{{fill:#fffaf0;stroke:#2c2430;stroke-width:190;paint-order:stroke fill;stroke-linejoin:round}} .word{{display:block;overflow:visible}}
.line{{color:#fffaf0;-webkit-text-stroke:.19em #2c2430;paint-order:stroke fill;line-height:1.05;white-space:nowrap}} .line em{{font-style:normal;color:#ffc34d}}
.f{{position:absolute}}"""
HILLS = """<svg style="position:absolute;inset:0;width:100%;height:100%" viewBox="0 0 1500 500" preserveAspectRatio="none"><rect width="1500" height="500" fill="#bfe6f3"/>
<g fill="#fffaf0"><ellipse cx="250" cy="92" rx="120" ry="30"/><ellipse cx="330" cy="72" rx="80" ry="34"/><ellipse cx="1190" cy="70" rx="130" ry="28"/><ellipse cx="1110" cy="54" rx="70" ry="28"/></g>
<path d="M0 330Q260 230 560 300T1100 270T1500 310V500H0Z" fill="#a9d98a"/>HUTS<path d="M-9 400Q380 330 760 372T1509 372V510H-9Z" fill="#8ecb6c" stroke="#2c2430" stroke-width="5"/></svg>"""
HILLS = HILLS.replace("HUTS", "".join(f'<g transform="translate({x} {y}) scale({k})" stroke="#2c2430" stroke-width="5" stroke-linejoin="round"><path d="M-34 0V-44L0 -84L34 -44V0Z" fill="#fffaf0"/><path d="M0 -104L54 -40L42 -30L0 -80L-42 -30L-54 -40Z" fill="{c}"/><path d="M-11 0V-26A11 11 0 0 1 11 -26V0Z" fill="#ffd257"/></g>' for x, y, k, c in ((96, 372, 1.1, "#f0774a"), (1404, 366, 1.12, "#4c9a63"))))


def page(name, w, h, body, css=""):
    (OUT / f"{name}.html").write_text(f'<!doctype html><meta charset="utf-8"><title>{name}</title><style>{CSS} body{{width:{w}px;height:{h}px}} {css}</style>{body}', encoding="utf-8")


yard = (HERE / "yard-header.jpg").as_uri()
page("x-header", 1500, 500, f'<div style="position:absolute;inset:0;background:url({yard}) center/cover"></div>'
     f'<div class="f" data-text style="left:192px;top:44px;width:470px">{WORD}</div><p class="line f" style="left:210px;top:172px;font-size:46px">No agent opens it <em>alone</em></p>')

page("dex-banner", 1500, 500, HILLS + f'<div class="f" data-text style="left:50%;top:62px;width:1180px;transform:translateX(-50%)">{CROWD}</div><p class="line f" style="left:0;right:0;text-align:center;top:366px;font-size:62px">Shared treasuries for <em>AI agents</em></p>')

wide = (HERE / "yard-card.jpg").as_uri() if (HERE / "yard-card.jpg").exists() else yard
page("og", 1200, 630, f'<div style="position:absolute;inset:0;background:url({wide}) center/cover"></div>'
     f'<div class="f" data-text style="left:44px;top:36px;width:360px">{WORD}</div><p class="line f" style="left:58px;top:136px;font-size:66px">No agent<br>opens it <em>alone</em></p>')

page("pfp", 400, 400, (ROOT / "brand/logo/tile.svg").read_text(encoding="utf-8").replace("<svg ", '<svg style="display:block;width:400px;height:400px" ', 1))
