/**
 * Motor do jogador por síntese granular a partir de uma gravação onboard de aceleração
 * com o pé no fundo (3 marchas, tom subindo de forma contínua). A cada ~45 ms toca um "grão"
 * de 90 ms da gravação, tirado do trecho cujo tom corresponde ao giro atual; se o giro
 * continua subindo, a leitura segue em frente na gravação (a aceleração real se ouve tal
 * como foi gravada), e o resto da afinação é feita pela velocidade de leitura.
 * O acelerador abre/fecha filtro e volume; a troca de marcha corta o som por um instante e
 * tirar o pé em alta solta estalos no escape. Enquanto os arquivos carregam, toca um
 * sintetizador simples de reserva.
 *
 * Os rivais (BotAudio) usam um loop curto afinado pelo giro, com volume pela distância,
 * abafamento do ar, lado esquerdo/direito e efeito Doppler.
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

interface PitchMap { t: number[]; f: number[]; ok: number[]; hop: number }
let mapPromise: Promise<PitchMap | null> | null = null;
function loadMap(): Promise<PitchMap | null> {
  mapPromise ??= fetch('./audio/engine-onboard.json').then((r) => (r.ok ? r.json() as Promise<PitchMap> : null)).catch(() => null);
  return mapPromise;
}

const REDLINE = 11500;
const GRAIN = 0.09;   // duração do grão (s)
const HOP = GRAIN / 2; // grãos sobrepostos pela metade (janela de Hann soma constante)
const HANN = (() => { const n = 64; const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)); return a; })();

/** Escolhe de onde ler cada grão na gravação para soar no tom pedido. */
export class GrainPicker {
  private readonly good: number[] = []; // índices de quadros utilizáveis, ordenados por tom
  readonly fMin: number; readonly fMax: number;
  private pos = -1;
  constructor(private readonly map: PitchMap, private readonly duration: number) {
    map.f.forEach((f, i) => { if (map.ok[i] && f < 598) this.good.push(i); });
    this.good.sort((a, b) => map.f[a] - map.f[b]);
    this.fMin = map.f[this.good[0]]; this.fMax = map.f[this.good[this.good.length - 1]];
  }
  private pitchAt(t: number): { f: number; ok: boolean } {
    const i = Math.min(this.map.t.length - 1, Math.max(0, Math.round((t - this.map.t[0]) / this.map.hop)));
    return { f: this.map.f[i], ok: !!this.map.ok[i] && this.map.f[i] < 598 };
  }
  /**
   * Devolve posição (s) e velocidade de leitura. `select` escolhe o trecho da gravação (pelo tom
   * gravado) e `target` é o tom final que deve soar — a diferença vira velocidade de leitura.
   */
  next(target: number, select = target, random = Math.random): { offset: number; rate: number } {
    const want = Math.min(this.fMax, Math.max(this.fMin, select));
    // continuidade: seguir lendo em frente enquanto o tom gravado acompanha o pedido
    if (this.pos >= 0) {
      const ahead = this.pos + HOP * Math.max(0.3, target / this.pitchAt(this.pos).f);
      const p = this.pitchAt(ahead);
      if (p.ok && Math.abs(p.f - want) < 5 && ahead + GRAIN * 2 < this.duration) {
        this.pos = ahead;
        return this.result(target, p.f);
      }
    }
    // senão, salta para um trecho com o tom certo (aleatório entre os mais próximos)
    let lo = 0, hi = this.good.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.map.f[this.good[m]] < want) lo = m + 1; else hi = m; }
    const span = 6;
    const k = Math.min(this.good.length - 1, Math.max(0, lo + Math.floor((random() - 0.5) * 2 * span)));
    const i = this.good[k];
    this.pos = this.map.t[i];
    return this.result(target, this.map.f[i]);
  }
  private result(target: number, recorded: number) {
    const rate = target / recorded;
    const offset = Math.min(this.duration - GRAIN * rate - 0.01, Math.max(0, this.pos - (GRAIN * rate) / 2));
    return { offset, rate };
  }
}

/** Tom (Hz, na escala da gravação) para um giro: o corte a 11.500 rpm cai no topo da gravação. */
export function recordedPitch(rpm: number, fMax: number): number {
  return fMax * (rpm / REDLINE);
}

/**
 * Trecho da gravação a usar para um giro: a faixa útil do motor no jogo (7.500 → 11.500 rpm)
 * percorre a gravação inteira, então o timbre evolui junto com a aceleração.
 */
export function selectPitch(rpm: number, fMin: number, fMax: number): number {
  return fMin + (fMax - fMin) * Math.min(1, Math.max(0, (rpm - 7500) / 4000));
}

export class EngineAudio {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly engineBus: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly cut: GainNode;
  private readonly grainBus: GainNode;
  private picker: GrainPicker | null = null;
  private onboard: AudioBuffer | null = null;
  private nextGrain = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private rpm = 4000;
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
    this.grainBus = ctx.createGain(); this.grainBus.gain.value = 1.1; this.grainBus.connect(this.cut);

    // reserva sintetizada até os loops carregarem
    this.synthGain = ctx.createGain(); this.synthGain.gain.value = 0.12;
    this.synth = ctx.createOscillator(); this.synth.type = 'sawtooth'; this.synth.frequency.value = 300;
    this.synth.connect(this.synthGain).connect(this.cut); this.synth.start(); this.sources.push(this.synth);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.windGain = this.noise('lowpass', 900, 0.7);
    this.tyreGain = this.noise('bandpass', 2300, 8);

