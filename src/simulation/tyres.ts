/**
 * Pneus de verdade, um por roda (FL, FR, RL, RR), por cima do modelo bicicleta com Pacejka do
 * FormulaVehicle: carga vertical de cada pneu, aderência pelo estado do pneu (composto,
 * temperatura, desgaste, graining, bolhas, ponto chato), travamento por roda e a rotação física
 * de cada roda. Unidades SI (N, m, s, °C).
 *
 * Carga vertical de cada pneu ("fórmula gravitacional"):
 *   Fz = m·g·cosθ·(1 + compressão)·(parte estática) + downforce·(balanço aero)
 *        ∓ m·ax·h/L (frenagem/aceleração) ± m·ay·h/bitola (curva)
 * θ = inclinação da pista; num vale a carga sobe (compressão = curvatura·v²/g), na crista o carro
 * fica leve. A gravidade é ajustável (Terra, Marte, Lua, Júpiter).
 *
 * Aderência de cada roda: μ = μ_carro · pista · composto · estado · (Fz/Fz_ref)^−k (sensibilidade à
 * carga). As forças (curva de Pacejka, círculo de atrito) continuam no FormulaVehicle (./tyre.ts);
 * aqui ficam a capacidade de cada eixo e a decisão de travar: o pedal pede até o que um pneu BOM
 * aguentaria; pneu frio, gasto, com bolha, de pista seca na chuva ou balanço de freio errado passa
 * do limite e trava a roda (para de girar, arrasta, faz ponto chato e fumaça).
 *
 * Calibrado para jogo (ordem de grandeza de um monoposto), não é dado de pista.
 */
import { EVO26 } from './params';

export type Compound = 'soft' | 'mid' | 'hard' | 'inter' | 'wet';
export const WHEELS = ['FL', 'FR', 'RL', 'RR'] as const;
export type WheelId = typeof WHEELS[number];

export interface CompoundSpec {
  label: string;
  color: string;     // cor da faixa e das letras do flanco
  grip: number;      // pico no seco, relativo ao médio
  wetGrip: number;   // multiplicador extra em pista molhada
  window: number;    // °C do centro da janela
  halfWidth: number; // °C para perder ~10% de aderência
  heat: number;      // quanto esquenta com o mesmo trabalho
  wear: number;      // taxa de desgaste relativa
  graining: number;  // tendência a granular frio
  blister: number;   // tendência a fazer bolha quente
  start: number;     // °C com cobertor (inter/chuva saem mais frios)
}

export const COMPOUNDS: Record<Compound, CompoundSpec> = {
  soft:  { label: 'MACIO', color: '#e8222a', grip: 1.04, wetGrip: 0.8, window: 100, halfWidth: 40, heat: 0.98, wear: 1.25, graining: 1.4, blister: 1.3, start: 80 },
  mid:   { label: 'MÉDIO', color: '#f3c613', grip: 1.0, wetGrip: 0.8, window: 104, halfWidth: 42, heat: 1.0, wear: 1.12, graining: 1.0, blister: 1.0, start: 80 },
  hard:  { label: 'DURO', color: '#f2f2ee', grip: 0.965, wetGrip: 0.78, window: 110, halfWidth: 48, heat: 0.95, wear: 1.05, graining: 0.8, blister: 0.7, start: 80 },
  inter: { label: 'INTER', color: '#1fae55', grip: 0.9, wetGrip: 1.1, window: 78, halfWidth: 32, heat: 1.3, wear: 1.0, graining: 0.6, blister: 1.8, start: 60 },
  wet:   { label: 'CHUVA', color: '#1f6fe0', grip: 0.84, wetGrip: 1.06, window: 62, halfWidth: 30, heat: 1.45, wear: 1.05, graining: 0.4, blister: 2.4, start: 50 },
};

const CH = EVO26.chassis;
/** Constantes do pneu por roda (carga e estado; as curvas de força ficam em params.tyre). */
export const TYRE_PHYS = {
  radius: EVO26.geometry.tyreDiameter / 2,
  trackF: CH.track, trackR: CH.track - 0.05,
  stiffness: 330_000,     // N/m rigidez vertical do pneu (achatamento)
  fzRef: 4000,            // N carga de referência da sensibilidade à carga
  loadSens: 0.12,         // expoente: μ ∝ (Fz/fzRef)^-loadSens
  lockSlide: 0.78,        // força travado / pico
  lockTol: 1.2,           // demanda acima do disponível que trava (o pico da curva é largo)
  lockSteer: 0.4,         // fração da força lateral que uma roda travada ainda faz
  ambient: 26,
} as const;

