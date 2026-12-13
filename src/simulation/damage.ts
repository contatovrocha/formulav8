/**
 * Dano por peça: cada impulso vai para a zona do carro onde caiu o ponto de contato. Cada peça
 * tem um limiar de avaria (dobra, perde parte da função) e um de quebra (solta / para de
 * funcionar), em joules de energia local. Pneu fura por corte (probabilístico).
 * Tabela e fórmulas no documento "Física de batidas, toques, choques e raspadas".
 */
import type { Zone } from './contact';

export type Part = 'wingFL' | 'wingFR' | 'nose' | 'suspFL' | 'suspFR' | 'suspRL' | 'suspRR' | 'sidepodL' | 'sidepodR' | 'floor' | 'wingR' | 'mirrorL' | 'mirrorR' | 'pu';
export type Corner = 'FL' | 'FR' | 'RL' | 'RR';

/**
 * Multiplicador de resistência estrutural (doc EVO-26 "durabilidade", Bloco 1): os limiares de
 * energia de cada peça são os da calibração de 10/12 (BASE_LIMITS) × 3,2. Carbono/aço do monocoque,
 * cabos de retenção e fixações reforçadas: o carro aguenta toque de pelotão sem desmanchar.
 */
export const STRUCTURAL_TOUGHNESS = 3.2;

/** Calibração base (10/12, commit c3d36cc) em J: [entorta, quebra], antes do multiplicador. */
const BASE_LIMITS: Record<Part, [number, number]> = {
  wingFL: [40_000, 120_000], wingFR: [40_000, 120_000], // 13/12 Victor: asa quase inquebrável (só batida a ~300 km/h)
  nose: [30_000, 80_000],
  suspFL: [40_000, 100_000], suspFR: [40_000, 100_000],
  suspRL: [45_000, 110_000], suspRR: [45_000, 110_000],
  sidepodL: [35_000, 90_000], sidepodR: [35_000, 90_000],
  floor: [30_000, 80_000],
  wingR: [20_000, 50_000],
  mirrorL: [3_000, 6_000], mirrorR: [3_000, 6_000],
  pu: [12_500, 44_000],    // unidade de potência/câmbio: batida traseira forte
};

/** Limiares em J: [avaria, quebra] = base × resistência estrutural. */
export const PART_LIMITS: Record<Part, [number, number]> = Object.fromEntries(
  (Object.entries(BASE_LIMITS) as [Part, [number, number]][]).map(([k, [a, b]]) => [k, [a * STRUCTURAL_TOUGHNESS, b * STRUCTURAL_TOUGHNESS]]),
) as Record<Part, [number, number]>;

/**
 * Faixas de G do impacto (Bloco 1):
 *  - toque leve (< 3,5 g): regime elástico, 0% de dano em todas as peças (nem furo);
 *  - contato médio (3,5–7,5 g): nada se solta; só a asa dianteira perde 5–15% de pressão se o
 *    contato for de frente;
 *  - acima de 7,5 g: dano por energia, mas roda/eixo/cubo NUNCA se separam do carro (cabos de
 *    retenção FIA): suspensão só entorta e puxa o volante (quebra só acima de 30 g, carro reserva).
 */
export const LIGHT_G = 3.5;
export const MEDIUM_G = 7.5;
/** perda de 5–15% da asa em contato médio (doc EVO-26); desligada a pedido do Victor em 13/12 */
export const WING_MEDIUM_LOSS = false;
/** Zonas de contato de frente (asa dianteira/bico). */
const FRONTAL: ReadonlySet<Zone> = new Set<Zone>(['nose', 'frontWingL', 'frontWingR']);

/** Quanto da energia local cada peça da zona recebe (a peça do ponto leva tudo; vizinhas, 30%). */
const ZONE_PARTS: Record<Zone, [Part, number][]> = {
  nose: [['nose', 1], ['wingFL', 0.5], ['wingFR', 0.5]],
  frontWingL: [['wingFL', 1], ['nose', 0.3]],
  frontWingR: [['wingFR', 1], ['nose', 0.3]],
  frontWheelL: [['suspFL', 1], ['wingFL', 0.3]],
  frontWheelR: [['suspFR', 1], ['wingFR', 0.3]],
  sideL: [['sidepodL', 1], ['mirrorL', 0.6], ['suspFL', 0.3], ['suspRL', 0.3]],
  sideR: [['sidepodR', 1], ['mirrorR', 0.6], ['suspFR', 0.3], ['suspRR', 0.3]],
  rearWheelL: [['suspRL', 1], ['sidepodL', 0.3]],
  rearWheelR: [['suspRR', 1], ['sidepodR', 0.3]],
  rearWing: [['wingR', 1], ['floor', 0.3], ['pu', 0.5]],
  floor: [['floor', 1]],
};

