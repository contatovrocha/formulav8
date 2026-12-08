"""Gera as logos dos patrocinadores (fundo transparente, alta resolução) em public/brands/.
Fontes: logos dos projetos do dono do jogo (tools/brands/*-src.png). A Falume é redesenhada em
vetor a partir da imagem enviada (a original tem só 174x73 px). Rodar: python3 tools/brands/make.py"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
D = os.path.dirname(__file__); OUT = os.path.join(D, '..', '..', 'public', 'brands')
os.makedirs(OUT, exist_ok=True)
BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
SERIF = '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf'

def trim(im, pad=12):
    bb = im.getbbox(); im = im.crop(bb)
    out = Image.new('RGBA', (im.width + pad * 2, im.height + pad * 2), (0, 0, 0, 0)); out.paste(im, (pad, pad), im); return out

def fit(im, w=1024):
    return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS) if im.width != w else im

def save(name, im):
    fit(trim(im)).save(os.path.join(OUT, name + '.png'), optimize=True); print(name, im.size)

def spaced(draw, xy, text, font, fill, spacing):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill); x += draw.textlength(ch, font=font) + spacing
    return x

# FALUME: ícone circular em degradê azul→roxo com balão de conversa, divisória e o nome
S = 4; W, H = 1400 * S // 4, 380 * S // 4
im = Image.new('RGBA', (1400, 380), (0, 0, 0, 0))
grad = Image.new('RGBA', (300, 300)); gd = ImageDraw.Draw(grad)
for i in range(300):
    t = i / 299; c = (int(40 + 150 * t), int(140 - 60 * t), int(255 - 10 * t), 255)
    gd.line([(0, i), (300, i)], fill=c)
grad = grad.rotate(-35, resample=Image.BICUBIC, expand=False)
mask = Image.new('L', (300, 300), 0); ImageDraw.Draw(mask).ellipse((6, 6, 294, 294), fill=255)
im.paste(grad, (30, 40), mask)
d = ImageDraw.Draw(im)
d.rounded_rectangle((105, 120, 255, 225), radius=40, fill=(255, 255, 255, 255))
d.polygon([(130, 215), (118, 262), (172, 222)], fill=(255, 255, 255, 255))
for k in range(3): d.ellipse((140 + k * 30 - 11, 172 - 11, 140 + k * 30 + 11, 172 + 11), fill=(120, 90, 240, 255))
d.rectangle((385, 70, 393, 310), fill=(255, 255, 255, 230))
spaced(d, (440, 112), 'FALUME', ImageFont.truetype(BOLD, 150), (255, 255, 255, 255), 14)
save('falume', im)

# V8 e E-commerce Million: já são transparentes
save('v8', Image.open(os.path.join(D, 'v8-src.png')).convert('RGBA'))
save('million', Image.open(os.path.join(D, 'million-src.png')).convert('RGBA'))

# Hall School: símbolo + nome
sym = Image.open(os.path.join(D, 'hallschool-src.png')).convert('RGBA').resize((340, 340), Image.LANCZOS)
im = Image.new('RGBA', (1400, 380), (0, 0, 0, 0)); im.paste(sym, (20, 20), sym)
d = ImageDraw.Draw(im)
spaced(d, (400, 60), 'HALL', ImageFont.truetype(BOLD, 132), (235, 240, 245, 255), 10)
spaced(d, (404, 210), 'SCHOOL', ImageFont.truetype(BOLD, 96), (60, 185, 220, 255), 18)
save('hallschool', im)

# Clube do RØI: letras douradas do ícone, fundo preto vira transparente
src = Image.open(os.path.join(D, 'clubedoroi-src.png')).convert('RGBA')
px = src.load(); out = Image.new('RGBA', src.size, (0, 0, 0, 0)); po = out.load()
for y in range(src.height):
    for x in range(src.width):
        r, g, b, a = px[x, y]
        lum = max(r, g, b)
        if a > 0 and lum > 70 and r > b + 25:  # só o dourado
            po[x, y] = (r, g, b, min(255, int((lum - 70) * 2.2)))
save('clubedoroi', out.crop((90, 170, 422, 360)))
