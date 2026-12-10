"""
Gera os loops de giro constante do motor V10 (public/audio/engine-v10-loops.wav + .json) a partir
da gravação real aprovada (som-real-formula1-v10.mp3, puxadas de 4,29 a 11,82 s).

Por que loops: tocar grãos da gravação "andando" pela puxada travava no agudo — em marcha alta
o giro do jogo sobe devagar (ou fica parado na reta), a leitura ia e voltava no mesmo trecho e o
ouvido percebe um ciclo de 0,5 s ("falha"/"travamento"). Com um loop por faixa de giro, já no tom
certo, o jogo só ajusta a velocidade de leitura (±3%) e cruza o volume entre loops vizinhos.

Etapas para cada tom-alvo P (ignição, Hz), de 760 a 1621 Hz em passos de 6%:
 1. junta os trechos da gravação (de todas as puxadas, fora das trocas) cujo tom está a ±10% de P;
 2. "achata" o tom de cada trecho em P por varispeed (lê mais rápido/devagar seguindo o tom medido
    a cada 10 ms — como uma fita, sem artefato de processamento);
 3. emenda os trechos em fase (correlação) com cross-fade de potência constante;
 4. Rubber Band (motor R3 "finer", sem mexer no tom) estica o material até ter 2,4 s quando falta;
    nos tons fora da gravação (< 1.017 Hz ou > 1.526 Hz) o Rubber Band também muda o tom;
 5. fecha o loop: o fim é cruzado com o começo no ponto em que as formas de onda estão em fase.
Dependências: numpy, scipy, soundfile, pylibrb (Rubber Band). Uso (na pasta assets-src/audio):
  ffmpeg -i som-real-formula1-v10.mp3 -ar 44100 ref.wav
  python3 motor-v10-loops-build.py ref.wav motor-v10-tom.json ../../public/audio
(motor-v10-tom.json: tom de ignição medido a cada 10 ms nas puxadas, a partir de 4,29 s.)
"""
import json, sys
import numpy as np, soundfile as sf, pylibrb as rb
from scipy.signal import resample_poly, savgol_filter

src, track, out = sys.argv[1], sys.argv[2], sys.argv[3]
x, sr = sf.read(src); A, B = 4.29, 11.82
x = x[int(A * sr):int(B * sr)]
_tr = json.load(open(track)); ts, fs = np.array(_tr['t']), np.array(_tr['f'])
SR_OUT = 32000; LOOP = 2.0; XF = 0.06

# quadros válidos (fora das trocas de marcha)
ok = np.ones(len(fs), bool)
for i in range(3, len(fs)):
    if fs[i - 3] - fs[i] > 25:
        ok[(ts >= ts[i] - 0.07) & (ts <= ts[i] + 0.15)] = False
ok[:3] = ok[-6:] = False
# tom suavizado por trecho contínuo
runs = []; i = 0
while i < len(fs):
    if ok[i]:
        j = i
        while j + 1 < len(fs) and ok[j + 1]: j += 1
        if j - i >= 8: runs.append((i, j))
        i = j + 1
    else: i += 1