const ZONE_TYRE: Partial<Record<Zone, Corner>> = { frontWheelL: 'FL', frontWheelR: 'FR', rearWheelL: 'RL', rearWheelR: 'RR', frontWingL: 'FL', frontWingR: 'FR' };

export interface HitInfo {
  /** zona atingida neste carro */
  zone: Zone;
  /** energia local absorvida por este carro (J) */
  energy: number;
  /** zona do outro carro (para corte de pneu por lâmina de asa) */
  otherZone?: Zone;
  /** velocidade de deslizamento no contato (m/s) */
  slide?: number;
  /** impulso normal (N·s) */
  jn?: number;
  /** pico de G do impacto: abaixo do limiar de cada peça ela entorta mas não se solta */
  g?: number;
  /** quem bateu ('wall', código do outro carro): toques seguidos do mesmo par em 0,65 s contam como um só */
  source?: string;
}

/** Janela em que contatos do mesmo par viram um único evento de dano (raspão de vários quadros). */
export const HIT_COOLDOWN = 0.65;
/** Pico de G mínimo para a peça se soltar/quebrar (abaixo disso fica torta, presa). */
export const DETACH_G: Partial<Record<Part, number>> = { wingFL: 40, wingFR: 40, wingR: 14, mirrorL: 10, mirrorR: 10, suspFL: 30, suspFR: 30, suspRL: 30, suspRR: 30 };
/** Abaixo deste pico de G a peça trabalha no regime elástico: flexiona e volta, sem dano nenhum. */
export const ELASTIC_G: Partial<Record<Part, number>> = { wingFL: 15, wingFR: 15, wingR: 6, mirrorL: 4, mirrorR: 4, suspFL: 10, suspFR: 10, suspRL: 10, suspRR: 10 };

export interface DamageChange { part: Part; from: number; to: number; broke: boolean }

export class CarDamage {
  readonly level = Object.fromEntries(Object.keys(PART_LIMITS).map((k) => [k, 0])) as Record<Part, number>;
  /** pressão relativa de cada pneu (1 = cheio) e a constante de tempo do vazamento (s; 0 = sem furo) */
  readonly pressure: Record<Corner, number> = { FL: 1, FR: 1, RL: 1, RR: 1 };
  readonly leak: Record<Corner, number> = { FL: 0, FR: 0, RL: 0, RR: 0 };
  /** desgaste da prancha (J acumulados raspando) */
  plankWear = 0;
  private time = 0;
  private recent = new Map<string, { t: number; e: number }>();
  constructor(private readonly random: () => number = Math.random) {}

  reset(): void {
    for (const k of Object.keys(this.level) as Part[]) this.level[k] = 0;
    for (const c of ['FL', 'FR', 'RL', 'RR'] as Corner[]) { this.pressure[c] = 1; this.leak[c] = 0; }
    this.plankWear = 0; this.recent.clear();
  }

