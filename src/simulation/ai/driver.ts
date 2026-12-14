/**
 * Rivais com física de verdade: cada rival é um FormulaVehicle (o mesmo carro do jogador: massa,
 * pneus de Pacejka, arrasto, pressão aerodinâmica, inércia de giro) dirigido por um piloto virtual
 * que só mexe no volante, no acelerador e no freio. Nada empurra o carro para a linha: se ele
 * chega rápido demais, escorrega; se leva um toque, roda ou sai da pista.
 * Puro (sem Three.js): roda igual no navegador e nos testes.
 */
import { DEFAULT_SETUP, FormulaVehicle, setupCoefficients } from '../FormulaVehicle';
import { EVO26, surfaceDrag } from '../params';
import type { DriverInput, SurfaceEnv, VehicleState } from '../types';
import { DEFAULT_LINE, speedProfile, type LineParams } from './racingLine';
import type { FieldCar } from './field';
import type { TyreSet } from '../tyres';
import type { FuelTank } from '../fuel';
import { PIT, inPitRange, pitPathLat, pitRel } from '../pitLane';
import { personaFor, type Persona } from './persona';

const WB = EVO26.geometry.wheelbase;
const SF = EVO26.surfaces;

/** Pista amostrada a partir da linha de chegada (índice 0 = largada). */
export interface PathData {
  n: number;
  step: number;
  length: number;
  px: Float64Array; pz: Float64Array;   // centro
  tx: Float64Array; tz: Float64Array;   // tangente (unitária)
  lx: Float64Array; lz: Float64Array;   // esquerda (unitária)
  curv: Float64Array;                   // curvatura assinada (+ = esquerda)
  corner: Uint8Array;
  wallL: Float64Array; wallR: Float64Array;
  /** meia-largura do asfalto por amostra (largura própria de cada circuito/trecho) */
  hw: Float64Array;
  line: number[];                       // linha de corrida (deslocamento lateral, + = esquerda)
  halfWidth: number; kerbWidth: number; gravelFrom: number; gravelTo: number;
}

export interface PathSample { x: number; z: number; tan: { x: number; z: number }; left: { x: number; z: number }; curv: number; corner: boolean; wallL: number; wallR: number; hw?: number }

export function makePath(samples: PathSample[], startIndex: number, length: number, line: number[], dims: { halfWidth: number; kerbWidth: number; gravelFrom: number; gravelTo: number }): PathData {
  const n = samples.length;
  const f = () => new Float64Array(n);
  const p: PathData = { n, step: length / n, length, px: f(), pz: f(), tx: f(), tz: f(), lx: f(), lz: f(), curv: f(), corner: new Uint8Array(n), wallL: f(), wallR: f(), hw: f(), line, ...dims };
  for (let i = 0; i < n; i++) {
    const s = samples[(i + startIndex) % n];
    p.px[i] = s.x; p.pz[i] = s.z; p.tx[i] = s.tan.x; p.tz[i] = s.tan.z; p.lx[i] = s.left.x; p.lz[i] = s.left.z;
    p.curv[i] = s.curv; p.corner[i] = s.corner ? 1 : 0; p.wallL[i] = s.wallL; p.wallR[i] = s.wallR; p.hw[i] = s.hw ?? dims.halfWidth;
  }
  return p;
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** Ponto da pista a `dist` metros da largada, deslocado `lat` para a esquerda. */
export function pathPose(p: PathData, dist: number, lat: number): { x: number; z: number; heading: number } {
  const d = ((dist % p.length) + p.length) % p.length;
  const fi = d / p.step; const i0 = Math.floor(fi) % p.n; const i1 = (i0 + 1) % p.n; const t = fi - Math.floor(fi);
  const x = p.px[i0] + (p.px[i1] - p.px[i0]) * t + (p.lx[i0] + (p.lx[i1] - p.lx[i0]) * t) * lat;
  const z = p.pz[i0] + (p.pz[i1] - p.pz[i0]) * t + (p.lz[i0] + (p.lz[i1] - p.lz[i0]) * t) * lat;
  return { x, z, heading: Math.atan2(p.tx[i0] + (p.tx[i1] - p.tx[i0]) * t, p.tz[i0] + (p.tz[i1] - p.tz[i0]) * t) };
}

/** Projeta (x, z) na pista: amostra mais perto, distância desde a largada (0..L) e deslocamento lateral. */
export function projectPath(p: PathData, x: number, z: number, hint: number): { index: number; along: number; lateral: number } {
  let best = 0; let bestD = Infinity;
  const scan = (i: number) => { const k = wrap(i, p.n); const d = (p.px[k] - x) ** 2 + (p.pz[k] - z) ** 2; if (d < bestD) { bestD = d; best = k; } };
  if (hint >= 0) for (let k = -25; k <= 25; k++) scan(hint + k);
  if (hint < 0 || bestD > 40 * 40) for (let i = 0; i < p.n; i++) scan(i);
  const dx = x - p.px[best], dz = z - p.pz[best];
  const along = best * p.step + dx * p.tx[best] + dz * p.tz[best];
  return { index: best, along: ((along % p.length) + p.length) % p.length, lateral: dx * p.lx[best] + dz * p.lz[best] };
}

/**
 * Linha de corrida de curvatura mínima: começa no centro e, a cada passada, puxa cada ponto para o
 * meio dos vizinhos (como um elástico esticado entre as zebras), sem sair da largura útil.
 * É a trajetória mais aberta possível: a que deixa passar mais rápido nas curvas.
 */
export function optimalLine(p: PathData, margin = 1.3, iters = 500): number[] {
  const n = p.n; const lat = new Float64Array(n);
  const xs = new Float64Array(n), zs = new Float64Array(n);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) { xs[i] = p.px[i] + p.lx[i] * lat[i]; zs[i] = p.pz[i] + p.lz[i] * lat[i]; }
    const K = it < iters / 2 ? 6 : 3;
    for (let i = 0; i < n; i++) {
      const a = wrap(i - K, n), b = wrap(i + K, n);
      const mx = (xs[a] + xs[b]) / 2, mz = (zs[a] + zs[b]) / 2;
      const want = (mx - p.px[i]) * p.lx[i] + (mz - p.pz[i]) * p.lz[i];
      const lim = p.hw[i] - margin;
      lat[i] = Math.max(-lim, Math.min(lim, lat[i] + (want - lat[i]) * 0.6));
    }
  }
  return Array.from(lat);
}

