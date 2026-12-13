/**
 * Gravidade 3D no relevo da pista (doc EVO-26 "gravidade 3D", Bloco 2). Puro, sem Three.js.
 *
 * Para um ponto da pista com inclinação θ (grade = tan θ, + subindo) e curvatura vertical
 * κ_v = y'' / (1 + y'²)^{3/2} (+ = vale/depressão, − = crista):
 *   componente paralela ao asfalto:  g_∥ = g · sin θ          (freia na subida, empurra na descida)
 *   carga normal:                     F_n = m·g·cos θ + m·v²·κ_v (+ ½ρC_L·A·v² do downforce, no modelo)
 * O modelo de pneus recebe F_n como m·g·cosθ·(1 + compression), com compression = v²·κ_v / (g·cosθ):
 * no fundo da depressão (Eau Rouge / S do Senna) a suspensão comprime e o pneu ganha carga; no topo
 * da crista (Raidillon) o carro fica leve. Limitado para o carro nunca "decolar" de uma crista.
 */
export interface Gravity3D {
  /** desaceleração extra ao longo da pista (m/s²): + na subida, − na descida */
  parallel: number;
  /** cos θ */
  slopeCos: number;
  /** carga extra relativa da curvatura vertical (vale +, crista −) */
  compression: number;
  /** curvatura vertical exata (1/m) */
  kappaV: number;
}

export const COMPRESSION_MIN = -0.4; // crista: no máximo 40% mais leve (13/12: carro firme nas subidas/descidas)
export const COMPRESSION_MAX = 1.6;

export function gravity3D(grade: number, vc: number, speed: number, g = 9.81): Gravity3D {
  const sec2 = 1 + grade * grade;
  const slopeCos = 1 / Math.sqrt(sec2);
  const slopeSin = grade * slopeCos;
  const kappaV = vc / (sec2 * Math.sqrt(sec2));
  const compression = Math.max(COMPRESSION_MIN, Math.min(COMPRESSION_MAX, (speed * speed * kappaV) / (g * slopeCos)));
  return { parallel: g * slopeSin, slopeCos, compression, kappaV };
}
