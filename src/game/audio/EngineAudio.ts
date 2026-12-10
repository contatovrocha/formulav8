/**
 * Motor do jogador tocado com a gravação real do V10 de F1 que o usuário aprovou
 * (som-real-formula1-v10.mp3; as puxadas de aceleração de 4,29 a 11,82 s viram
 * public/audio/engine-v10.wav, e engine-v10.json guarda o tom de ignição medido a cada 10 ms).
 * A cada 70 ms toca um grão de 140 ms da gravação (emendado em fase), tirado do trecho cujo tom gravado é o tom
 * do giro atual; enquanto o giro sobe junto com a gravação, a leitura segue em frente (a
 * puxada real se ouve como foi gravada) e o resto da afinação vem da velocidade de leitura.
 * Na troca de marcha o giro cai e a leitura salta para o começo de uma puxada, com o corte.
 *
 * Por baixo fica a síntese aditiva calibrada no mesmo V10 (pente de harmônicos k/10 do tom
 * de ignição, medido por FFT): ela cobre o giro baixo/lenta, onde a gravação não chega, a
 * desaceleração e o tempo de carregar o arquivo. Tirar o pé em alta solta estalos no escape.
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
  { name: 'mid', base: 728 }, // loop V10 em alta (gravação do usuário, 9,0–10,6 s)
  { name: 'high', base: 739.9 },
] as const;

const cache = new Map<string, Promise<AudioBuffer | null>>();
function loadBuffer(ctx: BaseAudioContext, name: string): Promise<AudioBuffer | null> {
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

const REDLINE = 12000;
const MASTER = 0.95; // volume geral do motor (bem alto; o limitador segura os picos)
/**
 * O corte do jogo (12.000 rpm) cai no topo das puxadas da gravação (ignição ≈ 1.525 Hz, um V10
 * a ~18.300 rpm).
 */
const PITCH = 1.525;
const REC_GRAIN = 0.14;          // duração do grão da gravação (s)
const REC_HOP = REC_GRAIN / 2;  // Hann com 50% de sobreposição: soma constante, sem pulsar
const HANN = (() => { const n = 128; const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = Math.sin((Math.PI * i) / (n - 1)) ** 2; return a; })();

interface PitchMap { t: number[]; f: number[]; ok: number[]; hop: number }

/** Escolhe de onde ler cada grão na gravação para soar no tom pedido. */
export class GrainPicker {
  private readonly good: number[] = []; // quadros utilizáveis (fora das trocas), ordenados por tom
  readonly fMin: number; readonly fMax: number;
  private pos = -1;
  constructor(private readonly map: PitchMap, private readonly duration: number) {
    map.ok.forEach((o, i) => { if (o) this.good.push(i); });
    this.good.sort((a, b) => map.f[a] - map.f[b]);
    this.fMin = map.f[this.good[0]]; this.fMax = map.f[this.good[this.good.length - 1]];
  }
  private pitchAt(t: number): { f: number; ok: boolean } {
    const i = Math.min(this.map.t.length - 1, Math.max(0, Math.round((t - this.map.t[0]) / this.map.hop)));
    return { f: this.map.f[i], ok: !!this.map.ok[i] };
  }
  /** Posição (s) e velocidade de leitura para soar no tom `target` (Hz de ignição). */
  next(target: number, random = Math.random): { offset: number; rate: number } {
    const want = Math.min(this.fMax, Math.max(this.fMin, target));
    // continuidade: seguir lendo em frente enquanto o tom gravado acompanha o pedido
    // (a leitura anda de 0,3× a 1,7× o tempo real para acompanhar o ritmo do giro do jogo)
    if (this.pos >= 0) {
      let best = -1, bestF = 0, bestD = Infinity;
      for (let k = 3; k <= 17; k++) {
        const ahead = this.pos + REC_HOP * k / 10;
        if (ahead + REC_GRAIN * 2 >= this.duration) break;
        const p = this.pitchAt(ahead);
        const d = Math.abs(p.f - want);
        if (p.ok && d < bestD) { best = ahead; bestF = p.f; bestD = d; }
      }
      if (best >= 0 && bestD < want * 0.025) {
        this.pos = best;
        return this.result(target, bestF);
      }
    }
    // senão, salta para um trecho com o tom certo (um dos mais próximos, de qualquer puxada)
    let lo = 0, hi = this.good.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.map.f[this.good[m]] < want) lo = m + 1; else hi = m; }
    const k = Math.min(this.good.length - 1, Math.max(0, lo + Math.floor((random() - 0.5) * 6)));
    const i = this.good[k];
    this.pos = this.map.t[i];
    return this.result(target, this.map.f[i]);
  }
  private result(target: number, recorded: number) {
    const rate = target / recorded;
    const offset = Math.min(this.duration - REC_GRAIN * rate - 0.01, Math.max(0, this.pos - (REC_GRAIN * rate) / 2));
    return { offset, rate };
  }
}

