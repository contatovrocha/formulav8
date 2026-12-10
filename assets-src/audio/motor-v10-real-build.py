# Som fiel: só áudio da gravação real (estéreo original), sem trocar o timbre.
# As puxadas reais entre trocas de marcha são encadeadas; as marchas altas são alongadas
# por WSOLA (estica o tempo sem mudar a frequência), para chegar a 30 s.
import numpy as np, wave
sr = 48000
w = wave.open('src2.wav'); ch = w.getnchannels()
x = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, ch).astype(np.float64) / 32768.
mono = x.mean(1)
def cut(a, b): return x[int(a * sr):int(b * sr)]
def wsola(seg, factor, fl=8192, tol=240):
    """WSOLA de qualidade: janelas Hann com 50% de sobreposição (soma constante) e busca amostra
    a amostra pela emenda mais parecida (correlação normalizada); sem o zumbido de "jogo travado"."""
    if abs(factor - 1) < 1e-3: return seg.copy()
    hs = fl // 2; m = seg.mean(1); n_out = int(len(seg) * factor)
    win = np.hanning(fl + 1)[:-1, None]
    out = np.zeros((n_out + fl, seg.shape[1])); ws = np.zeros((n_out + fl, 1)); prev = 0; o = 0
    while o + fl < n_out:
        ideal = int(o / factor)
        if o == 0: pos = 0
        else:
            nat = prev + hs
            if nat + fl > len(seg): break
            ref = m[nat:nat + hs]
            lo, hi = max(0, ideal - tol), min(len(seg) - fl, ideal + tol)
            if hi <= lo: break
            # correlação normalizada via convolução (todas as posições de uma vez)
            cand = m[lo:hi + hs]
            num = np.correlate(cand, ref, 'valid')
            en = np.sqrt(np.convolve(cand ** 2, np.ones(hs), 'valid')) + 1e-9
            pos = lo + int(np.argmax(num / en))
        out[o:o + fl] += seg[pos:pos + fl] * win; ws[o:o + fl] += win
        prev = pos; o += hs
    # bordas: divide pela soma das janelas (sem isto cada puxada começava num fade-in de 85 ms = "trava")
    return out[:o] / np.maximum(ws[:o], 0.05)
# puxadas reais (s): trocas da gravação em 6,16 / 7,32 / 8,55 / 9,92; corte de aceleração em 11,82
INTRO = (3.45, 4.29); A = (4.29, 6.16); B = (6.16, 7.32); C = (7.32, 8.55); D = (8.55, 9.92); E = (9.92, 11.82)
plan = [(INTRO, 1.0), (A, 1.0), (B, 1.15), (C, 1.25), (D, 1.3), (E, 1.25), (B, 1.45), (C, 1.5), (D, 1.55), (E, 1.5), (D, 1.6), (E, 1.6), (C, 1.6), (E, 0)]
parts = []; total = 0
for seg, f in plan[:-1]:
    p = wsola(cut(*seg), f); parts.append(p); total += len(p) / sr
# completa até 30 s com mais puxadas reais (alongamento máximo 1,7x: sem som "travado")
extra = [D, E]; i = 0
while total < 30.3:
    p = wsola(cut(*extra[i % 2]), 1.7); parts.append(p); total += len(p) / sr; i += 1
print('marchas:', len(parts))
# emendas contínuas: volume igualado e cross-fade de potência constante de 40 ms, alinhado pela
# forma de onda (busca ±3 ms o ponto em que as duas puxadas estão em fase)
rms = lambda a: np.sqrt(np.mean(a ** 2)) + 1e-9
X = int(0.04 * sr); S = int(0.003 * sr); y = parts[0]; t = len(y) / sr
for p in parts[1:]:
    p = p * (rms(y[-int(0.15 * sr):]) / rms(p[:int(0.15 * sr)]))
    tail = y[-X:].mean(1)
    best, off = -1e9, 0
    for k in range(0, 2 * S):
        h = p[k:k + X].mean(1); c = np.dot(tail, h) / (np.linalg.norm(h) + 1e-9)
        if c > best: best, off = c, k
    p = p[off:]
    a_ = np.linspace(0, np.pi / 2, X)[:, None]
    y = np.concatenate([y[:-X], y[-X:] * np.cos(a_) + p[:X] * np.sin(a_), p[X:]])
    print(f'troca em {t:5.2f} s'); t = len(y) / sr
# volume geral sobe devagar com as marchas (ganho igualado não pode achatar a aceleração)
y *= np.linspace(0.85, 1.0, len(y))[:, None]
y = y[:int(30 * sr)]
y[:int(0.08 * sr)] *= np.linspace(0, 1, int(0.08 * sr))[:, None]; y[-int(0.3 * sr):] *= np.linspace(1, 0, int(0.3 * sr))[:, None]
y *= 0.95 / np.abs(y).max()
o = wave.open('fiel.wav', 'w'); o.setnchannels(ch); o.setsampwidth(2); o.setframerate(sr)
o.writeframes((y * 32767).astype(np.int16).tobytes()); o.close()
print('duração', len(y) / sr)