  /** Soma um impacto. Devolve as peças que mudaram e o pneu furado (se furou). */
  hit(h: HitInfo): { changes: DamageChange[]; puncture: Corner | null } {
    const changes: DamageChange[] = [];
    // mesmo par dentro da janela: só conta o que esta pancada tem a mais que a anterior (um raspão
    // de 20 quadros é um impacto só, não 20)
    let prevE = 0;
    if (h.source) {
      const key = h.source + ':' + h.zone; const r = this.recent.get(key);
      if (r && this.time - r.t < HIT_COOLDOWN) {
        prevE = r.e;
        if (h.energy <= prevE) return { changes, puncture: null };
      }
      this.recent.set(key, { t: r && this.time - r.t < HIT_COOLDOWN ? r.t : this.time, e: Math.max(prevE, h.energy) });
    }
    const g = h.g ?? Infinity;
    // toque leve: a estrutura absorve tudo (elástico), nenhum dano e nenhum furo
    if (g < LIGHT_G) return { changes, puncture: null };
    // contato médio: só a asa dianteira (de frente) perde de 5% a 15% da pressão dela; nada solta
    if (g < MEDIUM_G) {
      // 13/12 (Victor): asa dianteira quase inquebrável; contato médio não entorta mais nada
      if (!FRONTAL.has(h.zone) || !WING_MEDIUM_LOSS) return { changes, puncture: null };
      const lvl = Math.min(0.95, 1 / 3 + (2 / 3) * (g - LIGHT_G) / (MEDIUM_G - LIGHT_G)); // perda = 0,15 × nível
      const wings: Part[] = h.zone === 'frontWingL' ? ['wingFL'] : h.zone === 'frontWingR' ? ['wingFR'] : ['wingFL', 'wingFR'];
      for (const part of wings) {
        const from = this.level[part];
        if (lvl > from) { this.level[part] = lvl; changes.push({ part, from, to: lvl, broke: false }); }
      }
      return { changes, puncture: null };
    }
    const side = h.zone === 'sideL' || h.zone === 'sideR';
    for (const [part, w] of ZONE_PARTS[h.zone]) {
      const [warn, brk] = PART_LIMITS[part];
      if (g < (ELASTIC_G[part] ?? 0)) continue;
      const inc = (E: number) => Math.max(0, E * w - warn) / (brk - warn);
      const add = inc(h.energy) - inc(prevE);
      if (add <= 0) continue;
      const from = this.level[part];
      let to = Math.min(1, from + add);
      const gate = DETACH_G[part];
      if (gate !== undefined && g < gate) to = Math.min(to, Math.max(from, 0.9)); // entorta, não solta
      // retrovisor e aerofólio traseiro com fixação reforçada: raspão lateral nunca os arranca
      if (side && (part === 'mirrorL' || part === 'mirrorR' || part === 'wingR')) to = Math.min(to, Math.max(from, 0.9));
      if (to > from) { this.level[part] = to; changes.push({ part, from, to, broke: from < 1 && to >= 1 }); }
    }
    if (prevE > 0) return { changes, puncture: null };
    let puncture: Corner | null = null;
    const corner = ZONE_TYRE[h.zone];
    if (corner && this.leak[corner] === 0) {
      let p = 0;
      const blade = h.otherZone && (h.otherZone.startsWith('frontWing') || h.otherZone === 'rearWing');
      if (blade && Math.abs(h.slide ?? 0) > 25) p = 0.3;                              // lâmina de carbono cortando
      if (h.otherZone?.includes('Wheel') && (h.jn ?? 0) > 6000) p = Math.max(p, Math.min(1, ((h.jn ?? 0) - 6000) / 12000));
      if (p > 0 && this.random() < p) puncture = corner;
    }
    if (puncture) this.puncture(puncture, 3 + this.random() * 17);
    return { changes, puncture };
  }

  /** Detrito atropelado: 10% de chance de furar o pneu daquele lado. */
  debrisStrike(corner: Corner): boolean {
    if (this.leak[corner] !== 0 || this.random() >= 0.1) return false;
    this.puncture(corner, 5 + this.random() * 15); return true;
  }

  puncture(c: Corner, tau: number): void { this.leak[c] = tau; }

  /** Vazamento: p(t) = p0 · e^(−t/τ). */
  step(dt: number): void {
    this.time += dt;
    if (this.recent.size > 8) for (const [k, r] of this.recent) if (this.time - r.t > HIT_COOLDOWN) this.recent.delete(k);
    for (const c of ['FL', 'FR', 'RL', 'RR'] as Corner[]) if (this.leak[c] > 0) this.pressure[c] *= Math.exp(-dt / this.leak[c]);
  }

  /** Aderência de um canto: pneu murcho cai para 30%; suspensão avariada tira até 10%. */
  cornerGrip(c: Corner): number {
    const tyre = 0.3 + 0.7 * this.pressure[c];
    const susp = this.level[('susp' + c) as Part];
    return tyre * (susp >= 1 ? 0.4 : 1 - 0.1 * susp);
  }

  /** Multiplicador da aderência do carro (média dos quatro cantos). */
  get gripMul(): number { return (this.cornerGrip('FL') + this.cornerGrip('FR') + this.cornerGrip('RL') + this.cornerGrip('RR')) / 4; }

  private static loss(level: number, warn: number, broken: number): number { return level >= 1 ? broken : warn * level; }

  /** Fração do downforce dianteiro perdida (asas, bico, assoalho). */
  get frontLoss(): number {
    const L = this.level; const f = CarDamage.loss;
    return Math.min(0.8, f(L.wingFL, 0.15, 0.3) + f(L.wingFR, 0.15, 0.3) + f(L.nose, 0.2, 0.45) + 0.5 * f(L.floor, 0.1, 0.25));
  }

  /** Fração do downforce traseiro perdida (asa traseira, assoalho). */
  get rearLoss(): number {
    const L = this.level; const f = CarDamage.loss;
    return Math.min(0.8, f(L.wingR, 0.2, 0.6) + 0.5 * f(L.floor, 0.1, 0.25));
  }

  /** Multiplicador do downforce total (≈45% na frente, 55% atrás). */
  get downMul(): number { return 1 - 0.45 * this.frontLoss - 0.55 * this.rearLoss; }

