/**
 * Etapa 5 do plano: termoquímica de freios e pneus (°C, W, J/K).
 *
 * Freios de carbono (discos de 270 mm): a potência de frenagem P = m·a·v vai quase toda para os
 * discos; esfriam por convecção, mais rápido com mais ar (velocidade). Carbono frio morde menos
 * (< 300 °C) e acima de ~950 °C perde atrito (fade).
 * Pneus (365/405 mm): esquentam com o trabalho (curva, freada, tração, deslizamento) e esfriam com
 * o vento. Aderência máxima na janela de 90–110 °C; frio ou superaquecido escorrega mais.
 *
 * Ordem de grandeza coerente com um fórmula, calibrada para jogo (não é dado de pista).
 */
import { EVO26 } from './params';
import type { TyreSet } from './tyres';

export const THERMAL = {
  ambient: 26,
  disc: {
    start: 320,             // °C ao sair dos boxes (pré-aquecido)
    heatCapacity: 5600,     // J/K, quatro discos + pinças (≈ 4 × 1,2 kg × 1.170 J/kg·K)
    frontShare: 0.6,        // fração do calor no eixo dianteiro (o que mostramos)
    absorb: 0.92,           // fração da energia de frenagem que vai para o disco
    coolBase: 0.03,         // 1/s parado
    coolPerV: 0.0011,       // 1/s por m/s de vento
    coldBelow: 250, fadeAbove: 950,
  },
  tyre: {
    start: 80,              // °C com cobertor térmico
    window: 100, halfWidth: 45,
    heatLat: 0.055, heatBrake: 0.05, heatDrive: 0.03, heatSlip: 0.9,
    coolBase: 0.012, coolPerV: 0.00028,
  },
} as const;

export interface ThermalInput {
  speed: number;      // m/s
  /** desaceleração de freio (m/s², positiva) e aceleração de tração (m/s², positiva) */
  brakeDecel: number;
  driveAccel: number;
  latAcc: number;     // m/s²
  slip: number;       // 0..1 do modelo do carro
}

export class ThermalModel {
  disc: number = THERMAL.disc.start;
  tyreF: number = THERMAL.tyre.start;
  tyreR: number = THERMAL.tyre.start;
  /** pico de temperatura de freio na sessão (telemetria) */
  discMax: number = THERMAL.disc.start;

  /** Com pneus por roda (./tyres), a temperatura dos pneus vem deles: aqui ficam só os freios. */
  tyres: TyreSet | null = null;

  constructor(private readonly ambient: number = THERMAL.ambient) {}

  step(dt: number, i: ThermalInput): void {
    if (dt <= 0) return;
    const v = Math.abs(i.speed);
    const D = THERMAL.disc, T = THERMAL.tyre;
    const m = EVO26.vehicle.mass;
    // freio: energia → °C; convecção ∝ (T − ambiente)
    const P = m * Math.max(0, i.brakeDecel) * v * D.absorb;
    this.disc += (P / D.heatCapacity) * dt - (D.coolBase + D.coolPerV * v) * (this.disc - this.ambient) * dt;
    this.discMax = Math.max(this.discMax, this.disc);
    if (this.tyres) { this.tyreF = this.tyres.tempF; this.tyreR = this.tyres.tempR; return; }
    // pneus: trabalho (aceleração × velocidade) → °C; frente esquenta mais na freada/curva, traseira na tração
    const lat = Math.abs(i.latAcc), brk = Math.max(0, i.brakeDecel), drv = Math.max(0, i.driveAccel);
    const cool = (T.coolBase + T.coolPerV * v);
    const qF = (T.heatLat * lat + T.heatBrake * brk * 1.2 + T.heatSlip * i.slip * 10) * v * 0.04;
    const qR = (T.heatLat * lat * 0.9 + T.heatBrake * brk * 0.6 + T.heatDrive * drv * 1.6 + T.heatSlip * i.slip * 8) * v * 0.04;
    this.tyreF += (qF - cool * (this.tyreF - this.ambient)) * dt;
    this.tyreR += (qR - cool * (this.tyreR - this.ambient)) * dt;
  }

  /** Multiplicador de aderência pelos pneus (média dos eixos): 1 na janela, ~0,86 frio/quente. */
  get grip(): number {
    if (this.tyres) return 1; // já entra na força de cada pneu
    const f = (t: number) => {
      const x = (t - THERMAL.tyre.window) / THERMAL.tyre.halfWidth;
      return 1 - 0.1 * Math.min(1.5, x * x);
    };
    return (f(this.tyreF) + f(this.tyreR)) / 2;
  }

  /** Multiplicador de eficiência do freio: carbono frio morde menos, acima de ~950 °C há fade. */
  get brakeMul(): number {
    const D = THERMAL.disc;
    if (this.disc < D.coldBelow) return 0.86 + 0.14 * Math.max(0, (this.disc - this.ambient) / (D.coldBelow - this.ambient));
    if (this.disc > D.fadeAbove) return Math.max(0.78, 1 - (this.disc - D.fadeAbove) / 900);
    return 1;
  }

  /** 0..1.3 para o brilho dos discos (começa a avermelhar ~400 °C, laranja forte ~1000 °C). */
  get glow(): number {
    return Math.max(0, Math.min(1.3, (this.disc - 380) / 620));
  }
}