/**
 * Curvatura da trajetória de verdade (linha de corrida), não do centro da pista: é por ela que o
 * carro passa, então é ela que limita a velocidade nas curvas.
 */
export function lineCurvature(p: PathData, line: ArrayLike<number> = p.line): number[] {
  const n = p.n; const xs = new Float64Array(n), zs = new Float64Array(n);
  for (let i = 0; i < n; i++) { xs[i] = p.px[i] + p.lx[i] * line[i]; zs[i] = p.pz[i] + p.lz[i] * line[i]; }
  const raw = new Array<number>(n);
  const K = 3;
  for (let i = 0; i < n; i++) {
    const a = wrap(i - K, n), b = wrap(i + K, n);
    const ax = xs[i] - xs[a], az = zs[i] - zs[a], bx = xs[b] - xs[i], bz = zs[b] - zs[i];
    const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
    const cross = az * bx - ax * bz; // mesmo sinal da curvatura do Track (+ = esquerda)
    const ang = Math.asin(Math.max(-1, Math.min(1, cross / (la * lb))));
    raw[i] = ang / ((la + lb) / 2);
  }
  // suaviza e pega o pior vizinho (o carro não acerta a linha ao centímetro)
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = -4; k <= 4; k++) s += raw[wrap(i + k, n)]; out[i] = s / 9; }
  return out;
}

/**
 * Linha própria do piloto (estilo): a linha ideal deslocada para ápice mais cedo (−) ou mais tarde (+)
 * e usando mais ou menos da largura. Cada piloto passa pela curva no seu trajeto.
 */
export function personalLine(p: PathData, persona: Persona): number[] {
  const n = p.n; const sh = Math.round(persona.apex / p.step); const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const lim = p.hw[i] - 1.3;
    out[i] = Math.max(-lim, Math.min(lim, p.line[wrap(i - sh, n)] * persona.width));
  }
  return out;
}

/** Carro de cada equipe: o mesmo chassi com mais ou menos aderência (asa/assoalho) e arrasto (motor/asa). */
export interface CarSpec { grip: number; dragMul: number }

/**
 * Carro de uma equipe a partir do déficit de ritmo dela (% da volta, dados de 2026): o que falta vem
 * de aderência (asa, assoalho, suspensão: pesa nas curvas) e de arrasto/motor (pesa nas retas).
 */
export function teamCar(gapPct: number): CarSpec {
  return { grip: 1 - TEAM_GRIP * gapPct, dragMul: 1 + TEAM_DRAG * gapPct };
}
export const TEAM_GRIP = 0.016; // recalibrado (14/12) com a aderência extra das curvas lentas
export const TEAM_DRAG = 0.024;

/**
 * Quanto do limite o piloto usa (1 = no limite do carro). `driverGapPct`: déficit para o companheiro
 * mais rápido; `difficulty`: deslocamento da dificuldade (0 difícil, −0,04 médio, −0,09 fácil).
 */
export function driverMargin(driverGapPct: number, difficulty: number): number {
  return 1 - 0.0145 * driverGapPct + difficulty;
}

/** Folga do perfil: a fórmula de curva (μ·(g + k·v²)) fica ~2% abaixo do que o modelo de pneu segura. */
const PROFILE_SCALE = 1.02;

/** Perfil de velocidade possível para um carro (aderência dele) na linha de corrida. */
export function carProfile(lineCurv: number[], step: number, spec: CarSpec, wet: boolean): number[] {
  const coef = setupCoefficients(DEFAULT_SETUP);
  const lp: LineParams = { ...DEFAULT_LINE, mu: coef.mu * spec.grip * (wet ? SF.wetFactor : 1), downforceK: coef.downforceK };
  return speedProfile(lineCurv, step, lp, 1).map((v) => Math.min(lp.vmax, v * PROFILE_SCALE));
}

export interface Traits {
  /** fração do limite que o piloto usa nas curvas (ritmo do piloto e dificuldade) */
  margin: number;
  /** variação de volta para volta (±) */
  spread: number;
}

/** Saída do piloto para o resto do jogo (som, faíscas, tela). */
export interface BotTelemetry { throttle: number; brake: number; offTrack: boolean; slip: number; /** velocidade contra o muro no último toque (m/s, 0 = sem toque) */ wall: number; wallSide: number }