    void Promise.all([loadBuffer(ctx, 'onboard'), loadMap()]).then(([buf, map]) => {
      if (this.disposed || !buf || !map) return;
      this.onboard = buf;
      this.picker = new GrainPicker(map, buf.duration);
      this.loaded = true;
      this.synthGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
      this.nextGrain = ctx.currentTime + 0.05;
      this.timer = setInterval(() => this.schedule(), 20);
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

  /** Agenda os grãos dos próximos ~100 ms com o giro mais recente. */
  private schedule(): void {
    if (this.disposed || !this.picker || !this.onboard) return;
    const now = this.ctx.currentTime;
    if (this.nextGrain < now) this.nextGrain = now + 0.01; // aba voltou do segundo plano
    while (this.nextGrain < now + 0.1) {
      const pk = this.picker;
      const { offset, rate } = pk.next(recordedPitch(this.rpm, pk.fMax), selectPitch(this.rpm, pk.fMin, pk.fMax));
      const t = this.nextGrain;
      const src = this.ctx.createBufferSource();
      src.buffer = this.onboard; src.playbackRate.value = rate;
      const g = this.ctx.createGain(); g.gain.value = 0;
      g.gain.setValueCurveAtTime(HANN, t, GRAIN);
      src.connect(g).connect(this.grainBus);
      src.start(t, offset, GRAIN * rate + 0.005);
      src.onended = () => { src.disconnect(); g.disconnect(); };
      this.nextGrain += HOP;
    }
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

    this.rpm = rpm;
    if (!this.loaded) this.synth.frequency.setTargetAtTime(freq, t, 0.03);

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
    if (this.timer) clearInterval(this.timer);
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    const sources = this.sources.slice();
    setTimeout(() => { for (const s of sources) { try { s.stop(); s.disconnect(); } catch { /* ignore */ } } this.master.disconnect(); }, 200);
  }
}

interface BotVoice { src: AudioBufferSourceNode; filter: BiquadFilterNode; pan: StereoPannerNode; gain: GainNode }
export interface Listener { x: number; z: number; heading: number; speed: number }
export interface BotSound { x: number; z: number; heading: number; speed: number; rpm: number }

const SOUND_SPEED = 343; // m/s

/**
 * Som dos rivais: cada carro tem seu loop afinado pelo giro. Mais perto = mais alto e mais
 * brilhante (o ar abafa os agudos com a distância); o lado acompanha a posição em relação
 * ao seu carro; e o tom muda com a velocidade relativa (Doppler): sobe quando o carro vem
 * na sua direção e cai quando se afasta — o "nhééém-óóóm" de quem passa.
 */
export class BotAudio {
  private readonly out: GainNode;
  private readonly voices: BotVoice[] = [];
  private disposed = false;
  private readonly base = BANDS[1].base;

  constructor(private readonly ctx: AudioContext, volume: number, count: number) {
    this.out = ctx.createGain(); this.out.gain.value = volume * 0.5;
    this.out.connect(ctx.destination);
    void loadBuffer(ctx, 'mid').then((buf) => {
      if (this.disposed || !buf) return;
      for (let i = 0; i < count; i++) {
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 2000; filter.Q.value = 0.7;
        const pan = ctx.createStereoPanner();
        const gain = ctx.createGain(); gain.gain.value = 0;
        src.connect(filter).connect(pan).connect(gain).connect(this.out);
        src.start(ctx.currentTime, Math.random() * buf.duration);
        this.voices.push({ src, filter, pan, gain });
      }
    });
  }

  update(me: Listener, bots: BotSound[]): void {
    if (this.disposed || !this.voices.length) return;
    const t = this.ctx.currentTime;
    const lvx = Math.sin(me.heading) * me.speed, lvz = Math.cos(me.heading) * me.speed;
    const leftX = Math.cos(me.heading), leftZ = -Math.sin(me.heading);
    bots.forEach((b, i) => {
      const v = this.voices[i]; if (!v) return;
      const dx = b.x - me.x, dz = b.z - me.z;
      const d = Math.max(1, Math.hypot(dx, dz));
      const ux = dx / d, uz = dz / d;
      const bvx = Math.sin(b.heading) * b.speed, bvz = Math.cos(b.heading) * b.speed;
      const towardMe = -(bvx * ux + bvz * uz);  // velocidade do rival vindo na minha direção
      const meToward = lvx * ux + lvz * uz;     // minha velocidade indo na direção dele
      const doppler = Math.min(1.6, Math.max(0.6, (SOUND_SPEED + meToward) / (SOUND_SPEED - towardMe)));
      const freq = (b.rpm / 60) * 4;
      v.src.playbackRate.setTargetAtTime((freq / this.base) * doppler, t, 0.05);
      const g = d > 300 ? 0 : Math.min(1, Math.pow(7 / d, 1.15)) * 0.55;
      v.gain.gain.setTargetAtTime(g, t, 0.06);
      v.filter.frequency.setTargetAtTime(600 + 9000 / (1 + d / 25), t, 0.08);
      v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, -(ux * leftX + uz * leftZ) * 0.85)), t, 0.06);
    });
  }

  setVolume(v: number): void { this.out.gain.setTargetAtTime(v * 0.5, this.ctx.currentTime, 0.1); }

  dispose(): void {
    this.disposed = true;
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    const voices = this.voices.slice();
    setTimeout(() => { for (const v of voices) { try { v.src.stop(); v.src.disconnect(); } catch { /* ignore */ } } this.out.disconnect(); }, 200);
  }
}
