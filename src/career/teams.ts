/** Equipes com as marcas do dono do jogo como patrocinadoras; pilotos fictícios. Os pilotos são bots controlados pelo computador. */
export interface Team {
  id: string;
  name: string;
  tag: string;      // subtítulo no banner
  color: string;
  accent: string;
  rating: number;   // 0..1, desempenho do carro
  /** Patrocinador principal (logo em public/brands). */
  sponsor?: 'falume' | 'v8' | 'million' | 'hallschool' | 'clubedoroi';
  /** Modelo do carro na temporada (cartão da seleção). */
  model: string;
  /** Fundo do cartão da seleção: [claro, escuro]. */
  card: [string, string];
  /** Logo atrás do carro: 'white' = silhueta branca, 'color' = cores originais. */
  logoTone: 'white' | 'color';
  /** Ficha do carro, 0..100. */
  stats: { motor: number; aero: number; freio: number };
}

export interface Rival {
  id: string;
  name: string;
  code: string;     // 3 letras da torre de tempos
  number: number;
  team: string;
  skill: number;    // 0..1
  /** Bandeira (emoji) e cor do capacete no cartão. */
  flag: string;
  helmet: string;
}

export const TEAMS: Team[] = [
  { id: 'fc', name: 'EVO-26', tag: 'FORMULA CAREER', model: 'EVO-26', color: '#172033', accent: '#ffd700', rating: 0.8, sponsor: 'v8',
    card: ['#ffd84a', '#e3a400'], logoTone: 'color', stats: { motor: 82, aero: 80, freio: 78 } },
  { id: 'kestrel', name: 'V8', tag: 'RACING TEAM', model: 'V8-R26', color: '#e8601c', accent: '#d9dadc', rating: 0.95, sponsor: 'v8',
    card: ['#f4f5f7', '#b9bfc8'], logoTone: 'color', stats: { motor: 96, aero: 92, freio: 90 } },
  { id: 'vantor', name: 'FALUME', tag: 'RACING', model: 'FL-07', color: '#3b2fd9', accent: '#e9ecff', rating: 0.9, sponsor: 'falume',
    card: ['#8fe3ff', '#3a9ff0'], logoTone: 'white', stats: { motor: 88, aero: 93, freio: 86 } },
  { id: 'aurum', name: 'E-COMMERCE MILLION', tag: 'MOTORSPORT', model: 'EM-26', color: '#141414', accent: '#c9952c', rating: 0.8, sponsor: 'million',
    card: ['#ecc873', '#b07e22'], logoTone: 'white', stats: { motor: 84, aero: 76, freio: 82 } },
  { id: 'halcyon', name: 'HALL SCHOOL', tag: 'RACING', model: 'HS-03', color: '#0e6f8f', accent: '#c7ced6', rating: 0.72, sponsor: 'hallschool',
    card: ['#d6f4fc', '#86cfe6'], logoTone: 'color', stats: { motor: 74, aero: 72, freio: 76 } },
  { id: 'cinder', name: 'CLUBE DO RØI', tag: 'WORKS', model: 'R-Ø1', color: '#0b0b0d', accent: '#e3c47c', rating: 0.62, sponsor: 'clubedoroi',
    card: ['#ef4a3c', '#9e1019'], logoTone: 'color', stats: { motor: 66, aero: 62, freio: 68 } },
];

export const RIVALS: Rival[] = [
  { id: 'r11', name: 'Yuri Castell', code: 'CAS', number: 44, team: 'fc', skill: 0.64, flag: '🇪🇸', helmet: '#ffd700' },
  { id: 'r12', name: 'Eli Navarro', code: 'NAV', number: 55, team: 'fc', skill: 0.5, flag: '🇦🇷', helmet: '#f4f4f2' },
  { id: 'r3', name: 'Marco Ventura', code: 'VEN', number: 1, team: 'kestrel', skill: 0.95, flag: '🇮🇹', helmet: '#f4f4f2' },
  { id: 'r4', name: 'Kenji Arata', code: 'ARA', number: 22, team: 'kestrel', skill: 0.8, flag: '🇯🇵', helmet: '#c8102e' },
  { id: 'r1', name: 'Rafael Brandt', code: 'BRA', number: 4, team: 'vantor', skill: 0.82, flag: '🇧🇷', helmet: '#ffd400' },
  { id: 'r2', name: 'Theo Lindqvist', code: 'LIN', number: 8, team: 'vantor', skill: 0.7, flag: '🇸🇪', helmet: '#0f8f6f' },
  { id: 'r5', name: 'Léo Duarte', code: 'DUA', number: 16, team: 'aurum', skill: 0.88, flag: '🇵🇹', helmet: '#c9952c' },
  { id: 'r6', name: 'Oskar Halme', code: 'HAL', number: 31, team: 'aurum', skill: 0.66, flag: '🇫🇮', helmet: '#f4f4f2' },
  { id: 'r7', name: 'Iago Ferraz', code: 'FER', number: 11, team: 'halcyon', skill: 0.78, flag: '🇧🇷', helmet: '#1fbf6b' },
  { id: 'r8', name: 'Noah Pereyra', code: 'PER', number: 63, team: 'halcyon', skill: 0.6, flag: '🇺🇾', helmet: '#ff7a00' },
  { id: 'r9', name: 'Bruno Kessler', code: 'KES', number: 7, team: 'cinder', skill: 0.72, flag: '🇩🇪', helmet: '#e3c47c' },
  { id: 'r10', name: 'Dante Moreau', code: 'MOR', number: 19, team: 'cinder', skill: 0.58, flag: '🇫🇷', helmet: '#141414' },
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