export interface TyreWheel {
  id: WheelId;
  fz: number;         // N carga vertical
  cap: number;        // N aderência disponível agora (μ·Fz)
  nom: number;        // N o que um pneu bom faria com essa carga
  mu: number;
  temp: number;       // °C da banda
  wear: number;       // 0..1 borracha gasta
  graining: number;   // 0..1
  blister: number;    // 0..1
  flatSpot: number;   // 0..1 ponto chato de travadas
  kappa: number;      // slip ratio (−1 travado, >0 patinando)
  omega: number;      // rad/s rotação da roda
  deflection: number; // m achatamento
  locked: boolean;
  spinning: boolean;
  usage: number;      // 0..1+ quanto da aderência está em uso
  fx: number;         // N força longitudinal desta roda (+ acelera)
  fy: number;         // N força lateral (módulo)
}

/** Estado de carga do passo (entrada de `prepare`). */
export interface TyreLoadInput {
  ax: number;           // m/s² aceleração longitudinal (+ acelera)
  ay: number;           // m/s² (+ = vira à direita: carga vai para as rodas da esquerda)
  downforce: number;    // N
  gravity: number;      // m/s²
  slopeCos: number;     // cos da inclinação
  compression: number;  // fração extra de carga da curvatura vertical
  surfaceGrip: number;  // asfalto, zebra, grama, chuva (sem o pneu)
}

/** Forças por eixo do último subpasso do FormulaVehicle (entrada de `update`). */
export interface TyreAxleForces {
  speed: number;
  fxF: number; fxR: number;   // N (+ acelera, − freia)
  fyF: number; fyR: number;   // N (módulo)
  kappaR: number;             // slip ratio das traseiras pela tração (patinagem)
}

/**
 * Aderência pelo desgaste (vida = 1 − desgaste): até 40% de vida perde no máximo 6%; de 40% a 15%
 * cai mais rápido (até −14%); abaixo de 15% é o "cliff" térmico, até −34% com a borracha no fim.
 */
/**
 * Corrida do jogo (5 voltas). Pedido do Victor (15/12): pneus secos aguentam até a 4ª volta (macio cai
 * na 3ª/4ª, médio na 5ª, duro ~60% gasto na 4ª); intermediário e chuva em pista molhada duram a
 * corrida inteira (~13%/volta). Medido com o piloto virtual a 100% em Vale Rubro.
 */
export const WEAR_RACE_SCALE = 4.4;
/** desgaste máximo por metro (antes da escala e do composto), ver thermalWear */
export const WEAR_CAP_PER_M = 8.5e-6;
/** Ganho do aquecimento e fração do calor dividida entre os 4 pneus (calibrado com o piloto virtual, 14/12). */
export const HEAT_GAIN = 0.66;
export const HEAT_SHARE = 0.6;

export function wearGrip(wear: number): number {
  // vida = 1 − desgaste. Até 50% de vida perde no máximo 6% (dura as 4 voltas); de 50% a 30% cai até
  // −18%; abaixo de 30% é o fim do pneu: até −42%, o carro escorrega de traseira ("samba"). Quem não
  // para sente isso na 5ª volta (pedido do Victor, 17/12).
  const life = 1 - Math.min(1, Math.max(0, wear));
  if (life >= 0.5) return 1 - 0.06 * (1 - life) / 0.5;
  if (life >= 0.3) return 0.94 - 0.12 * (0.5 - life) / 0.2;
  return 0.82 - 0.24 * Math.min(1, (0.3 - life) / 0.3);
}

export class TyreSet {
  readonly wheels: TyreWheel[];
  spec: CompoundSpec;
  distance = 0;
  /**
   * Escala do desgaste (corrida curta): 1 = ritmo real; na corrida de 5 voltas cada volta gasta como
   * ~14,2 voltas de um GP de 71 (ver WEAR_RACE_SCALE).
   */
  wearScale = 1;
  constructor(public compound: Compound = 'mid', readonly wet = false, public mass: number = EVO26.vehicle.mass) {
    this.spec = COMPOUNDS[compound];
    const slick = compound === 'soft' || compound === 'mid' || compound === 'hard';
    const start = wet && slick ? this.spec.start - 12 : this.spec.start;
    this.wheels = WHEELS.map((id) => ({
      id, fz: 0, cap: 0, nom: 0, mu: 1, temp: start, wear: 0, graining: 0, blister: 0, flatSpot: 0,
      kappa: 0, omega: 0, deflection: 0, locked: false, spinning: false, usage: 0, fx: 0, fy: 0,
    }));
  }

