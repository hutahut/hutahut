"""Makes the logo and the icons of the site from brand/logo/logo.jpg: python brand/src/icons.py"""
import pathlib
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "web/public"
WHOLE = Image.open(ROOT / "brand/logo/logo.jpg").convert("RGB")
NEAR = WHOLE.crop((150, 300, 850, 1000))   # the one in front: in a tab five faces are too small to tell


def tile(picture, n, corner=.24):
    big = picture.resize((n * 4, n * 4), Image.LANCZOS).convert("RGBA")
    mask = Image.new("L", big.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, n * 4 - 1, n * 4 - 1), int(n * 4 * corner), fill=255)
    big.putalpha(mask)
    return big.resize((n, n), Image.LANCZOS)


tile(WHOLE, 640).save(OUT / "brand/logo.webp", quality=88, method=6)
tile(WHOLE, 168).save(OUT / "brand/logo-small.webp", quality=92, method=6)
tile(WHOLE, 192).save(OUT / "brand/icon-192.png", optimize=True)
WHOLE.resize((180, 180), Image.LANCZOS).save(OUT / "apple-touch-icon.png", optimize=True)   # a phone rounds the corners itself
tile(NEAR, 48).save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)], append_images=[tile(NEAR, 16), tile(NEAR, 32)])