export class AIDriver {
  readonly vehicle: FormulaVehicle;
  state: VehicleState;
  index = -1;
  along = 0;
  lateral = 0;
  /** estado para interpolar o desenho entre passos de física */
  prev = { x: 0, z: 0, heading: 0 };
  readonly tel: BotTelemetry = { throttle: 0, brake: 0, offTrack: false, slip: 0, wall: 0, wallSide: 0 };
  private lapJitter = 0;
  private lastLapAlong = 0;
  private spin = 0;          // tempo rodado/atravessado (recuperação)
  private late = 0;          // erro: freada atrasada (s restantes)
  private offLine = 0;       // quanto o alvo está fora da linha ideal (m)
  private drift = 0;         // variação lenta da linha (m): ninguém passa duas vezes no mesmo centímetro
  private driftTo = 0;
  private driftT = 0;
  private stopped = 0;       // tempo quase parado (s): preso no muro/brita
  private reverse = 0;       // manobra de ré para desencalhar (s restantes)
  assistOff = 0;             // depois de uma batida forte, sem ajuda de estabilidade (roda de verdade)
  /**
   * Jeito de pilotar (doc EVO-26, Bloco 3: variabilidade humana): cada rival freia num ponto um
   * pouco diferente (brake: −1 freia cedo … +1 freia tarde, ±~0,1 s), ataca mais ou menos a zebra
   * de dentro (kerb 0..1, até 0,7 m para dentro no ápice) e defende a linha por dentro (defend 0..1).
   */
  readonly style: { brake: number; kerb: number; defend: number };
  /** perfil completo do piloto (largada, linha, ataque, erros, pneu): ./persona */
  readonly persona: Persona;
  /** linha de corrida própria deste piloto (deslocamento lateral por amostra) */
  readonly line: number[];
  /** lado da 1ª curva depois da largada (+1 esquerda, −1 direita) */
  readonly firstCorner: number;
  /** atacando um carro (por dentro/fora): freia um pouco mais tarde, conforme a agressividade */
  attacking = false;
  /**
   * Tempo de reação na largada (s depois de apagarem as luzes): piloto real leva 0,15–0,35 s e às
   * vezes larga mal. Antes os rivais saíam no mesmo instante (reação zero) e o jogador perdia metros.
   */
  readonly react: number;
  /** multiplicadores de dano (asa, pneu) vindos do jogo */
  dmg = { grip: 1, down: 1, drag: 1, steer: 1, pull: 0, extraDrag: 0, retired: false };

  /** pneus por roda (mesmo modelo do jogador: carga, temperatura, desgaste) e tanque, se houver */
  tyres: TyreSet | null = null;
  fuel: FuelTank | null = null;
  /** potência extra/menor (unidade de potência danificada) */
  powerMul = 1;
  /**
   * Pit stop em andamento: baia (s, metros da linha), serviço restante (s), se já foi atendido e se
   * está parado na baia. O piloto segue o trajeto do pit lane (pitLane.ts) com o limitador de 80 km/h.
   */
  pit: { box: number; service: number; served: boolean; stopped: boolean } | null = null;
  /** posição no referencial do pit lane (metros da linha de largada, negativo = antes) */
  get pitS(): number { return pitRel(this.along, this.path.length); }
  /** está dentro do pit lane (fora da pista de corrida) */
  get inPitLane(): boolean { return this.pit !== null && inPitRange(this.pitS); }

  /**
   * Usa este piloto para dirigir outro carro (o do jogador no pit stop automático): recebe o estado
   * do carro e a posição na pista e devolve os pedais e o volante.
   */
  driveFor(state: VehicleState, index: number, along: number, lateral: number, dt: number, cap = Infinity): DriverInput {
    this.state = state; this.index = index; this.along = along; this.lateral = lateral;
    return this.drive(dt, 0, cap, false, null);
  }

  constructor(readonly path: PathData, public profile: number[], readonly spec: CarSpec, public traits: Traits, private readonly rnd: () => number = Math.random, opts: { tyres?: TyreSet; fuel?: FuelTank; persona?: Persona; wet?: boolean } = {}) {
    this.tyres = opts.tyres ?? null; this.fuel = opts.fuel ?? null;
    const pe = opts.persona;
    if (pe) {
      // piloto com estilo: linha própria e o perfil de velocidade dela
      this.persona = pe;
      this.style = { brake: pe.brake, kerb: pe.kerb, defend: pe.defend };
      this.line = personalLine(path, pe);
      this.profile = carProfile(lineCurvature(path, this.line), path.step, spec, opts.wet ?? false);
      // a linha própria custa em média ~0,5% de volta (medido nos 6 circuitos): o piloto compensa um
      // pouco no limite, para o estilo não mudar a diferença entre equipes dos dados de 2026
      this.traits = { ...traits, margin: traits.margin + 0.005 };
      // reação: a dele ± um pouco; de vez em quando larga mal
      this.react = rnd() < 0.06 + 0.04 * pe.startAggr ? 0.45 + 0.25 * rnd() : Math.max(0.12, pe.reaction + (rnd() - 0.5) * 0.08);
    } else {
      this.style = { brake: rnd() * 2 - 1, kerb: rnd(), defend: rnd() };
      this.persona = { ...personaFor('anon'), start: 'hold', attackSide: 'any', attackGap: 38, aggression: 0.3, brake: this.style.brake, kerb: this.style.kerb, defend: this.style.defend, apex: 0, width: 1, errorRate: 0.004 };
      this.line = path.line;
      this.react = startReaction(rnd);
    }
    let fc = 0;
    for (let k = Math.round(400 / path.step); k < path.n && !fc; k++) if (path.corner[k] && Math.abs(path.curv[k]) > 1 / 300) fc = Math.sign(path.curv[k]);
    this.firstCorner = fc || 1;
    this.vehicle = new FormulaVehicle(DEFAULT_SETUP, this.tyres ?? undefined);
    this.state = { x: 0, z: 0, heading: 0, speed: 0, steer: 0, rpm: 4000, gear: 1, distance: 0, vy: 0, yawRate: 0 };
  }

