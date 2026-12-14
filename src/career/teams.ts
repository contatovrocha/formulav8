/**
 * Grid no formato da F1 atual: 11 equipes, 2 carros cada (22). Seis usam as marcas do dono do jogo
 * (EVO-26 incluso); cinco são equipes fictícias originais. Pilotos fictícios, controlados pelo computador.
 * O jogador assume o 2º carro da equipe escolhida.
 *
 * Competitividade calibrada pelas diferenças de ritmo de corrida de gráficos reais (formula1dashboard):
 * - topo: 4 equipes em ~0,6% (≈0,5 s numa volta de 90 s);
 * - pelotão do meio: +1,2% a +2,5%;
 * - fundo: duas equipes a +3,3% / +3,9%, bem menos constantes (picos de 1–3 s entre voltas);
 * - companheiros de equipe: 0,15% a 0,7% de diferença.
 */
export interface Team {
  id: string;
  name: string;
  tag: string;      // subtítulo no banner
  color: string;
  accent: string;
  rating: number;   // 0..1, desempenho do carro (derivado de gap)
  /** Déficit de ritmo do carro em relação ao melhor, em % da volta. */
  gap: number;
  /** Variação de volta para volta (fração do ritmo, ±). Carros de fundo oscilam mais. */
  spread: number;
  /** Patrocinador principal (logo em public/brands). */
  sponsor?: import('../game/brands').BrandId;
  /** Modelo do carro na temporada (cartão da seleção). */
  model: string;
  /** Fundo do cartão da seleção: [claro, escuro]. */
  card: [string, string];
  /** Logo atrás do carro: 'white'/'dark' = silhueta branca/escura, 'color' = cores originais. */
  logoTone: 'white' | 'color' | 'dark';
  /** Ficha do carro, 0..100. */
  stats: { motor: number; aero: number; freio: number };
  /** Logo próprio (equipes da F3/F2/F1 da carreira, public/teams). */
  logo?: string;
}

export interface Rival {
  id: string;
  name: string;
  code: string;     // 3 letras da torre de tempos
  number: number;
  team: string;
  skill: number;    // 0..1 (derivado de gap)
  /** Déficit do piloto para o melhor piloto da equipe, em % da volta. */
  gap: number;
  /** Bandeira (emoji) e cor do capacete no cartão. */
  flag: string;
  helmet: string;
}

/**
 * Ritmo e constância pelos dados reais da temporada 2026 (OpenF1, 23 corridas, voltas limpas sem
 * safety car/box): cada equipe do jogo usa os números da equipe real na mesma posição de ritmo.
 * gap = déficit mediano de ritmo de corrida (% da volta); spread ≈ 1,5 × variação típica de uma volta
 * para a outra. Nenhum nome real entra no jogo. Scripts em project-files/ritmo-2026.
 */
