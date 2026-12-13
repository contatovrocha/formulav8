/**
 * Pit lane (puro, sem Three.js): o trajeto é a própria pista deslocada para a esquerda ao longo da
 * reta dos boxes. `s` = metros a partir da linha de largada (negativo = antes dela); `d` = deslocamento
 * lateral (+ = esquerda), o mesmo referencial do PathData. Todos os 6 circuitos têm ≥ 296 m de reta
 * antes da linha e ≥ 621 m depois, com o muro esquerdo a 19 m, então a mesma planta serve para todos.
 *
 *   entrada (-270 → -190)  faixa de desaceleração que abre da borda da pista até a fast lane
 *   limitador (-170 … +190) 80 km/h
 *   baias (-90 … +70)       uma por equipe, a cada 16 m, do lado dos boxes
 *   saída (+190 → +290)     corredor que volta para a pista no meio da reta; blend line até +300
 */
export const PIT = {
  inStart: -270,
  inEnd: -190,
  limitIn: -170,
  limitOut: 190,
  outStart: 190,
  outEnd: 290,
  blendEnd: 300,
  /** linha da borda esquerda da pista onde a faixa começa/termina */
  edge: 5.5,
  /** muro dos boxes (o muro esquerdo da pista na reta) */
  wall: 19,
  /** centro da fast lane e da área de trabalho (onde o carro para) */
  lane: 23.5,
  /** baia: 5,5 m da fast lane, com a equipe toda na área de trabalho (fora da faixa de passagem) */
  box: 29,
  /** fachada das garagens */
  garage: 32.5,
  firstBox: -90,
  boxGap: 16,
  teams: 11,
  speed: 80 / 3.6,
};

const smooth = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

/** `s` dentro de [-L/2, L/2) a partir da distância da linha de largada. */
export function pitRel(dist: number, length: number): number {
  let s = dist % length; if (s < 0) s += length;
  return s >= length / 2 ? s - length : s;
}

/** Está no trecho do pit lane (da abertura da entrada ao fim da saída)? */
export function inPitRange(s: number): boolean { return s >= PIT.inStart && s <= PIT.outEnd; }

/** No trecho do limitador de 80 km/h? */
export function inLimiter(s: number): boolean { return s >= PIT.limitIn && s <= PIT.limitOut; }

/** Deslocamento lateral do centro da fast lane em `s` (fora do trecho: a borda da pista). */
export function pitLaneLat(s: number): number {
  if (s <= PIT.inStart || s >= PIT.outEnd) return PIT.edge;
  if (s < PIT.inEnd) return PIT.edge + (PIT.lane - PIT.edge) * smooth((s - PIT.inStart) / (PIT.inEnd - PIT.inStart));
  if (s > PIT.outStart) return PIT.lane + (PIT.edge - PIT.lane) * smooth((s - PIT.outStart) / (PIT.outEnd - PIT.outStart));
  return PIT.lane;
}

/** Posição (s) da baia da equipe `team` (0…10). */
export function boxS(team: number): number { return PIT.firstBox + (((team % PIT.teams) + PIT.teams) % PIT.teams) * PIT.boxGap; }

/**
 * Trajeto de um carro que vai parar na baia em `sb`: sai da fast lane ~22 m antes, encosta na baia
 * e volta para a fast lane ~22 m depois.
 */
export function pitPathLat(s: number, sb: number | null): number {
  const base = pitLaneLat(s);
  if (sb === null) return base;
  // entra e sai da baia no espaço entre as equipes vizinhas (sem passar por dentro dos mecânicos delas)
  const k = s < sb ? smooth((s - (sb - 14)) / 11) : 1 - smooth((s - (sb + 3)) / 11);
  return base + (PIT.box - PIT.lane) * k;
}

/** Até onde o muro dos boxes existe (o carro já passou dele com folga na entrada/saída). */
export function pitWallRange(): [number, number] {
  // a fast lane cruza a linha do muro (19 m) na entrada e na saída; o muro começa/acaba 1,6 m depois
  const cross = (a: number, b: number, dir: 1 | -1) => {
    for (let s = a; dir > 0 ? s <= b : s >= b; s += dir * 0.5) if (pitLaneLat(s) - 1.6 >= PIT.wall) return s;
    return a;
  };
  return [cross(PIT.inStart, PIT.inEnd, 1), cross(PIT.outEnd, PIT.outStart, -1)];
}