  /** Coloca o carro parado (ou andando) num ponto da pista, alinhado com ela. */
  place(dist: number, lat: number, speed = 0): void {
    const p = pathPose(this.path, dist, lat);
    this.state = { ...this.state, x: p.x, z: p.z, heading: p.heading, speed, steer: 0, vy: 0, yawRate: 0 };
    this.prev = { x: p.x, z: p.z, heading: p.heading };
    const q = projectPath(this.path, p.x, p.z, -1);
    this.index = q.index; this.along = q.along; this.lateral = q.lateral; this.lastLapAlong = q.along;
  }

  /** Contexto de faixa para laneChoice: largura útil aqui, lado de dentro da próxima curva e defesa. */
  laneOpts(race: boolean): LaneOpts {
    const P = this.path; const i = this.index;
    let inside = 0;
    for (let k = 10; k < Math.ceil(150 / P.step); k += 3) {
      const j = wrap(i + k, P.n);
      if (P.corner[j] && Math.abs(P.curv[j]) > 1 / 250) { inside = Math.sign(P.curv[j]); break; }
    }
    const pe = this.persona;
    return { half: P.hw[i] - 1.4, inside, defend: this.style.defend, race, start: pe.start, startAggr: pe.startAggr, firstCorner: this.firstCorner, attackSide: pe.attackSide, attackGap: pe.attackGap, aggression: pe.aggression };
  }

  /** Superfície sob o carro (zebra, brita, grama), como no carro do jogador. */
  private surface(env: SurfaceEnv, wet: boolean): void {
    const P = this.path; const i = this.index; const a = Math.abs(this.lateral);
    const corner = P.corner[i] === 1; const HW = P.hw[i];
    const kerb = corner && a > HW && a < HW + P.kerbWidth;
    const off = a > HW + (corner ? P.kerbWidth : 0.3) + 0.6;
    this.tel.offTrack = off;
    if (kerb) env.grip = SF.kerb.grip;
    if (corner && a > HW + P.kerbWidth + P.gravelFrom && a < HW + P.kerbWidth + P.gravelTo) {
      env.grip = SF.gravel.grip; env.extraDrag = surfaceDrag(SF.gravel, this.state.speed);
    } else if (off) {
      if (corner && a < HW + P.kerbWidth + 9) { env.grip = SF.runoff.grip; env.extraDrag = SF.runoff.extraDrag; }
      else { env.grip = SF.grass.grip; env.extraDrag = surfaceDrag(SF.grass, this.state.speed); }
    }
    if (wet) env.grip *= SF.wetFactor;
  }

  /** Velocidade que o piloto quer agora: o que a curva à frente permite × quanto ele arrisca. */
  private targetSpeed(): number {
    const P = this.path; const v = this.state.speed;
    // olha um pouco à frente (tempo de reação + o carro leva um tempo para responder ao pedal)
    // ponto de frenagem próprio do piloto: quem freia tarde olha menos à frente (±0,1 s)
    const look = Math.ceil((v * (0.3 - 0.1 * this.style.brake) + 4) / P.step);
    let m = Infinity;
    for (let k = 0; k <= look; k++) m = Math.min(m, this.profile[wrap(this.index + k, P.n)]);
    let margin = this.traits.margin + this.lapJitter;
    // fora da linha ideal (ultrapassando, defendendo) a curva fica mais fechada: entra mais devagar
    if (this.path.corner[this.index]) margin -= 0.012 * this.offLine;
    if (this.late > 0) margin += 0.035; // freada atrasada: chega quente na curva
    if (this.attacking) margin += 0.012 * this.persona.aggression; // atacando: freia mais tarde
    // o piloto sente o pneu: composto mais macio deixa ir mais rápido; gasto/frio, mais devagar
    // (velocidade de curva ∝ √μ, mas a freada e a reação pedem folga: abaixo de 1 o piloto tira mais)
    const tg = this.tyres ? this.tyres.grip : 1;
    const g = tg >= 1 ? Math.pow(tg, 0.5) : Math.pow(tg, 1.3);
    return m * Math.min(1.01, margin) * g;
  }