  /** Asa da frente quebrada = sai de frente: limite de esterço menor. */
  get steerMul(): number { return 1 - 0.5 * this.frontLoss; }

  /** Asa de trás quebrada = sai de traseira: perde aderência em curva. */
  get rearGripMul(): number { return 1 - 0.18 * this.rearLoss; }

  /** Arrasto extra (multiplicador) das laterais amassadas e asas soltas. */
  get dragMul(): number { return (1 + 0.08 * Math.min(1, this.level.sidepodL) + 0.08 * Math.min(1, this.level.sidepodR)) * (1 + 0.45 * this.suspBent); } // suspensão torta: ~−12% de final

  /** Desaceleração extra (m/s²) do pneu murcho rolando. */
  get extraDrag(): number {
    let d = 0; for (const c of ['FL', 'FR', 'RL', 'RR'] as Corner[]) d += 0.9 * (1 - this.pressure[c]);
    return d;
  }

  /** Direção puxando (−1..1 de volante): suspensão torta (2–4°) ou pneu murcho puxam para o lado deles. */
  get steerPull(): number {
    const L = this.level; let p = 0;
    p += 0.06 * Math.min(1, L.suspFL) - 0.06 * Math.min(1, L.suspFR); // + = esquerda
    p += 0.08 * (1 - this.pressure.FL) - 0.08 * (1 - this.pressure.FR);
    p += 0.04 * (1 - this.pressure.RL) - 0.04 * (1 - this.pressure.RR);
    return p;
  }

  /** Suspensão quebrada: carro abandona (anda só se arrastando). */
  get retired(): boolean { return ['suspFL', 'suspFR', 'suspRL', 'suspRR'].some((k) => this.level[k as Part] >= 1); }

  /** Ritmo de um rival danificado (multiplicador da velocidade-alvo). */
  get paceMul(): number {
    if (this.retired) return 0.3;
    return Math.max(0.55, 1 - 0.12 * this.frontLoss - 0.12 * this.rearLoss - 0.25 * (1 - this.gripMul) - 0.04 * (this.dragMul - 1) / 0.16);
  }

  /**
   * Potência que sobra: unidade de potência avariada corta giro (até −15%; quebrada, −40%).
   * Superaquecimento prolongado também soma dano aqui (`overheat`).
   */
  get powerMul(): number { return this.level.pu >= 1 ? 0.6 : 1 - 0.15 * this.level.pu; }

  /** Motor/câmbio aquecendo além do limite por `dt` s (0..1 de excesso). */
  overheat(excess: number, dt: number): void { if (excess > 0) this.level.pu = Math.min(1, this.level.pu + excess * 0.004 * dt); }

  /** Suspensão empenada (avariada, não quebrada): desalinhada, arrasta e perde até 12% de velocidade final. */
  get suspBent(): number {
    const L = this.level; let b = 0;
    for (const k of ['suspFL', 'suspFR', 'suspRL', 'suspRR'] as Part[]) if (L[k] > 0 && L[k] < 1) b = Math.max(b, L[k]);
    return b;
  }

  /**
   * Conserto no box: troca o bico/asa dianteira e reforça suspensão empenada. Devolve os segundos
   * extras da parada (5,5 s bico; 8 s suspensão). Assoalho, laterais, asa traseira e motor não têm
   * conserto rápido.
   */
  repairInPit(): { seconds: number; parts: Part[] } {
    const L = this.level; const parts: Part[] = []; let seconds = 0;
    if (L.wingFL > 0 || L.wingFR > 0 || L.nose > 0) { L.wingFL = L.wingFR = L.nose = 0; parts.push('nose'); seconds += 5.5; }
    const bent = (['suspFL', 'suspFR', 'suspRL', 'suspRR'] as Part[]).filter((k) => L[k] > 0 && L[k] < 1);
    if (bent.length) { bent.forEach((k) => { L[k] = 0; }); parts.push(...bent); seconds += 8; }
    for (const c of ['FL', 'FR', 'RL', 'RR'] as Corner[]) { this.pressure[c] = 1; this.leak[c] = 0; } // pneus novos
    return { seconds, parts };
  }

  /** Eixo (suspensão) quebrado: não tem conserto no box, o piloto troca para o carro reserva. */
  get axleBroken(): boolean { return this.retired; }

  /** Cópia do estado (para o carro abandonado na garagem). */
  copy(): CarDamage {
    const d = new CarDamage(this.random);
    Object.assign(d.level, this.level); Object.assign(d.pressure, this.pressure); d.plankWear = this.plankWear;
    return d;
  }

  get any(): boolean { return Object.values(this.level).some((v) => v > 0) || Object.values(this.leak).some((v) => v > 0); }
}
