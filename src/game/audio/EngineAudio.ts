/**
 * Motor do jogador por síntese aditiva calibrada num V10 de F1 real (gravação de referência
 * do usuário, som-real-formula1-v10.mp3). A análise FFT dos trechos de aceleração mostrou um
 * "pente" de harmônicos espaçados de 1/10 do tom de ignição (meias-ordens do virabrequim),
 * com picos na 1ª ordem de ignição e em 0,3 / 0,5 / 0,7 dela. Esse perfil vira uma onda
 * (PeriodicWave) tocada em 1/10 do tom: som limpo, contínuo e sem o chiado/aspereza da
 * colagem de grãos de gravação usada antes. O pé e o giro passam de uma versão mais redonda
 * (LO) para a medida (HI) e realçam a faixa do grito; troca de marcha corta o som por um
 * instante e tirar o pé em alta solta estalos no escape.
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
 * O corte do jogo (12.000 rpm) soa como um V10 de F1 perto de 18.000 rpm, como na referência
 * (ignição de ~1.360 a ~1.630 Hz dentro de cada marcha).
 */
const PITCH = 1.45;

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
  /** Mantido por compatibilidade: a síntese não depende de arquivo, então já nasce pronta. */
  readonly ready: Promise<boolean> = Promise.resolve(true);

  constructor(ctx: BaseAudioContext, volume: number) {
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
    const voiceBus = ctx.createGain(); voiceBus.gain.value = 0.5;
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