  /**
   * Um passo do piloto + física.
   * `offset`: deslocamento em relação à linha pedido pela estratégia (ultrapassagem, espaço para o vizinho);
   * `cap`: velocidade máxima por causa do carro da frente.
   */
  step(dt: number, opts: { running: boolean; offset: number; hold?: number | null; cap: number; finished: boolean; wet: boolean; env?: Partial<SurfaceEnv>; gravity?: number; attack?: boolean }): void {
    const P = this.path; const s = this.state;
    this.attacking = !!opts.attack;
    this.prev.x = s.x; this.prev.z = s.z; this.prev.heading = s.heading;
    if (!opts.running) {
      // no grid: parado com o freio (o modelo engataria ré com freio a 0 km/h)
      this.state = { ...s, speed: 0, vy: 0, yawRate: 0, rpm: 4000 };
      this.tel.throttle = 0; this.tel.brake = 1; this.tel.wall = 0;
      return;
    }
    let input: DriverInput;
    input = this.drive(dt, opts.offset, opts.cap, opts.finished, opts.hold ?? null);
    if (this.dmg.retired) input = { throttle: Math.min(input.throttle, 0.25), brake: input.brake, steering: input.steering };
    input.steering = Math.max(-1, Math.min(1, input.steering + this.dmg.pull));
    this.tel.throttle = input.throttle; this.tel.brake = input.brake;

    const env: SurfaceEnv = { grip: 1, extraDrag: 0 };
    if (this.inPitLane) { this.tel.offTrack = false; if (opts.wet) env.grip *= SF.wetFactor; } // asfalto do pit lane
    else this.surface(env, opts.wet);
    env.grip *= this.spec.grip * this.dmg.grip;
    env.dragMul = this.spec.dragMul * this.dmg.drag * (opts.env?.dragMul ?? 1);
    env.downMul = this.dmg.down * (opts.env?.downMul ?? 1);
    env.steerMul = this.dmg.steer;
    env.extraDrag += this.dmg.extraDrag + (opts.env?.extraDrag ?? 0);
    if (opts.env?.grip !== undefined) env.grip *= opts.env.grip;
    env.gravity = opts.gravity;
    this.assistOff = Math.max(0, this.assistOff - dt);
    env.assist = this.assistOff > 0 ? 0 : 1;

    if (this.fuel) {
      env.extraMass = this.fuel.kg;
      if (this.tyres) this.tyres.mass = EVO26.vehicle.mass + this.fuel.kg;
    }
    env.powerMul = (this.fuel ? this.fuel.powerMul : 1) * this.powerMul;
    const next = this.vehicle.step(s, input, dt, env);
    if (this.fuel) this.fuel.burn(Math.max(0, next.speed) * dt, input.throttle);
    this.tel.slip = next.slip ?? 0; this.tel.wall = 0;

    // guard-rail: o centro do carro não passa do muro; a velocidade contra o muro morre (massa infinita)
    let q = projectPath(P, next.x, next.z, this.index);
    const limL = P.wallL[q.index] - 0.9, limR = -(P.wallR[q.index] - 0.9);
    if (!this.inPitLane && (q.lateral > limL || q.lateral < limR)) {
      const push = Math.max(limR, Math.min(limL, q.lateral)) - q.lateral;
      const lx = P.lx[q.index], lz = P.lz[q.index];
      next.x += lx * push; next.z += lz * push;
      // componente da velocidade para dentro do muro: some, e o atrito raspa a de frente
      const h = next.heading; const fx = Math.sin(h), fz = Math.cos(h); const rx = -Math.cos(h), rz = Math.sin(h);
      const vx = fx * next.speed + rx * (next.vy ?? 0), vz = fz * next.speed + rz * (next.vy ?? 0);
      const into = vx * lx + vz * lz; const sgn = Math.sign(-push);
      if (into * sgn > 0) {
        this.tel.wall = Math.abs(into); this.tel.wallSide = -sgn;
        const nvx = vx - lx * into, nvz = vz - lz * into;
        // atrito de raspar: tira da velocidade de frente proporcional à pancada (não um tanto fixo por
        // passo, que prendia o carro encostado no muro devagar)
        const fwd = nvx * fx + nvz * fz;
        next.speed = Math.max(0, Math.abs(fwd) - 0.35 * Math.abs(into)) * Math.sign(fwd || 1);
        if (next.speed < 0 && s.speed >= 0) next.speed = 0;
        next.vy = (nvx * rx + nvz * rz) * 0.5;
        next.yawRate = (next.yawRate ?? 0) * 0.5;
      }
      q = projectPath(P, next.x, next.z, q.index);
    }
    this.state = next;
    this.index = q.index; this.lateral = q.lateral;
    // nova volta: o ritmo varia um pouco (forma do piloto)
    if (q.along < this.lastLapAlong - P.length / 2) {
      this.lapJitter = (this.rnd() - 0.5) * 2 * this.traits.spread;
    }
    this.lastLapAlong = q.along;
    this.along = q.along;
    // passou do fim da blend line já atendido: volta a ser carro de pista
    if (this.pit && this.pit.served && this.pitS > PIT.blendEnd && this.pitS < PIT.blendEnd + 200) this.pit = null;
  }

