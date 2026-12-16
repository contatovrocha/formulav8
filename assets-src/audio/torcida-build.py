"""
Gera os loops da torcida (public/audio/crowd-murmur.wav e crowd-cheer.wav).

Sem gravação externa: cada pessoa da arquibancada é uma voz sintetizada (pulso glótico com
tremor de tom, filtrado por formantes de vogais do português), em distâncias e lados diferentes,
com reverberação de estádio. "murmur" = gente falando/torcendo baixo, com palmas esparsas;
"cheer" = grito longo de vogais abertas, assobios e palmas, para a passagem dos carros.
Os dois fecham em loop sem emenda (cruzamento do rabo com a cabeça).

Uso: python3 assets-src/audio/torcida-build.py   (precisa de numpy e scipy)
"""
import os
import wave

import numpy as np
from scipy.signal import butter, lfilter, fftconvolve

SR = 22050
rng = np.random.default_rng(26)
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'audio')

# formantes (F1, F2, F3) de vogais, voz masculina; feminina = ×1,17
VOWELS = {
    'a': (800, 1300, 2600), 'é': (600, 1800, 2600), 'ê': (450, 2000, 2700), 'i': (300, 2300, 3000),
    'ó': (600, 950, 2500), 'ô': (450, 850, 2500), 'u': (320, 800, 2400),
}
SHOUT = ['a', 'a', 'é', 'ó', 'ê', 'u', 'ô']


def smooth_noise(n, rate_hz):
    """Ruído suave (tremor de tom/volume) com variação por volta de rate_hz."""
    k = max(2, int(n * rate_hz / SR) + 2)
    pts = rng.standard_normal(k)
    return np.interp(np.linspace(0, k - 1, n), np.arange(k), pts)


def glottal(f0):
    """Pulso glótico: dente de serra no tom variável, amaciado (-12 dB/oitava) + sopro."""
    ph = np.cumsum(f0 / SR) % 1.0
    saw = 1.0 - 2.0 * ph
    b, a = butter(1, 700 / (SR / 2))
    src = lfilter(b, a, saw) * 3.0
    src += rng.standard_normal(len(f0)) * 0.06
    return src


def formant(x, vowel, scale, shout):
    out = np.zeros_like(x)
    f1, f2, f3 = VOWELS[vowel]
    if shout:
        f1 *= 1.15  # grito abre a boca: F1 sobe
    for f, g, bw in ((f1 * scale, 1.0, 110), (f2 * scale, 0.55, 150), (f3 * scale, 0.25, 220)):
        f = min(f, SR / 2 * 0.9)
        b, a = butter(2, [max(50, f - bw) / (SR / 2), min(SR / 2 * 0.95, f + bw) / (SR / 2)], btype='band')
        out += lfilter(b, a, x) * g
    return out


def env(n, att, rel):
    e = np.ones(n)
    a = min(n // 2, int(att * SR)); r = min(n // 2, int(rel * SR))
    if a: e[:a] = np.linspace(0, 1, a) ** 1.5
    if r: e[-r:] = np.linspace(1, 0, r) ** 1.5
    return e


def place(track, seg, at, gain):
    end = min(len(track), at + len(seg))
    if end > at:
        track[at:end] += seg[:end - at] * gain


def voice_talk(n):
    """Pessoa falando/comentando: sílabas curtas, entonação de fala, pausas."""
    female = rng.random() < 0.4
    base = rng.uniform(190, 250) if female else rng.uniform(95, 140)
    scale = 1.17 if female else 1.0
    out = np.zeros(n)
    t = int(rng.uniform(0, 1.5) * SR)
    while t < n:
        phrase = rng.integers(3, 12)
        contour = rng.uniform(0.9, 1.25)
        for k in range(phrase):
            d = int(rng.uniform(0.11, 0.3) * SR)
            f0 = base * (contour - 0.2 * k / phrase) * (1 + 0.04 * smooth_noise(d, 8))
            seg = formant(glottal(f0), rng.choice(list(VOWELS)), scale, False)
            seg *= env(d, 0.02, 0.05) * rng.uniform(0.5, 1.0)
            # consoante: ruído curto antes da vogal
            if rng.random() < 0.6:
                c = int(0.03 * SR)
                b, a = butter(2, [2000 / (SR / 2), 6000 / (SR / 2)], btype='band')
                place(out, lfilter(b, a, rng.standard_normal(c)) * env(c, 0.005, 0.02) * 0.25, t, 1)
            place(out, seg, t, 1)
            t += d + int(rng.uniform(0.0, 0.06) * SR)
        t += int(rng.uniform(0.3, 1.6) * SR)
    return out


def voice_shout(n, density):
    """Torcedor gritando: vogais abertas longas, tom alto subindo e caindo."""
    female = rng.random() < 0.35
    base = rng.uniform(320, 430) if female else rng.uniform(170, 260)
    scale = 1.17 if female else 1.0
    out = np.zeros(n)
    t = int(rng.uniform(0, 0.8) * SR)
    while t < n:
        d = int(rng.uniform(0.6, 2.2) * SR)
        x = np.linspace(0, 1, d)
        glide = 1 + rng.uniform(0.05, 0.25) * np.sin(np.pi * np.clip(x * 1.3, 0, 1))
        f0 = base * glide * (1 + 0.025 * smooth_noise(d, 6)) * (1 + 0.012 * np.sin(2 * np.pi * rng.uniform(4.5, 6.5) * x * d / SR))
        seg = formant(glottal(f0), rng.choice(SHOUT), scale, True)
        seg = np.tanh(seg * 1.6) / 1.6  # garganta forçada
        seg *= env(d, 0.06, 0.35) * (1 + 0.15 * smooth_noise(d, 5))
        place(out, seg, t, rng.uniform(0.6, 1.0))
        t += d + int(rng.uniform(0.1, 1.0) / density * SR)
    return out


def claps(n, per_sec):
    out = np.zeros(n)
    count = int(per_sec * n / SR)
    b, a = butter(2, [900 / (SR / 2), 4200 / (SR / 2)], btype='band')
    for _ in range(count):
        c = int(rng.uniform(0.012, 0.03) * SR)
        burst = lfilter(b, a, rng.standard_normal(c)) * np.exp(-np.linspace(0, 6, c))
        place(out, burst, int(rng.uniform(0, n - c)), rng.uniform(0.2, 1.0))
    return out


def whistle(n):
    d = int(rng.uniform(0.3, 0.9) * SR)
    x = np.linspace(0, 1, d)
    f = rng.uniform(2200, 3100) * (1 + rng.uniform(0.05, 0.2) * np.sin(np.pi * x)) * (1 + 0.01 * smooth_noise(d, 20))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) + 0.05 * rng.standard_normal(d)
    out = np.zeros(n)
    place(out, s * env(d, 0.03, 0.12), int(rng.uniform(0, n - d)), 1)
    return out