  /** Jogo novo no box: composto escolhido, borracha nova, saindo do cobertor a ~70 °C. */
  refit(compound: Compound, temp = 70): void {
    this.compound = compound; this.spec = COMPOUNDS[compound]; this.distance = 0;
    for (const w of this.wheels) { w.temp = temp; w.wear = 0; w.graining = 0; w.blister = 0; w.flatSpot = 0; w.locked = false; w.spinning = false; }
  }

  get tempF(): number { return (this.wheels[0].temp + this.wheels[1].temp) / 2; }
  get tempR(): number { return (this.wheels[2].temp + this.wheels[3].temp) / 2; }
  get wearAvg(): number { return this.wheels.reduce((a, w) => a + w.wear, 0) / 4; }

  /** Multiplicador de aderência do estado do pneu: temperatura, desgaste, graining, bolha, ponto chato. */
  condition(w: TyreWheel): number {
    const s = this.spec;
    const x = (w.temp - s.window) / s.halfWidth;
    const thermal = 1 - 0.1 * Math.min(1.8, x * x);
    const wear = wearGrip(w.wear);
    return thermal * wear * (1 - 0.07 * w.graining) * (1 - 0.1 * w.blister) * (1 - 0.03 * w.flatSpot);
  }

  /** Aderência de pico do composto nesta pista (seco/molhado), relativa ao médio no seco. */
  compoundGrip(): number { return this.spec.grip * (this.wet ? this.spec.wetGrip : 1); }

  /** Multiplicador médio de aderência dos 4 pneus (telemetria). */
  get grip(): number { return this.wheels.reduce((a, w) => a + this.condition(w), 0) / 4 * this.compoundGrip(); }

  /** Sensibilidade à carga: pneu mais carregado rende menos por newton. */
  static loadFactor(fz: number): number {
    return Math.pow(Math.max(300, fz) / TYRE_PHYS.fzRef, -TYRE_PHYS.loadSens);
  }

  /** Distribui a carga vertical nas 4 rodas (ax > 0 acelera, ay > 0 vira à direita). */
  static loads(mass: number, g: number, slopeCos: number, compression: number, downforce: number, ax: number, ay: number, out: number[]): number[] {
    const P = TYRE_PHYS, L = EVO26.geometry.wheelbase;
    const weight = mass * g * slopeCos * (1 + compression);
    const longT = (mass * ax * CH.cgHeight) / L; // + para trás
    const front = Math.max(0, weight * CH.frontWeight + downforce * CH.aeroBalance - longT);
    const rear = Math.max(0, weight * (1 - CH.frontWeight) + downforce * (1 - CH.aeroBalance) + longT);
    const latF = (mass * ay * CH.cgHeight * 0.48) / P.trackF;
    const latR = (mass * ay * CH.cgHeight * 0.52) / P.trackR;
    out[0] = Math.max(0, front / 2 + latF); out[1] = Math.max(0, front / 2 - latF);
    out[2] = Math.max(0, rear / 2 + latR); out[3] = Math.max(0, rear / 2 - latR);
    return out;
  }

  private readonly fzTmp = [0, 0, 0, 0];
  /** capacidade por eixo agora (F, R), de um pneu bom (F, R) e carga por eixo */
  readonly axle = { capF: 0, capR: 0, nomF: 0, nomR: 0, fzF: 0, fzR: 0 };

  /**
   * Cargas e capacidades do passo. muBase = μ do carro (acerto, sem o fator do composto).
   * Com carga igual nas 4 rodas um pneu bom rende exatamente μ·Fz (a sensibilidade só redistribui).
   */
  prepare(muBase: number, i: TyreLoadInput): this {
    const fz = TyreSet.loads(this.mass, i.gravity, i.slopeCos, i.compression, i.downforce, i.ax, i.ay, this.fzTmp);
    const norm = 1 / TyreSet.loadFactor((fz[0] + fz[1] + fz[2] + fz[3]) / 4);
    const cg = this.compoundGrip();
    const a = this.axle; a.capF = a.capR = a.nomF = a.nomR = a.fzF = a.fzR = 0;
    for (let k = 0; k < 4; k++) {
      const w = this.wheels[k];
      w.fz = fz[k];
      const base = muBase * i.surfaceGrip * TyreSet.loadFactor(fz[k]) * norm;
      w.nom = base * fz[k];
      w.mu = base * cg * this.condition(w);
      w.cap = w.mu * fz[k];
      w.deflection = Math.min(0.04, fz[k] / TYRE_PHYS.stiffness);
      if (k < 2) { a.capF += w.cap; a.nomF += w.nom; a.fzF += fz[k]; } else { a.capR += w.cap; a.nomR += w.nom; a.fzR += fz[k]; }
    }
    return this;
  }