  /** Pit lane: segue o trajeto até a baia, para, espera o serviço e sai pelo corredor até a pista. */
  private pitDrive(cap: number): DriverInput {
    const P = this.path; const s = this.state; const v = Math.max(0, s.speed); const pit = this.pit!;
    const h = s.heading;
    const sNow = this.pitS;
    if (s.speed < -0.2) return { throttle: 1, brake: 0, steering: 0 };
    const Ld = Math.max(7, Math.min(30, 5 + 0.35 * v));
    const tIdx = wrap(this.index + Math.round(Ld / P.step), P.n);
    let lat = pitPathLat(sNow + Ld, pit.box);
    if (sNow + Ld < PIT.inStart) lat = Math.min(lat, P.hw[tIdx] - 0.9); // ainda na pista: dentro do asfalto
    const txp = P.px[tIdx] + P.lx[tIdx] * lat, tzp = P.pz[tIdx] + P.lz[tIdx] * lat;
    const dx = txp - s.x, dz = tzp - s.z;
    const right = dx * -Math.cos(h) + dz * Math.sin(h);
    const k = (2 * right) / Math.max(25, dx * dx + dz * dz);
    let delta = Math.atan(k * WB) - 0.06 * ((s.yawRate ?? 0) - v * k);
    const beta = Math.atan2(s.vy ?? 0, Math.max(v, 3));
    if (Math.abs(beta) > 0.06) delta += beta * 0.9;
    const steering = Math.max(-1, Math.min(1, delta / (0.44 / (1 + v / 30))));
    // velocidade: freia para a linha do limitador, 80 km/h no pit lane, encosta e para na baia
    let target = Math.min(this.targetSpeed(), cap);
    if (sNow < PIT.limitIn) target = Math.min(target, Math.sqrt(PIT.speed * PIT.speed + 2 * 9 * Math.max(0, PIT.limitIn - 6 - sNow)));
    else if (sNow <= PIT.limitOut) target = Math.min(target, PIT.speed - 0.4);
    if (!pit.served) {
      const d = pit.box - sNow;
      target = Math.min(target, d > 0 ? Math.sqrt(2 * 5.5 * Math.max(0, d - 0.4)) : 0);
      if (d < 1.2 && v < 0.6) { pit.stopped = true; return { throttle: 0, brake: 1, steering: 0 }; }
    }
    pit.stopped = false;
    const e = target - v;
    let throttle = 0, brake = 0;
    if (e > 1.2) throttle = 1;
    else if (e > -0.4) throttle = 0.45 + 0.45 * e;
    else brake = Math.min(1, (-e - 0.4) * 0.3 + 0.1);
    return { throttle, brake, steering };
  }

  /** O piloto: olha a pista à frente e decide volante, acelerador e freio. */
  private drive(dt: number, offset: number, cap: number, finished: boolean, hold: number | null): DriverInput {
    const P = this.path; const s = this.state; const v = Math.max(0, s.speed);
    // no pit lane: segue o trajeto do box, a não ser que tenha encalhado (bateu/rodou na entrada)
    // longe da entrada (ainda na curva antes da reta) segue a linha de corrida: em rua estreita a
    // faixa do box (5,5 m) passaria do muro colado
    if (this.pit && this.reverse <= 0 && (this.stopped < 1.5 || this.pit.stopped) && (this.pit.served || this.pitS > PIT.inStart - 160 || this.pitS > 0)) {
      const atBox = !this.pit.served && Math.abs(this.pit.box - this.pitS) < 3;
      this.stopped = v < 1.5 && !atBox ? this.stopped + dt : 0;
      if (this.stopped < 1.5) return this.pitDrive(cap);
    }
    const h = s.heading; const fx = Math.sin(h), fz = Math.cos(h);
    const tanX = P.tx[this.index], tanZ = P.tz[this.index];
    const cosA = fx * tanX + fz * tanZ;

    // atravessado ou de ré na pista: tira o pé, corrige e volta devagar (como um piloto depois de rodar)
    const sideways = cosA < 0.5 || Math.abs(s.vy ?? 0) > 6;
    this.spin = sideways ? this.spin + dt : Math.max(0, this.spin - dt * 2);

    // ---- preso (encostado no muro, de bico para ele, ou atolado): dá ré virando para longe do muro e
    // volta para a pista, como um piloto faz; nada de esperar alguém empurrar
    this.stopped = v < 1.5 && this.reverse <= 0 ? this.stopped + dt : 0;
    if (this.stopped > 1.5) { this.reverse = 1.4; this.stopped = 0; }
    if (this.reverse > 0) {
      this.reverse -= dt;
      const toTrack = -Math.sign(this.lateral || 1);            // lado da pista (+ = esquerda)
      // de ré, o volante gira o bico ao contrário: esterça para o lado do muro para o bico apontar para a pista
      return { throttle: 0, brake: 1, steering: toTrack > 0 ? 1 : -1 };
    }
    if (s.speed < 0) return { throttle: 1, brake: 0, steering: 0 }; // terminou a ré: engata a frente

    // ---- volante: persegue um ponto da linha à frente (mais longe quanto mais rápido)
    // com carro do lado o olhar fica mais curto: segura a faixa com mais precisão
    const Ld = hold !== null ? Math.max(7, Math.min(26, 4 + 0.3 * v)) : Math.max(9, Math.min(46, 6 + 0.48 * v));
    const tIdx = wrap(this.index + Math.round(Ld / P.step), P.n);
    // ataque de zebra: no ápice o piloto agressivo põe a roda de dentro na zebra (até 0,7 m para dentro)
    const cv = P.curv[tIdx];
    const kerbIn = hold === null && P.corner[tIdx] && Math.abs(cv) > 1 / 300 ? Math.sign(cv) * 0.7 * this.style.kerb : 0;
    const edge = P.hw[tIdx] - 0.9 + (kerbIn !== 0 ? 0.7 * this.style.kerb : 0);
    // a linha varia um pouco de volta para volta (±0,4 m, muda a cada ~3–6 s), como um piloto humano
    this.driftT -= dt;
    if (this.driftT <= 0) { this.driftT = 3 + 3 * this.rnd(); this.driftTo = (this.rnd() * 2 - 1) * 0.4 * this.traits.spread / 0.004; }
    this.drift += (Math.max(-0.5, Math.min(0.5, this.driftTo)) - this.drift) * Math.min(1, dt * 0.8);
    const lat = Math.max(-edge, Math.min(edge, hold ?? this.line[tIdx] + offset + kerbIn + this.drift));
    this.offLine = Math.abs(lat - this.line[tIdx]);
    const lat2 = this.spin > 0.4 ? Math.max(-P.hw[tIdx] + 1.5, Math.min(P.hw[tIdx] - 1.5, lat * 0.5)) : lat;
    const txp = P.px[tIdx] + P.lx[tIdx] * lat2, tzp = P.pz[tIdx] + P.lz[tIdx] * lat2;
    const dx = txp - s.x, dz = tzp - s.z;
    const ahead = dx * fx + dz * fz;
    const right = dx * -Math.cos(h) + dz * Math.sin(h);
    const d2 = Math.max(25, dx * dx + dz * dz);
    const k = (2 * right) / d2;                       // curvatura do arco até o ponto (pure pursuit)
    let delta = Math.atan(k * WB);
    if (ahead < 0) delta = Math.sign(right || 1) * 0.4; // ponto ficou para trás: esterça tudo para voltar
    // amortece o giro: se o carro já gira mais que o arco pede, alivia (evita "serpentear")
    const rWant = v * k;
    delta -= 0.06 * ((s.yawRate ?? 0) - rWant);
    // contra-esterço: traseira saindo (vy grande) → volante para o lado da derrapagem
    const beta = Math.atan2(s.vy ?? 0, Math.max(v, 3));
    if (Math.abs(beta) > 0.06) delta += beta * 0.9;
    const geom = 0.44 / (1 + v / 30);
    const steering = Math.max(-1, Math.min(1, delta / geom));

    // ---- pedais
    let target = Math.min(this.targetSpeed(), cap);
    if (finished) target *= 0.55;
    if (this.spin > 0.4) target = Math.min(target, 14);
    // erro de pilotagem ocasional: atrasa uma freada (pode sair largo de verdade)
    if (this.late > 0) this.late -= dt;
    else if (this.rnd() < dt * this.persona.errorRate && v > 40) this.late = 1.5 + this.rnd();
    const e = target - v;
    let throttle = 0, brake = 0;
    if (e > 1.2) throttle = 1;
    else if (e > -0.4) throttle = 0.45 + 0.45 * e; // segura a velocidade (pé dosado)
    else brake = Math.min(1, (-e - 0.4) * 0.25 + 0.05);
    // saindo de frente (dianteira além do pico): alivia o acelerador como um piloto sente o volante pesar
    const aF = Math.abs(s.alphaF ?? 0);
    if (aF > 0.11 && throttle > 0.3) throttle = 0.3;
    if (this.spin > 0.8 && v < 4) { throttle = 0.4; brake = 0; } // parado atravessado: sai devagar
    return { throttle, brake, steering };
  }
}