fsm = fs.copy()
for i, j in runs: fsm[i:j + 1] = savgol_filter(fs[i:j + 1], min(15, (j - i + 1) // 2 * 2 - 1), 2)

def varispeed(seg_t0, seg_t1, P):
    """Lê a gravação de seg_t0 a seg_t1 com velocidade P/f(t): tom constante P."""
    up = 4; xs = resample_poly(x, up, 1, axis=0); srs = sr * up
    pos = seg_t0; outp = []
    while pos < seg_t1:
        f = np.interp(pos, ts, fsm); outp.append(pos); pos += (P / f) / sr
    outp = np.array(outp) * srs
    k = np.floor(outp).astype(int); fr = (outp - k)[:, None]
    return xs[k] * (1 - fr) + xs[k + 1] * fr

def best_join(a, b, n, search):
    """Deslocamento de b (0..search) que melhor continua a forma de onda do fim de a."""
    tail = a[-n:].mean(1); best, off = -1e9, 0
    for k in range(max(1, min(search, len(b) - n))):
        h = b[k:k + n].mean(1); c = np.dot(tail, h) / (np.linalg.norm(h) * np.linalg.norm(tail) + 1e-9)
        if c > best: best, off = c, k
    return off

def splice(a, b):
    n = int(XF * sr); off = best_join(a, b, n, int(0.012 * sr)); b = b[off:]
    b = b * (np.sqrt(np.mean(a[-n * 3:] ** 2)) / (np.sqrt(np.mean(b[:n * 3] ** 2)) + 1e-9))
    w = np.linspace(0, np.pi / 2, n)[:, None]
    return np.concatenate([a[:-n], a[-n:] * np.cos(w) + b[:n] * np.sin(w), b[n:]])

def rubberband(audio, time_ratio=1.0, pitch=1.0):
    st = rb.RubberBandStretcher(sample_rate=sr, channels=2,
        options=rb.Option.PROCESS_OFFLINE | rb.Option.ENGINE_FINER | rb.Option.CHANNELS_TOGETHER | rb.Option.WINDOW_STANDARD,
        initial_time_ratio=time_ratio, initial_pitch_scale=pitch)
    a = np.ascontiguousarray(audio.T.astype(np.float32))
    st.set_max_process_size(a.shape[1]); st.study(a, final=True); st.process(a, final=True)
    return st.retrieve_available().T.astype(np.float64)

fmin, fmax = fsm[ok].min(), fsm[ok].max()
levels = [round(760 * 1.06 ** k, 1) for k in range(14)]
loops = []; index = []
for P in levels:
    src_P = min(max(P, fmin * 1.02), fmax * 0.98)   # tom disponível na gravação
    segs = []
    for i, j in runs:
        sel = np.where(np.abs(fsm[i:j + 1] / src_P - 1) < 0.1)[0]
        if len(sel) < 10: continue
        segs.append((ts[i + sel[0]], ts[i + sel[-1]] + 0.01))
    segs.sort(key=lambda s: -(s[1] - s[0]))
    parts = [varispeed(a, b, src_P) for a, b in segs[:8]]
    y = parts[0]
    for p in parts[1:]: y = splice(y, p)
    need = (LOOP + XF + 0.1) * sr
    ratio = max(1.0, need / len(y)) * 1.02
    y = rubberband(y, ratio, P / src_P) if (ratio > 1.03 or abs(P / src_P - 1) > 0.002) else y
    # fecha o loop
    n = int(XF * sr); L = int(LOOP * sr)
    body = y[:L + n + int(0.012 * sr)]
    off = best_join(body[:L], body[L - int(0.006 * sr):], n, int(0.012 * sr))
    start = L - int(0.006 * sr) + off   # amostra em que o "depois do fim" continua em fase
    w = np.linspace(0, np.pi / 2, n)[:, None]
    loop = body[:start].copy()
    loop[:n] = body[start:start + n] * np.cos(w) + loop[:n] * np.sin(w)
    loop = resample_poly(loop, SR_OUT, sr, axis=0)
    loop /= np.sqrt(np.mean(loop ** 2)) / 0.18   # todos com o mesmo volume
    index.append({'pitch': P, 'start': sum(len(l) for l in loops) / SR_OUT, 'dur': len(loop) / SR_OUT,
                  'sources': len(parts), 'stretch': round(ratio, 2), 'shift': round(P / src_P, 3)})
    loops.append(loop)
    print(P, 'trechos', len(parts), 'esticado', round(ratio, 2), 'tom x', round(P / src_P, 3), 'dur', round(len(loop) / SR_OUT, 3))
allx = np.concatenate(loops); allx *= 0.92 / np.abs(allx).max()
for it in index: it['gain'] = 1.0
sf.write(f'{out}/engine-v10-loops.wav', allx, SR_OUT, subtype='PCM_16')
json.dump({'sr': SR_OUT, 'loops': index}, open(f'{out}/engine-v10-loops.json', 'w'), indent=0)
