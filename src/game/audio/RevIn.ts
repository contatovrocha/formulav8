import { loadBuffer } from './EngineAudio';

/**
 * Ronco de apresentação na tela de escolha: o carro entra pela lateral acelerando ("vrum") e
 * assenta em marcha lenta. Cada equipe tem o próprio motor: tom de giro, brilho (filtro) e
 * aspereza diferentes, sobre a gravação real do V10 (loop de marcha lenta).
 */
const VOICES: Record<string, { pitch: number; bright: number; grit: number }> = {
  fc: { pitch: 1.0, bright: 5200, grit: 1.3 },
  kestrel: { pitch: 1.08, bright: 6800, grit: 1.1 },   // V8: agudo e limpo
  vantor: { pitch: 1.04, bright: 6000, grit: 1.0 },    // Falume
  ignis: { pitch: 0.94, bright: 4200, grit: 1.7 },     // grave e rouco
  aurum: { pitch: 0.98, bright: 3600, grit: 1.4 },     // Million
  nordlys: { pitch: 1.12, bright: 7400, grit: 0.9 },
  halcyon: { pitch: 1.02, bright: 5600, grit: 1.2 },   // Hall School
  solaris: { pitch: 1.15, bright: 8000, grit: 1.0 },
  atlas: { pitch: 0.9, bright: 3800, grit: 1.5 },
  cinder: { pitch: 0.96, bright: 4600, grit: 1.9 },    // Clube do RØI
  korven: { pitch: 1.06, bright: 5000, grit: 1.6 },
};

let current: { stop: () => void } | null = null;

function shaper(ctx: BaseAudioContext, k: number): WaveShaperNode {
  const n = 1024; const c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  const w = ctx.createWaveShaper(); w.curve = c; w.oversample = '2x'; return w;
}

/** dir: 1 = entra pela direita, -1 = pela esquerda (o som anda junto com o carro). */
export function playRevIn(ctx: AudioContext | null, team: string, dir: number, volume = 0.7): void {
  if (!ctx) return;
  current?.stop();
  const v = VOICES[team] ?? VOICES.fc;
  let alive = true;
  current = { stop: () => { alive = false; } };
  void loadBuffer(ctx, 'idle').then((buf) => {
    if (!buf || !alive) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + 0.02;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const p = src.playbackRate;
    // entrando: sobe de giro (aceleração), corta, assenta em lenta
    p.setValueAtTime(1.25 * v.pitch, t);
    p.linearRampToValueAtTime(1.95 * v.pitch, t + 0.42);
    p.exponentialRampToValueAtTime(1.05 * v.pitch, t + 0.95);
    p.linearRampToValueAtTime(1.0 * v.pitch, t + 2.2);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(v.bright * 1.3, t); lp.frequency.exponentialRampToValueAtTime(v.bright * 0.55, t + 1.4);
    const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 160; low.gain.value = 6;
    const sat = shaper(ctx, v.grit);
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(0.85 * dir, t); pan.pan.linearRampToValueAtTime(0, t + 0.55);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.12);
    g.gain.setValueAtTime(volume, t + 0.5);
    g.gain.exponentialRampToValueAtTime(volume * 0.35, t + 1.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    src.connect(low).connect(sat).connect(lp).connect(pan).connect(g).connect(ctx.destination);
    src.start(t); src.stop(t + 2.7);
    current = { stop: () => { alive = false; const n = ctx.currentTime; g.gain.cancelScheduledValues(n); g.gain.setTargetAtTime(0.0001, n, 0.05); try { src.stop(n + 0.3); } catch { /* já parou */ } } };
  });
}

export function stopRevIn(): void { current?.stop(); current = null; }