export const TEAMS: Team[] = [
  { id: 'fc', name: 'EVO-26', tag: 'FORMULA V8', model: 'EVO-26', color: '#1e293b', accent: '#ffd700', sponsor: 'v8', gap: 0.48, spread: 0.0043, rating: 0.878,
    card: ['#ffd84a', '#e3a400'], logoTone: 'color', stats: { motor: 92, aero: 93, freio: 95 } },
  { id: 'kestrel', name: 'V8', tag: 'RACING TEAM', model: 'V8-R26', color: '#ff6a00', accent: '#e4e6e9', sponsor: 'v8', gap: 0.0, spread: 0.0037, rating: 1.0,
    card: ['#f4f5f7', '#b9bfc8'], logoTone: 'color', stats: { motor: 97, aero: 95, freio: 93 } },
  { id: 'vantor', name: 'FALUME', tag: 'RACING', model: 'FL-07', color: '#2338ff', accent: '#f2f4ff', sponsor: 'falume', gap: 0.33, spread: 0.0042, rating: 0.956,
    card: ['#8fe3ff', '#3a9ff0'], logoTone: 'white', stats: { motor: 94, aero: 97, freio: 92 } },
  { id: 'ignis', name: 'IGNIS', tag: 'SCUDERIA', model: 'IG-26', color: '#c8102e', accent: '#f4f4f2', sponsor: 'ignis', gap: 0.43, spread: 0.0042, rating: 0.922,
    card: ['#3a3d45', '#121317'], logoTone: 'color', stats: { motor: 96, aero: 92, freio: 94 } },
  { id: 'aurum', name: 'E-COMMERCE MILLION', tag: 'MOTORSPORT', model: 'EM-26', color: '#0c0c0f', accent: '#e3a92f', sponsor: 'million', gap: 1.76, spread: 0.0049, rating: 0.733,
    card: ['#ecc873', '#b07e22'], logoTone: 'white', stats: { motor: 90, aero: 86, freio: 88 } },
  { id: 'nordlys', name: 'NORDLYS', tag: 'GRAND PRIX', model: 'NL-02', color: '#0f7a4f', accent: '#9ef0c8', sponsor: 'nordlys', gap: 1.88, spread: 0.0052, rating: 0.667,
    card: ['#ecfff6', '#a6e3c6'], logoTone: 'dark', stats: { motor: 86, aero: 89, freio: 87 } },
  { id: 'halcyon', name: 'HALL SCHOOL', tag: 'RACING', model: 'HS-03', color: '#0099cc', accent: '#eef2f6', sponsor: 'hallschool', gap: 1.93, spread: 0.0037, rating: 0.6,
    card: ['#d6f4fc', '#86cfe6'], logoTone: 'color', stats: { motor: 85, aero: 86, freio: 84 } },
  { id: 'solaris', name: 'SOLARIS', tag: 'GP', model: 'SX-26', color: '#f4f4f2', accent: '#e10600', sponsor: 'solaris', gap: 2.16, spread: 0.006, rating: 0.533,
    card: ['#ff7448', '#cf3417'], logoTone: 'white', stats: { motor: 87, aero: 82, freio: 83 } },
  { id: 'atlas', name: 'ATLAS', tag: 'MOTORSPORT', model: 'AT-11', color: '#9aa3ad', accent: '#1a3d8f', sponsor: 'atlas', gap: 2.38, spread: 0.0048, rating: 0.444,
    card: ['#3a5fc0', '#142a66'], logoTone: 'white', stats: { motor: 82, aero: 83, freio: 85 } },
  { id: 'cinder', name: 'CLUBE DO RØI', tag: 'WORKS', model: 'R-Ø1', color: '#16161a', accent: '#f2c14e', sponsor: 'clubedoroi', gap: 3.64, spread: 0.0045, rating: 0.267,
    card: ['#ef4a3c', '#9e1019'], logoTone: 'color', stats: { motor: 76, aero: 74, freio: 78 } },
  { id: 'korven', name: 'KORVEN', tag: 'RACING', model: 'KV-01', color: '#0c5d63', accent: '#ffcf33', sponsor: 'korven', gap: 4.1, spread: 0.0051, rating: 0.133,
    card: ['#a07bff', '#5a2fd1'], logoTone: 'white', stats: { motor: 74, aero: 71, freio: 75 } },
];

