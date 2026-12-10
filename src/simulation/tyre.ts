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