/** Quanto a gravação cobre um tom: inteira a partir de 85% do menor tom gravado, nada abaixo de 68%. */
export function recCoverage(freq: number, fMin: number): number {
  const x = Math.min(1, Math.max(0, (freq - fMin * 0.68) / (fMin * 0.17)));
  return x * x * (3 - 2 * x);
}

let mapPromise: Promise<PitchMap | null> | null = null;
function loadMap(): Promise<PitchMap | null> {
  mapPromise ??= fetch('./audio/engine-v10.json').then((r) => (r.ok ? r.json() as Promise<PitchMap> : null)).catch(() => null);
  return mapPromise;
}

function saturationCurve(drive: number): Float32Array {
  const n = 2048; const c = new Float32Array(n); const k = Math.tanh(drive);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(drive * x) / k; }
  return c;
}

/** Resposta de sala curta (ruído com decaimento) para dar corpo e espaço ao motor. */
function roomImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds); const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 40 ? i / 40 : 1);
  }
  return b;
}

/**
 * Tabelas de harmônicos do motor, calibradas pela análise (FFT) da gravação do usuário:
 * lá a 1ª ordem de ignição domina e as ordens 2–8 vêm de −15 a −30 dB. A onda é montada em
 * ½ do tom de ignição, então os índices pares são as ordens inteiras (o "canto" limpo do motor)
 * e os ímpares são as meias-ordens (o peso grave de V, sem soar falhando).
 * LO = carga baixa/giro baixo (redondo); HI = pé no fundo em alto giro (o grito de F1).
 */
/**
 * Perfil medido (dB) dos harmônicos k/10 × tom de ignição, k = 1…40, mediana dos trechos de
 * aceleração da referência (6,5–11,8 s, fora das trocas), já descontado o ruído entre as linhas.
 */
export const V10_PROFILE_DB = [-9.4, -6.4, -4.1, -15.5, -1.4, -12.1, -4.5, -9.2, -17.0, 0.0, -10.3, -7.9, -7.2, -11.2, -13.7, -17.8, -19.6, -17.6, -22.2, -13.2, -22.0, -21.4, -21.8, -20.6, -21.3, -22.2, -22.0, -25.2, -22.2, -20.9, -24.5, -24.8, -28.8, -29.5, -25.4, -24.5, -25.6, -33.9, -29.4, -33.9];

/** Fases fixas "embaralhadas": mesmo espectro com picos menores = som cheio, sem zumbido de serra. */
function phase(n: number): number { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 * Math.PI; }

/** Onda do motor: perfil medido com inclinação `tilt` (dB por ordem de ignição acima da 1ª). */
export function engineWave(tilt: number): { real: Float32Array; imag: Float32Array } {
  const n = V10_PROFILE_DB.length + 1;
  const real = new Float32Array(n); const imag = new Float32Array(n);
  V10_PROFILE_DB.forEach((d, k) => {
    const i = k + 1; const a = Math.pow(10, (d + tilt * Math.max(0, i / 10 - 1)) / 20) * 0.35;
    real[i] = a * Math.cos(phase(i)); imag[i] = a * Math.sin(phase(i));
  });
  return { real, imag };
}

/**
 * Cadeia do motor do jogador:
 *  onda V10 LO/HI + realce do grito + ar
 *  → corte de marcha → saturação leve → EQ → filtro do acelerador → compressor → sala curta.
 */
