"""Marcas originais das 5 equipes genéricas do grid Formula V8 (sem marcas reais).
Cada uma tem emblema + tipografia própria (fontes OFL em tools/brands/fonts).
Aparecem nos carros e no cartão da equipe; o rodapé "Patrocinadores oficiais" mostra só
as marcas do dono do jogo.
Rodar: python3 tools/brands/originais.py  → public/brands/{ignis,nordlys,solaris,atlas,korven}.png"""
from PIL import Image, ImageDraw, ImageFont
import math, os
D = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(D, '..', '..', 'public', 'brands'); F = os.path.join(D, 'fonts')
S = 4  # super-amostragem
W = (255, 255, 255, 255)

def font(name, size, axes=None):
    f = ImageFont.truetype(os.path.join(F, name), size * S)
    if axes:
        f.set_variation_by_axes(axes)
    return f

def finish(name, im):
    im = im.resize((im.width // S, im.height // S), Image.LANCZOS)
    im = im.crop(im.getbbox()); pad = 12
    out = Image.new('RGBA', (im.width + pad * 2, im.height + pad * 2), (0, 0, 0, 0)); out.paste(im, (pad, pad), im)
    out = out.resize((1024, round(out.height * 1024 / out.width)), Image.LANCZOS)
    out.save(os.path.join(OUT, name + '.png'), optimize=True); print(name, out.size)

def text(d, x, y, s, f, fill, track=0.0):
    for ch in s:
        d.text((x, y), ch, font=f, fill=fill); x += d.textlength(ch, font=f) + track * f.size
    return x

def canvas(w, h):
    im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)

# IGNIS · Scuderia — três lâminas de chama em degradê + itálico condensado
im, d = canvas(1300, 320)
for i, c in enumerate([(255, 204, 0, 255), (255, 122, 20, 255), (232, 30, 40, 255)]):
    x = (30 + i * 62) * S
    d.polygon([(x + 110 * S, 20 * S), (x + 156 * S, 20 * S), (x + 56 * S, 300 * S), (x + 10 * S, 300 * S)], fill=c)
e = text(d, 290 * S, -8 * S, 'IGNIS', font('BarlowCondensed-BlackItalic.ttf', 250), W, 0.02)
text(d, 298 * S, 248 * S, 'S C U D E R I A', font('Michroma-Regular.ttf', 34), (255, 150, 40, 255))
finish('ignis', im)

# NORDLYS · Grand Prix — cortina de aurora (três faixas onduladas) + Michroma largo
im, d = canvas(1700, 300)
for i, c in enumerate([(158, 240, 200, 255), (60, 210, 150, 255), (20, 150, 110, 255)]):
    pts = []
    for k in range(0, 41):
        t = k / 40; x = (20 + t * 230) * S
        y = (150 + i * 46 + math.sin(t * math.pi * 1.6 + i * 0.7) * 34) * S
        pts.append((x, y))
    d.line(pts, fill=c, width=26 * S, joint='curve')
text(d, 300 * S, 70 * S, 'NORDLYS', font('Michroma-Regular.ttf', 120), W, 0.08)
text(d, 304 * S, 222 * S, 'GRAND PRIX', font('Michroma-Regular.ttf', 34), (158, 240, 200, 255), 0.5)
finish('nordlys', im)

# SOLARIS · GP — meio-sol nascendo sobre o horizonte (raios em leque) + Oxanium
im, d = canvas(1500, 300)
cx, cy = 150 * S, 230 * S
d.pieslice([cx - 80 * S, cy - 80 * S, cx + 80 * S, cy + 80 * S], 180, 360, fill=(225, 20, 10, 255))
for k in range(9):
    a = math.pi + (k + 0.5) * math.pi / 9
    d.line([(cx + math.cos(a) * 100 * S, cy + math.sin(a) * 100 * S), (cx + math.cos(a) * 150 * S, cy + math.sin(a) * 150 * S)], fill=W, width=14 * S)
d.rectangle([cx - 150 * S, cy + 12 * S, cx + 150 * S, cy + 28 * S], fill=W)
text(d, 340 * S, 50 * S, 'SOLARIS', font('Oxanium.ttf', 170, [800]), W, 0.02)
finish('solaris', im)

# ATLAS · Motorsport — pico duplo (A de montanha) com faixa azul + Michroma
im, d = canvas(1300, 300)
d.polygon([(150 * S, 10 * S), (290 * S, 280 * S), (10 * S, 280 * S)], fill=W)
d.polygon([(150 * S, 110 * S), (220 * S, 250 * S), (80 * S, 250 * S)], fill=(0, 0, 0, 0))
d.polygon([(232 * S, 120 * S), (310 * S, 280 * S), (276 * S, 280 * S), (215 * S, 154 * S)], fill=(90, 140, 255, 255))
d.rectangle([20 * S, 258 * S, 280 * S, 280 * S], fill=(90, 140, 255, 255))
text(d, 360 * S, 60 * S, 'ATLAS', font('Michroma-Regular.ttf', 140), W, 0.06)
text(d, 364 * S, 226 * S, 'MOTORSPORT', font('Michroma-Regular.ttf', 34), (150, 185, 255, 255), 0.45)
finish('atlas', im)

# KORVEN · Racing — hexágono com K em chevrons + Saira condensada pesada
im, d = canvas(1500, 300)
cx, cy, r = 150 * S, 150 * S, 140 * S
hexa = [(cx + r * math.cos(math.pi / 6 + k * math.pi / 3), cy + r * math.sin(math.pi / 6 + k * math.pi / 3)) for k in range(6)]
d.polygon(hexa, outline=W, width=18 * S)
d.rectangle([cx - 62 * S, cy - 80 * S, cx - 30 * S, cy + 80 * S], fill=W)
d.polygon([(cx - 22 * S, cy), (cx + 50 * S, cy - 80 * S), (cx + 88 * S, cy - 80 * S), (cx + 16 * S, cy)], fill=(255, 207, 51, 255))
d.polygon([(cx - 22 * S, cy), (cx + 50 * S, cy + 80 * S), (cx + 88 * S, cy + 80 * S), (cx + 16 * S, cy)], fill=W)
text(d, 330 * S, 20 * S, 'KORVEN', font('Saira.ttf', 200, [900, 80]), W, 0.01)
finish('korven', im)
