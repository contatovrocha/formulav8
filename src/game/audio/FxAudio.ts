/**
 * Sons de pista que não são o motor: torcida (murmúrio + explosão na passagem), zebra,
 * raspão no guard-rail, batida, chuva e rádio da equipe (voz do navegador com clique de
 * squelch e chiado de rádio em banda estreita). Tudo sintetizado, sem arquivos externos.
 */
function noiseBuffer(ctx: BaseAudioContext, seconds: number, pink: boolean): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (!pink) { d[i] = w; continue; }
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    }
  }
  return buf;
}

export interface FxState {
  crowd: number;    // 0..1 proximidade da arquibancada mais perto
  kerb: number;     // 0..1 em cima da zebra
  speed: number;    // m/s
  scrape: number;   // 0..1 raspando no muro
  wet: boolean;
  heli: number;     // distância do helicóptero até a câmera (m)
}

export class FxAudio {
  private readonly out: GainNode;
  private readonly crowdGain: GainNode;
  private readonly roarGain: GainNode;
  private readonly kerbGain: GainNode;
  private readonly kerbOsc: OscillatorNode;
  private readonly scrapeGain: GainNode;
  private readonly rainGain: GainNode;
  private readonly rfGain: GainNode;
  private readonly heliGain: GainNode;
  private readonly heliLp: BiquadFilterNode;
  private readonly white: AudioBuffer;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private speaking = false;
  private lastRadio = -99;

  constructor(private readonly ctx: AudioContext, private volume: number) {
    this.out = ctx.createGain(); this.out.gain.value = volume * 0.7;
    this.out.connect(ctx.destination);
    this.white = noiseBuffer(ctx, 2, false);
    const pink = noiseBuffer(ctx, 4, true);

    // torcida: murmúrio contínuo (ruído rosa em banda de voz, com "ondas" lentas)
    this.crowdGain = ctx.createGain(); this.crowdGain.gain.value = 0;
    const crowdBp = ctx.createBiquadFilter(); crowdBp.type = 'bandpass'; crowdBp.frequency.value = 700; crowdBp.Q.value = 0.6;
    const crowdLp = ctx.createBiquadFilter(); crowdLp.type = 'lowpass'; crowdLp.frequency.value = 2400;
    this.loop(pink, 1).connect(crowdBp).connect(crowdLp).connect(this.crowdGain).connect(this.out);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.23; const lfoG = ctx.createGain(); lfoG.gain.value = 0.25;
    lfo.connect(lfoG).connect(this.crowdGain.gain); lfo.start(); this.sources.push(lfo);
    // explosão da torcida (gritos, mais brilhante)
    this.roarGain = ctx.createGain(); this.roarGain.gain.value = 0;
    const roarBp = ctx.createBiquadFilter(); roarBp.type = 'bandpass'; roarBp.frequency.value = 1300; roarBp.Q.value = 0.5;
    this.loop(pink, 0.93).connect(roarBp).connect(this.roarGain).connect(this.out);

    // zebra: batida rítmica grave que acompanha a velocidade
    this.kerbOsc = ctx.createOscillator(); this.kerbOsc.type = 'square'; this.kerbOsc.frequency.value = 30;
    const kerbLp = ctx.createBiquadFilter(); kerbLp.type = 'lowpass'; kerbLp.frequency.value = 260; kerbLp.Q.value = 3;
    this.kerbGain = ctx.createGain(); this.kerbGain.gain.value = 0;
    this.kerbOsc.connect(kerbLp).connect(this.kerbGain).connect(this.out); this.kerbOsc.start(); this.sources.push(this.kerbOsc);

    // raspão metálico no guard-rail
    const scrBp = ctx.createBiquadFilter(); scrBp.type = 'bandpass'; scrBp.frequency.value = 3200; scrBp.Q.value = 4;
    this.scrapeGain = ctx.createGain(); this.scrapeGain.gain.value = 0;
    this.loop(this.white, 1.1).connect(scrBp).connect(this.scrapeGain).connect(this.out);

    // chuva no asfalto
    const rainHp = ctx.createBiquadFilter(); rainHp.type = 'highpass'; rainHp.frequency.value = 1800;
    this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0;
    this.loop(pink, 1.05).connect(rainHp).connect(this.rainGain).connect(this.out);

    // helicóptero: batida das pás (ruído grave modulado a ~19 Hz: 4 pás × ~4,8 voltas/s),
    // ronco do rotor e assobio da turbina; o filtro fecha e o volume cai com a distância
    this.heliLp = ctx.createBiquadFilter(); this.heliLp.type = 'lowpass'; this.heliLp.frequency.value = 800;
    this.heliGain = ctx.createGain(); this.heliGain.gain.value = 0;
    this.heliLp.connect(this.heliGain).connect(this.out);
    const slapBp = ctx.createBiquadFilter(); slapBp.type = 'bandpass'; slapBp.frequency.value = 180; slapBp.Q.value = 0.8;
    const slap = ctx.createGain(); slap.gain.value = 0.55;
    this.loop(pink, 0.8).connect(slapBp).connect(slap).connect(this.heliLp);
    const blade = ctx.createOscillator(); blade.type = 'sawtooth'; blade.frequency.value = 19.2;
    const bladeShape = ctx.createWaveShaper(); const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.pow(Math.max(0, x), 6) * 1.6 - 0.1; } // pancada curta por pá
    bladeShape.curve = curve;
    const bladeAmt = ctx.createGain(); bladeAmt.gain.value = 0.9;
    blade.connect(bladeShape).connect(bladeAmt).connect(slap.gain); blade.start(); this.sources.push(blade);
    const thump = ctx.createOscillator(); thump.type = 'triangle'; thump.frequency.value = 38.4;
    const thumpG = ctx.createGain(); thumpG.gain.value = 0.35; thump.connect(thumpG).connect(this.heliLp); thump.start(); this.sources.push(thump);
    const turb = ctx.createOscillator(); turb.frequency.value = 2950;
    const turbG = ctx.createGain(); turbG.gain.value = 0.02; turb.connect(turbG).connect(this.heliLp); turb.start(); this.sources.push(turb);