export class EngineAudio {
  private readonly ctx: BaseAudioContext;
  private readonly master: GainNode;
  private readonly engineBus: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly cut: GainNode;
  private readonly recCut: GainNode;
  private readonly recGain: GainNode;
  private readonly voiceBus: GainNode;
  private rec: AudioBuffer | null = null;
  private recMono: Float32Array | null = null;
  private lastOff = -1;
  private lastRate = 1;
  private picker: GrainPicker | null = null;
  private nextGrain = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private freq = 500;
  private readonly voices: OscillatorNode[] = []; // [LO, HI] em 1/10 do tom
  private readonly loGain: GainNode;
  private readonly hiGain: GainNode;
  private readonly scream: GainNode;
  private readonly screamFilter: BiquadFilterNode;
  private readonly air: GainNode;
  private readonly airFilter: BiquadFilterNode;
  private readonly windGain: GainNode;
  private readonly tyreGain: GainNode;
  private readonly noiseBuf: AudioBuffer;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private disposed = false;
  private lastRpm = 0;
  // som de dentro do cockpit (capacete + protetor auricular + monocoque vibrando)
  private interior = false;
  private readonly cabinLow: BiquadFilterNode;
  private readonly cabinLp: BiquadFilterNode;
  private readonly rumble: GainNode;
  private readonly rumbleOsc: OscillatorNode;
  private lastThrottle = 0;
  /** Motor ligado parado: loop da gravação real (V10 em giro baixo constante, 1,95–3,85 s). */
  private readonly idleGain: GainNode;
  private idleSrc: AudioBufferSourceNode | null = null;
  private nextPop = 0;
  private nextLimiter = 0;
  /** Resolve quando a gravação carregou (true) ou falhou (false: fica só a síntese). */
  readonly ready: Promise<boolean>;

  constructor(ctx: BaseAudioContext, volume: number, opts: { manual?: boolean } = {}) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = volume * MASTER;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.1;
    const makeup = ctx.createGain(); makeup.gain.value = 2; // abaixo do teto: nada de clipar (clipar era parte do som "enferrujado")
    // presença para alto-falante de celular/notebook (2,5 kHz) e limitador final contra distorção
    const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 2500; presence.Q.value = 0.8; presence.gain.value = 4;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.06;
    // o compressor do navegador já põe ganho de compensação próprio e o limitador encosta em 0 dB:
    // uma folga final evita clipar (o que soava áspero/"enferrujado" no pé no fundo)
    const headroom = ctx.createGain(); headroom.gain.value = 0.82;
    this.master.connect(comp).connect(makeup).connect(presence).connect(limiter).connect(headroom).connect(ctx.destination);

    // sala curta em paralelo
    const verb = ctx.createConvolver(); verb.buffer = roomImpulse(ctx, 0.55);
    const wet = ctx.createGain(); wet.gain.value = 0.16;

    // motor: fontes → corte → saturação → EQ → filtro do acelerador → bus
    this.cut = ctx.createGain(); this.cut.gain.value = 1;
    const pre = ctx.createGain(); pre.gain.value = 0.9;
    const sat = ctx.createWaveShaper(); sat.curve = saturationCurve(1.5) as Float32Array<ArrayBuffer>; sat.oversample = '4x';
    const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 180; low.gain.value = 6;
    const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1600; mid.Q.value = 0.8; mid.gain.value = 2;
    const hiss = ctx.createBiquadFilter(); hiss.type = 'highshelf'; hiss.frequency.value = 6500; hiss.gain.value = -8;
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.Q.value = 0.7; this.tone.frequency.value = 3000;
    this.engineBus = ctx.createGain(); this.engineBus.gain.value = 0.5;
    this.cut.connect(pre).connect(sat).connect(low).connect(mid).connect(hiss).connect(this.tone).connect(this.engineBus);
    // cabine: fora fica neutra (filtro aberto, sem reforço); dentro o capacete corta os agudos,
    // o monocoque reforça os graves e o filtro abre conforme o pé e o giro sobem
    this.cabinLow = ctx.createBiquadFilter(); this.cabinLow.type = 'lowshelf'; this.cabinLow.frequency.value = 140; this.cabinLow.gain.value = 0;
    this.cabinLp = ctx.createBiquadFilter(); this.cabinLp.type = 'lowpass'; this.cabinLp.Q.value = 0.5; this.cabinLp.frequency.value = 20000;
    this.engineBus.connect(this.cabinLow).connect(this.cabinLp).connect(this.master);
    this.cabinLp.connect(verb).connect(wet).connect(this.master);
    // vibração do chassi: senoide em ¼ do tom de ignição, só dentro do cockpit
    this.rumble = ctx.createGain(); this.rumble.gain.value = 0;
    this.rumbleOsc = ctx.createOscillator(); this.rumbleOsc.type = 'sine'; this.rumbleOsc.frequency.value = 60;
    this.rumbleOsc.connect(this.rumble).connect(this.master); this.rumbleOsc.start(); this.sources.push(this.rumbleOsc);

