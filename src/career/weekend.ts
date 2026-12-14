import { DEFAULT_SETUP, type CarSetup } from '../simulation/FormulaVehicle';
import type { SessionResult } from '../game/RaceScene';
import { POINTS, RIVALS } from './teams';
import { rosterWorld } from './roster';
import { markChanged } from './cloud';

/** Uma etapa já corrida, para o histórico do jogador. */
export interface RoundRecord { round: number; quali: number | null; finish: number | null; pts: number }

/** Campeonato em andamento (localStorage). */
export interface Championship {
  team: string;
  round: number;                    // índice da próxima etapa (0..5)
  points: Record<string, number>;   // id do piloto ('player' = você)
  /** Classificação já feita da etapa atual: voltar ao menu não perde o grid, a corrida começa direto. */
  quali?: { round: number; result: SessionResult } | null;
  history?: RoundRecord[];
  updated?: number;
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

/** Pontos pela posição final (1º = 25). Quem não terminou não pontua. */
export function pointsFor(position: number, finished: boolean): number {
  return finished ? POINTS[position - 1] ?? 0 : 0;
}

export function applyRace(c: Championship, order: { id: string; finished: boolean }[]): Championship {
  const points = { ...c.points };
  order.forEach((r, i) => { points[r.id] = (points[r.id] ?? 0) + pointsFor(i + 1, r.finished); });
  const me = order.findIndex((r) => r.id === 'player');
  const q = c.quali && c.quali.round === c.round ? c.quali.result.rows.findIndex((r) => r.id === 'player') : -1;
  const rec: RoundRecord = { round: c.round, quali: q >= 0 ? q + 1 : null, finish: me >= 0 && order[me].finished ? me + 1 : null, pts: me >= 0 ? pointsFor(me + 1, order[me].finished) : 0 };
  return { ...c, round: c.round + 1, points, quali: null, history: [...(c.history ?? []).filter((h) => h.round !== c.round), rec] };
}

export function standings(c: Championship): { id: string; pts: number }[] {
  const w = rosterWorld(); // carreira: só os pilotos da categoria do jogador
  const base = w ? w.drivers.filter((d) => d.cat === w.playerCat).map((d) => d.id) : RIVALS.map((r) => r.id);
  const ids = new Set(['player', ...base, ...(w ? [] : Object.keys(c.points))]);
  return [...ids].map((id) => ({ id, pts: c.points[id] ?? 0 })).sort((a, b) => b.pts - a.pts);
}
