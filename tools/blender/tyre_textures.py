"""
Texturas dos pneus VR GRIP (marca fictícia do Formula V8): flanco por composto, versão borrada
(roda girando rápido, como a câmera vê) e relevo da banda (slick com furinhos de desgaste,
intermediário com sulcos, chuva com sulcos profundos).

Uso:  python tools/blender/tyre_textures.py        (precisa de pillow + numpy)
Saída: public/textures/tyres/side_<composto>.webp, side_<composto>_blur.webp, tread_<tipo>_h.png e _nor.png

Mapa do flanco: polar, centro do cubo no meio da imagem, u = 0,5 + z/0,72, v = 0,5 + y/0,72
(mesma projeção da malha do Blender e do jogo). Raio do pneu (0,36 m) = borda da imagem.
"""
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'textures', 'tyres')
os.makedirs(OUT, exist_ok=True)

S = 1024                     # flanco
R_TYRE = 0.36
PX = S / (2 * R_TYRE)        # px por metro
C = S / 2
FONT_B = '/usr/share/fonts/opentype/inter/InterDisplay-BlackItalic.otf'
FONT_M = '/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf'

COMPOUNDS = {
    'soft': ('MACIO', (232, 34, 42)),
    'mid': ('MÉDIO', (243, 198, 19)),
    'hard': ('DURO', (242, 242, 238)),
    'inter': ('INTERMEDIÁRIO', (31, 174, 85)),
    'wet': ('CHUVA', (31, 111, 224)),
}


def rpx(r):
    return r * PX


def arc_text(img, text, font, radius_m, center_deg, color, spacing=1.0, outward=True):
    """Escreve o texto ao longo de um arco (leitura no sentido horário, topo para fora)."""
    draw_w = [font.getlength(ch) for ch in text]
    total = sum(draw_w) * spacing
    rad = rpx(radius_m)
    ang = math.radians(center_deg) - (total / rad) / 2 * (1 if outward else -1)
    for ch, w in zip(text, draw_w):
        a_mid = ang + (w * spacing / 2) / rad * (1 if outward else -1)
        if ch != ' ':
            tile = Image.new('RGBA', (int(font.size * 2), int(font.size * 2)), (0, 0, 0, 0))
            d = ImageDraw.Draw(tile)
            d.text((tile.width / 2, tile.height / 2), ch, font=font, fill=color, anchor='mm')
            rot = -math.degrees(a_mid) - 90 if outward else -math.degrees(a_mid) + 90
            tile = tile.rotate(rot, resample=Image.BICUBIC, expand=True)
            x = C + math.cos(a_mid) * rad
            y = C + math.sin(a_mid) * rad
            img.alpha_composite(tile, (int(x - tile.width / 2), int(y - tile.height / 2)))
        ang += (w * spacing) / rad * (1 if outward else -1)


def ring(img, r0, r1, color, gaps=()):
    """Anel de r0 a r1 (m) com vãos (graus início, fim) onde ficam as letras."""
    a = np.zeros((S, S), np.float32)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    rr = np.hypot(xx - C + 0.5, yy - C + 0.5) / PX
    th = (np.degrees(np.arctan2(yy - C + 0.5, xx - C + 0.5)) + 360) % 360
    aa = 1.5 / PX
    m = np.clip((rr - r0) / aa + 0.5, 0, 1) * np.clip((r1 - rr) / aa + 0.5, 0, 1)
    for g0, g1 in gaps:
        g0 %= 360; g1 %= 360
        inside = (th >= g0) & (th <= g1) if g0 <= g1 else (th >= g0) | (th <= g1)
        m[inside] = 0
    a = (m * 255).astype(np.uint8)
    layer = Image.new('RGBA', (S, S), color + (0,))
    layer.putalpha(Image.fromarray(a))
    img.alpha_composite(layer)


