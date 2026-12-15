/**
 * Pontuação Formula V8 (v3, 15/12): a vitória vale muito mais que qualquer bônus. Quem não venceu
 * nunca passa de quem venceu, e pole + vitória (de ponta a ponta) é a maior pontuação da corrida.
 * Antes (v2) a vitória da pole dava 28 e um P2 vindo de trás chegava a 45.
 *
 * Pontuação Formula V8 (15/12): todo piloto que larga pontua, em todas as categorias (F4 a F1).
 * Pontos pela posição final para o grid inteiro + bônus de desempenho: posições ganhas, remontadas,
 * vitória e pódio vindo de trás, pole e volta mais rápida. Tudo soma no campeonato do ano, nos pontos
 * de carreira e, com isso, nos convites das equipes.
 */

/** Pontos pela posição final (P1..P22). Abandono: 1 ponto por ter largado. */
export const POS_PTS = [50, 32, 26, 22, 19, 17, 15, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 3, 2, 2, 1, 1];
/** Tabela da v2 (só para converter saves antigos). */
export const POS_PTS_V2 = [25, 20, 17, 15, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 2, 2, 1, 1, 1, 1];
/** Versão da pontuação gravada nos saves. */
export const SCORING_V = 3 as const;
export const START_PTS = 1;
/** Posições ganhas (largada → chegada): 1 ponto por posição, até este teto. */
export const GAIN_CAP = 5;
/** Remontada pelo tamanho (vale só a maior faixa). */
export const COMEBACK = [
  { min: 15, pts: 5, label: 'Remontada histórica' },
  { min: 10, pts: 3, label: 'Super remontada' },
  { min: 5, pts: 2, label: 'Remontada' },
] as const;
export const EPIC_WIN = { fromGrid: 11, pts: 3, label: 'Vitória épica' };
export const RECOVERY_WIN = { fromGrid: 4, pts: 2, label: 'Vitória de recuperação' };
export const BACK_PODIUM = { fromGrid: 10, pts: 3, label: 'Pódio de remontada' };
export const POLE = { pts: 5, label: 'Pole position' };
/** Largou na pole e venceu: a maior pontuação possível. */
export const WIRE_WIN = { pts: 15, label: 'Vitória de ponta a ponta' };
export const FASTEST = { pts: 1, label: 'Volta mais rápida' };

export interface ScoreItem { k: 'pos' | 'start' | 'gain' | 'comeback' | 'win' | 'podium' | 'pole' | 'fastest'; label: string; pts: number }
export interface RaceScore { total: number; items: ScoreItem[] }

/** Pontos da posição final (sem bônus). */
export const posPoints = (pos: number, finished: boolean): number => (finished ? POS_PTS[pos - 1] ?? 1 : START_PTS);

/**
 * Pontos de um piloto numa corrida. `pos` e `grid` contam de 1 (grid = posição de largada, null se
 * não se sabe). `fastest` = fez a volta mais rápida da corrida.
 */
export function raceScore(pos: number, finished: boolean, grid: number | null, fastest = false): RaceScore {
  const items: ScoreItem[] = [];
  if (!finished) items.push({ k: 'start', label: 'Largou (abandono)', pts: START_PTS });
  else {
    items.push({ k: 'pos', label: `Chegada P${pos}`, pts: posPoints(pos, true) });
    const gained = grid ? grid - pos : 0;
    if (gained > 0) {
      items.push({ k: 'gain', label: `${gained} ${gained === 1 ? 'posição ganha' : 'posições ganhas'} (P${grid} → P${pos})`, pts: Math.min(GAIN_CAP, gained) });
      const cb = COMEBACK.find((c) => gained >= c.min);
      if (cb) items.push({ k: 'comeback', label: cb.label, pts: cb.pts });
    }
    if (grid === 1 && pos === 1) items.push({ k: 'win', label: `${WIRE_WIN.label} (pole + vitória)`, pts: WIRE_WIN.pts });
    else if (grid && pos === 1 && grid >= EPIC_WIN.fromGrid) items.push({ k: 'win', label: `${EPIC_WIN.label} (largou P${grid})`, pts: EPIC_WIN.pts });
    else if (grid && pos === 1 && grid >= RECOVERY_WIN.fromGrid) items.push({ k: 'win', label: `${RECOVERY_WIN.label} (largou P${grid})`, pts: RECOVERY_WIN.pts });
    else if (grid && pos <= 3 && pos > 1 && grid >= BACK_PODIUM.fromGrid) items.push({ k: 'podium', label: `${BACK_PODIUM.label} (largou P${grid})`, pts: BACK_PODIUM.pts });
  }
  if (grid === 1) items.push({ k: 'pole', label: POLE.label, pts: POLE.pts });
  if (fastest && finished) items.push({ k: 'fastest', label: FASTEST.label, pts: FASTEST.pts });
  return { total: items.reduce((s, i) => s + i.pts, 0), items };
}

/** Pontos de todos de uma corrida (ordem de chegada + grid de largada + quem fez a volta mais rápida). */
export function scoreRace(order: { id: string; finished: boolean }[], grid?: string[] | null, fastestId?: string | null): Record<string, RaceScore> {
  const out: Record<string, RaceScore> = {};
  order.forEach((o, i) => {
    const g = grid ? grid.indexOf(o.id) : -1;
    out[o.id] = raceScore(i + 1, o.finished, g >= 0 ? g + 1 : null, fastestId === o.id);
  });
  return out;
}

/** Etiqueta curta do melhor bônus (para listas): "REMONTADA HISTÓRICA", "POLE"… */
export function bonusTag(s: RaceScore): string {
  const pick = s.items.find((i) => i.k === 'win') ?? s.items.find((i) => i.k === 'comeback') ?? s.items.find((i) => i.k === 'podium') ?? s.items.find((i) => i.k === 'pole') ?? s.items.find((i) => i.k === 'fastest');
  return pick ? pick.label.replace(/ \(.*\)$/, '').toUpperCase() : '';
}

/** Regras em texto, para a tela de classificação. */
export const SCORING_RULES: string[] = [
  `Todo piloto pontua: P1 ${POS_PTS[0]}, P2 ${POS_PTS[1]}, P3 ${POS_PTS[2]}, P4 ${POS_PTS[3]}, P5 ${POS_PTS[4]} … P10 ${POS_PTS[9]} … P15 ${POS_PTS[14]}, P16 4, P17–P18 3, P19–P20 2, P21–P22 1. Abandono: ${START_PTS}.`,
  `Pole + vitória (de ponta a ponta) +${WIRE_WIN.pts}: a maior pontuação da corrida. Pole position +${POLE.pts}.`,
  `Quem vence sempre faz mais pontos que qualquer um que não venceu, mesmo com remontada.`,
  `+1 por posição ganha da largada à chegada (até +${GAIN_CAP}). Remontada: +5 posições = +2 · +10 = +3 (Super) · +15 = +5 (Histórica).`,
  `Vitória largando de P${EPIC_WIN.fromGrid} ou pior +${EPIC_WIN.pts} (épica) · de P${RECOVERY_WIN.fromGrid}–P${EPIC_WIN.fromGrid - 1} +${RECOVERY_WIN.pts}. Pódio largando de P${BACK_PODIUM.fromGrid} ou pior +${BACK_PODIUM.pts}. Volta mais rápida +${FASTEST.pts}.`,
];
