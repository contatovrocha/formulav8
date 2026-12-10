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

interface PitchMap { t: number[]; f: number[]; ok: number[]; hop: number }
let mapPromise: Promise<PitchMap | null> | null = null;
function loadMap(): Promise<PitchMap | null> {
  mapPromise ??= fetch('./audio/engine-onboard.json').then((r) => (r.ok ? r.json() as Promise<PitchMap> : null)).catch(() => null);
  return mapPromise;
}

const REDLINE = 12000;
const MASTER = 0.95; // volume geral do motor (bem alto; o limitador segura os picos)
const GRAIN = 0.09;   // duração do grão (s)
const HOP = GRAIN / 2; // grãos sobrepostos pela metade (janela de Hann soma constante)
const HANN = (() => { const n = 64; const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)); return a; })();

/** Escolhe de onde ler cada grão na gravação para soar no tom pedido. */
export class GrainPicker {
  private readonly good: number[] = []; // índices de quadros utilizáveis, ordenados por tom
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
      if (p.ok && Math.abs(p.f - want) < 9 && ahead + GRAIN * 2 < this.duration) {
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

/** Tom (Hz, na escala da gravação) para um giro: o corte a 12.000 rpm cai no topo da gravação. */
export function recordedPitch(rpm: number, fMax: number): number {
  return fMax * (rpm / REDLINE);
}

/**
 * Trecho da gravação a usar para um giro: a faixa útil do motor no jogo (8.000 → 12.000 rpm)
 * percorre a gravação inteira, então o timbre evolui junto com a aceleração.
 */
export function selectPitch(rpm: number, fMin: number, fMax: number): number {
  // fiel à gravação: escolhe o trecho cujo tom gravado é o próprio tom pedido (quase sem reafinar),
  // então cada giro soa com o timbre real daquele giro na gravação inteira (273–757 Hz)
  return Math.min(fMax, Math.max(fMin, recordedPitch(rpm, fMax)));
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
 * Cadeia do motor do jogador:
 *  gravação (2 fluxos de grãos, um em cada lado) ─┐
 *  corpo sub-harmônico sintetizado (½ e ¼ do tom) ─┼─ corte de marcha → saturação do escape
 *  → EQ (grave forte, presença, menos chiado) → filtro do acelerador → compressor → sala curta.
 * O corpo sintetizado segue exatamente o giro e entra mais forte com o pé embaixo: é o "peso"
 * que o microfone de uma câmera onboard não pega.
 */
export class EngineAudio {
  private readonly ctx: BaseAudioContext;
  private readonly master: GainNode;
  private readonly engineBus: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly cut: GainNode;
  private readonly grainOut: GainNode[] = [];
  private readonly pickers: GrainPicker[] = [];
  private readonly body: OscillatorNode[] = [];
  private readonly bodyGain: GainNode;
  private readonly bodyFilter: BiquadFilterNode;
  private readonly growl: GainNode;
  private readonly growlFilter: BiquadFilterNode;
  private readonly synth: OscillatorNode;
  private readonly synthGain: GainNode;
  private readonly windGain: GainNode;
  private readonly tyreGain: GainNode;
  private readonly noiseBuf: AudioBuffer;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private onboard: AudioBuffer | null = null;
  private nextGrain = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private rpm = 4000;
  private loaded = false;
  private disposed = false;
  private lastRpm = 0;
  // som de dentro do cockpit (capacete + protetor auricular + monocoque vibrando)
  private interior = false;
  private readonly cabinLow: BiquadFilterNode;
  private readonly cabinLp: BiquadFilterNode;
  private readonly rumble: GainNode;
  private readonly rumbleOsc: OscillatorNode;
  private lastThrottle = 0;
  private nextPop = 0;
  private nextLimiter = 0;
  /** Resolve quando a gravação carregou (ou falhou). */
  readonly ready: Promise<boolean>;

  constructor(ctx: BaseAudioContext, volume: number, opts: { manual?: boolean } = {}) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = volume * MASTER;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.1;
    const makeup = ctx.createGain(); makeup.gain.value = 2.6;
    // presença para alto-falante de celular/notebook (2,5 kHz) e limitador final contra distorção
    const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 2500; presence.Q.value = 0.8; presence.gain.value = 4;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.06;
    this.master.connect(comp).connect(makeup).connect(presence).connect(limiter).connect(ctx.destination);

    // sala curta em paralelo
    const verb = ctx.createConvolver(); verb.buffer = roomImpulse(ctx, 0.55);
    const wet = ctx.createGain(); wet.gain.value = 0.16;

    // motor: fontes → corte → saturação → EQ → filtro do acelerador → bus
    this.cut = ctx.createGain(); this.cut.gain.value = 1;
    const pre = ctx.createGain(); pre.gain.value = 1.5;
    const sat = ctx.createWaveShaper(); sat.curve = saturationCurve(3.2) as Float32Array<ArrayBuffer>; sat.oversample = '4x';
    const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 170; low.gain.value = 11;
    const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1400; mid.Q.value = 0.9; mid.gain.value = 3;
    const hiss = ctx.createBiquadFilter(); hiss.type = 'highshelf'; hiss.frequency.value = 5500; hiss.gain.value = -9;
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

    // gravação: dois fluxos de grãos independentes, abertos no estéreo
    for (const side of [-0.45, 0.45]) {
      const g = ctx.createGain(); g.gain.value = 0.8;
      const pan = ctx.createStereoPanner(); pan.pan.value = side;
      g.connect(pan).connect(this.cut); this.grainOut.push(g);
    }

    // corpo: dente-de-serra em ½ e quadrada em ¼ do tom de ignição
    this.bodyFilter = ctx.createBiquadFilter(); this.bodyFilter.type = 'lowpass'; this.bodyFilter.frequency.value = 700; this.bodyFilter.Q.value = 1.2;
    this.bodyGain = ctx.createGain(); this.bodyGain.gain.value = 0;
    this.bodyFilter.connect(this.bodyGain).connect(this.cut);
    ([['sawtooth', 0.5, 0.85], ['square', 0.25, 0.55], ['sine', 0.125, 0.7]] as const).forEach(([type, , level]) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = 150;
      const g = ctx.createGain(); g.gain.value = level;
      o.connect(g).connect(this.bodyFilter); o.start(); this.body.push(o); this.sources.push(o);
    });

    // reserva sintetizada até a gravação carregar
    this.synthGain = ctx.createGain(); this.synthGain.gain.value = 0.1;
    this.synth = ctx.createOscillator(); this.synth.type = 'sawtooth'; this.synth.frequency.value = 300;
    this.synth.connect(this.synthGain).connect(this.cut); this.synth.start(); this.sources.push(this.synth);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // rosnado de admissão: ruído em banda que segue 2× o tom, só com carga
    this.growlFilter = ctx.createBiquadFilter(); this.growlFilter.type = 'bandpass'; this.growlFilter.Q.value = 6; this.growlFilter.frequency.value = 600;
    this.growl = ctx.createGain(); this.growl.gain.value = 0;
    { const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.connect(this.growlFilter).connect(this.growl).connect(this.cut); src.start(); this.sources.push(src); }
    this.windGain = this.noise('lowpass', 900, 0.7);
    this.tyreGain = this.noise('bandpass', 2300, 8);

    this.ready = Promise.all([loadBuffer(ctx as AudioContext, 'onboard'), loadMap()]).then(([buf, map]) => {
      if (this.disposed || !buf || !map) return false;
      this.onboard = buf;
      this.pickers.push(new GrainPicker(map, buf.duration), new GrainPicker(map, buf.duration));
      this.loaded = true;
      this.synthGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
      this.nextGrain = ctx.currentTime + 0.05;
      if (!opts.manual) this.timer = setInterval(() => this.scheduleUntil((this.ctx as AudioContext).currentTime + 0.1), 20);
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

  /** Agenda grãos até `until` (s) com o giro mais recente. */
  scheduleUntil(until: number): void {
    if (this.disposed || !this.onboard || !this.pickers.length) return;
    const now = this.ctx.currentTime;
    if (this.nextGrain < now) this.nextGrain = now + 0.01; // aba voltou do segundo plano
    while (this.nextGrain < until) {
      const t = this.nextGrain;
      this.pickers.forEach((pk, side) => {
        const { offset, rate } = pk.next(recordedPitch(this.rpm, pk.fMax), selectPitch(this.rpm, pk.fMin, pk.fMax));
        const src = this.ctx.createBufferSource();
        src.buffer = this.onboard; src.playbackRate.value = rate;
        const g = this.ctx.createGain(); g.gain.value = 0;
        const start = t + side * HOP * 0.5; // lados defasados: soma mais lisa e mais larga
        g.gain.setValueCurveAtTime(HANN, start, GRAIN);
        src.connect(g).connect(this.grainOut[side]);
        src.start(start, offset, GRAIN * rate + 0.005);
        src.onended = () => { src.disconnect(); g.disconnect(); };
      });
      this.nextGrain += HOP;
    }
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
    const n = 4 + Math.round(rpmN * 5);
    let at = t + 0.02;
    for (let k = 0; k < n; k++) {
      this.pop(at, 1 - (k / n) * 0.6);
      at += 0.045 + Math.random() * 0.06 + k * 0.018;
    }
    this.nextPop = at + 0.15;
  }

  update(rpm: number, throttle: number, speed: number, slip: number, at?: number): void {
    if (this.disposed) return;
    const t = at ?? this.ctx.currentTime;
    // o som "estica" com a velocidade: além do giro, a velocidade sobe o tom e o brilho
    // (150 km/h e 330 km/h soam diferentes mesmo no mesmo giro)
    const spd = Math.min(1, speed / 92);
    const rawRpm = rpm;
    rpm = rpm * (0.9 + 0.17 * spd);
    const freq = (rpm / 60) * 5; // V10: 5 ignições por volta
    const on = throttle > 0.05;
    const rpmN = Math.min(1, Math.max(0, (rpm - 4000) / 8000));

    this.rpm = rpm;
    if (!this.loaded) this.synth.frequency.setTargetAtTime(freq, t, 0.03);
    this.body.forEach((o, i) => o.frequency.setTargetAtTime(freq * [0.5, 0.25, 0.125][i], t, 0.012));
    this.bodyFilter.frequency.setTargetAtTime(on ? 650 + rpmN * 1100 : 420, t, 0.04);
    // camada sintética mais baixa: a gravação de aceleração do usuário é quem dá o timbre
    this.bodyGain.gain.setTargetAtTime(on ? 0.13 + 0.09 * throttle : 0.07, t, 0.05);
    this.growlFilter.frequency.setTargetAtTime(freq * 2, t, 0.015);
    this.growl.gain.setTargetAtTime(on ? 0.04 + 0.07 * throttle * rpmN : 0.015, t, 0.05);

    // acelerador: abre filtro e volume; sem pé: som abafado de desaceleração
    this.tone.frequency.setTargetAtTime(on ? 2600 + 1800 * throttle + rpmN * rpmN * 11000 : 900 + rpmN * 1300, t, on ? 0.025 : 0.08);
    // potência cresce com o acelerador e com o giro (o som "estica" conforme a velocidade sobe)
    // curva agressiva: com o pé no fundo o volume e o brilho crescem forte com o giro em cada marcha
    // (rpmN² dá o "grito" no fim da marcha); sem pé cai para o ronco de desaceleração
    this.engineBus.gain.setTargetAtTime((on ? 0.45 + 0.55 * throttle : 0.2) * (0.55 + 0.35 * rpmN + 0.45 * rpmN * rpmN + 0.25 * spd), t, 0.04);
    // corte de giro: no limitador o motor "engasga" em pulsos rápidos com papocos
    if (on && rawRpm >= REDLINE * 0.985 && t >= this.nextLimiter) {
      this.cut.gain.cancelScheduledValues(t);
      this.cut.gain.setValueAtTime(0.25, t); this.cut.gain.linearRampToValueAtTime(1, t + 0.045);
      if (Math.random() < 0.5) this.pop(t + 0.01, 0.6);
      this.nextLimiter = t + 0.07 + Math.random() * 0.03;
    }

    // troca de marcha para cima: rpm cai de uma vez com o pé no fundo
    if (throttle > 0.5 && this.lastRpm - rawRpm > 900) {
      this.cut.gain.cancelScheduledValues(t);
      this.cut.gain.setValueAtTime(0.12, t);
      this.cut.gain.linearRampToValueAtTime(1.15, t + 0.07);
      this.cut.gain.linearRampToValueAtTime(1, t + 0.16);
      this.pop(t + 0.005);
    }
    // redução de marcha na freada: o giro sobe de uma vez sem pé (blip do câmbio) + papoco
    if (throttle < 0.05 && rawRpm - this.lastRpm > 700) {
      this.cut.gain.cancelScheduledValues(t);
      this.cut.gain.setValueAtTime(1.35, t); this.cut.gain.linearRampToValueAtTime(1, t + 0.09);
      this.pop(t + 0.01, 0.9); this.pop(t + 0.06 + Math.random() * 0.03, 0.6);
      this.nextPop = t + 0.1;
    }
    // estalos ao tirar o pé em alta rotação
    if (throttle < 0.05 && rpm > 7000) {
      if (this.lastThrottle > 0.4) this.popBurst(t, rpmN);              // tirou o pé: rajada de papocos
      else if (t >= this.nextPop) {                                      // segue desacelerando: estalos esparsos
        this.pop(t + Math.random() * 0.03, 0.55 + 0.4 * rpmN);
        this.nextPop = t + 0.12 + Math.random() * 0.35;
      }
    }
    this.lastRpm = rawRpm; this.lastThrottle = throttle;

    // dentro: o capacete tira só o brilho de cima (3 kHz em lenta → ~14 kHz no pé no fundo em alta)
    if (this.interior) {
      this.cabinLp.frequency.setTargetAtTime(on ? 5200 + 4000 * throttle + 5000 * rpmN : 3200 + 1800 * rpmN, t, 0.05);
      this.rumbleOsc.frequency.setTargetAtTime(freq * 0.25, t, 0.012);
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
