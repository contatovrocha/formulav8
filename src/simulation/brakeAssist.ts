/**
 * Auxílio de frenagem (pedido do Victor, 16/12): nos circuitos de rua ele chegava rápido demais nas
 * curvas e batia. O auxílio olha a pista à frente e, quando o carro não vai conseguir parar a tempo na
 * velocidade da curva, tira o pé do acelerador e freia sozinho — o mínimo que precisa, no último ponto
 * razoável. O piloto sempre pode frear mais forte; o auxílio nunca freia menos que o pé dele.
 *
 * Física: velocidade da curva v²·|κ| = μ·(g + k·v²) (racingLine.cornerSpeed) com a curvatura da linha
 * de corrida (driver.lineCurvature, a mesma dos rivais) e a aderência do momento (chuva, pneu, dano). Desaceleração necessária até a curva a d metros:
 * a = (v² − vc²) / (2·(d − v·t_reação)). O carro freia até a_max = μ·(g + k·v²); o auxílio começa quando
 * a necessária passa de PLAN da a_max (o mesmo ponto de freada dos rivais, 16/12) e o pedal é a ÷ a_max (o freio
 * do FormulaVehicle é linear no pedal). Dentro da curva, acima da velocidade dela, corta o acelerador.
 */
import { cornerSpeed, type LineParams } from './ai/racingLine';

/**
 * Velocidade de curva que o auxílio aceita, em fração da fórmula na LINHA DE CORRIDA. 1,02 = o mesmo
 * teto dos rivais (driver.ts PROFILE_SCALE: o modelo de pneu segura ~2% acima da fórmula). Antes era
 * 0,95 da curva pelo CENTRO da pista (raio menor): o auxílio freava o jogador bem antes dos rivais.
 */
export const ASSIST_CORNER = 1.02;
/** a frenagem é planejada com esta fração da desaceleração máxima do carro (rivais: 0,88, racingLine.speedProfile) */
export const ASSIST_PLAN = 0.88;
/** fora da linha de corrida: velocidade de curva e freada com folga (valores de 16/12, antes desta calibração) */
const OFFLINE_CORNER = 0.95;
const OFFLINE_PLAN = 0.72;
/** tempo de reação do freio (s): o auxílio age esse tanto antes */
const LATENCY = 0.12;

export interface AssistOut {
  /** pedal de freio que o auxílio pede (0..1) */
  brake: number;
  /** teto do acelerador (0..1) */
  throttleCap: number;
  /** velocidade-alvo da curva à frente (m/s), Infinity na reta */
  target: number;
}

const NONE: AssistOut = { brake: 0, throttleCap: 1, target: Infinity };

/**
 * Trajetória do carro (16/12): quem está na linha de corrida pode entrar na velocidade dela (a dos
 * rivais); quem anda pelo meio da pista faz um raio menor e precisa frear antes. `line` = deslocamento
 * da linha por amostra, `center` = curvatura do centro da pista, `lat` = onde o carro está agora,
 * `follow` = quanto ele vem seguindo a linha (followLine).
 */
export interface AssistPath { line: ArrayLike<number>; center: ArrayLike<number>; lat: number; /** followLine: 0..1 */ follow: number }

/**
 * Quanto o carro vem seguindo a linha de corrida (0..1). Sobe devagar (~1,5 s em cima dela) e cai
 * mais rápido (~0,8 s fora): quem anda pelo meio cruza a linha entre as curvas e não ganha a velocidade dela.
 */
export function followLine(prev: number, line: ArrayLike<number>, i: number, lat: number, dt: number): number {
  const near = Math.max(0, Math.min(1, 1 - (Math.abs(lat - line[i % line.length]) - 1.5) / 2));
  const tau = near > prev ? 1.5 : 0.8;
  return prev + (near - prev) * Math.min(1, dt / tau);
}

/**
 * `curv` = curvatura da linha de corrida por amostra (+ = esquerda), `i` = amostra atual, `frac` = metros já
 * andados dentro dela, `v` = velocidade (m/s), `grip` = multiplicador de aderência do momento.
 * Com `path`, fora da linha a curva vale pelo raio de quem segue paralelo ao centro na faixa de agora.
 */
export function brakeAssist(curv: ArrayLike<number>, step: number, i: number, frac: number, v: number, lp: LineParams, grip = 1, g = 9.81, path?: AssistPath): AssistOut {
  if (v < 8) return NONE;
  const n = curv.length;
  const mu = lp.mu * grip;
  const p: LineParams = { ...lp, mu };
  const aMaxAt = (s: number) => mu * (g + lp.downforceK * s * s);
  const horizon = (v * v) / (2 * mu * g * 0.8) + v * LATENCY + 20; // até onde dá para precisar frear
  let need = 0; let target = Infinity; let here = Infinity;
  const w = path ? path.follow : 1;
  // na linha: o mesmo limite e o mesmo ponto de freada dos rivais; fora dela (meio da pista, trajetória
  // torta) sobra margem, como antes (0,95 da curva e freada a 72% do máximo)
  const cornerF = OFFLINE_CORNER + (ASSIST_CORNER - OFFLINE_CORNER) * w;
  const plan = OFFLINE_PLAN + (ASSIST_PLAN - OFFLINE_PLAN) * w;
  for (let j = 0; j * step - frac < horizon && j < n; j++) {
    let k = curv[(i + j) % n];
    if (path && w < 1) {
      // fora da linha: vale a curva mais fechada entre a do centro da pista e a da linha
      const kc = path.center[(i + j) % n];
      k = w * k + (1 - w) * (Math.abs(kc) > Math.abs(k) ? kc : k);
    }
    if (Math.abs(k) < 1 / 1200) continue;
    const vc = cornerSpeed(k, p) * cornerF;
    const d = j * step - frac;
    if (d < 6) here = Math.min(here, vc);
    if (vc >= v) continue;
    target = Math.min(target, vc);
    const dEff = Math.max(0.5, d - v * LATENCY);
    const aReq = (v * v - vc * vc) / (2 * dEff);
    // desaceleração disponível na média da freada (a pressão cai junto com a velocidade)
    const aMax = aMaxAt(Math.sqrt((v * v + vc * vc) / 2));
    need = Math.max(need, aReq / aMax);
  }
  let brake = 0; let throttleCap = 1;
  if (need > plan) brake = Math.min(1, need * (1.15 - 0.1 * w));
  if (need > plan * (0.75 + 0.1 * w)) throttleCap = 0; // tira o pé um instante antes de frear
  // dentro da curva: acima da velocidade dela, sem acelerador; bem acima, um toque de freio
  if (here < Infinity) {
    const over = v / here;
    if (over > 1) throttleCap = 0;
    else if (over > 0.94) throttleCap = Math.min(throttleCap, (1 - over) / 0.06);
    if (over > 1.06) brake = Math.max(brake, Math.min(0.6, (over - 1.06) * 4));
  }
  return { brake, throttleCap, target };
}
