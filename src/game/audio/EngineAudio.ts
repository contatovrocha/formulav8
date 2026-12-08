/**
 * Motor por amostras (padrão de jogos de corrida): 3 loops curtos gravados em baixa, média e alta
 * rotação, com o tom normalizado. Em tempo real cada loop é afinado pelo rpm (playbackRate) e as
 * três faixas são misturadas conforme a rotação. O acelerador abre/fecha o filtro e o volume;
 * a troca de marcha corta o som por um instante e tirar o pé em alta solta estalos no escape.
 * Enquanto os arquivos carregam, toca um sintetizador simples de reserva.
 */
let shared: AudioContext | null = null;

/** Deve ser chamado dentro de um clique (o navegador só libera áudio após interação). */
export function unlockAudio(): AudioContext | null {
  try {
    shared ??= new AudioContext();
    if (shared.state === 'suspended') void shared.resume();
    return shared;
  } catch {
    return null;
  }
}

// frequência base (Hz) de cada loop, medida na preparação dos arquivos
const BANDS = [
  { name: 'low', base: 399.6 },
  { name: 'mid', base: 572.4 },
  { name: 'high', base: 739.9 },
] as const;

const cache = new Map<string, Promise<AudioBuffer | null>>();
function loadBuffer(ctx: AudioContext, name: string): Promise<AudioBuffer | null> {
  const key = name;
  if (!cache.has(key)) {
    cache.set(key, fetch(`./audio/engine-${name}.wav`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => null));
  }
  return cache.get(key)!;
}

/** Peso de cada faixa para uma frequência (triangular em escala log, soma = 1). */
export function bandWeights(freq: number): number[] {
  const lf = Math.log(freq);
  const c = BANDS.map((b) => Math.log(b.base));
  if (lf <= c[0]) return [1, 0, 0];
  if (lf >= c[2]) return [0, 0, 1];
  const i = lf < c[1] ? 0 : 1;
  const t = (lf - c[i]) / (c[i + 1] - c[i]);
  const w = [0, 0, 0];
  w[i] = Math.cos((t * Math.PI) / 2); w[i + 1] = Math.sin((t * Math.PI) / 2);
  const s = w[0] + w[1] + w[2];
  return w.map((v) => v / s);
}

export class EngineAudio {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly engineBus: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly cut: GainNode;
  private readonly bandGains: GainNode[] = [];
  private readonly bandSources: (AudioBufferSourceNode | null)[] = [null, null, null];
  private readonly synth: OscillatorNode;
  private readonly synthGain: GainNode;
  private readonly windGain: GainNode;
  private readonly tyreGain: GainNode;
  private readonly noiseBuf: AudioBuffer;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private loaded = false;
  private disposed = false;
  private lastRpm = 0;
  private lastThrottle = 0;
  private nextPop = 0;

  constructor(ctx: AudioContext, volume: number) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = volume * 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // motor: faixas -> corte de marcha -> filtro do acelerador -> bus
    this.engineBus = ctx.createGain(); this.engineBus.gain.value = 0.5;
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.Q.value = 0.9; this.tone.frequency.value = 3000;
    this.cut = ctx.createGain(); this.cut.gain.value = 1;
    this.cut.connect(this.tone).connect(this.engineBus).connect(this.master);
    for (let i = 0; i < 3; i++) { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.cut); this.bandGains.push(g); }

    // reserva sintetizada até os loops carregarem
    this.synthGain = ctx.createGain(); this.synthGain.gain.value = 0.12;
    this.synth = ctx.createOscillator(); this.synth.type = 'sawtooth'; this.synth.frequency.value = 300;
    this.synth.connect(this.synthGain).connect(this.cut); this.synth.start(); this.sources.push(this.synth);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.windGain = this.noise('lowpass', 900, 0.7);
    this.tyreGain = this.noise('bandpass', 2300, 8);

    void Promise.all(BANDS.map((b) => loadBuffer(ctx, b.name))).then((bufs) => {
      if (this.disposed || bufs.some((b) => !b)) return;
      bufs.forEach((buf, i) => {
        const s = ctx.createBufferSource();
        s.buffer = buf; s.loop = true;
        s.connect(this.bandGains[i]);
        s.start(ctx.currentTime, Math.random() * buf!.duration); // fases diferentes evitam batimento
        this.bandSources[i] = s; this.sources.push(s);
      });
      this.loaded = true;
      this.synthGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    });
  }

  private noise(type: BiquadFilterType, freq: number, q: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master); src.start();
    this.sources.push(src);
    return g;
  }

  /** Estalo curto no escape (desaceleração em alta). */
  private pop(t: number): void {
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500 + Math.random() * 900; f.Q.value = 1.4;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5 + Math.random() * 0.4, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + Math.random() * 0.05);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.12);
  }

  update(rpm: number, throttle: number, speed: number, slip: number): void {
    if (this.disposed) return;
    const t = this.ctx.currentTime;
    const freq = (rpm / 60) * 4; // V8 4 tempos: 4 ignições por volta (11.500 rpm ≈ 767 Hz)

    if (this.loaded) {
      const w = bandWeights(freq);
      BANDS.forEach((b, i) => {
        this.bandSources[i]!.playbackRate.setTargetAtTime(freq / b.base, t, 0.015);
        this.bandGains[i].gain.setTargetAtTime(w[i], t, 0.04);
      });
    } else {
      this.synth.frequency.setTargetAtTime(freq, t, 0.03);
    }

    // acelerador: abre filtro e volume; sem pé: som abafado de desaceleração
    const rpmN = Math.min(1, Math.max(0, (rpm - 4000) / 7500));
    this.tone.frequency.setTargetAtTime(throttle > 0.05 ? 2600 + rpmN * 9000 : 1100 + rpmN * 1600, t, throttle > 0.05 ? 0.03 : 0.08);
    this.engineBus.gain.setTargetAtTime((throttle > 0.05 ? 0.42 + 0.38 * throttle : 0.26) * (0.75 + 0.35 * rpmN), t, 0.05);

    // troca de marcha para cima: rpm cai de uma vez com o pé no fundo
    if (throttle > 0.5 && this.lastRpm - rpm > 1200) {
      this.cut.gain.cancelScheduledValues(t);
      this.cut.gain.setValueAtTime(0.15, t);
      this.cut.gain.linearRampToValueAtTime(1, t + 0.09);
    }
    // estalos ao tirar o pé em alta rotação
    if (throttle < 0.05 && rpm > 7500) {
      const justLifted = this.lastThrottle > 0.5;
      if (justLifted || t >= this.nextPop) {
        this.pop(t + Math.random() * 0.03);
        this.nextPop = t + 0.08 + Math.random() * 0.25;
      }
    }
    this.lastRpm = rpm; this.lastThrottle = throttle;

    this.windGain.gain.setTargetAtTime(Math.min(0.45, (speed / 90) ** 2 * 0.45), t, 0.2);
    this.tyreGain.gain.setTargetAtTime(slip * 0.35, t, 0.05);
  }

  setVolume(v: number): void {
    this.master.gain.setTargetAtTime(v * 0.5, this.ctx.currentTime, 0.1);
  }

  dispose(): void {
    this.disposed = true;
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    const sources = this.sources.slice();
    setTimeout(() => { for (const s of sources) { try { s.stop(); s.disconnect(); } catch { /* ignore */ } } this.master.disconnect(); }, 200);
  }
}