/**
 * Reação de um piloto às luzes (s): 0,15–0,35 s na maioria; ~8% das largadas são ruins (0,45–0,7 s,
 * patinou ou demorou a soltar a embreagem).
 */
export function startReaction(rnd: () => number = Math.random): number {
  return rnd() < 0.08 ? 0.45 + 0.25 * rnd() : 0.15 + 0.2 * rnd();
}

/** Largura de colisão do carro (m, face externa dos pneus). */
const CAR_W = EVO26.geometry.collisionWidth;
/** Margem lateral entre carros lado a lado (doc EVO-26, Bloco 3): 0,38 a 0,60 m, própria de cada piloto. */
export const SIDE_MARGIN: readonly [number, number] = [0.38, 0.6];
/** Trecho da largada em que cada carro segue a faixa do grid (m depois da linha). */
export const START_LANE_DIST = 620;

/** Margem lateral do piloto (estável por carro: hash do id). */
export function sideMargin(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  const u = ((h >>> 0) % 1000) / 999;
  return SIDE_MARGIN[0] + (SIDE_MARGIN[1] - SIDE_MARGIN[0]) * u;
}

/** Contexto da pista para a estratégia de faixa. */
export interface LaneOpts {
  /** meia-largura útil para o centro do carro (m) */
  half?: number;
  /** lado de dentro da próxima curva (+1 esquerda, −1 direita, 0 reta longa) */
  inside?: number;
  /** quanto este piloto defende por dentro (0..1) */
  defend?: number;
  /** é corrida (largada em faixas nos primeiros 400 m) */
  race?: boolean;
  /** largada: plano do piloto (por dentro/fora da 1ª curva ou segura a faixa), quanto arrisca e lado da 1ª curva */
  start?: 'inside' | 'outside' | 'hold';
  startAggr?: number;
  firstCorner?: number;
  /** ultrapassagem: lado preferido, distância em que tenta e agressividade */
  attackSide?: 'inside' | 'outside' | 'any';
  attackGap?: number;
  aggression?: number;
}

