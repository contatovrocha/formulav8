/**
 * Pneus de verdade: um modelo por roda (FL, FR, RL, RR) com carga vertical, curva de força
 * Pacejka ("Magic Formula") simplificada, temperatura, desgaste, graining, bolhas, travamento
 * (ponto chato) e patinação. Unidades SI (N, m, s, °C).
 *
 * Carga vertical de cada pneu ("fórmula gravitacional"):
 *   Fz = m·g·cosθ·(1 + compressão)·(parte estática)  + downforce·(balanço aero)
 *        ± m·ax·h/L (frenagem/aceleração)  ± m·ay·h/bitola (curva)
 * θ é a inclinação da pista; na compressão de um vale a carga sobe, na crista o carro fica leve.
 * A gravidade é ajustável (Terra, Marte, Lua…) e muda tudo isso de uma vez.
 *
 * Aderência de cada roda: μ = μ_composto · janela de temperatura · desgaste · graining · bolhas
 * · sensibilidade à carga (pneu mais carregado rende menos por newton). A força do pneu segue
 * F = Fz·μ·sin(C·atan(B·s − E·(B·s − atan(B·s)))) em função do escorregamento s (ângulo de deriva
 * na lateral, slip ratio κ na longitudinal), com elipse de atrito entre as duas.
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
  soft:  { label: 'MACIO', color: '#e8222a', grip: 1.04, wetGrip: 0.8, window: 95, halfWidth: 36, heat: 1.15, wear: 1.7, graining: 1.4, blister: 1.3, start: 80 },
  mid:   { label: 'MÉDIO', color: '#f3c613', grip: 1.0, wetGrip: 0.8, window: 104, halfWidth: 42, heat: 1.0, wear: 1.0, graining: 1.0, blister: 1.0, start: 80 },
  hard:  { label: 'DURO', color: '#f2f2ee', grip: 0.965, wetGrip: 0.78, window: 114, halfWidth: 48, heat: 0.88, wear: 0.6, graining: 0.8, blister: 0.7, start: 80 },
  inter: { label: 'INTER', color: '#1fae55', grip: 0.9, wetGrip: 1.1, window: 78, halfWidth: 32, heat: 1.3, wear: 2.4, graining: 0.6, blister: 1.8, start: 60 },
  wet:   { label: 'CHUVA', color: '#1f6fe0', grip: 0.84, wetGrip: 1.06, window: 62, halfWidth: 30, heat: 1.45, wear: 3.6, graining: 0.4, blister: 2.4, start: 50 },
};

/** Geometria e massas usadas na transferência de carga. */
export const TYRE_PHYS = {
  cgHeight: 0.3,          // m
  frontWeight: 0.45,      // parte do peso no eixo dianteiro (parado)
  aeroFront: 0.45,        // parte da downforce no eixo dianteiro
  trackF: 1.6, trackR: 1.55,
  radius: EVO26.geometry.tyreDiameter / 2,
  stiffness: 330_000,     // N/m rigidez vertical do pneu (achatamento)
  fzRef: 4000,            // N carga de referência da sensibilidade à carga
  loadSens: 0.12,         // expoente: μ ∝ (Fz/fzRef)^-loadSens
  lat: { B: 18, C: 1.55, E: 0.35 },  // por rad (pico ~6°)
  lon: { B: 13, C: 1.6, E: 0.3 },    // por κ (pico ~10%)
  lockSlide: 0.78,        // força travado / pico
  ellipse: 0.6,           // quanto a carga lateral rouba da longitudinal (1 = círculo cheio)
  lockTol: 1.1,           // demanda acima do disponível que trava (o pico da curva é largo)
  wheelInertia: 1.2,      // kg·m² roda + pneu + disco
  ambient: 26,
} as const;

/** Força normalizada (F/(μ·Fz)) pela Magic Formula, s = escorregamento. */
export function pacejka(s: number, p: { B: number; C: number; E: number }): number {
  const bs = p.B * s;
  return Math.sin(p.C * Math.atan(bs - p.E * (bs - Math.atan(bs))));
}

