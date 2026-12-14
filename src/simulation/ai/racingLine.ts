/**
 * Perfil de velocidade e linha de corrida calculados a partir da curvatura da pista.
 * Puro (sem Three.js): usado pelos bots e pelas setas de frenagem.
 */
import { lowSpeedGripMul } from '../FormulaVehicle';

const G = 9.81;

export interface LineParams {
  mu: number;          // aderência
  downforceK: number;  // (m/s²) por (m/s)²
  vmax: number;        // m/s
  power: number;       // aceleração disponível ≈ power/v
  halfWidth: number;   // largura útil para a linha (m)
}

// mesmos números do carro do jogador (FormulaVehicle): velocidade final do limitador e potência/massa
export const DEFAULT_LINE: LineParams = { mu: 1.55, downforceK: 0.0052, vmax: 96, power: 690, halfWidth: 5.2 };

/** Velocidade máxima em curva de curvatura c (1/m): v²|c| = mu (g + k v²). */
export function cornerSpeed(c: number, p: LineParams = DEFAULT_LINE): number {
  // com a aderência extra das curvas lentas (mesma do carro): μ depende de v, resolve por ponto fixo
  let v = p.vmax;
  for (let i = 0; i < 6; i++) {
    const mu = p.mu * lowSpeedGripMul(Math.min(v, p.vmax));
    const a = Math.abs(c) - mu * p.downforceK;
    if (a <= 0) return p.vmax;
    v = Math.min(p.vmax, Math.sqrt((mu * G) / a));
  }
  return v;
}

/** Linha: por dentro no ápice, por fora antes e depois da curva. Retorna deslocamento lateral (+ = esquerda). */
export function racingLine(curv: number[], p: LineParams = DEFAULT_LINE): number[] {
  const n = curv.length;
  const at = (arr: number[], i: number) => arr[((i % n) + n) % n];
  const inside = curv.map((c) => Math.sign(c) * Math.min(1, Math.abs(c) * 90));
  const smooth = (arr: number[], w: number) => arr.map((_, i) => {
    let s = 0;
    for (let k = -w; k <= w; k++) s += at(arr, i + k);
    return s / (2 * w + 1);
  });
  const apex = smooth(inside, 6);
  const raw = apex.map((a, i) => a - 0.75 * (at(apex, i + 18) + at(apex, i - 18)));
  return smooth(raw, 8).map((v) => Math.max(-1, Math.min(1, v)) * p.halfWidth);
}

/** Perfil de velocidade alvo por amostra, com frenagem e aceleração fisicamente possíveis. */
export function speedProfile(curv: number[], step: number, p: LineParams = DEFAULT_LINE, lineCurvScale = 0.8): number[] {
  const n = curv.length;
  // a linha de corrida abre o raio: curvatura efetiva menor
  const v = curv.map((c) => cornerSpeed(c * lineCurvScale, p));
  // duas voltas de passadas para fechar o circuito
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 2 * n - 1; i >= 0; i--) {
      const a = i % n; const b = (i + 1) % n;
      const decel = 0.88 * p.mu * (G + p.downforceK * v[b] * v[b]);
      v[a] = Math.min(v[a], Math.sqrt(v[b] * v[b] + 2 * decel * step));
    }
    for (let i = 0; i < 2 * n; i++) {
      const a = i % n; const b = (i + 1) % n;
      const acc = Math.min(p.mu * G * 0.8, p.power / Math.max(v[a], 4)) - 0.00085 * v[a] * v[a];
      v[b] = Math.min(v[b], Math.sqrt(v[a] * v[a] + 2 * Math.max(0.5, acc) * step));
    }
  }
  return v;
}

export interface BrakeZone { brakeIndex: number; apexIndex: number; drop: number }

/** Pontos onde o perfil começa a cair forte: usados para desenhar as setas de frenagem. */
export function brakeZones(profile: number[], minDrop = 12): BrakeZone[] {
  const n = profile.length;
  const zones: BrakeZone[] = [];
  for (let i = 0; i < n; i++) {
    const prev = profile[(i - 1 + n) % n]; const cur = profile[i]; const next = profile[(i + 1) % n];
    if (!(prev <= cur && next < cur - 0.05)) continue; // início de queda
    let j = i; let k = 0;
    while (profile[(j + 1) % n] <= profile[j % n] && k < n) { j++; k++; }
    const drop = cur - profile[j % n];
    if (drop >= minDrop) zones.push({ brakeIndex: i, apexIndex: j % n, drop });
  }
  return zones;
}