    // voz principal: tabelas LO e HI, um oscilador cada, em fase (nada de desafinar: soaria
    // "chiando" como flanger); o pé e o giro passam de LO para HI; a sala dá a largura
    this.loGain = ctx.createGain(); this.loGain.gain.value = 1;
    this.hiGain = ctx.createGain(); this.hiGain.gain.value = 0;
    const voiceBus = ctx.createGain(); voiceBus.gain.value = 0.5; this.voiceBus = voiceBus;
    this.loGain.connect(voiceBus); this.hiGain.connect(voiceBus); voiceBus.connect(this.cut);
    const tables = [engineWave(-9), engineWave(1.5)];
    tables.forEach((tb, ti) => {
      const wave = ctx.createPeriodicWave(tb.real, tb.imag, { disableNormalization: true });
      const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = 45;
      o.connect(ti ? this.hiGain : this.loGain); o.start(); this.voices.push(o); this.sources.push(o);
    });
    // grito: as ordens altas (≈3× o tom) ganham destaque com o pé no fundo perto do corte
    this.screamFilter = ctx.createBiquadFilter(); this.screamFilter.type = 'bandpass'; this.screamFilter.Q.value = 1.1; this.screamFilter.frequency.value = 2000;
    this.scream = ctx.createGain(); this.scream.gain.value = 0;
    voiceBus.connect(this.screamFilter).connect(this.scream).connect(this.cut);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // ar da admissão: um sopro discreto em volta de 2× o tom (bem menos ruído que antes)
    this.airFilter = ctx.createBiquadFilter(); this.airFilter.type = 'bandpass'; this.airFilter.Q.value = 2.5; this.airFilter.frequency.value = 600;
    this.air = ctx.createGain(); this.air.gain.value = 0;
    { const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.connect(this.airFilter).connect(this.air).connect(this.cut); src.start(); this.sources.push(src); }
    // motor ligado parado (grid, box, pausa, abertura da pista): a gravação real em giro baixo,
    // com grave reforçado e leve saturação para o ronco "estrondoso"; a síntese entra quando o pé
    // ou a velocidade sobem (cross-fade em update)
    this.idleGain = ctx.createGain(); this.idleGain.gain.value = 0;
    const idleBass = ctx.createBiquadFilter(); idleBass.type = 'lowshelf'; idleBass.frequency.value = 160; idleBass.gain.value = 6;
    const idleSat = ctx.createWaveShaper(); idleSat.curve = saturationCurve(1.2) as Float32Array<ArrayBuffer>; idleSat.oversample = '2x';
    this.idleGain.connect(idleBass).connect(idleSat).connect(this.cabinLow);
    void loadBuffer(ctx, 'idle').then((buf) => {
      if (!buf || this.disposed) return;
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      src.connect(this.idleGain); src.start(ctx.currentTime, Math.random() * buf.duration);
      this.idleSrc = src; this.sources.push(src);
    });
    this.windGain = this.noise('lowpass', 900, 0.7);
    this.tyreGain = this.noise('bandpass', 2300, 8);

    // gravação real: entra depois da saturação/EQ (timbre original intacto), só passa pelo
    // corte de marcha e pelo filtro do acelerador
    this.recCut = ctx.createGain(); this.recCut.gain.value = 1;
    this.recGain = ctx.createGain(); this.recGain.gain.value = 0;
    this.recGain.connect(this.recCut).connect(this.tone);
    this.ready = Promise.all([loadBuffer(ctx, 'v10'), loadMap()]).then(([buf, map]) => {
      if (this.disposed || !buf || !map) return false;
      this.rec = buf; this.picker = new GrainPicker(map, buf.duration);
      const m = new Float32Array(buf.length);
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < m.length; i++) m[i] += d[i]; }
      this.recMono = m;
      this.nextGrain = ctx.currentTime + 0.05;
      if (!opts.manual) this.timer = setInterval(() => this.scheduleUntil(this.ctx.currentTime + 0.12), 25);
      return true;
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

