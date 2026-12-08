import { DEFAULT_SETUP, type CarSetup } from '../simulation/FormulaVehicle';
import { POINTS, RIVALS } from './teams';

/** Campeonato em andamento (localStorage). */
export interface Championship {
  team: string;
  round: number;                    // índice da próxima etapa (0..5)
  points: Record<string, number>;   // id do piloto ('player' = você)
}

const CHAMP_KEY = 'formula-career-champ-v1';
const SETUP_KEY = 'formula-career-setup-v1';
const TEAM_KEY = 'formula-career-team-v1';

const read = <T,>(key: string): T | null => {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
};
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } };

export const loadChamp = () => read<Championship>(CHAMP_KEY);
export const saveChamp = (c: Championship | null) => (c ? write(CHAMP_KEY, c) : localStorage.removeItem(CHAMP_KEY));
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
  return { ...c, round: c.round + 1, points };
}

export function standings(c: Championship): { id: string; pts: number }[] {
  const ids = new Set(['player', ...RIVALS.map((r) => r.id), ...Object.keys(c.points)]);
  return [...ids].map((id) => ({ id, pts: c.points[id] ?? 0 })).sort((a, b) => b.pts - a.pts);
}
