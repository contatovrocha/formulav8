"""Logos originais das 5 equipes fictícias (sem marcas reais): emblema geométrico + nome.
Rodar: python3 tools/brands/originais.py  → public/brands/{ignis,nordlys,solaris,atlas,korven}.png"""
from PIL import Image, ImageDraw, ImageFont
import math, os
D = os.path.dirname(__file__); OUT = os.path.join(D, '..', '..', 'public', 'brands')
BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
S = 4  # super-amostragem

def finish(name, im):
    im = im.resize((im.width // S, im.height // S), Image.LANCZOS)
    bb = im.getbbox(); im = im.crop(bb); pad = 12
    out = Image.new('RGBA', (im.width + pad * 2, im.height + pad * 2), (0, 0, 0, 0)); out.paste(im, (pad, pad), im)
    out = out.resize((1024, round(out.height * 1024 / out.width)), Image.LANCZOS)
    out.save(os.path.join(OUT, name + '.png'), optimize=True); print(name, out.size, round(out.width / out.height, 2))

def word(d, x, y, text, size, fill, spacing=0.12):
    f = ImageFont.truetype(BOLD, size * S)
    for ch in text:
        d.text((x, y), ch, font=f, fill=fill); x += d.textlength(ch, font=f) + spacing * size * S
    return x

def canvas(w, h):
    im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)

W = (255, 255, 255, 255)
# IGNIS: três lâminas inclinadas (chama estilizada)
im, d = canvas(1200, 300)
for i, c in enumerate([(255, 196, 0, 255), (255, 120, 20, 255), W]):
    x = (40 + i * 70) * S
    d.polygon([(x + 90 * S, 30 * S), (x + 140 * S, 30 * S), (x + 50 * S, 270 * S), (x, 270 * S)], fill=c)
word(d, 300 * S, 55 * S, 'IGNIS', 170, W, 0.08)
finish('ignis', im)
# NORDLYS: três arcos de aurora
im, d = canvas(1400, 300)
for i, c in enumerate([(120, 255, 200, 255), (60, 220, 160, 255), W]):
    r = (120 - i * 30) * S; cx, cy = 140 * S, 250 * S
    d.arc([cx - r, cy - r, cx + r, cy + r], 200, 340, fill=c, width=22 * S)
word(d, 290 * S, 70 * S, 'NORDLYS', 150, W, 0.06)
finish('nordlys', im)
# SOLARIS: sol com raios
im, d = canvas(1400, 320)
cx, cy = 160 * S, 160 * S
d.ellipse([cx - 70 * S, cy - 70 * S, cx + 70 * S, cy + 70 * S], fill=W)
for k in range(12):
    a = k * math.pi / 6
    d.line([(cx + math.cos(a) * 95 * S, cy + math.sin(a) * 95 * S), (cx + math.cos(a) * 140 * S, cy + math.sin(a) * 140 * S)], fill=W, width=16 * S)
word(d, 330 * S, 80 * S, 'SOLARIS', 150, W, 0.06)
finish('solaris', im)
# ATLAS: "A" montanha com faixa
im, d = canvas(1200, 300)
d.polygon([(150 * S, 20 * S), (280 * S, 280 * S), (20 * S, 280 * S)], fill=W)
d.polygon([(150 * S, 120 * S), (205 * S, 230 * S), (95 * S, 230 * S)], fill=(0, 0, 0, 0))
d.rectangle([40 * S, 240 * S, 260 * S, 262 * S], fill=(120, 170, 255, 255))
word(d, 320 * S, 60 * S, 'ATLAS', 170, W, 0.1)
finish('atlas', im)
# KORVEN: anel com K
im, d = canvas(1400, 300)
cx, cy, r = 150 * S, 150 * S, 125 * S
d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=W, width=20 * S)
d.rectangle([cx - 55 * S, cy - 75 * S, cx - 25 * S, cy + 75 * S], fill=W)
d.polygon([(cx - 20 * S, cy), (cx + 55 * S, cy - 80 * S), (cx + 80 * S, cy - 60 * S), (cx + 10 * S, cy)], fill=(255, 207, 51, 255))
d.polygon([(cx - 20 * S, cy), (cx + 55 * S, cy + 80 * S), (cx + 80 * S, cy + 60 * S), (cx + 10 * S, cy)], fill=W)
word(d, 310 * S, 65 * S, 'KORVEN', 160, W, 0.06)
finish('korven', im)