  /**
   * Frenagem de um eixo (0 = dianteiro, 1 = traseiro): `demand` (N, positivo) é o que o pedal pede,
   * `avail` (N) o que o eixo ainda tem depois da curva. Cada roda recebe metade da pressão; a que
   * tem menos aderência (a de dentro da curva, a fria, a gasta) trava primeiro. Devolve a força de
   * frenagem efetiva e quanto da força lateral do eixo sobra (1 = nada travado).
   */
  brakeAxle(axle: 0 | 1, demand: number, avail: number, speed: number): { force: number; lateral: number } {
    const P = TYRE_PHYS;
    const a = this.wheels[axle * 2], b = this.wheels[axle * 2 + 1];
    const tot = Math.max(1, a.cap + b.cap);
    let force = 0, lateral = 0;
    for (const w of [a, b]) {
      const share = w.cap / tot;
      // a divisão de freio acompanha a carga de cada roda (piloto/balanço modulando): em curva a roda
      // de dentro, aliviada, recebe menos e não trava à toa; trava quando o pneu real é pior que o pedido
      const av = avail * share, d = demand * share;
      w.locked = speed > 2 && d > av * P.lockTol;
      force += w.locked ? av * P.lockSlide : Math.min(d, av);
      lateral += share * (w.locked ? P.lockSteer : 1);
    }
    return { force, lateral };
  }

  /** Solta as travas (sem freio). */
  release(): void { for (const w of this.wheels) w.locked = false; }

  /**
   * Fim do passo: rotação de cada roda, temperatura, desgaste, graining, bolhas e ponto chato,
   * com as forças do último subpasso do carro.
   */
  update(dt: number, f: TyreAxleForces): void {
    const v = f.speed, absV = Math.abs(v);
    for (let k = 0; k < 4; k++) {
      const w = this.wheels[k];
      const front = k < 2;
      const share = w.cap / Math.max(1, front ? this.axle.capF : this.axle.capR);
      w.fx = (front ? f.fxF : f.fxR) * share;
      w.fy = Math.abs(front ? f.fyF : f.fyR) * share;
      w.usage = Math.hypot(w.fx, w.fy) / Math.max(1, w.cap);
      if (w.locked) { w.kappa = -1; w.spinning = false; }
      else if (!front) { w.kappa = f.kappaR; w.spinning = f.kappaR > 0.15; }
      else w.kappa = -0.1 * Math.min(1, Math.max(0, -w.fx) / Math.max(1, w.cap));
      // rotação real: ω = v·(1+κ)/R_efetivo (pneu achatado rola com raio menor); patinando parado
      // a roda gira mesmo sem o carro andar
      const rEff = TYRE_PHYS.radius - w.deflection / 3;
      const slipV = w.spinning ? Math.max(absV * w.kappa, 2.5 + w.kappa * 8) : absV * w.kappa;
      const target = w.locked ? 0 : (v + Math.sign(v || 1) * slipV) / rEff;
      w.omega += (target - w.omega) * Math.min(1, dt / (w.locked ? 0.04 : 0.06));
      this.heatTmp[k] = this.heatIn(w, absV);
    }
    // a carcaça, o ar quente do carro e o acerto (pressão/cambagem) espalham o calor entre os 4 pneus:
    // num F1 a diferença entre o mais quente e o mais frio fica em ~15–25 °C, não 70 °C
    const h = this.heatTmp, mean = (h[0] + h[1] + h[2] + h[3]) / 4;
    for (let k = 0; k < 4; k++) this.thermalWear(this.wheels[k], dt, absV, HEAT_GAIN * ((1 - HEAT_SHARE) * h[k] + HEAT_SHARE * mean));
    this.distance += absV * dt;
  }

  private readonly heatTmp = [0, 0, 0, 0];
  private readonly wearBudget = [WEAR_CAP_PER_M * 400, WEAR_CAP_PER_M * 400, WEAR_CAP_PER_M * 400, WEAR_CAP_PER_M * 400];

