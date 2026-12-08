/** Equipes e pilotos 100% fictícios. Os pilotos são bots controlados pelo computador. */
export interface Team {
  id: string;
  name: string;
  tag: string;      // subtítulo no banner
  color: string;
  accent: string;
  rating: number;   // 0..1, desempenho do carro
}

export interface Rival {
  id: string;
  name: string;
  code: string;     // 3 letras da torre de tempos
  number: number;
  team: string;
  skill: number;    // 0..1
}

export const TEAMS: Team[] = [
  { id: 'vantor', name: 'VANTOR', tag: 'RACING', color: '#c8102e', accent: '#f4f4f2', rating: 0.9 },
  { id: 'kestrel', name: 'KESTREL', tag: 'GP', color: '#0b2a6f', accent: '#ffd400', rating: 0.95 },
  { id: 'aurum', name: 'AURUM', tag: 'MOTORSPORT', color: '#f2b705', accent: '#141414', rating: 0.8 },
  { id: 'halcyon', name: 'HALCYON', tag: 'RACING', color: '#0f8f6f', accent: '#e8eaed', rating: 0.72 },
  { id: 'cinder', name: 'CINDER', tag: 'WORKS', color: '#2a2d33', accent: '#ff7a00', rating: 0.62 },
  { id: 'fc', name: 'EVO-26', tag: 'FORMULA CAREER', color: '#1c2540', accent: '#0d0f14', rating: 0.8 },
];

export const RIVALS: Rival[] = [
  { id: 'r1', name: 'Rafael Brandt', code: 'BRA', number: 4, team: 'vantor', skill: 0.82 },
  { id: 'r2', name: 'Theo Lindqvist', code: 'LIN', number: 8, team: 'vantor', skill: 0.7 },
  { id: 'r3', name: 'Marco Ventura', code: 'VEN', number: 1, team: 'kestrel', skill: 0.95 },
  { id: 'r4', name: 'Kenji Arata', code: 'ARA', number: 22, team: 'kestrel', skill: 0.8 },
  { id: 'r5', name: 'Léo Duarte', code: 'DUA', number: 16, team: 'aurum', skill: 0.88 },
  { id: 'r6', name: 'Oskar Halme', code: 'HAL', number: 31, team: 'aurum', skill: 0.66 },
  { id: 'r7', name: 'Iago Ferraz', code: 'FER', number: 11, team: 'halcyon', skill: 0.78 },
  { id: 'r8', name: 'Noah Pereyra', code: 'PER', number: 63, team: 'halcyon', skill: 0.6 },
  { id: 'r9', name: 'Bruno Kessler', code: 'KES', number: 7, team: 'cinder', skill: 0.72 },
  { id: 'r10', name: 'Dante Moreau', code: 'MOR', number: 19, team: 'cinder', skill: 0.58 },
  { id: 'r11', name: 'Yuri Castell', code: 'CAS', number: 44, team: 'fc', skill: 0.64 },
  { id: 'r12', name: 'Eli Navarro', code: 'NAV', number: 55, team: 'fc', skill: 0.5 },
];

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export const teamById = (id: string): Team => TEAMS.find((t) => t.id === id) ?? TEAMS[0];

/** O jogador assume a vaga do 2º piloto da equipe escolhida: grid de 12 carros. */
export function rivalsFor(teamId: string): Rival[] {
  const seat = RIVALS.filter((r) => r.team === teamId)[1];
  return RIVALS.filter((r) => r !== seat);
}

export function codeOf(name: string): string {
  const last = name.trim().split(/\s+/).slice(-1)[0] ?? 'VOC';
  return last.normalize('NFD').replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');
}

/** Fração da velocidade-limite que o bot usa (0.86..0.97), ajustada pela dificuldade. */
export function botPace(rival: Rival, difficulty: Difficulty): number {
  const team = teamById(rival.team);
  const base = 0.86 + 0.055 * team.rating + 0.045 * rival.skill;
  return base + DIFFICULTY_OFFSET[difficulty];
}

export type Difficulty = 'facil' | 'medio' | 'dificil';
export const DIFFICULTY_OFFSET: Record<Difficulty, number> = { facil: -0.09, medio: -0.04, dificil: 0 };
