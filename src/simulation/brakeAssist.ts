/**
 * Auxílio de frenagem (pedido do Victor, 16/12): nos circuitos de rua ele chegava rápido demais nas
 * curvas e batia. O auxílio olha a pista à frente e, quando o carro não vai conseguir parar a tempo na
 * velocidade da curva, tira o pé do acelerador e freia sozinho — o mínimo que precisa, no último ponto
 * razoável. O piloto sempre pode frear mais forte; o auxílio nunca freia menos que o pé dele.
 *
 * Física: velocidade da curva v²·|κ| = μ·(g + k·v²) (racingLine.cornerSpeed) com a curvatura do centro
 * da pista e a aderência do momento (chuva, pneu, dano). Desaceleração necessária até a curva a d metros:
 * a = (v² − vc²) / (2·(d − v·t_reação)). O carro freia até a_max = μ·(g + k·v²); o auxílio começa quando
 * a necessária passa de PLAN da a_max (sobra margem para um pneu pior) e o pedal é a ÷ a_max (o freio
 * do FormulaVehicle é linear no pedal). Dentro da curva, acima da velocidade dela, corta o acelerador.
 */
import { cornerSpeed, type LineParams } from './ai/racingLine';

/** fração da velocidade de curva (centro da pista) que o auxílio aceita: a linha invisível segura até +15% */
export const ASSIST_CORNER = 0.95;
/** a frenagem é planejada com esta fração da desaceleração máxima do carro */
export const ASSIST_PLAN = 0.72;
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
 * `curv` = curvatura da pista por amostra (+ = esquerda), `i` = amostra atual, `frac` = metros já
 * andados dentro dela, `v` = velocidade (m/s), `grip` = multiplicador de aderência do momento.
 */
export function brakeAssist(curv: ArrayLike<number>, step: number, i: number, frac: number, v: number, lp: LineParams, grip = 1, g = 9.81): AssistOut {
  if (v < 8) return NONE;
  const n = curv.length;
  const mu = lp.mu * grip;
  const p: LineParams = { ...lp, mu };
  const aMaxAt = (s: number) => mu * (g + lp.downforceK * s * s);
  const horizon = (v * v) / (2 * mu * g * 0.8) + v * LATENCY + 20; // até onde dá para precisar frear
  let need = 0; let target = Infinity; let here = Infinity;
  for (let j = 0; j * step - frac < horizon && j < n; j++) {
    const k = curv[(i + j) % n];
    if (Math.abs(k) < 1 / 1200) continue;
    const vc = cornerSpeed(k, p) * ASSIST_CORNER;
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
  if (need > ASSIST_PLAN) brake = Math.min(1, need * 1.15);
  if (need > ASSIST_PLAN * 0.75) throttleCap = 0; // tira o pé um instante antes de frear
  // dentro da curva: acima da velocidade dela, sem acelerador; bem acima, um toque de freio
  if (here < Infinity) {
    const over = v / here;
    if (over > 1) throttleCap = 0;
    else if (over > 0.94) throttleCap = Math.min(throttleCap, (1 - over) / 0.06);
    if (over > 1.06) brake = Math.max(brake, Math.min(0.6, (over - 1.06) * 4));
  }
  return { brake, throttleCap, target };
}