/** Escorregamento do pico da curva (onde a força é máxima). */
function peakSlip(p: { B: number; C: number; E: number }): number {
  let best = 0, bv = 0;
  for (let s = 0; s < 1; s += 0.0005) { const v = pacejka(s, p); if (v > bv) { bv = v; best = s; } }
  return best;
}
export const PEAK_ALPHA = peakSlip(TYRE_PHYS.lat);
export const PEAK_KAPPA = peakSlip(TYRE_PHYS.lon);

/** Inverso da Magic Formula até o pico: que escorregamento dá a força normalizada u (0..1). */
function inverseSlip(u: number, p: { B: number; C: number; E: number }, peak: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return peak;
  let lo = 0, hi = peak;
  for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (pacejka(m, p) < u) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

export interface TyreWheel {
  id: WheelId;
  fz: number;         // N carga vertical
  mu: number;         // aderência atual
  temp: number;       // °C superfície/banda
  wear: number;       // 0..1 borracha gasta
  graining: number;   // 0..1
  blister: number;    // 0..1
  flatSpot: number;   // 0..1 ponto chato de travadas
  kappa: number;      // slip ratio (−1 travado, >0 patinando)
  alpha: number;      // ângulo de deriva (rad)
  omega: number;      // rad/s rotação da roda
  angle: number;      // rad ângulo acumulado (para o visual)
  deflection: number; // m achatamento
  locked: boolean;
  spinning: boolean;
  usage: number;      // 0..1+ quanto da aderência está em uso
}

export interface TyreStepInput {
  speed: number;        // m/s (sinal = sentido)
  latAcc: number;       // m/s² (+ = carro vira à direita: carga vai para as rodas da esquerda)
  /** pedal de freio 0..1, eficiência térmica do disco e divisão para a frente */
  brakePedal: number;
  brakeMul: number;
  brakeBias: number;
  /** força que o motor entrega na roda (N, já com acelerador e limitador) */
  engineForce: number;
  longAcc: number;      // m/s² aceleração longitudinal do carro no passo anterior
  downforce: number;    // N
  gravity: number;      // m/s²
  slopeCos: number;     // cos da inclinação
  compression: number;  // fração extra de carga por curvatura vertical (vale +, crista −)
  surfaceGrip: number;  // asfalto, zebra, grama, chuva (sem o pneu)
  wet: boolean;
}

export interface TyreStepResult {
  /** força longitudinal total dos pneus (N, + = acelera, − = freia) */
  fx: number;
  /** aceleração lateral máxima que os eixos aguentam (m/s²) e qual eixo satura primeiro */
  latCap: number;
  frontLimited: boolean;
}

/**
 * Conjunto de quatro pneus do carro do jogador.
 */
export class TyreSet {
  readonly wheels: TyreWheel[];
  readonly spec: CompoundSpec;
  /** pico de temperatura na sessão e distância rodada com este jogo */
  distance = 0;
  /** pressão do freio 0..1 (segue o pedal com atraso hidráulico) */
  private pressure = 0;
  constructor(readonly compound: Compound = 'mid', readonly wet = false, readonly mass = EVO26.vehicle.mass) {
    this.spec = COMPOUNDS[compound];
    const start = wet && (compound === 'soft' || compound === 'mid' || compound === 'hard') ? this.spec.start - 12 : this.spec.start;
    this.wheels = WHEELS.map((id) => ({
      id, fz: 0, mu: 1, temp: start, wear: 0, graining: 0, blister: 0, flatSpot: 0,
      kappa: 0, alpha: 0, omega: 0, angle: 0, deflection: 0, locked: false, spinning: false, usage: 0,
    }));
  }

  get tempF(): number { return (this.wheels[0].temp + this.wheels[1].temp) / 2; }
  get tempR(): number { return (this.wheels[2].temp + this.wheels[3].temp) / 2; }
  get wearAvg(): number { return this.wheels.reduce((a, w) => a + w.wear, 0) / 4; }

  /** Multiplicador de aderência do estado do pneu (sem carga nem pista): temperatura, desgaste, graining, bolha, ponto chato. */
  condition(w: TyreWheel): number {
    const s = this.spec;
    const x = (w.temp - s.window) / s.halfWidth;
    const thermal = 1 - 0.1 * Math.min(1.8, x * x);
    // desgaste: perde pouco até ~70% e depois cai no "penhasco"
    const wear = w.wear < 0.7 ? 1 - 0.07 * (w.wear / 0.7) : 0.93 - 0.25 * Math.min(1, (w.wear - 0.7) / 0.3);
    return thermal * wear * (1 - 0.07 * w.graining) * (1 - 0.1 * w.blister) * (1 - 0.03 * w.flatSpot);
  }

  /** Aderência de pico do composto nesta pista (seco/molhado). */
  compoundGrip(): number {
    return this.spec.grip * (this.wet ? this.spec.wetGrip : 1);
  }

  /** Sensibilidade à carga: pneu mais carregado rende menos por newton. */
  static loadFactor(fz: number): number {
    return Math.pow(Math.max(300, fz) / TYRE_PHYS.fzRef, -TYRE_PHYS.loadSens);
  }

  /**
   * Distribui a carga vertical. ax > 0 acelera (carga para trás), ay > 0 vira à direita (carga para a esquerda).
   */
  static loads(mass: number, g: number, slopeCos: number, compression: number, downforce: number, ax: number, ay: number, out: number[]): number[] {
    const P = TYRE_PHYS;
    const L = EVO26.geometry.wheelbase;
    const weight = mass * g * slopeCos * (1 + compression);
    const longT = (mass * ax * P.cgHeight) / L; // + para trás
    const front = Math.max(0, weight * P.frontWeight + downforce * P.aeroFront - longT);
    const rear = Math.max(0, weight * (1 - P.frontWeight) + downforce * (1 - P.aeroFront) + longT);
    // lateral: rigidez de rolagem dividida pela parte da carga de cada eixo
    const latF = (mass * ay * P.cgHeight * 0.48) / P.trackF;
    const latR = (mass * ay * P.cgHeight * 0.52) / P.trackR;
    out[0] = Math.max(0, front / 2 + latF); out[1] = Math.max(0, front / 2 - latF);
    out[2] = Math.max(0, rear / 2 + latR); out[3] = Math.max(0, rear / 2 - latR);
    return out;
  }

  private readonly fzTmp = [0, 0, 0, 0];
  /**
   * Avança um passo. Devolve a força longitudinal efetiva e a aceleração lateral máxima.
   * muBase = μ do carro (acerto) já sem o fator do composto.
   */
  step(dt: number, muBase: number, i: TyreStepInput): TyreStepResult {
    const P = TYRE_PHYS, m = this.mass;
    const v = i.speed, absV = Math.abs(v);
    const fz = TyreSet.loads(m, i.gravity, i.slopeCos, i.compression, i.downforce, i.longAcc, i.latAcc, this.fzTmp);
    // normalização: com carga igual nas 4 rodas o fator de carga médio vale 1
    const fzTot = fz[0] + fz[1] + fz[2] + fz[3];
    const even = TyreSet.loadFactor(fzTot / 4);
    const norm = 1 / even;
    const cg = this.compoundGrip();
    const caps = [0, 0, 0, 0];
    let nomFront = 0, nomRear = 0;
    for (let k = 0; k < 4; k++) {
      const w = this.wheels[k];
      w.fz = fz[k];
      // capacidade de um pneu bom (novo, na janela, composto de referência): o piloto dosa freio
      // e acelerador até esse limite; pneu pior que isso trava ou patina
      const nom = muBase * i.surfaceGrip * TyreSet.loadFactor(fz[k]) * norm * fz[k];
      if (k >= 2) nomRear += nom; else nomFront += nom;
      w.mu = muBase * i.surfaceGrip * cg * this.condition(w) * TyreSet.loadFactor(fz[k]) * norm;
      caps[k] = w.mu * fz[k];
      w.deflection = Math.min(0.04, fz[k] / P.stiffness);
    }
    // roda travada (passo anterior) quase não segura de lado: o carro sai de frente
    const lk = (k: number) => caps[k] * (this.wheels[k].locked ? 0.6 : 1);
    const capF = lk(0) + lk(1), capR = lk(2) + lk(3);
    const L = EVO26.geometry.wheelbase;
    // em curva, cada eixo precisa da força proporcional à massa que carrega (a/L, b/L)
    const shareF = P.frontWeight, shareR = 1 - P.frontWeight;
    const latCapF = capF / (m * shareF), latCapR = capR / (m * shareR);
    const latCap = Math.min(latCapF, latCapR);
    const frontLimited = latCapF <= latCapR;
    void L;

    // uso lateral de cada eixo (0..1+) e ângulo de deriva pela inversa da Magic Formula
    const ay = Math.abs(i.latAcc);
    const uF = (m * shareF * ay) / Math.max(1, capF), uR = (m * shareR * ay) / Math.max(1, capR);

    // freio: pressão igual dos dois lados; a roda menos carregada trava primeiro
    // o piloto dosa o pedal ao que um pneu bom aguenta (incluindo o que a curva já usa) e a pressão
    // do freio sobe em ~60 ms (a carga tem tempo de ir para a frente)
    const eF = Math.sqrt(Math.max(0.05, 1 - (P.ellipse * Math.min(1, uF)) ** 2));
    const eR = Math.sqrt(Math.max(0.05, 1 - (P.ellipse * Math.min(1, uR)) ** 2));
    this.pressure += (Math.max(0, i.brakePedal) - this.pressure) * Math.min(1, dt / 0.06);
    const brakeForce = this.pressure * i.brakeMul * (nomFront * eF + nomRear * eR);
    const bF = brakeForce * i.brakeBias / 2, bR = brakeForce * (1 - i.brakeBias) / 2;
    // mapa de torque: em 1ª/2ª o motor entrega até ~4% acima do que um pneu bom aguenta
    const driveTot = Math.min(Math.max(0, i.engineForce), nomRear * eR * 1.04);
    // diferencial autoblocante: o torque vai mais para a roda que tem mais aderência
    const capRear = Math.max(1, caps[2] + caps[3]);
    let fx = 0;
    for (let k = 0; k < 4; k++) {
      const w = this.wheels[k];
      const front = k < 2;
      const uy = Math.min(1, front ? uF : uR);
      w.alpha = (front ? inverseSlip(uF, P.lat, PEAK_ALPHA) : inverseSlip(uR, P.lat, PEAK_ALPHA)) * (uy >= 1 ? 1 + ((front ? uF : uR) - 1) * 3 : 1) * Math.sign(i.latAcc || 1);
      const avail = caps[k] * Math.sqrt(Math.max(0.05, 1 - (P.ellipse * uy) ** 2));
      const brake = front ? bF : bR;
      const drive = front ? 0 : driveTot * caps[k] / capRear;
      const demand = brake - drive; // + freia
      let f = 0; // + freia nesta roda
      w.locked = false; w.spinning = false;
      if (absV < 0.3 && demand >= 0) {
        w.kappa = 0;
      } else if (demand > 0) {
        if (demand > avail * P.lockTol && absV > 2) {
          // trava: a roda para; força cai para o deslizamento puro
          w.locked = true; w.kappa = -1; f = avail * P.lockSlide;
        } else {
          f = Math.min(demand, avail);
          w.kappa = -inverseSlip(f / Math.max(1, avail), P.lon, PEAK_KAPPA);
        }
      } else if (demand < 0) {
        const want = -demand;
        if (want > avail * P.lockTol) {
          // patina: o excesso de torque acelera a roda; o pneu passa do pico e rende um pouco menos
          w.spinning = true;
          const over = want / avail - 1;
          w.kappa = Math.min(1.5, PEAK_KAPPA + over * 0.25);
          f = -avail * pacejka(w.kappa, P.lon) / pacejka(PEAK_KAPPA, P.lon);
        } else {
          f = -Math.min(want, avail);
          w.kappa = inverseSlip(-f / Math.max(1, avail), P.lon, PEAK_KAPPA);
        }
      } else w.kappa = 0;
      fx -= f;
      w.usage = Math.hypot(Math.min(1.5, front ? uF : uR), Math.abs(f) / Math.max(1, caps[k]));

      // rotação real da roda: ω = v·(1+κ)/R_efetivo (pneu achatado tem raio de rolagem menor)
      const rEff = P.radius - w.deflection / 3;
      const spinV = w.spinning ? Math.max(Math.abs(v) * w.kappa, 2.5 + (-demand / Math.max(1, avail) - 1) * 6) : Math.abs(v) * w.kappa;
      const target = w.locked ? 0 : (v + Math.sign(v || 1) * spinV) / rEff;
      // inércia da roda: trava e destrava em alguns centésimos, não instantâneo
      const tau = w.locked ? 0.04 : 0.06;
      w.omega += (target - w.omega) * Math.min(1, dt / tau);
      w.angle += w.omega * dt;

      this.thermalWear(w, dt, absV, Math.abs(f), front ? uF : uR, i);
    }
    this.distance += absV * dt;
    return { fx, latCap, frontLimited };
  }

  /** Temperatura, desgaste, graining e bolhas de uma roda. */
  private thermalWear(w: TyreWheel, dt: number, v: number, fLong: number, uLat: number, i: TyreStepInput): void {
    const s = this.spec, P = TYRE_PHYS;
    const q4 = this.mass / 4;
    // trabalho do pneu: força × velocidade de deslizamento + histerese da carga rolando
    const slideV = Math.abs(Math.abs(w.omega) * (TYRE_PHYS.radius - w.deflection / 3) - v); // m/s de borracha arrastada
    const latW = Math.min(1.6, uLat) * (w.mu * w.fz) / q4;              // ~ m/s² equivalente
    const heat = s.heat * (
      0.055 * latW * v * 0.01 +
      0.06 * (fLong / q4) * v * 0.01 +
      0.9 * (slideV / 10) * (w.locked || w.spinning ? 1 : 0.2) +
      0.004 * (w.fz / q4) * v * 0.01 * 10
    ) * (i.wet ? 0.7 : 1);
    const cool = (0.012 + 0.00028 * v) * (i.wet ? 1.6 : 1);
    w.temp += (heat - cool * (w.temp - P.ambient)) * dt;

    // desgaste: borracha arrancada ∝ trabalho de atrito (uso²·velocidade) + deslizamento travado
    const dry = i.wet ? (this.compound === 'inter' || this.compound === 'wet' ? 0.6 : 0.8) : this.compound === 'inter' ? 1.4 : this.compound === 'wet' ? 1.8 : 1;
    const hot = Math.max(0, (w.temp - (s.window + s.halfWidth * 0.6)) / s.halfWidth);
    const u = Math.min(1.5, w.usage);
    w.wear = Math.min(1, w.wear + s.wear * dry * dt * (
      3.3e-5 * u * u * v +
      9e-4 * (w.locked || w.spinning ? slideV : 0) / 10 +
      6e-6 * hot * v
    ));
    // graining: borracha fria arrastada enrola em bolinhas na banda; limpa devagar na janela
    const cold = Math.max(0, (s.window - s.halfWidth * 0.55 - w.temp) / 20);
    if (cold > 0 && v > 8) w.graining = Math.min(1, w.graining + s.graining * cold * u * u * v * 2.5e-4 * dt);
    else if (Math.abs(w.temp - s.window) < s.halfWidth * 0.5) w.graining = Math.max(0, w.graining - 0.004 * dt);
    // bolhas: superaquecimento do miolo (permanente)
    const over = Math.max(0, (w.temp - (s.window + s.halfWidth * 0.75)) / 20);
    if (over > 0) w.blister = Math.min(1, w.blister + s.blister * over * 0.012 * dt);
    // ponto chato: cada décimo de segundo travado a alta velocidade lixa um lado da banda
    if (w.locked) w.flatSpot = Math.min(1, w.flatSpot + (v / 80) * 0.12 * dt);
  }

  /** Multiplicador médio de aderência dos 4 pneus (telemetria). */
  get grip(): number {
    return this.wheels.reduce((a, w) => a + this.condition(w), 0) / 4 * this.compoundGrip();
  }
}