def base_rubber(seed=1):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    rr = np.hypot(xx - C, yy - C) / PX
    # borracha moldada: base quase preta, ruído fino e linhas concêntricas do molde
    n = rng.normal(0, 1, (S // 4, S // 4)).astype(np.float32)
    n = np.array(Image.fromarray(((n * 20) + 128).clip(0, 255).astype(np.uint8)).resize((S, S), Image.BICUBIC), np.float32) - 128
    lines = 2.2 * np.sin(rr * 2 * math.pi / 0.0016)
    v = 17 + n * 0.08 + lines * (rr > 0.25) * (rr < 0.34)
    rgb = np.stack([v, v, v * 1.06], -1).clip(0, 255).astype(np.uint8)
    img = Image.fromarray(rgb, 'RGB').convert('RGBA')
    return img


def sidewall(key):
    label, col = COMPOUNDS[key]
    img = base_rubber()
    big = ImageFont.truetype(FONT_B, 44)
    mid = ImageFont.truetype(FONT_M, 19)
    small = ImageFont.truetype(FONT_M, 12)
    white = (236, 236, 232, 255)
    grey = (120, 120, 124, 255)
    c4 = col + (255,)
    # anéis da cor do composto (vão onde entra o nome da marca) — desenho próprio VR GRIP
    gaps = [(60, 120), (240, 300)]
    ring(img, 0.316, 0.323, col, gaps)
    ring(img, 0.262, 0.266, col, [(150, 210), (330, 30)])
    # marca grande nos dois lados, na cor do composto
    for ang in (90, 270):
        arc_text(img, 'VR GRIP', big, 0.3055, ang, c4, 1.04)
    # nome do composto em branco entre as marcas
    for ang in (0, 180):
        arc_text(img, label, mid, 0.291, ang, white, 1.18)
    # inscrições técnicas pequenas (cinza do molde)
    for ang, txt in ((35, 'FORMULA V8 · RACING'), (145, '720 R18 · TUBELESS'), (215, 'PISTA · NÃO É PARA RUA'), (325, '◄ SENTIDO DE GIRO')):
        arc_text(img, txt, small, 0.2525, ang, grey, 1.12)
    # pontos de calibragem (marcas de balanceamento)
    d = ImageDraw.Draw(img)
    for ang in (12, 192):
        a = math.radians(ang); r = rpx(0.334)
        d.ellipse([C + math.cos(a) * r - 4, C + math.sin(a) * r - 4, C + math.cos(a) * r + 4, C + math.sin(a) * r + 4], fill=c4)
    return img


def polar_blur(img, deg=55, samples=48):
    """Borrão de giro: média ao longo do ângulo em torno do centro (câmera com a roda a 300 km/h)."""
    a = np.asarray(img.convert('RGB'), np.float32)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    dx, dy = xx - C + 0.5, yy - C + 0.5
    r = np.hypot(dx, dy); th = np.arctan2(dy, dx)
    acc = np.zeros_like(a)
    for k in range(samples):
        t = th + math.radians(deg) * (k / (samples - 1) - 0.5)
        sx = np.clip((C - 0.5 + r * np.cos(t)).round().astype(int), 0, S - 1)
        sy = np.clip((C - 0.5 + r * np.sin(t)).round().astype(int), 0, S - 1)
        acc += a[sy, sx]
    acc /= samples
    out = Image.fromarray(acc.clip(0, 255).astype(np.uint8), 'RGB').filter(ImageFilter.GaussianBlur(0.8))
    return out


def full_blur(img):
    """Acima de ~150 km/h as letras viram um anel contínuo da cor do composto."""
    return polar_blur(polar_blur(img, 120, 40), 360, 72)


# ------------------------------------------------------------------ banda (relevo)
TW, TH = 2048, 192   # u = volta inteira, v = largura


def tread_height(kind):
    h = np.ones((TH, TW), np.float32)
    yy, xx = np.mgrid[0:TH, 0:TW].astype(np.float32)
    v = yy / TH  # 0..1 largura
    u = xx / TW  # 0..1 volta
    if kind == 'slick':
        # três furinhos indicadores de desgaste por volta, em linha no centro
        for k in range(3):
            cu, cv = (k + 0.5) / 3, 0.5
            d = np.hypot((u - cu) * TW, (v - cv) * TH)
            h = np.minimum(h, np.clip(d / 6, 0, 1) * 0.6 + 0.4)
    elif kind == 'inter':
        # sulcos curtos inclinados em espinha (padrão próprio): 2 fileiras espelhadas + 2 canais finos
        pitch = TW / 64
        for side in (-1, 1):
            vc = 0.5 + side * 0.24
            s = ((u * TW + side * (v - vc) * TH * 1.6) % pitch) / pitch
            band = np.abs(v - vc) < 0.15
            groove = (np.abs(s - 0.5) < 0.09) & band
            h[groove] = 0.25
        for vc in (0.5,):
            h[np.abs(v - vc) < 0.012] = 0.35
    elif kind == 'wet':
        # 4 canais fundos circunferenciais + lamelas onduladas que tiram água para fora
        for vc in (0.2, 0.4, 0.6, 0.8):
            h[np.abs(v - vc) < 0.028] = 0.0
        pitch = TW / 48
        wave = np.sin(v * math.pi * 3) * pitch * 0.18
        for side in (-1, 1):
            s = ((u * TW + side * (v - 0.5) * TH * 2.4 + wave) % pitch) / pitch
            mask = (np.abs(s - 0.5) < 0.07) & ((v - 0.5) * side > 0.02)
            h[mask] = np.minimum(h[mask], 0.15)
    # bordas arredondadas (ombro)
    edge = np.clip(np.minimum(v, 1 - v) / 0.04, 0, 1)
    h = h * (0.7 + 0.3 * edge)
    return h


def normal_from_height(h, strength):
    gy, gx = np.gradient(h)
    nx, ny, nz = -gx * strength, -gy * strength, np.ones_like(h)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / l, ny / l, nz / l], -1)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8), 'RGB')


def main():
    for key in COMPOUNDS:
        img = sidewall(key)
        img.convert('RGB').save(os.path.join(OUT, f'side_{key}.webp'), quality=90, method=6)
        full_blur(img).save(os.path.join(OUT, f'side_{key}_blur.webp'), quality=90, method=6)
        print('flanco', key)
    for kind in ('slick', 'inter', 'wet'):
        h = tread_height(kind)
        hb = np.asarray(Image.fromarray((h * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
        Image.fromarray((hb * 255).astype(np.uint8)).save(os.path.join(OUT, f'tread_{kind}_h.png'), optimize=True)
        normal_from_height(hb, 9).save(os.path.join(OUT, f'tread_{kind}_nor.png'), optimize=True)
        print('banda', kind)


if __name__ == '__main__':
    main()