  /** "Papoco" no escape: estalo seco + baque grave (combustível queimando no escapamento). */
  private pop(t: number, strength = 1): void {
    const a = strength * (0.75 + Math.random() * 0.45);
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 220 + Math.random() * 520; f.Q.value = 0.9;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1.1 * a, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + Math.random() * 0.07);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.14);
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(95 + Math.random() * 40, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.09);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.9 * a, t + 0.003); og.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.13);
  }

  /** Sequência de papocos ao tirar o pé em alta (mais rápidos no começo, espaçando e diminuindo). */
  private popBurst(t: number, rpmN: number): void {
    const n = 3 + Math.round(rpmN * 4);
    let at = t + 0.02;
    for (let k = 0; k < n; k++) {
      this.pop(at, 1 - (k / n) * 0.6);
      at += 0.045 + Math.random() * 0.06 + k * 0.018;
    }
    this.nextPop = at + 0.15;
  }

  /** Agenda grãos da gravação até `until` (s) com o giro mais recente. */
  scheduleUntil(until: number): void {
    if (this.disposed || !this.rec || !this.picker) return;
    const now = this.ctx.currentTime;
    if (this.nextGrain < now) this.nextGrain = now + 0.01; // aba voltou do segundo plano
    while (this.nextGrain < until) {
      const t = this.nextGrain;
      const pick = this.picker.next(this.freq);
      const rate = pick.rate;
      const offset = this.align(pick.offset, rate);
      const src = this.ctx.createBufferSource();
      src.buffer = this.rec; src.playbackRate.value = rate;
      const g = this.ctx.createGain(); g.gain.value = 0;
      g.gain.setValueCurveAtTime(HANN, t, REC_GRAIN);
      src.connect(g).connect(this.recGain);
      src.start(t, offset, REC_GRAIN * rate + 0.005);
      src.onended = () => { src.disconnect(); g.disconnect(); };
      this.lastOff = offset; this.lastRate = rate;
      this.nextGrain += REC_HOP;
    }
  }

  /**
   * Emenda em fase (como no WSOLA): procura, a até ±12 ms de onde o grão deveria começar, o
   * ponto em que o início dele tem a mesma forma de onda que o fim do grão anterior. Sem isso
   * os grãos se somam fora de fase e o som "treme" 20 vezes por segundo (aspereza).
   */
  private align(offset: number, rate: number): number {
    const m = this.recMono; if (!m || this.lastOff < 0) return offset;
    const sr = this.rec!.sampleRate;
    const nat = Math.round((this.lastOff + REC_HOP * this.lastRate) * sr); // continuação natural
    const c0 = Math.round(offset * sr);
    const len = Math.round(REC_HOP * rate * sr * 0.8); const tol = Math.round(0.012 * sr);
    if (nat < 0 || nat + len >= m.length || c0 - tol < 0 || c0 + tol + len >= m.length) return offset;
    let best = c0, bestC = -Infinity;
    for (let lag = -tol; lag <= tol; lag += 2) {
      const c = c0 + lag; let num = 0, en = 0;
      for (let i = 0; i < len; i += 4) { const v = m[c + i]; num += v * m[nat + i]; en += v * v; }
      const score = num / Math.sqrt(en + 1e-9);
      if (score > bestC) { bestC = score; best = c; }
    }
    return best / sr;
  }

  /** Mesmo envelope de corte na síntese e na gravação. */
  private cutAll(fn: (p: AudioParam) => void): void { fn(this.cut.gain); fn(this.recCut.gain); }

  update(rpm: number, throttle: number, speed: number, slip: number, at?: number): void {
    if (this.disposed) return;
    const t = at ?? this.ctx.currentTime;
    // o som "estica" com a velocidade: além do giro, a velocidade sobe o tom e o brilho
    // (150 km/h e 330 km/h soam diferentes mesmo no mesmo giro)
    const spd = Math.min(1, speed / 92);
    const rawRpm = rpm;
    rpm = rpm * (0.9 + 0.17 * spd);
    const freq = (rpm / 60) * 5 * PITCH; // tom de ignição do V10 (5 por volta), na escala de F1
    const on = throttle > 0.05;
    const rpmN = Math.min(1, Math.max(0, (rpm - 4000) / 8000));

    this.freq = freq;
    // gravação real por cima, síntese por baixo: no pé embaixo a gravação manda; no giro baixo
    // (onde a gravação não chega) e na desaceleração a síntese assume
    const cover = this.picker ? recCoverage(freq, this.picker.fMin) : 0;
    this.recGain.gain.setTargetAtTime(cover * (on ? 0.62 + 0.38 * throttle : 0.4), t, 0.04);
    this.voiceBus.gain.setTargetAtTime(0.5 * (1 - cover * (on ? 0.8 : 0.45)), t, 0.04);
    const base = freq * 0.1;
    this.voices.forEach((o) => o.frequency.setTargetAtTime(base, t, 0.01));
    // carga: quanto o motor está "empurrando" (pé × giro) decide o timbre LO → HI
    const load = on ? Math.min(1, throttle * (0.25 + 0.95 * rpmN)) : 0;
    this.loGain.gain.setTargetAtTime(Math.cos(load * Math.PI / 2) * 0.9 + 0.1, t, 0.04);
    this.hiGain.gain.setTargetAtTime(Math.sin(load * Math.PI / 2) * 0.85, t, 0.04);
    this.screamFilter.frequency.setTargetAtTime(Math.min(5200, freq * 1.15), t, 0.02);
    this.scream.gain.setTargetAtTime(on ? 0.7 * throttle * rpmN * rpmN : 0, t, 0.05);
    this.airFilter.frequency.setTargetAtTime(freq * 2, t, 0.015);
    this.air.gain.setTargetAtTime(on ? 0.008 + 0.02 * throttle * rpmN : 0.004, t, 0.05);

    // acelerador: abre filtro e volume; sem pé: som abafado de desaceleração
    this.tone.frequency.setTargetAtTime(on ? 3200 + 2600 * throttle + rpmN * rpmN * 9000 : 1100 + rpmN * 1400, t, on ? 0.025 : 0.08);
    // potência cresce com o acelerador e com o giro (o som "estica" conforme a velocidade sobe)
    // curva agressiva: com o pé no fundo o volume e o brilho crescem forte com o giro em cada marcha
    // (rpmN² dá o "grito" no fim da marcha); sem pé cai para o ronco de desaceleração
    // ligado parado: o loop real domina; com pé (giro sobe) ou andando, a síntese assume
    const idleMix = Math.max(0, Math.min(1, 1 - (rawRpm - 4000) / 2500)) * Math.max(0, Math.min(1, 1 - speed / 15));
    this.idleGain.gain.setTargetAtTime(0.75 * idleMix, t, 0.08);
    if (this.idleSrc) this.idleSrc.playbackRate.setTargetAtTime(Math.min(1.5, Math.max(1, rawRpm / 4000)), t, 0.05);
    this.engineBus.gain.setTargetAtTime((1 - 0.92 * idleMix) * (on ? 0.45 + 0.55 * throttle : 0.2) * (0.55 + 0.35 * rpmN + 0.45 * rpmN * rpmN + 0.25 * spd), t, 0.04);
    // corte de giro: no limitador o motor "engasga" em pulsos rápidos com papocos
    if (on && rawRpm >= REDLINE * 0.985 && t >= this.nextLimiter) {
      this.cutAll((p) => p.cancelScheduledValues(t));
      this.cutAll((p) => p.setValueAtTime(0.25, t)); this.cutAll((p) => p.linearRampToValueAtTime(1, t + 0.045));
      if (Math.random() < 0.5) this.pop(t + 0.01, 0.6);
      this.nextLimiter = t + 0.07 + Math.random() * 0.03;
    }

    // troca de marcha para cima: rpm cai de uma vez com o pé no fundo
    if (throttle > 0.5 && this.lastRpm - rawRpm > 900) {
      this.cutAll((p) => p.cancelScheduledValues(t));
      this.cutAll((p) => p.setValueAtTime(0.12, t));
      this.cutAll((p) => p.linearRampToValueAtTime(1.15, t + 0.07));
      this.cutAll((p) => p.linearRampToValueAtTime(1, t + 0.16));
      this.pop(t + 0.005);
    }
    // redução de marcha na freada: o giro sobe de uma vez sem pé (blip do câmbio) + papoco
    if (throttle < 0.05 && rawRpm - this.lastRpm > 700) {
      this.cutAll((p) => p.cancelScheduledValues(t));
      this.cutAll((p) => p.setValueAtTime(1.35, t)); this.cutAll((p) => p.linearRampToValueAtTime(1, t + 0.09));
      this.pop(t + 0.01, 0.9); this.pop(t + 0.06 + Math.random() * 0.03, 0.6);
      this.nextPop = t + 0.1;
    }
    // estalos ao tirar o pé em alta rotação
    if (throttle < 0.05 && rpm > 7000) {
      if (this.lastThrottle > 0.4) this.popBurst(t, rpmN);              // tirou o pé: rajada de papocos
      else if (t >= this.nextPop) {                                      // segue desacelerando: estalos esparsos
        this.pop(t + Math.random() * 0.03, 0.4 + 0.3 * rpmN);
        this.nextPop = t + 0.2 + Math.random() * 0.45;
      }
    }
    this.lastRpm = rawRpm; this.lastThrottle = throttle;

    // dentro: o capacete tira só o brilho de cima (3 kHz em lenta → ~14 kHz no pé no fundo em alta)
    if (this.interior) {
      this.cabinLp.frequency.setTargetAtTime(on ? 5200 + 4000 * throttle + 5000 * rpmN : 3200 + 1800 * rpmN, t, 0.05);
      this.rumbleOsc.frequency.setTargetAtTime(freq * 0.2, t, 0.012);
      this.rumble.gain.setTargetAtTime((on ? 0.025 + 0.035 * throttle : 0.015) * (0.6 + 0.6 * rpmN), t, 0.05);
    }
    // vento: dentro do cockpit é o turbilhão no capacete (mais alto e mais grave que fora)
    this.windGain.gain.setTargetAtTime(Math.min(this.interior ? 0.42 : 0.3, (speed / 90) ** 2 * (this.interior ? 0.42 : 0.3)), t, 0.2);
    this.tyreGain.gain.setTargetAtTime(slip * 0.35, t, 0.05);
  }

  /** Troca entre o som de fora (câmeras externas) e o de dentro do cockpit (visão do piloto). */
  setInterior(on: boolean): void {
    if (this.disposed || on === this.interior) return;
    this.interior = on;
    const t = this.ctx.currentTime;
    this.cabinLow.gain.setTargetAtTime(on ? 3.5 : 0, t, 0.15);
    if (!on) { this.cabinLp.frequency.setTargetAtTime(20000, t, 0.15); this.rumble.gain.setTargetAtTime(0, t, 0.1); }
  }

  get isInterior(): boolean { return this.interior; }

  setVolume(v: number): void {
    this.master.gain.setTargetAtTime(v * MASTER, this.ctx.currentTime, 0.1);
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
  private readonly helmet: BiquadFilterNode;

  setInterior(on: boolean): void {
    this.helmet.frequency.setTargetAtTime(on ? 1500 : 20000, this.ctx.currentTime, 0.15);
  }

  constructor(private readonly ctx: AudioContext, volume: number, count: number) {
    this.out = ctx.createGain(); this.out.gain.value = volume * 0.8;
    // dentro do cockpit os rivais chegam abafados pelo capacete
    this.helmet = ctx.createBiquadFilter(); this.helmet.type = 'lowpass'; this.helmet.frequency.value = 20000; this.helmet.Q.value = 0.5;
    this.out.connect(this.helmet).connect(ctx.destination);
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
      const freq = 757 * (b.rpm / REDLINE) * (0.9 + 0.17 * Math.min(1, b.speed / 92)); // na escala da gravação V10
      v.src.playbackRate.setTargetAtTime((freq / this.base) * doppler, t, 0.05);
      const g = d > 300 ? 0 : Math.min(1, Math.pow(7 / d, 1.15)) * 0.55;
      v.gain.gain.setTargetAtTime(g, t, 0.06);
      v.filter.frequency.setTargetAtTime(600 + 9000 / (1 + d / 25), t, 0.08);
      v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, -(ux * leftX + uz * leftZ) * 0.85)), t, 0.06);
    });
  }

  setVolume(v: number): void { this.out.gain.setTargetAtTime(v * 0.8, this.ctx.currentTime, 0.1); }

  dispose(): void {
    this.disposed = true;
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    const voices = this.voices.slice();
    setTimeout(() => { for (const v of voices) { try { v.src.stop(); v.src.disconnect(); } catch { /* ignore */ } } this.out.disconnect(); }, 200);
  }
}
