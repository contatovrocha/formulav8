import { DEFAULT_SETUP, type CarSetup } from '../simulation/FormulaVehicle';
import type { SessionResult } from '../game/RaceScene';
import { RIVALS } from './teams';
import { SCORING_V, posPoints, raceScore, scoreRace, type ScoreItem } from './scoring';
import { rosterWorld } from './roster';
import { catStandings } from './world';
import { markChanged } from './cloud';

/** Uma etapa já corrida, para o histórico do jogador. */
export interface RoundRecord { round: number; quali: number | null; finish: number | null; pts: number; items?: ScoreItem[] }

/** Campeonato em andamento (localStorage). */
export interface Championship {
  team: string;
  round: number;                    // índice da próxima etapa (0..5)
  points: Record<string, number>;   // id do piloto ('player' = você)
  /** Classificação já feita da etapa atual: voltar ao menu não perde o grid, a corrida começa direto. */
  quali?: { round: number; result: SessionResult } | null;
  history?: RoundRecord[];
  updated?: number;
  /** versão da pontuação (ver scoring.ts): 2 = todos pontuam, 3 = vitória vale mais que qualquer bônus */
  scoring?: 2 | 3;
  /** Corridas do ano (chegada, largada, volta mais rápida): permitem recalcular os pontos exatos. */
  races?: { round: number; order: { id: string; finished: boolean }[]; grid: string[] | null; fastest: string | null }[];
  /** correção da etapa 1 já aplicada (ver fixes.ts) */
  redo1?: boolean;
}

const CHAMP_KEY = 'formula-career-champ-v1';
const SETUP_KEY = 'formula-career-setup-v1';
const TEAM_KEY = 'formula-career-team-v1';

const read = <T,>(key: string): T | null => {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
};
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); markChanged(); } catch { /* ignore */ } };

export const loadChamp = () => read<Championship>(CHAMP_KEY);
export const saveChamp = (c: Championship | null) => {
  if (c) write(CHAMP_KEY, { ...c, updated: Date.now() });
  else try { localStorage.removeItem(CHAMP_KEY); markChanged(); } catch { /* ignore */ }
};

/** Pede ao navegador para não apagar o armazenamento do jogo sozinho (limpeza automática de espaço). */
export function keepStorage(): void {
  try { void navigator.storage?.persist?.(); } catch { /* ignore */ }
}
export const loadSetup = (): CarSetup => ({ ...DEFAULT_SETUP, ...(read<CarSetup>(SETUP_KEY) ?? {}) });
export const saveSetup = (s: CarSetup) => write(SETUP_KEY, s);
export const loadTeam = () => read<string>(TEAM_KEY) ?? 'fc';
export const saveTeam = (t: string) => write(TEAM_KEY, t);

/** Pontos pela posição final, sem bônus (todos pontuam; abandono = 1). Bônus: scoring.ts. */
export function pointsFor(position: number, finished: boolean): number {
  return posPoints(position, finished);
}

/** Corrida do campeonato: pontos de todos (posição + bônus pela largada `grid` e volta mais rápida). */
export function applyRace(c: Championship, order: { id: string; finished: boolean }[], grid?: string[] | null, fastestId?: string | null): Championship {
  const points = { ...c.points };
  const qGrid = grid ?? (c.quali && c.quali.round === c.round ? c.quali.result.rows.map((r) => r.id) : null);
  const sc = scoreRace(order, qGrid, fastestId);
  order.forEach((r) => { points[r.id] = (points[r.id] ?? 0) + sc[r.id].total; });
  const me = order.findIndex((r) => r.id === 'player');
  const q = qGrid ? qGrid.indexOf('player') : -1;
  const mine = me >= 0 ? sc.player : raceScore(22, false, null);
  const rec: RoundRecord = { round: c.round, quali: q >= 0 ? q + 1 : null, finish: me >= 0 && order[me].finished ? me + 1 : null, pts: mine.total, items: mine.items };
  const races = [...(c.races ?? []).filter((r) => r.round !== c.round), { round: c.round, order: order.map((o) => ({ id: o.id, finished: o.finished })), grid: qGrid, fastest: fastestId ?? null }];
  return { ...c, round: c.round + 1, points, quali: null, scoring: SCORING_V, races, history: [...(c.history ?? []).filter((h) => h.round !== c.round), rec] };
}

export function standings(c: Championship): { id: string; pts: number }[] {
  const w = rosterWorld(); // carreira: só os pilotos da categoria do jogador, com o desempate oficial
  if (w) return catStandings(w, w.playerCat, c.points);
  const ids = new Set(['player', ...RIVALS.map((r) => r.id), ...Object.keys(c.points)]);
  return [...ids].map((id) => ({ id, pts: c.points[id] ?? 0 })).sort((a, b) => b.pts - a.pts);
}