    // chiado de rádio (UHF em banda estreita) enquanto o engenheiro fala
    const rfBp = ctx.createBiquadFilter(); rfBp.type = 'bandpass'; rfBp.frequency.value = 1700; rfBp.Q.value = 1.2;
    this.rfGain = ctx.createGain(); this.rfGain.gain.value = 0;
    this.loop(this.white, 1).connect(rfBp).connect(this.rfGain).connect(this.out);
  }

  private loop(buf: AudioBuffer, rate: number): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
    s.start(this.ctx.currentTime, Math.random() * buf.duration); this.sources.push(s);
    return s;
  }

  update(st: FxState): void {
    const t = this.ctx.currentTime;
    const duck = this.speaking ? 0.55 : 1;
    this.crowdGain.gain.setTargetAtTime((0.05 + 0.45 * st.crowd) * duck, t, 0.3);
    this.kerbOsc.frequency.setTargetAtTime(Math.max(12, Math.min(95, st.speed / 1.2)), t, 0.03);
    this.kerbGain.gain.setTargetAtTime(st.kerb * Math.min(1, st.speed / 30) * 0.5, t, 0.02);
    this.scrapeGain.gain.setTargetAtTime(st.scrape * 0.35, t, 0.02);
    this.rainGain.gain.setTargetAtTime(st.wet ? 0.16 : 0, t, 0.5);
    const hd = Math.max(8, st.heli);
    this.heliGain.gain.setTargetAtTime(Math.min(0.9, 26 / hd) ** 1.6 * 0.9, t, 0.15);
    this.heliLp.frequency.setTargetAtTime(Math.max(260, 4200 * Math.min(1, 30 / hd)), t, 0.15);
  }

  /** Explosão da torcida (0..1): largada, passagem em frente à arquibancada, bandeirada. */
  roar(amount: number, seconds = 2.2): void {
    const g = this.roarGain.gain; const t = this.ctx.currentTime;
    if (0.6 * amount < g.value * 0.8) return; // não abafa um grito maior em andamento
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.6 * amount, t + 0.25);
    g.setTargetAtTime(0, t + 0.25 + seconds * 0.4, seconds * 0.35);
  }

  /** Batida: estalo de fibra de carbono + baque grave. */
  impact(strength: number): void {
    const t = this.ctx.currentTime; const a = Math.min(1, strength);
    const n = this.ctx.createBufferSource(); n.buffer = this.white; n.playbackRate.value = 0.7;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900 + 2500 * a;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.9 * a, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    n.connect(lp).connect(g).connect(this.out); n.start(t, Math.random()); n.stop(t + 0.4);
    const o = this.ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.3);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(1.1 * a, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(og).connect(this.out); o.start(t); o.stop(t + 0.45);
  }

  private squelch(at: number): void {
    const n = this.ctx.createBufferSource(); n.buffer = this.white;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 2;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.35, at + 0.005); g.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
    n.connect(bp).connect(g).connect(this.out); n.start(at, Math.random()); n.stop(at + 0.1);
  }

  /** Mensagem de rádio. priority = fala mesmo se uma mensagem recente acabou de tocar. */
  radio(text: string, priority = false): boolean {
    const now = this.ctx.currentTime;
    if (this.volume <= 0 || this.speaking || (!priority && now - this.lastRadio < 8)) return false;
    this.lastRadio = now; this.speaking = true;
    this.squelch(now);
    this.rfGain.gain.setTargetAtTime(0.035, now + 0.05, 0.05);
    const end = () => {
      if (!this.speaking) return;
      this.speaking = false;
      const t = this.ctx.currentTime;
      this.rfGain.gain.setTargetAtTime(0, t, 0.03); this.squelch(t + 0.02);
    };
    // sem voz sintetizada (a do navegador soava artificial): só clique de squelch + chiado enquanto a legenda aparece
    setTimeout(end, Math.min(4200, 900 + text.length * 35));
    return true;
  }

  get busy(): boolean { return this.speaking; }

  setVolume(v: number): void { this.volume = v; this.out.gain.setTargetAtTime(v * 0.7, this.ctx.currentTime, 0.1); }

  dispose(): void {
    for (const s of this.sources) { try { s.stop(); } catch { /* já parado */ } }
    this.out.disconnect();
  }
}
