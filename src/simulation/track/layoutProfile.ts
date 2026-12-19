/**
 * Perfil desenhado dos circuitos (tools/circuits.mts → layouts.gen.ts): altura, largura, muro colado
 * e túnel ao longo da volta. Puro (sem Three.js): usado pela pista do jogo e pelos testes.
 */
import { GENERATED_PROFILES } from '../../game/layouts.gen';

export interface ProfilePoint { y: number; width: number; wall: number; tunnel: boolean; /** ponte sobre água/desfiladeiro */ bridge?: boolean }

/** Sampler do perfil por fração da volta (0..1 a partir do ponto 0 do traçado), ou null se o circuito não tem. */
export function layoutProfile(layout: string): ((frac: number) => ProfilePoint) | null {
  const p = (GENERATED_PROFILES as Record<string, { y: number[]; w: number[]; wall: number[]; tunnel: number[]; bridge?: number[] } | undefined>)[layout];
  if (!p) return null;
  const m = p.y.length;
  return (frac: number) => {
    const f = ((frac % 1) + 1) % 1 * m; const i0 = Math.floor(f) % m, i1 = (i0 + 1) % m, t = f - Math.floor(f);
    const lerp = (a: number[]) => a[i0] * (1 - t) + a[i1] * t;
    return { y: lerp(p.y), width: lerp(p.w), wall: Math.min(p.wall[i0], p.wall[i1]) > 0 ? lerp(p.wall) : 0, tunnel: (t < 0.5 ? p.tunnel[i0] : p.tunnel[i1]) > 0, bridge: !!p.bridge && (t < 0.5 ? p.bridge[i0] : p.bridge[i1]) > 0 };
  };
}

/**
 * Meia-largura e muros por amostra a partir do perfil: largura suavizada (±30 m) e, onde o trecho
 * pede muro colado (rua), guard-rail a `wall` m além da zebra, com transição de ±20 m.
 */
export function applyWidthAndWalls(n: number, at: (i: number) => ProfilePoint, kerb: number, defaultHalf: number, walls: { wallL: number; wallR: number }[], hwOut: number[]): void {
  const raw = Array.from({ length: n }, (_, i) => at(i));
  for (let i = 0; i < n; i++) {
    let s = 0; for (let k = -15; k <= 15; k++) s += raw[(i + k + n) % n].width; hwOut[i] = s / 31 / 2 || defaultHalf;
  }
  const close = raw.map((r, i) => (r.wall > 0 ? hwOut[i] + kerb + r.wall : Infinity));
  for (let i = 0; i < n; i++) {
    // muro colado: o menor da vizinhança (±10 amostras), para o guard-rail não ter degrau
    let c = Infinity; for (let k = -10; k <= 10; k++) c = Math.min(c, close[(i + k + n) % n]);
    const floor = hwOut[i] + kerb + 2;
    if (c < Infinity) { walls[i].wallL = Math.min(walls[i].wallL, Math.max(hwOut[i] + kerb + 0.8, c)); walls[i].wallR = Math.min(walls[i].wallR, Math.max(hwOut[i] + kerb + 0.8, c)); }
    else { walls[i].wallL = Math.max(floor, walls[i].wallL); walls[i].wallR = Math.max(floor, walls[i].wallR); }
  }
}
