"""Android uygulama simgelerini üretir (Pillow gerekir): python scripts/make-icons.py"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), '..', 'android', 'app', 'src', 'main', 'res')
FONT = next((f for f in [r'C:\Windows\Fonts\segoeuib.ttf', r'C:\Windows\Fonts\arialbd.ttf'] if os.path.exists(f)), None)
C1, C2 = (109, 130, 240), (74, 95, 209)
S = 1024  # çalışma boyutu


def gradient(size):
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * size)
            px[x, y] = tuple(round(C1[i] + (C2[i] - C1[i]) * t) for i in range(3))
    return img


def mark(size, scale=1.0):
    """Şeffaf zemin üzerinde iki daire + ₺ işareti."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    c = size / 2
    r = size * 0.203 * scale
    off = size * 0.129 * scale
    d.ellipse([c + off - r, c - r, c + off + r, c + r], fill=(255, 255, 255, 140))
    d.ellipse([c - off - r, c - r, c - off + r, c + r], fill=(255, 255, 255, 235))
    font = ImageFont.truetype(FONT, int(size * 0.27 * scale))
    d.text((c - off, c + size * 0.005 * scale), '₺', font=font, fill=C2 + (255,), anchor='mm')
    return img


def legacy(round_=False):
    base = gradient(S).convert('RGBA')
    base.alpha_composite(mark(S))
    m = Image.new('L', (S, S), 0)
    md = ImageDraw.Draw(m)
    if round_:
        md.ellipse([0, 0, S - 1, S - 1], fill=255)
    else:
        md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.23), fill=255)
    base.putalpha(m)
    return base


sizes = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
sq, rd, fg = legacy(False), legacy(True), mark(S, 0.62)
for dens, px in sizes.items():
    folder = os.path.join(ROOT, f'mipmap-{dens}')
    os.makedirs(folder, exist_ok=True)
    sq.resize((px, px), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher.png'))
    rd.resize((px, px), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher_round.png'))
    f = int(px * 108 / 48)
    fg.resize((f, f), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher_foreground.png'))

# Uyarlanabilir simge arka plan rengi
values = os.path.join(ROOT, 'values', 'ic_launcher_background.xml')
with open(values, 'w', encoding='utf-8') as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#5A6FE0</color>\n</resources>\n')

legacy(False).resize((512, 512), Image.LANCZOS).save(os.path.join(os.path.dirname(__file__), '..', 'docs', 'icon-512.png'))
print('simgeler hazır')
