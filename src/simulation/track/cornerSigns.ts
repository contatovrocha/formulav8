/**
 * Placas de velocidade das curvas (pedido do Victor, 13/12): em cada curva, a velocidade em que um
 * carro com combustível cheio faz a curva pelo meio da pista, sem precisar da linha de corrida.
 * Física: v²·|κ| = μ·(g + k·v²) (aderência + downforce), com a curvatura do CENTRO da pista (a linha
 * de corrida abre o raio, então quem usa a linha tem folga) e só 85% da aderência: sobra para o
 * tanque cheio (+70 kg sem mais downforce), pneu fora da janela, o volante digital e uma escorregada.
 * Arredondada para baixo de 5 em 5.
 */
import { speedProfile, type LineParams } from '../ai/racingLine';

export interface CornerSign {
  /** amostra do ápice (velocidade mínima) */
  apex: number;
  /** amostra onde a curva começa (o carro já precisa estar na velocidade da placa) */
  entry: number;
  /** velocidade da placa (km/h) */
  kmh: number;
  /** + = curva para a esquerda */
  dir: number;
}

/** fração da aderência usada na velocidade da placa */
export const SIGN_MARGIN = 0.85;
/** curvas abaixo disto ganham placa (acima, é de pé embaixo) */
export const SIGN_MAX_KMH = 280;

export function cornerSigns(curv: ArrayLike<number>, step: number, lp: LineParams, margin = SIGN_MARGIN): CornerSign[] {
  const n = curv.length;
  const c = Array.from(curv);
  const v = speedProfile(c, step, { ...lp, mu: lp.mu * margin }, 1.0);
  // velocidade de curva pura (sem a frenagem do perfil) para achar onde a curva "começa"
  const mu = lp.mu * margin;
  const vc = c.map((k) => Math.sqrt(mu * 9.81 / Math.max(1e-6, Math.abs(k) - mu * lp.downforceK)));
  const mins: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = v[(i - 1 + n) % n], b = v[i], d = v[(i + 1) % n];
    if (b < a && b <= d && b * 3.6 < SIGN_MAX_KMH) mins.push(i);
  }
  // dois mínimos são a mesma curva quando a velocidade entre eles não sobe mais de 12% (curva longa
  // ou S lento); fica o mais lento
  const same = (a: number, b: number) => {
    let top = 0;
    for (let j = a; j !== b; j = (j + 1) % n) top = Math.max(top, v[j]);
    return top < 1.12 * Math.max(v[a], v[b]);
  };
  const groups: number[][] = [];
  for (const i of mins) {
    const g = groups[groups.length - 1];
    if (g && (same(g[g.length - 1], i) || (i - g[g.length - 1]) * step < 60)) g.push(i); else groups.push([i]);
  }
  if (groups.length > 1) {
    const first = groups[0], last = groups[groups.length - 1];
    if (same(last[last.length - 1], first[0])) { groups[0] = [...last, ...first]; groups.pop(); }
  }
  const out: CornerSign[] = [];
  for (const g of groups) {
    let apex = g[0];
    for (const i of g) if (v[i] < v[apex]) apex = i;
    const kmh = Math.floor((v[apex] * 3.6) / 5) * 5;
    // entrada: voltando do ápice até a curva pura permitir 25% a mais que no ápice (máx. 150 m)
    let entry = apex;
    for (let k = 1; k * step < 150; k++) {
      const j = (apex - k + n) % n;
      if (vc[j] > v[apex] * 1.25) break;
      entry = j;
    }
    out.push({ apex, entry, kmh, dir: Math.sign(c[apex]) || 1 });
  }
  return out;
}
