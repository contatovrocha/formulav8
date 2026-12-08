/**
 * Som de motor V8 sintetizado em tempo real (Web Audio API), sem arquivos de áudio.
 * Classe fictícia "V8 clássico": não é gravação nem reprodução fiel de nenhum carro real.
 * Camadas: combustão (ordem de ignição + subharmônico do V8 cruzado), indução, vento e pneu.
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

export class EngineAudio {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly fire: OscillatorNode;
  private readonly burble: OscillatorNode;
  private readonly high: OscillatorNode;
  private readonly engineGain: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly windGain: GainNode;
  private readonly tyreGain: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];

  constructor(ctx: AudioContext, volume: number) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = volume * 0.35;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.15;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 512) - 1; curve[i] = Math.tanh(x * 2.4); }
    shaper.curve = curve;
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 2.5;
    this.tone.frequency.value = 600;

    this.fire = this.osc('sawtooth', 60, 0.5, shaper);
    this.burble = this.osc('square', 30, 0.28, shaper);
    this.high = this.osc('triangle', 120, 0.18, shaper);
    shaper.connect(this.tone).connect(this.engineGain).connect(this.master);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.windGain = this.noise(noise, 'lowpass', 900, 0.7);
    this.tyreGain = this.noise(noise, 'bandpass', 2300, 8);
  }

  private osc(type: OscillatorType, freq: number, gain: number, out: AudioNode) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = gain;
    o.connect(g).connect(out); o.start();
    this.sources.push(o);
    return o;
  }

  private noise(buffer: AudioBuffer, type: BiquadFilterType, freq: number, q: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer; src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master); src.start();
    this.sources.push(src);
    return g;
  }

  update(rpm: number, throttle: number, speed: number, slip: number): void {
    const t = this.ctx.currentTime;
    const firing = (rpm / 60) * 4; // V8 quatro tempos: 4 ignições por rotação
    this.fire.frequency.setTargetAtTime(firing, t, 0.03);
    this.burble.frequency.setTargetAtTime(firing / 2, t, 0.03);
    this.high.frequency.setTargetAtTime(firing * 2, t, 0.03);
    this.tone.frequency.setTargetAtTime(350 + rpm * 0.18 + throttle * 900, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.1 + throttle * 0.22, t, 0.06);
    this.windGain.gain.setTargetAtTime(Math.min(0.5, (speed / 90) ** 2 * 0.5), t, 0.2);
    this.tyreGain.gain.setTargetAtTime(slip * 0.35, t, 0.05);
  }

  setVolume(v: number): void {
    this.master.gain.setTargetAtTime(v * 0.35, this.ctx.currentTime, 0.1);
  }

  dispose(): void {
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    const sources = this.sources.slice();
    setTimeout(() => { for (const s of sources) { try { s.stop(); s.disconnect(); } catch { /* ignore */ } } this.master.disconnect(); }, 200);
  }
}