/**
 * Estratégia de faixa (onde o piloto quer andar): linha de corrida, sair do vácuo para ultrapassar,
 * deixar um carro de espaço para quem está do lado e não bater na traseira de quem está à frente.
 * Devolve o deslocamento em relação à linha (0 = na linha) e a velocidade máxima por causa do da frente.
 *
 * Pelotão (Bloco 3): lado a lado cada um guarda só a margem dele (0,38–0,60 m entre as rodas), sem
 * se repelir; nos primeiros 400 m depois da largada cada carro segue a faixa do grid e vai para a
 * linha suavemente (nada de fechar a porta na primeira curva); quem tem carro colado atrás defende
 * a linha de dentro antes da curva.
 */
export function laneChoice(car: FieldCar, cars: readonly FieldCar[], line: number, length: number, lapped: boolean, myTarget: number, dt: number, opts: LaneOpts = {}): { offset: number; cap: number; gap: number; hold: number | null; behind: number } {
  const half = opts.half ?? 5.6;
  const myGap = sideMargin(car.id);
  let ahead: FieldCar | null = null; let gap = Infinity; let behind = Infinity;
  for (const o of cars) {
    if (o === car) continue;
    let d = o.dist - car.dist;
    if (lapped) d -= Math.round(d / length) * length;
    if (d < 0 && d > -25 && Math.abs(o.lateral - car.lateral) < 2.3) behind = Math.min(behind, -d);
    if (d <= 0 || d > 45) continue;
    if (Math.abs(o.lateral - car.lateral) > 2.3) continue;
    if (d < gap) { gap = d; ahead = o; }
  }
  // largada: guarda a faixa do grid (lado do carro parado) até 400 m depois da linha
  const c = car as FieldCar & { gridLat?: number };
  if (opts.race && !lapped && car.laps === 0 && car.dist < 50 && car.speed < 1) c.gridLat = car.lateral;
  const startW = opts.race && !lapped && c.gridLat !== undefined && car.laps === 0 && car.dist < START_LANE_DIST
    ? 1 - smoothstep(car.dist, 430, START_LANE_DIST) : 0;
  // faixa da largada: cada um vai para o lado do plano dele (por dentro ou por fora da 1ª curva, ou
  // segura a faixa do grid); quem arrisca mais muda de faixa mais cedo
  let startLat = c.gridLat ?? 0;
  if (startW > 0 && opts.start && opts.start !== 'hold') {
    const side = (opts.start === 'inside' ? 1 : -1) * (opts.firstCorner ?? 1);
    const planLat = side * (half - 1.0);
    const aggr = opts.startAggr ?? 0.5;
    startLat += (planLat - startLat) * smoothstep(car.dist, 15, 70 + 160 * (1 - aggr));
  }
  let cap = Infinity;
  const aggr = opts.aggression ?? 0.5;
  if (ahead && ahead.speed < myTarget * (1.004 + 0.02 * aggr)) {
    const roomL = half - ahead.lateral, roomR = ahead.lateral + half;
    // lado do ataque: o preferido do piloto (por dentro/fora da próxima curva) se couber; senão o que tem espaço
    const pref = opts.attackSide && opts.attackSide !== 'any' && opts.inside ? (opts.attackSide === 'inside' ? opts.inside : -opts.inside) : 0;
    const fits = (sd: number) => (sd > 0 ? roomL : roomR) > CAR_W + myGap;
    const side = car.overtake !== 0 ? Math.sign(car.overtake) : pref !== 0 && fits(pref) ? pref : roomL >= roomR ? 1 : -1;
    const room = side > 0 ? roomL : roomR;
    if (room > CAR_W + myGap && gap < (opts.attackGap ?? 38) && startW < 0.5) car.overtake = side * Math.min(3.0, CAR_W + myGap + 0.6);
    else if (gap < 14) {
      // sem espaço: segue atrás (freia para não bater) e espera a próxima reta/freada
      cap = ahead.speed + Math.max(0, gap - 7) * 0.8;
    }
  } else if (!ahead) car.overtake *= Math.exp(-dt * 0.6);
  // carro à frente na mesma faixa: chega no máximo colado (≈ 1 carro de distância), nunca entra na traseira
  if (ahead && gap < 22) cap = Math.min(cap, ahead.speed + Math.max(0, gap - 7) * 0.9);
  let want = Math.max(-half, Math.min(half, line + car.overtake));
  // defesa: carro colado atrás e curva chegando → fecha a linha de dentro (sem mudar de novo depois)
  if (opts.inside && (opts.defend ?? 0) > 0.5 && behind < 18 && !ahead) {
    const inner = opts.inside * (half - 1.2);
    want = want + (inner - want) * Math.min(1, (opts.defend! - 0.5) * 2) * 0.7;
  }
  if (startW > 0) want = want + (startLat - want) * startW;
  let side = false;
  for (const o of cars) {
    if (o === car) continue;
    let d = o.dist - car.dist;
    if (lapped) d -= Math.round(d / length) * length;
    if (Math.abs(d) > 7) continue;
    side = true;
    const sep = CAR_W + myGap;
    if (o.lateral >= car.lateral) want = Math.min(want, o.lateral - sep);
    else want = Math.max(want, o.lateral + sep);
  }
  // com carro do lado, a faixa vale em posição absoluta na pista (a linha ideal muda de lado na curva
  // e levaria um carro para cima do outro); na largada a faixa do grid também é absoluta
  return { offset: want - line, cap, gap, hold: side || startW > 0.5 ? want : null, behind };
}

function smoothstep(x: number, a: number, b: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
