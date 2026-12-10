/**
 * Etapa 6 do plano: matriz de batidas. Cada contato vira um evento com física (energia cinética
 * dissipada, impulso, pico de G pelo tempo de esmagamento) e uma assinatura própria de som,
 * faísca e tranco. A integridade do chassi cai com a energia acumulada.
 */
import { EVO26 } from './params';

export type ImpactKind = 'ASPHALT_KERB_SCRAPE' | 'BARRIER_WALL_HIT' | 'CAR_TO_CAR_CONTACT' | 'DEBRIS_WING_STRIKE' | 'GRAVITY_AIRBORNE_LANDING';

export interface ImpactEvent {
  kind: ImpactKind;
  /** variação de velocidade no contato (m/s) */
  dv: number;
  energyJ: number;
  impulseNs: number;
  peakG: number;
  /** 0..1 para som, faíscas e câmera */
  severity: number;
}

/** Tempo de esmagamento típico (s): muro rígido é curto, roda com roda é mais longo. */
const CRUSH_TIME: Record<ImpactKind, number> = {
  ASPHALT_KERB_SCRAPE: 0.25,
  BARRIER_WALL_HIT: 0.06,
  CAR_TO_CAR_CONTACT: 0.12,
  DEBRIS_WING_STRIKE: 0.02,
  GRAVITY_AIRBORNE_LANDING: 0.08,
};

/** Energia (J) que corresponde a severidade 1 em cada cenário. */
const FULL_SCALE: Record<ImpactKind, number> = {
  ASPHALT_KERB_SCRAPE: 15_000,
  BARRIER_WALL_HIT: 400_000,
  CAR_TO_CAR_CONTACT: 160_000,
  DEBRIS_WING_STRIKE: 4_000,
  GRAVITY_AIRBORNE_LANDING: 80_000,
};

export function impactEvent(kind: ImpactKind, dv: number, mass: number = EVO26.vehicle.mass): ImpactEvent {
  const v = Math.abs(dv);
  const energyJ = 0.5 * mass * v * v;
  const impulseNs = mass * v;
  const peakG = (v / CRUSH_TIME[kind]) / EVO26.vehicle.gravity * 1.5; // pulso meio-seno: pico ≈ 1,5 × média
  const severity = Math.min(1, Math.sqrt(energyJ / FULL_SCALE[kind]));
  return { kind, dv: v, energyJ, impulseNs, peakG, severity };
}

/**
 * Evento a partir do resolvedor de contato (contact.ts): usa a energia realmente dissipada, o
 * impulso e o pico de G calculados no ponto de contato, em vez de estimar pelo Δv.
 */
export function impactFromContact(kind: ImpactKind, dv: number, energyJ: number, impulseNs: number, peakG: number): ImpactEvent {
  return { kind, dv: Math.abs(dv), energyJ, impulseNs, peakG, severity: Math.min(1, Math.sqrt(Math.max(0, energyJ) / FULL_SCALE[kind])) };
}

/** Integridade do chassi (1 = novo): cai com a energia das batidas acima do limiar de dano. */
export class ChassisIntegrity {
  value = 1;
  impacts = 0;
  maxG = 0;
  add(e: ImpactEvent): void {
    this.impacts++;
    this.maxG = Math.max(this.maxG, e.peakG);
    const threshold = 20_000; // toques leves não amassam nada
    if (e.energyJ > threshold) this.value = Math.max(0.2, this.value - (e.energyJ - threshold) / 2_000_000);
  }
  /** Perda de pressão aerodinâmica pela carenagem danificada (multiplicador do downforce). */
  get aeroMul(): number { return 0.75 + 0.25 * this.value; }
}
