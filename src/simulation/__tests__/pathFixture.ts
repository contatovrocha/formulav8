/** Pista de teste igual à do jogo (Track.ts), sem desenhar nada: amostras de 2 m, curvatura, zebras e muros. */
import * as THREE from 'three';
import { GENERATED_LAYOUTS } from '../../game/layouts.gen';
import { DEFAULT_LINE, racingLine, speedProfile } from '../ai/racingLine';
import { makePath, type PathData, type PathSample } from '../ai/driver';
import { DEFAULT_SETUP, setupCoefficients } from '../FormulaVehicle';
import { applyWidthAndWalls, layoutProfile } from '../track/layoutProfile';

const HALF_WIDTH = 7, KERB_WIDTH = 1.6, WALL_OFFSET = 19;
export type Layout = keyof typeof GENERATED_LAYOUTS;
export const LAYOUT_LIST = Object.keys(GENERATED_LAYOUTS) as Layout[];

export function buildPath(layout: Layout): { path: PathData; trackCurv: number[] } {
  const pts0 = (GENERATED_LAYOUTS[layout] as unknown as [number, number][]).map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts0, true, 'centripetal');
  const length = curve.getLength();
  const n = Math.round(length / 2);
  const pts = curve.getSpacedPoints(n).slice(0, n);
  const step = length / n;
  const S: PathSample[] = [];
  for (let i = 0; i < n; i++) {
    const tan = pts[(i + 1) % n].clone().sub(pts[(i - 1 + n) % n]).normalize();
    S.push({ x: pts[i].x, z: pts[i].z, tan: { x: tan.x, z: tan.z }, left: { x: tan.z, z: -tan.x }, curv: 0, corner: false, wallL: WALL_OFFSET, wallR: WALL_OFFSET });
  }
  const raw = S.map((_, i) => { const a = S[(i - 2 + n) % n].tan, b = S[(i + 2) % n].tan; const cross = a.z * b.x - a.x * b.z; return Math.asin(Math.max(-1, Math.min(1, cross))) / (4 * step); });
  for (let i = 0; i < n; i++) { let s = 0; for (let k = -4; k <= 4; k++) s += raw[(i + k + n) % n]; S[i].curv = s / 9; }
  for (let i = 0; i < n; i++) { let c = false; for (let k = -8; k <= 8 && !c; k++) if (Math.abs(S[(i + k + n) % n].curv) > 1 / 160) c = true; S[i].corner = c; }
  for (let i = 0; i < n; i++) {
    let wl = WALL_OFFSET, wr = WALL_OFFSET;
    for (let k = -10; k <= 10; k++) { const c = S[(i + k + n) % n].curv; if (c > 0) wl = Math.min(wl, 0.85 / c); if (c < 0) wr = Math.min(wr, 0.85 / -c); }
    S[i].wallL = wl; S[i].wallR = wr;
  }
  // largura, muros colados e túnel do perfil desenhado (igual ao Track.ts)
  const prof = layoutProfile(layout);
  const hw: number[] = new Array(n);
  applyWidthAndWalls(n, (i) => (prof ? prof(i / n) : { y: 0, width: HALF_WIDTH * 2, wall: 0, tunnel: false }), KERB_WIDTH, HALF_WIDTH, S, hw);
  S.forEach((q, i) => { q.hw = hw[i]; });
  const startIndex = Math.round(60 / step);
  const trackCurv = S.map((_, i) => S[(i + startIndex) % n].curv);
  const coef = setupCoefficients(DEFAULT_SETUP);
  const lp = { ...DEFAULT_LINE, mu: coef.mu, downforceK: coef.downforceK };
  const line = racingLine(trackCurv, lp);
  const path = makePath(S, startIndex, length, line, { halfWidth: HALF_WIDTH, kerbWidth: KERB_WIDTH, gravelFrom: 3.5, gravelTo: 14 });
  void speedProfile;
  return { path, trackCurv };
}