  /** Calor que entra no pneu agora (°C/s, antes da perda para o ar). */
  private heatIn(w: TyreWheel, v: number): number {
    const s = this.spec, P = TYRE_PHYS;
    const q4 = this.mass / 4; // kg por roda: F/q4 = aceleração equivalente (m/s²)
    const slideV = Math.abs(Math.abs(w.omega) * (P.radius - w.deflection / 3) - v); // borracha arrastada (m/s)
    const sliding = w.locked || w.spinning;
    // trabalho do pneu: força × velocidade (curva, freio, tração), arraste e histerese da carga
    // (curva e carga ×1,7: medido com o piloto virtual, sem isso o pneu ficava 30–50 °C abaixo da janela;
    // tração/escorregamento não sobem para a traseira não ferver)
    const heat = s.heat * (
      1.7 * (0.17 * (w.fy / q4) * v * 0.01 + 0.3 * (w.fz / (q4 * 9.81)) * v * 0.01) +
      0.045 * (Math.abs(w.fx) / q4) * v * 0.01 +
      0.6 * (Math.min(slideV, 8) / 10) * (sliding ? 1 : 0.2)
    ) * (this.wet ? 0.7 : 1);
    // banda fina (pneu gasto) tem menos massa: esquenta mais rápido com o mesmo trabalho
    return heat * (1 + 0.45 * w.wear);
  }

  private thermalWear(w: TyreWheel, dt: number, v: number, heat: number): void {
    const s = this.spec, P = TYRE_PHYS;
    const slideV = Math.abs(Math.abs(w.omega) * (P.radius - w.deflection / 3) - v);
    const sliding = w.locked || w.spinning;
    const cool = (0.012 + 0.00028 * v) * (this.wet ? 1.6 : 1);
    w.temp += (heat - cool * (w.temp - P.ambient)) * dt;

    // desgaste ∝ trabalho de atrito (uso²·v) + borracha arrastada travando/patinando + calor
    const slick = this.compound === 'soft' || this.compound === 'mid' || this.compound === 'hard';
    const dry = this.wet ? (slick ? 0.8 : 0.6) : this.compound === 'inter' ? 1.4 : this.compound === 'wet' ? 1.8 : 1;
    const hot = Math.max(0, (w.temp - (s.window + s.halfWidth * 0.6)) / s.halfWidth);
    const u = Math.min(1.5, w.usage);
    const rate = 3.3e-5 * u * u * v + 9e-4 * (sliding ? slideV : 0) / 10 + 6e-6 * hot * v;
    // teto por metro rodado: patinar, travar, sair da pista ou pilotar no teclado não acaba o pneu em
    // 2 voltas (pedido do Victor, 15/12: todo pneu aguenta até a 4ª volta na corrida). No limite o médio
    // gasta ~20%/volta de 5 km na corrida; o normal fica em ~18%.
    // crédito por metro (até ~400 m guardados): pico numa curva passa, abuso contínuo não
    const k = this.wheels.indexOf(w);
    this.wearBudget[k] = Math.min(WEAR_CAP_PER_M * 400, this.wearBudget[k] + WEAR_CAP_PER_M * Math.max(v, 3) * dt);
    const used = Math.min(rate * dt, this.wearBudget[k]);
    this.wearBudget[k] -= used;
    w.wear = Math.min(1, w.wear + this.wearScale * s.wear * dry * used);
    // graining: borracha fria arrastada enrola na banda; limpa devagar quando entra na janela
    const cold = Math.max(0, (s.window - s.halfWidth * 0.55 - w.temp) / 20);
    if (cold > 0 && v > 8) w.graining = Math.min(1, w.graining + s.graining * cold * u * u * v * 2.5e-4 * dt);
    else if (Math.abs(w.temp - s.window) < s.halfWidth * 0.5) w.graining = Math.max(0, w.graining - 0.004 * dt);
    // bolhas: superaquecimento do miolo (permanente)
    const over = Math.max(0, (w.temp - (s.window + s.halfWidth * 0.75)) / 20);
    if (over > 0) w.blister = Math.min(1, w.blister + s.blister * over * 0.006 * dt);
    // ponto chato: travada em alta lixa um lado da banda
    if (w.locked) w.flatSpot = Math.min(1, w.flatSpot + (v / 80) * 0.12 * dt);
  }
}
