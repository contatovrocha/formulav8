/**
 * Pneu pela Fórmula Mágica de Pacejka (forma simplificada, sem deslocamentos):
 *   F = D · sin(C · atan(B·x − E·(B·x − atan(B·x))))
 * x é o ângulo de deriva α (rad) para a força lateral. Esta função devolve F/D (−1…1):
 * multiplique por D = μ·Fz. Até o pico, mais ângulo = mais força ("gruda"); depois do pico a
 * força cai e o carro escorrega ("sai pela tangente").
 */
export interface MagicCoeffs { B: number; C: number; E: number }

export function magic(x: number, k: MagicCoeffs): number {
  const bx = k.B * x;
  return Math.sin(k.C * Math.atan(bx - k.E * (bx - Math.atan(bx))));
}

/** Ângulo de deriva (rad) em que a força é máxima, por busca numérica (calculado uma vez). */
export function peakSlip(k: MagicCoeffs): number {
  let best = 0; let bestF = 0;
  for (let a = 0.001; a < 0.5; a += 0.0005) { const f = magic(a, k); if (f > bestF) { bestF = f; best = a; } }
  return best;
}

/**
 * Círculo de atrito: a força lateral que sobra quando o pneu já usa |fx| para frear/acelerar.
 * √(Fx² + Fy²) ≤ μ·Fz.
 */
export function lateralLeft(D: number, fx: number): number {
  return Math.sqrt(Math.max(0, D * D - fx * fx));
}

/**
 * Curva de deriva em 3 zonas (doc EVO-26, Bloco 2) sobre a Fórmula Mágica:
 *  - até 7°: aderência ótima (sobe pela Pacejka até o pico e segura o pico);
 *  - 7° a 13°: limite: segura 100 → 93% do pico, com vibração e volante pesado (o piloto sente);
 *  - acima de 13°: escapada controlável: cai suave até 78% (atrito de deslizamento), sem "sabão".
 * Devolve F/D (−1…1) como `magic`.
 */
export const SLIP_OPT = 7 * Math.PI / 180;
export const SLIP_LIMIT = 13 * Math.PI / 180;
export function slip3(alpha: number, k: MagicCoeffs, peak: number): number {
  const a = Math.abs(alpha);
  if (a <= peak) return magic(alpha, k);
  let f: number;
  if (a <= SLIP_OPT) f = 1;
  else if (a <= SLIP_LIMIT) f = 1 - 0.07 * (a - SLIP_OPT) / (SLIP_LIMIT - SLIP_OPT);
  else { const t = Math.min(1, (a - SLIP_LIMIT) / 0.15); f = 0.93 - 0.15 * t * t * (3 - 2 * t); }
  return Math.sign(alpha) * f;
}

/** Zona da deriva: 0 = aderência ótima (≤ 7°), 1 = limite (7–13°, vibra), 2 = escapando (> 13°). */
export function slipZone(alpha: number): 0 | 1 | 2 {
  const a = Math.abs(alpha);
  return a <= SLIP_OPT ? 0 : a <= SLIP_LIMIT ? 1 : 2;
}