def stadium_ir(seconds):
    n = int(seconds * SR)
    ir = rng.standard_normal((2, n)) * np.exp(-np.linspace(0, 7.5, n))
    b, a = butter(1, 3500 / (SR / 2))
    ir = lfilter(b, a, ir, axis=1)
    ir[:, :int(0.012 * SR)] = 0  # primeira reflexão depois do som direto
    return ir / np.sqrt((ir ** 2).sum(axis=1, keepdims=True))


def spread(mono_list, near_frac):
    """Coloca cada voz num lado e numa distância: longe = mais baixo e mais abafado."""
    n = len(mono_list[0])
    st = np.zeros((2, n))
    for m in mono_list:
        dist = rng.uniform(4, 9) if rng.random() < near_frac else rng.uniform(10, 60)
        g = 4.0 / dist
        cut = 9000 / (1 + dist / 25)
        b, a = butter(1, min(cut, SR / 2 * 0.9) / (SR / 2))
        m = lfilter(b, a, m) * g
        p = rng.uniform(-1, 1)
        st[0] += m * np.cos((p + 1) * np.pi / 4)
        st[1] += m * np.sin((p + 1) * np.pi / 4)
    return st


def loopify(st, length):
    """Fecha em loop: o pedaço depois do fim é cruzado sobre o começo."""
    x = st.shape[1] - length
    fade = np.sin(np.linspace(0, np.pi / 2, x)) ** 2
    out = st[:, :length].copy()
    out[:, :x] = out[:, :x] * fade + st[:, length:length + x] * (1 - fade)
    return out


def render(seconds, kind):
    length = int(seconds * SR); n = length + int(1.5 * SR)
    if kind == 'murmur':
        voices = [voice_talk(n) for _ in range(70)] + [voice_shout(n, 0.25) * 0.5 for _ in range(10)]
        st = spread(voices, 0.15)
        st += spread([claps(n, 5)], 0) * 0.8
        dry, wet = 0.75, 0.55
    else:
        voices = [voice_shout(n, 1.0) for _ in range(90)] + [voice_talk(n) * 0.4 for _ in range(15)]
        st = spread(voices, 0.25)
        st += spread([claps(n, 70) for _ in range(2)], 0.2) * 1.2
        st += spread([whistle(n) for _ in range(6)], 0.3) * 0.35
        dry, wet = 0.8, 0.5
    ir = stadium_ir(1.6)
    rev = np.stack([fftconvolve(st[0], ir[0])[:n], fftconvolve(st[1], ir[1])[:n]])
    mix = st * dry + rev * wet
    b, a = butter(2, 90 / (SR / 2), btype='high')  # sem ronco grave (o motor ocupa essa faixa)
    mix = lfilter(b, a, mix, axis=1)
    out = loopify(mix, length)
    out /= np.max(np.abs(out)) / 0.89
    return out


def write(path, st):
    data = (np.clip(st.T, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(data.tobytes())
    print(path, f'{os.path.getsize(path) / 1024:.0f} KB')


if __name__ == '__main__':
    write(os.path.join(OUT, 'crowd-murmur.wav'), render(7.0, 'murmur'))
    write(os.path.join(OUT, 'crowd-cheer.wav'), render(6.0, 'cheer'))