export const RIVALS: Rival[] = [
  { id: 'r3', name: 'Marco Ventura', code: 'VEN', number: 1, team: 'kestrel', gap: 0.0, skill: 1.0, flag: '🇮🇹', helmet: '#f4f4f2' },
  { id: 'r4', name: 'Kenji Arata', code: 'ARA', number: 22, team: 'kestrel', gap: 0.4, skill: 0.7, flag: '🇯🇵', helmet: '#c8102e' },
  { id: 'r1', name: 'Rafael Brandt', code: 'BRA', number: 4, team: 'vantor', gap: 0.0, skill: 1.0, flag: '🇧🇷', helmet: '#ffd400' },
  { id: 'r2', name: 'Theo Lindqvist', code: 'LIN', number: 8, team: 'vantor', gap: 0.49, skill: 0.8, flag: '🇸🇪', helmet: '#0f8f6f' },
  { id: 'r13', name: 'Matteo Rinaldi', code: 'RIN', number: 16, team: 'ignis', gap: 0.0, skill: 1.0, flag: '🇮🇹', helmet: '#ffd400' },
  { id: 'r14', name: 'Adrien Valcourt', code: 'VAL', number: 33, team: 'ignis', gap: 0.05, skill: 0.87, flag: '🇫🇷', helmet: '#f4f4f2' },
  { id: 'r11', name: 'Yuri Castell', code: 'CAS', number: 44, team: 'fc', gap: 0.0, skill: 1.0, flag: '🇪🇸', helmet: '#ffd700' },
  { id: 'r12', name: 'Eli Navarro', code: 'NAV', number: 55, team: 'fc', gap: 0.14, skill: 0.77, flag: '🇦🇷', helmet: '#f4f4f2' },
  { id: 'r5', name: 'Léo Duarte', code: 'DUA', number: 14, team: 'aurum', gap: 0.0, skill: 1.0, flag: '🇵🇹', helmet: '#c9952c' },
  { id: 'r6', name: 'Oskar Halme', code: 'HAL', number: 31, team: 'aurum', gap: 0.39, skill: 0.67, flag: '🇫🇮', helmet: '#f4f4f2' },
  { id: 'r15', name: 'Magnus Eide', code: 'EID', number: 9, team: 'nordlys', gap: 0.0, skill: 1.0, flag: '🇳🇴', helmet: '#9ef0c8' },
  { id: 'r16', name: 'Callum Reid', code: 'REI', number: 27, team: 'nordlys', gap: 0.06, skill: 0.83, flag: '🇬🇧', helmet: '#141414' },
  { id: 'r7', name: 'Iago Ferraz', code: 'FER', number: 11, team: 'halcyon', gap: 0.0, skill: 1.0, flag: '🇧🇷', helmet: '#1fbf6b' },
  { id: 'r8', name: 'Noah Pereyra', code: 'PER', number: 63, team: 'halcyon', gap: 0.12, skill: 0.73, flag: '🇺🇾', helmet: '#ff7a00' },
  { id: 'r17', name: 'Sebastián Ortega', code: 'ORT', number: 5, team: 'solaris', gap: 0.0, skill: 1.0, flag: '🇲🇽', helmet: '#e10600' },
  { id: 'r18', name: 'Lukas Brenner', code: 'BRE', number: 18, team: 'solaris', gap: 0.22, skill: 0.9, flag: '🇦🇹', helmet: '#f4f4f2' },
  { id: 'r19', name: 'Ethan Cole', code: 'COL', number: 2, team: 'atlas', gap: 0.0, skill: 1.0, flag: '🇺🇸', helmet: '#1a3d8f' },
  { id: 'r20', name: 'Hiro Tanabe', code: 'TAN', number: 20, team: 'atlas', gap: 0.05, skill: 0.6, flag: '🇯🇵', helmet: '#f4f4f2' },
  { id: 'r9', name: 'Bruno Kessler', code: 'KES', number: 7, team: 'cinder', gap: 0.0, skill: 1.0, flag: '🇩🇪', helmet: '#e3c47c' },
  { id: 'r10', name: 'Dante Moreau', code: 'MOR', number: 19, team: 'cinder', gap: 0.75, skill: 0.67, flag: '🇫🇷', helmet: '#141414' },
  { id: 'r21', name: 'Mikael Sorensen', code: 'SOR', number: 23, team: 'korven', gap: 0.0, skill: 1.0, flag: '🇩🇰', helmet: '#ffcf33' },
  { id: 'r22', name: 'Rui Takeda', code: 'TAK', number: 39, team: 'korven', gap: 0.36, skill: 0.53, flag: '🇯🇵', helmet: '#f4f4f2' },
];

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export const teamById = (id: string): Team => TEAMS.find((t) => t.id === id) ?? TEAMS[0];

/** O jogador assume a vaga do 2º piloto da equipe escolhida: grid de 22 carros (11 equipes × 2). */
export function rivalsFor(teamId: string): Rival[] {
  const seat = RIVALS.filter((r) => r.team === teamId)[1];
  return RIVALS.filter((r) => r !== seat);
}

export function codeOf(name: string): string {
  const last = name.trim().split(/\s+/).slice(-1)[0] ?? 'VOC';
  return last.normalize('NFD').replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');
}

/**
 * Fração da velocidade-limite que o bot usa. O ritmo do bot pesa só nas curvas (nas retas entra ~1/4,
 * ver Field.step), então o déficit de volta vira ~1,3× esse valor em ritmo de curva.
 * Melhor piloto do melhor carro: 0,958 no difícil.
 */
export function botPace(rival: Rival, difficulty: Difficulty): number {
  const team = teamById(rival.team);
  return 0.958 - 0.013 * (team.gap + rival.gap) + DIFFICULTY_OFFSET[difficulty];
}

export type Difficulty = 'facil' | 'medio' | 'dificil';
export const DIFFICULTY_OFFSET: Record<Difficulty, number> = { facil: -0.09, medio: -0.04, dificil: 0 };
