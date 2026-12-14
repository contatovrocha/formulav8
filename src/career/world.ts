/**
 * Carreira de 4 categorias (F4 → F3 → F2 → F1) com acesso e rebaixamento, no estilo dos campeonatos
 * de pontos corridos: ao fim do ano sobem os primeiros e descem os últimos de cada categoria.
 *
 * - Ao criar a carreira nasce um "mundo" fixo: 87 pilotos fictícios (22 por categoria, menos a vaga
 *   do jogador) com idade, país e força (0..100), e a força do carro de cada equipe em cada categoria.
 *   Fica salvo no navegador; nada é sorteado de novo ao abrir uma tela.
 * - A categoria do jogador é corrida de verdade na pista (a força do piloto e do carro vira o ritmo
 *   físico do rival). As outras três são simuladas por etapa, com a mesma força: carro + piloto + sorte.
 * - Fim do ano: F4↔F3 trocam 6, F3↔F2 trocam 4, F2↔F1 trocam 2. Pilotos envelhecem, evoluem ou caem,
 *   os mais velhos se aposentam (entra um estreante), há troca de equipe e os carros mudam um pouco.
 *
 * Nenhum nome real: os 22 pilotos da F1 são os do jogo (com foto); os demais são gerados.
 */
import { personaFor } from '../simulation/ai/persona';
import { RIVALS, TEAMS, POINTS, type Rival } from './teams';
import type { RacingCategory } from './types';
import { markChanged } from './cloud';

export const CATS: RacingCategory[] = ['F4', 'F3', 'F2', 'F1'];
/** Etapas por temporada (pedido do Victor). */
export const ROUNDS: Record<RacingCategory, number> = { F4: 6, F3: 6, F2: 8, F1: 10 };
/** Quantos sobem da categoria de baixo (= quantos descem da de cima), pela pontuação do ano. */
export const SWAP: Record<'F4' | 'F3' | 'F2', number> = { F4: 6, F3: 4, F2: 2 };
/** Faixa de força dos carros: F4/F3/F2 são quase iguais (carro único), a F1 varia muito por equipe. */
const CAR_SPREAD: Record<RacingCategory, number> = { F4: 1.4, F3: 1.7, F2: 2.1, F1: 4.1 };
/** Força média ao gerar pilotos novos em cada categoria. */
const RATING_BASE: Record<RacingCategory, [number, number]> = { F4: [52, 74], F3: [62, 81], F2: [70, 86], F1: [80, 93] };

export interface WDriver {
  id: string;
  name: string;
  code: string;
  number: number;
  country: string;   // código das bandeiras em public/flags
  helmet: string;
  age: number;
  rating: number;    // 0..100
  cat: RacingCategory;
  team: string;
  titles: number;
  photo?: boolean;   // tem foto (os 22 originais)
}

export interface SimRace { round: number; order: { id: string; finished: boolean }[]; grid?: string[] }

/** Números do ano em curso (todas as categorias): posições ganhas, vitórias, pódios. */
export interface SeasonStats {
  gained: Record<string, number>;
  wins: Record<string, number>;
  podiums: Record<string, number>;
  teamPodiums: Record<RacingCategory, Record<string, number>>;
  /** dinheiro que o jogador ganhou no ano (R$) */
  earned: number;
}
export interface Award { cat: RacingCategory; kind: 'campeao' | 'posicoes' | 'podios'; who: string; value: number; mine: boolean; note?: string }
export interface Offer { team: string; cat: RacingCategory; salary: number; why: string }
export interface PlayerSeason {
  year: number; cat: RacingCategory; team: string; pos: number; pts: number; wins: number; podiums: number; gained: number;
  earned: number; to: RacingCategory; via: 'zona' | 'convite' | 'fica'; toTeam?: string;
}

export interface CatState {
  /** Força do carro de cada equipe nesta categoria (0..100). */
  cars: Record<string, number>;
  /** Pontos do ano (só das categorias simuladas; a do jogador fica no Championship). */
  points: Record<string, number>;
  /** Etapas já disputadas no ano. */
  done: number;
  /** Últimas corridas simuladas (a tela de fim de corrida mostra as novas). */
  races: SimRace[];
}

export interface Move { id: string; name: string; from: RacingCategory; to: RacingCategory; via?: 'convite' }

export interface SeasonLog {
  year: number;
  champions: Partial<Record<RacingCategory, string>>; // nome do campeão
  moves: Move[];
  retired: string[];
  player: { cat: RacingCategory; pos: number; to: RacingCategory };
  awards?: Award[];
  /** equipe campeã de cada categoria (pontos dos 2 pilotos) */
  teamChamp?: Partial<Record<RacingCategory, string>>;
  /** convites que o jogador recebeu */
  offers?: Offer[];
}

export interface CareerWorld {
  v: 1;
  seed: number;
  year: number;
  playerCat: RacingCategory;
  /** Equipe do jogador (a vaga dele na categoria). */
  playerTeam: string;
  drivers: WDriver[];
  cats: Record<RacingCategory, CatState>;
  log: SeasonLog[];
  /** Conta do jogador (R$). */
  money?: number;
  /** Pontos de carreira somados ano a ano (pesados pela categoria + bônus de acesso), pilotos e equipes. */
  careerPts?: Record<string, number>;
  teamPts?: Record<string, number>;
  stats?: SeasonStats;
  /** Convites abertos do fim do ano (valem até a 1ª corrida da temporada nova). */
  offers?: Offer[];
  /** Jornada do jogador, temporada por temporada. */
  history?: PlayerSeason[];
}

// ---------------------------------------------------------------------------------- dinheiro e pontos de carreira
/** Prêmio ao vencedor de uma corrida (R$); os outros levam a fração dos pontos. */
export const RACE_WIN: Record<RacingCategory, number> = { F4: 300_000, F3: 800_000, F2: 2_000_000, F1: 8_000_000 };
/** Cachê por largar (R$), mesmo abandonando. */
export const RACE_FEE: Record<RacingCategory, number> = { F4: 50_000, F3: 120_000, F2: 300_000, F1: 1_200_000 };
export const PRIZE: Record<'campeao' | 'posicoes' | 'podios', Record<RacingCategory, number>> = {
  campeao: { F4: 2_000_000, F3: 5_000_000, F2: 12_000_000, F1: 50_000_000 },
  posicoes: { F4: 500_000, F3: 1_200_000, F2: 3_000_000, F1: 10_000_000 },
  podios: { F4: 1_000_000, F3: 2_500_000, F2: 6_000_000, F1: 25_000_000 }, // da equipe; o jogador leva 10%
};
/** Luvas por assinar com uma equipe (R$). */
export const SIGNING: Record<RacingCategory, number> = { F4: 300_000, F3: 1_500_000, F2: 4_000_000, F1: 15_000_000 };
/** Pontos de carreira: peso dos pontos do ano por categoria e bônus por subir para ela. */
export const CAREER_WEIGHT: Record<RacingCategory, number> = { F4: 1, F3: 1.5, F2: 2, F1: 3 };
export const PROMO_BONUS: Record<RacingCategory, number> = { F4: 0, F3: 50, F2: 100, F1: 200 };

export function racePrize(cat: RacingCategory, pos: number, finished: boolean): number {
  return RACE_FEE[cat] + (finished ? Math.round((RACE_WIN[cat] * (POINTS[pos - 1] ?? 0)) / 25) : 0);
}

export function brl(v: number): string {
  if (!v) return 'R$ 0';
  const a = Math.abs(v);
  const s = a >= 1e6 ? `R$ ${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1).replace('.', ',').replace(/,0$/, '')} mi` : `R$ ${Math.round(a / 1000)} mil`;
  return v < 0 ? `−${s}` : s;
}

const emptyStats = (): SeasonStats => ({ gained: {}, wins: {}, podiums: {}, teamPodiums: { F4: {}, F3: {}, F2: {}, F1: {} }, earned: 0 });
/** Preenche os campos novos em carreiras criadas antes deles (nada se perde). */
export function withExtras(w: CareerWorld): CareerWorld {
  w.money ??= 0; w.careerPts ??= {}; w.teamPts ??= {}; w.stats ??= emptyStats(); w.offers ??= []; w.history ??= [];
  return w;
}

/** Equipe de um piloto (o jogador: a equipe dele). */
const teamOf = (w: CareerWorld, id: string) => (id === 'player' ? w.playerTeam : w.drivers.find((d) => d.id === id)?.team ?? '');

/** Soma posições ganhas, vitórias e pódios (pilotos e equipes) de uma corrida. */
function recordRace(w: CareerWorld, cat: RacingCategory, order: SimRace['order'], grid?: string[]) {
  const st = withExtras(w).stats!;
  order.forEach((o, i) => {
    if (!o.finished) return;
    if (grid) { const g = grid.indexOf(o.id); if (g >= 0) st.gained[o.id] = (st.gained[o.id] ?? 0) + Math.max(0, g - i); }
    if (i === 0) st.wins[o.id] = (st.wins[o.id] ?? 0) + 1;
    if (i < 3) {
      st.podiums[o.id] = (st.podiums[o.id] ?? 0) + 1;
      const t = teamOf(w, o.id);
      st.teamPodiums[cat][t] = (st.teamPodiums[cat][t] ?? 0) + 1;
    }
  });
}

/** Corrida do jogador: números do ano e o prêmio em dinheiro. Convites que sobraram expiram. */
export function recordPlayerRace(w0: CareerWorld, order: SimRace['order'], grid: string[]): { world: CareerWorld; prize: number } {
  const w = withExtras(structuredClone(w0));
  recordRace(w, w.playerCat, order, grid);
  const i = order.findIndex((o) => o.id === 'player');
  const prize = i >= 0 ? racePrize(w.playerCat, i + 1, order[i].finished) : 0;
  w.money! += prize; w.stats!.earned += prize; w.offers = [];
  return { world: w, prize };
}

/** Classificação de equipes do ano: soma dos pontos dos pilotos de cada equipe. */
export function teamStandings(w: CareerWorld, cat: RacingCategory, playerPoints?: Record<string, number>): { id: string; pts: number; podiums: number }[] {
  const m: Record<string, number> = {};
  for (const s of catStandings(w, cat, playerPoints)) { const t = teamOf(w, s.id); m[t] = (m[t] ?? 0) + s.pts; }
  const pod = w.stats?.teamPodiums[cat] ?? {};
  return TEAMS.map((t) => ({ id: t.id, pts: m[t.id] ?? 0, podiums: pod[t.id] ?? 0 })).sort((a, b) => b.pts - a.pts || b.podiums - a.podiums);
}

// ---------------------------------------------------------------------------------- sorteio fixo
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) => { const u = Math.max(1e-9, r()); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length) % a.length];
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------------------------- nomes
const FIRST: Record<string, string[]> = {
  br: ['Caio', 'Davi', 'Enzo', 'Gael', 'Heitor', 'Igor', 'Luan', 'Murilo', 'Otávio', 'Pietro', 'Ravi', 'Thales', 'Vicente', 'Yan'],
  it: ['Alessio', 'Dario', 'Elia', 'Fabio', 'Giulio', 'Lorenzo', 'Nicolò', 'Pietro', 'Tommaso'],
  jp: ['Daiki', 'Haruto', 'Kaito', 'Ren', 'Riku', 'Sota', 'Yuto'],
  se: ['Axel', 'Elias', 'Hugo', 'Linus', 'Viktor'],
  fr: ['Bastien', 'Clément', 'Hugo', 'Louis', 'Mathis', 'Noé', 'Raphaël'],
  es: ['Álvaro', 'Íker', 'Mateo', 'Pablo', 'Unai'],
  ar: ['Franco', 'Joaquín', 'Santino', 'Thiago'],
  pt: ['Afonso', 'Duarte', 'Gonçalo', 'Tomás'],
  fi: ['Aatu', 'Eetu', 'Onni', 'Väinö'],
  no: ['Eirik', 'Sindre', 'Vegard'],
  gb: ['Alfie', 'Archie', 'Finley', 'Harvey', 'Oscar', 'Rory'],
  uy: ['Bautista', 'Facundo', 'Valentín'],
  mx: ['Emiliano', 'Iker', 'Rodrigo', 'Santiago'],
  at: ['Felix', 'Jakob', 'Moritz'],
  us: ['Brody', 'Carter', 'Colton', 'Logan', 'Tyler'],
  de: ['Ben', 'Finn', 'Jonas', 'Leon', 'Niklas'],
  dk: ['Anton', 'Magnus', 'Oliver'],
  ca: ['Liam', 'Nathan', 'Owen'],
  ae: ['Hamdan', 'Rashid', 'Zayed'],
  sg: ['Ethan', 'Jun Wei', 'Marcus'],
};
const LAST: Record<string, string[]> = {
  br: ['Amaral', 'Bastos', 'Correia', 'Damasceno', 'Fontana', 'Guimarães', 'Lacerda', 'Moretti', 'Nogueira', 'Prado', 'Queiroz', 'Rezende', 'Siqueira', 'Teixeira', 'Valadares'],
  it: ['Barone', 'Caruso', 'De Santis', 'Ferraro', 'Galli', 'Lombardi', 'Marchetti', 'Russo', 'Serra'],
  jp: ['Fujiwara', 'Hayashi', 'Kimura', 'Mori', 'Nakano', 'Ogawa', 'Sakai'],
  se: ['Ahlgren', 'Berglund', 'Holm', 'Nyström', 'Wikström'],
  fr: ['Aubert', 'Bonnet', 'Chevalier', 'Fabre', 'Leroux', 'Marchand', 'Roussel'],
  es: ['Cabrera', 'Ibarra', 'Molina', 'Vidal', 'Zamora'],
  ar: ['Acosta', 'Benítez', 'Ledesma', 'Sosa'],
  pt: ['Antunes', 'Carvalho', 'Pinheiro', 'Valente'],
  fi: ['Heikkinen', 'Kallio', 'Laine', 'Salonen'],
  no: ['Berg', 'Dahl', 'Lund'],
  gb: ['Ashford', 'Blake', 'Fletcher', 'Hughes', 'Marsh', 'Whitaker'],
  uy: ['Cardozo', 'Olivera', 'Rocha'],
  mx: ['Arriaga', 'Castañeda', 'Lozano', 'Treviño'],
  at: ['Gruber', 'Huber', 'Wimmer'],
  us: ['Bennett', 'Carver', 'Dawson', 'Hayes', 'Whitman'],
  de: ['Albrecht', 'Hoffmann', 'Kraus', 'Seidel', 'Winter'],
  dk: ['Holst', 'Kjær', 'Lindholm'],
  ca: ['Bouchard', 'Lacroix', 'Tremblay'],
  ae: ['Al Mazrouei', 'Al Suwaidi'],
  sg: ['Lim', 'Tan', 'Ong'],
};
const COUNTRY_W: [string, number][] = [['br', 6], ['it', 3], ['gb', 3], ['fr', 3], ['de', 2], ['jp', 2], ['es', 2], ['us', 2], ['ar', 1], ['pt', 1], ['mx', 1], ['se', 1], ['fi', 1], ['no', 1], ['dk', 1], ['at', 1], ['uy', 1], ['ca', 1], ['ae', 0.5], ['sg', 0.5]];
const HELMETS = ['#f4f4f2', '#ffd400', '#c8102e', '#1fbf6b', '#ff7a00', '#2338ff', '#141414', '#0f8f6f', '#e10600', '#9ef0c8', '#a07bff', '#3a9ff0'];

function country(r: () => number): string {
  const tot = COUNTRY_W.reduce((s, x) => s + x[1], 0);
  let k = r() * tot;
  for (const [c, w] of COUNTRY_W) { k -= w; if (k <= 0) return c; }
  return 'br';
}

export function codeFrom(name: string): string {
  const last = name.trim().split(/\s+/).slice(-1)[0] ?? 'XXX';
  return last.normalize('NFD').replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');
}

function newDriver(r: () => number, id: string, cat: RacingCategory, used: Set<string>, numbers: Set<number>, rookie = false): WDriver {
  let name = '';
  let c = 'br';
  // nomes variados: evita repetir nome completo, e primeiro nome ou sobrenome já usados
  const parts = [...used].flatMap((n) => [n.split(' ')[0], n.split(' ').slice(1).join(' ')]);
  for (let k = 0; k < 60; k++) {
    c = country(r);
    const f = pick(r, FIRST[c]), l = pick(r, LAST[c]);
    name = `${f} ${l}`;
    if (!used.has(name) && (k > 40 || (!parts.includes(f) && !parts.includes(l)))) break;
  }
  used.add(name);
  let number = 2 + Math.floor(r() * 97);
  while (numbers.has(number)) number = 2 + ((number + 7) % 97);
  numbers.add(number);
  const [lo, hi] = RATING_BASE[cat];
  const age = rookie ? 16 + Math.floor(r() * 3) : cat === 'F4' ? 16 + Math.floor(r() * 4) : cat === 'F3' ? 18 + Math.floor(r() * 4) : cat === 'F2' ? 19 + Math.floor(r() * 6) : 21 + Math.floor(r() * 14);
  const rating = rookie ? lo - 4 + r() * (hi - lo) * 0.7 : lo + r() * (hi - lo);
  return { id, name, code: codeFrom(name), number, country: c, helmet: pick(r, HELMETS), age, rating: Math.round(rating * 10) / 10, cat, team: '', titles: 0 };
}

/** País dos 22 pilotos originais (iguais às fotos). */
const ORIG_COUNTRY: Record<string, string> = {
  r3: 'it', r4: 'jp', r1: 'br', r2: 'se', r13: 'it', r14: 'fr', r11: 'es', r12: 'ar', r5: 'pt', r6: 'fi',
  r15: 'no', r16: 'gb', r7: 'br', r8: 'uy', r17: 'mx', r18: 'at', r19: 'us', r20: 'jp', r9: 'de', r10: 'fr', r21: 'dk', r22: 'jp',
};

function fromRival(r: Rival, rand: () => number): WDriver {
  // força pela diferença para o companheiro (0..0,75%) e pelo nível da equipe: 80..93
  const team = TEAMS.find((t) => t.id === r.team)!;
  const rating = 92.5 - r.gap * 6 - team.gap * 1.2 + gauss(rand) * 0.8;
  return { id: r.id, name: r.name, code: r.code, number: r.number, country: ORIG_COUNTRY[r.id] ?? 'br', helmet: r.helmet, age: 22 + Math.floor(rand() * 13), rating: Math.round(clamp(rating, 78, 95) * 10) / 10, cat: 'F1', team: r.team, titles: 0, photo: true };
}

// ---------------------------------------------------------------------------------- criação
export function createWorld(playerTeam: string, playerCat: RacingCategory = 'F4', seed = Math.floor(Math.random() * 2 ** 31)): CareerWorld {
  const r = rng(seed);
  const drivers: WDriver[] = RIVALS.map((x) => fromRival(x, r));
  const used = new Set(drivers.map((d) => d.name));
  const numbers: Record<RacingCategory, Set<number>> = { F4: new Set(), F3: new Set(), F2: new Set(), F1: new Set(drivers.map((d) => d.number)) };
  let n = 0;
  for (const cat of CATS) {
    if (cat === 'F1') continue;
    for (let k = 0; k < 22; k++) drivers.push(newDriver(r, `w${++n}`, cat, used, numbers[cat]));
  }
  const cats = {} as Record<RacingCategory, CatState>;
  for (const cat of CATS) {
    const cars: Record<string, number> = {};
    for (const t of TEAMS) {
      // F1: igual ao jogo (gap real das equipes). Abaixo: ordem sorteada, faixa estreita.
      cars[t.id] = cat === 'F1' ? 100 - t.gap * 8 : 100 - r() * CAR_SPREAD[cat] * 8;
    }
    cats[cat] = { cars, points: {}, done: 0, races: [] };
  }
  const w: CareerWorld = { v: 1, seed, year: 2027, playerCat, playerTeam, drivers, cats, log: [] };
  // assentos: F1 mantém as duplas originais; nas outras, melhores pilotos nos melhores carros (com sorte)
  for (const cat of CATS) if (cat !== 'F1') seat(w, cat, drivers.filter((d) => d.cat === cat), r);
  // a vaga do jogador: um piloto da equipe dele na categoria dele troca de lugar com alguém de fora
  makeRoomForPlayer(w, playerTeam, r);
  uniqueCodes(w);
  return w;
}

/** Pilotos de uma categoria sem o jogador. */
export const catDrivers = (w: CareerWorld, cat: RacingCategory) => w.drivers.filter((d) => d.cat === cat);

/** Na categoria do jogador são 21 pilotos + ele. Se a equipe dele tem 2, o pior deles vai para a vaga livre. */
function makeRoomForPlayer(w: CareerWorld, team: string, r: () => number) {
  const cat = w.playerCat;
  const list = catDrivers(w, cat);
  if (list.length === 22) {
    // sobra um: sai o mais fraco da equipe do jogador para a categoria de baixo... ou de cima (F4: sai para a reserva)
    const mates = list.filter((d) => d.team === team).sort((a, b) => a.rating - b.rating);
    const out = mates[0] ?? list[0];
    w.drivers = w.drivers.filter((d) => d !== out);
  }
  const mates = catDrivers(w, cat).filter((d) => d.team === team);
  if (mates.length >= 2) {
    // a equipe dele tem 2: o pior vai para a equipe que ficou com 1 só
    const counts = teamCounts(catDrivers(w, cat));
    const free = TEAMS.map((t) => t.id).filter((id) => id !== team && (counts[id] ?? 0) < 2);
    mates.sort((a, b) => a.rating - b.rating)[0].team = free[Math.floor(r() * free.length)] ?? free[0];
  }
}

const teamCounts = (list: WDriver[]) => list.reduce<Record<string, number>>((m, d) => { m[d.team] = (m[d.team] ?? 0) + 1; return m; }, {});

/** Distribui pilotos sem equipe nas vagas livres: os mais fortes (com um pouco de sorte) nos melhores carros. */
function seat(w: CareerWorld, cat: RacingCategory, free: WDriver[], r: () => number, reserved: Record<string, number> = {}) {
  const st = w.cats[cat];
  const counts: Record<string, number> = { ...reserved };
  for (const d of catDrivers(w, cat)) if (d.team && !free.includes(d)) counts[d.team] = (counts[d.team] ?? 0) + 1;
  const seats: string[] = [];
  for (const t of [...TEAMS].sort((a, b) => st.cars[b.id] - st.cars[a.id])) for (let k = counts[t.id] ?? 0; k < 2; k++) seats.push(t.id);
  const order = [...free].sort((a, b) => b.rating + gauss(r) * 3 - (a.rating + gauss(r) * 3));
  order.forEach((d, i) => { d.team = seats[i] ?? seats[seats.length - 1] ?? TEAMS[0].id; d.cat = cat; });
}

// ---------------------------------------------------------------------------------- ritmo na pista
/**
 * Déficit de ritmo (% da volta) do carro e do piloto, para o rival físico na categoria do jogador.
 * Carro: em relação ao melhor carro da categoria. Piloto: em relação a uma força 95 (absoluta), então
 * a F4 é mais lenta que a F1 e um piloto forte continua forte quando muda de categoria.
 */
export function paceGaps(w: CareerWorld, d: WDriver): { teamGap: number; driverGap: number } {
  const st = w.cats[d.cat];
  const best = Math.max(...Object.values(st.cars));
  return { teamGap: Math.max(0, (best - (st.cars[d.team] ?? best)) / 8), driverGap: Math.max(0, (95 - d.rating) * 0.06) };
}

// ---------------------------------------------------------------------------------- simulação
/** Uma corrida simulada: força do carro + força do piloto + sorte; carros piores quebram mais. */
export function simulateRace(w: CareerWorld, cat: RacingCategory, round: number): SimRace {
  const r = rng(w.seed ^ (w.year * 7919 + round * 131 + CATS.indexOf(cat) * 17));
  const st = w.cats[cat];
  const scored = catDrivers(w, cat).map((d) => {
    const car = st.cars[d.team] ?? 90;
    // o mesmo estilo que o piloto tem na pista (persona.ts): largada, ataque, constância, erros e pneu
    const pe = personaFor(d.id, d.age, d.rating);
    // largada: quem arrisca ganha ou perde mais posições; ataque: agressivo ganha posição mas bate mais
    const start = gauss(r) * (0.6 + 1.2 * pe.startAggr);
    const attack = (pe.aggression - 0.5) * 1.2;
    // erro de pilotagem (saída de pista, rodada): custa tempo; às vezes acaba a corrida
    const mistake = r() < pe.errorRate * 60 * 8 ? -(1.5 + r() * 3) : 0;
    const tyre = (1 - pe.tyreWear) * 12;
    const dnf = r() < 0.03 + (100 - car) * 0.002 + (90 - Math.min(90, d.rating)) * 0.0008 + 0.012 * pe.aggression + (mistake < -3.5 ? 0.08 : 0);
    return { id: d.id, s: car * 0.5 + d.rating * 0.5 + gauss(r) * 2.2 * pe.consistency + start + attack + mistake + tyre, dnf };
  });
  scored.sort((a, b) => (a.dnf === b.dnf ? b.s - a.s : a.dnf ? 1 : -1));
  // grid: a mesma força com outra sorte (a classificação)
  const grid = [...scored].map((x) => ({ id: x.id, q: x.s + gauss(r) * 2 })).sort((a, b) => b.q - a.q).map((x) => x.id);
  return { round, order: scored.map((x) => ({ id: x.id, finished: !x.dnf })), grid };
}

function addPoints(points: Record<string, number>, order: SimRace['order']) {
  order.forEach((o, i) => { if (o.finished) points[o.id] = (points[o.id] ?? 0) + (POINTS[i] ?? 0); else points[o.id] = points[o.id] ?? 0; });
}

/**
 * O jogador terminou a etapa `playerDone` (1..N) da categoria dele: as outras categorias andam na
 * mesma proporção do ano (F1 com 10 etapas corre ~1,7 por etapa da F4). Retorna as corridas novas.
 */
export function advanceOthers(w: CareerWorld, playerDone: number): { world: CareerWorld; fresh: Partial<Record<RacingCategory, SimRace[]>> } {
  const next: CareerWorld = withExtras(structuredClone(w));
  const fresh: Partial<Record<RacingCategory, SimRace[]>> = {};
  const N = ROUNDS[next.playerCat];
  for (const cat of CATS) {
    if (cat === next.playerCat) { next.cats[cat].done = playerDone; continue; }
    const st = next.cats[cat];
    const target = Math.min(ROUNDS[cat], Math.floor((playerDone * ROUNDS[cat]) / N));
    while (st.done < target) {
      const race = simulateRace(next, cat, st.done);
      addPoints(st.points, race.order);
      recordRace(next, cat, race.order, race.grid);
      st.races = [...st.races, race].slice(-3);
      (fresh[cat] ??= []).push(race);
      st.done++;
    }
  }
  return { world: next, fresh };
}

/** Classificação do ano de uma categoria. Na do jogador, `playerPoints` são os pontos do campeonato físico. */
export function catStandings(w: CareerWorld, cat: RacingCategory, playerPoints?: Record<string, number>): { id: string; pts: number }[] {
  const pts = cat === w.playerCat && playerPoints ? playerPoints : w.cats[cat].points;
  const ids = catDrivers(w, cat).map((d) => d.id);
  if (cat === w.playerCat) ids.push('player');
  // desempate: força do piloto (proxy de melhores resultados)
  const rating = (id: string) => w.drivers.find((d) => d.id === id)?.rating ?? 0;
  return ids.map((id) => ({ id, pts: pts[id] ?? 0 })).sort((a, b) => b.pts - a.pts || rating(b.id) - rating(a.id));
}

/** Zona de cada posição: sobe, desce ou fica. */
export function zoneOf(cat: RacingCategory, pos: number, total = 22): 'up' | 'down' | null {
  const up = cat === 'F1' ? 0 : SWAP[cat as 'F4' | 'F3' | 'F2'];
  const below = CATS[CATS.indexOf(cat) - 1] as 'F4' | 'F3' | 'F2' | undefined;
  const down = below ? SWAP[below] : 0;
  if (pos <= up) return 'up';
  if (pos > total - down) return 'down';
  return null;
}

// ---------------------------------------------------------------------------------- fim do ano
/**
 * Fecha a temporada: termina as categorias simuladas, aplica acesso/rebaixamento (o jogador também),
 * evolução dos pilotos, aposentadorias, trocas de equipe e carros novos. Pontos zerados.
 */
export function closeSeason(w0: CareerWorld, playerPoints: Record<string, number>, playerTeam: string): { world: CareerWorld; log: SeasonLog } {
  let w: CareerWorld = advanceOthers(w0, ROUNDS[w0.playerCat]).world;
  w = withExtras(structuredClone(w));
  const stats = w.stats!;
  const r = rng(w.seed ^ (w.year * 104729));
  const table = Object.fromEntries(CATS.map((c) => [c, catStandings(w, c, playerPoints)])) as Record<RacingCategory, { id: string; pts: number }[]>;
  const nameOf = (id: string) => (id === 'player' ? 'Você' : w.drivers.find((d) => d.id === id)?.name ?? id);

  const champions: SeasonLog['champions'] = {};
  for (const c of CATS) {
    const top = table[c][0]?.id;
    if (!top) continue;
    champions[c] = nameOf(top);
    const d = w.drivers.find((x) => x.id === top);
    if (d) d.titles++;
  }

  // prêmios do ano: campeão, quem mais ganhou posições, equipe com mais pódios
  const awards: Award[] = [];
  const teamChamp: SeasonLog['teamChamp'] = {};
  const tName = (id: string) => TEAMS.find((t) => t.id === id)?.name ?? id;
  for (const c of CATS) {
    const top = table[c][0];
    if (top) awards.push({ cat: c, kind: 'campeao', who: nameOf(top.id), value: PRIZE.campeao[c], mine: top.id === 'player' });
    const g = table[c].map((s) => ({ id: s.id, n: stats.gained[s.id] ?? 0 })).sort((a, b) => b.n - a.n)[0];
    if (g && g.n > 0) awards.push({ cat: c, kind: 'posicoes', who: nameOf(g.id), value: PRIZE.posicoes[c], mine: g.id === 'player', note: `${g.n} posições` });
    const ts = teamStandings(w, c, playerPoints);
    teamChamp[c] = tName(ts[0].id);
    const tp = [...ts].sort((a, b) => b.podiums - a.podiums)[0];
    if (tp && tp.podiums > 0) {
      const mine = c === w.playerCat && tp.id === playerTeam;
      awards.push({ cat: c, kind: 'podios', who: tName(tp.id), value: PRIZE.podios[c], mine, note: `${tp.podiums} pódios${mine ? ' · você leva 10%' : ''}` });
    }
  }
  const myPrize = awards.filter((a) => a.mine).reduce((s, a) => s + (a.kind === 'podios' ? a.value * 0.1 : a.value), 0);
  w.money! += myPrize; stats.earned += myPrize;

  // pontos de carreira: pontos do ano × peso da categoria (pilotos e equipes), somando com os anos anteriores
  const cp = w.careerPts!, tp = w.teamPts!;
  for (const c of CATS) {
    for (const s of table[c]) cp[s.id] = Math.round((cp[s.id] ?? 0) + s.pts * CAREER_WEIGHT[c]);
    for (const t of teamStandings(w, c, playerPoints)) tp[t.id] = Math.round((tp[t.id] ?? 0) + t.pts * CAREER_WEIGHT[c]);
  }

  // acesso e rebaixamento
  const moves: Move[] = [];
  const newCat: Record<string, RacingCategory> = {};
  for (let k = 0; k < 3; k++) {
    const lo = CATS[k], hi = CATS[k + 1];
    const n = SWAP[lo as 'F4' | 'F3' | 'F2'];
    for (const s of table[lo].slice(0, n)) { newCat[s.id] = hi; moves.push({ id: s.id, name: nameOf(s.id), from: lo, to: hi }); }
    for (const s of table[hi].slice(-n)) { newCat[s.id] = lo; moves.push({ id: s.id, name: nameOf(s.id), from: hi, to: lo }); }
  }
  // convites para a IA: o campeão da F4 ou da F3 que se destaca pode pular uma categoria
  for (const [lo, hop] of [['F4', 'F2'], ['F3', 'F1']] as const) {
    const champ = table[lo][0];
    const d = w.drivers.find((x) => x.id === champ?.id);
    if (!d || r() > 0.2 + Math.max(0, d.rating - 75) * 0.02) continue;
    const mid = CATS[CATS.indexOf(hop) - 1];
    const out = [...table[hop]].reverse().find((s) => !newCat[s.id] && s.id !== 'player');
    if (!out) continue;
    newCat[d.id] = hop; newCat[out.id] = mid;
    const m = moves.find((x) => x.id === d.id); if (m) { m.to = hop; m.via = 'convite'; }
    moves.push({ id: out.id, name: nameOf(out.id), from: hop, to: mid, via: 'convite' });
  }
  const playerPos = table[w.playerCat].findIndex((s) => s.id === 'player') + 1;
  const playerTo = newCat.player ?? w.playerCat;
  // bônus de acesso nos pontos de carreira
  for (const [id, c] of Object.entries(newCat)) {
    const from = id === 'player' ? w.playerCat : w.drivers.find((d) => d.id === id)?.cat;
    if (from && CATS.indexOf(c) > CATS.indexOf(from)) cp[id] = (cp[id] ?? 0) + CATS.slice(CATS.indexOf(from) + 1, CATS.indexOf(c) + 1).reduce((s, x) => s + PROMO_BONUS[x], 0);
  }
  const mySeason: PlayerSeason = {
    year: w.year, cat: w.playerCat, team: playerTeam, pos: playerPos, pts: playerPoints.player ?? 0, wins: stats.wins.player ?? 0,
    podiums: stats.podiums.player ?? 0, gained: stats.gained.player ?? 0, earned: stats.earned, to: playerTo, via: playerTo === w.playerCat ? 'fica' : 'zona',
  };

  // evolução por idade e resultado
  for (const d of w.drivers) {
    const pos = table[d.cat].findIndex((s) => s.id === d.id) + 1;
    const form = pos > 0 ? (11 - pos) * 0.08 : 0; // bom ano dá confiança, ano ruim derruba um pouco
    const growth = d.age < 20 ? 2.6 : d.age < 23 ? 1.8 : d.age < 27 ? 0.7 : d.age < 31 ? 0 : d.age < 34 ? -1 : -2;
    d.rating = Math.round(clamp(d.rating + growth + form + gauss(r) * 1.3, 40, 97) * 10) / 10;
    d.age++;
    if (newCat[d.id]) d.cat = newCat[d.id];
  }

  // aposentadoria: 35+ com chance crescente; entra um estreante na mesma categoria
  const retired: string[] = [];
  const used = new Set(w.drivers.map((d) => d.name));
  let n = w.drivers.reduce((m, d) => Math.max(m, Number(d.id.replace(/\D/g, '')) || 0), 100) + 1;
  for (const d of [...w.drivers]) {
    if (d.age >= 35 && r() < (d.age - 33) * 0.22) {
      retired.push(d.name);
      const nums = new Set(catDrivers(w, d.cat).map((x) => x.number));
      const rookie = newDriver(r, `w${n++}`, d.cat, used, nums, true);
      rookie.team = d.team;
      w.drivers = w.drivers.map((x) => (x === d ? rookie : x));
    }
  }

  // carros do ano novo: mudam um pouco e puxam para o meio
  for (const c of CATS) {
    const st = w.cats[c];
    for (const t of TEAMS) {
      const base = 100 - CAR_SPREAD[c] * 4;
      st.cars[t.id] = clamp(st.cars[t.id] + (base - st.cars[t.id]) * 0.15 + gauss(r) * CAR_SPREAD[c] * 1.6, 100 - CAR_SPREAD[c] * 8, 100);
    }
    // o melhor carro fica em 100 (referência do ritmo)
    const best = Math.max(...Object.values(st.cars));
    for (const t of TEAMS) st.cars[t.id] = Math.round((st.cars[t.id] + 100 - best) * 10) / 10;
    st.points = {}; st.done = 0; st.races = [];
  }

  // mercado: quem mudou de categoria procura equipe; 25% dos outros também trocam
  w.playerCat = playerTo;
  w.playerTeam = playerTeam;
  for (const c of CATS) {
    const list = catDrivers(w, c);
    const free = list.filter((d) => moves.some((m) => m.id === d.id) || r() < 0.25 || !d.team);
    // a categoria nova do jogador: a equipe dele tem uma vaga reservada
    const reserved: Record<string, number> = c === playerTo ? { [playerTeam]: 1 } : {};
    if (c === playerTo) {
      const mates = list.filter((d) => d.team === playerTeam && !free.includes(d)).sort((a, b) => b.rating - a.rating);
      mates.slice(1).forEach((d) => free.push(d));
    }
    seat(w, c, free, r, reserved);
  }
  // quantidade certa: 22 por categoria fora a do jogador (21)
  balance(w, r, playerTeam);

  uniqueCodes(w);
  // convites para o jogador (o histórico do ano decide): ele escolhe na tela do fim do ano
  const offers = makeOffers(w, w0.playerCat, playerPos, (stats.gained.player ?? 0) >= Math.max(...table[w0.playerCat].map((s) => stats.gained[s.id] ?? 0)), r);
  w.offers = offers;
  w.history = [...w.history!, mySeason];
  w.stats = emptyStats();
  const log: SeasonLog = { year: w.year, champions, moves, retired, player: { cat: w0.playerCat, pos: playerPos, to: playerTo }, awards, teamChamp, offers };
  w.log = [...w.log, log];
  w.year++;
  return { world: w, log };
}

/** Garante 22 pilotos por categoria (21 na do jogador): o jogador ocupa a vaga de quem desce/sobe no lugar dele. */
function balance(w: CareerWorld, r: () => number, playerTeam: string) {
  for (let pass = 0; pass < 4; pass++) {
    for (let k = 0; k < CATS.length; k++) {
      const c = CATS[k];
      const want = c === w.playerCat ? 21 : 22;
      const list = catDrivers(w, c);
      if (list.length > want) {
        // sobra: o mais fraco desce (ou sobe, se for a F4 com falta em cima)
        const extra = list.sort((a, b) => a.rating - b.rating).slice(0, list.length - want);
        const other = CATS.find((x) => catDrivers(w, x).length < (x === w.playerCat ? 21 : 22));
        if (!other) { w.drivers = w.drivers.filter((d) => !extra.includes(d)); continue; }
        seat(w, other, extra, r, other === w.playerCat ? { [playerTeam]: 1 } : {});
      }
    }
  }
}

/** Jogador trocou de equipe antes do ano começar: o piloto dessa equipe vai para a vaga antiga dele. */
export function movePlayerTeam(w0: CareerWorld, from: string, to: string): CareerWorld {
  if (from === to) return w0;
  const w = structuredClone(w0);
  const list = catDrivers(w, w.playerCat);
  const there = list.filter((d) => d.team === to);
  if (there.length >= 2) there.sort((a, b) => a.rating - b.rating)[0].team = from;
  w.playerTeam = to;
  return w;
}

// ---------------------------------------------------------------------------------- salvar
const WORLD_KEY = 'formula-career-world-v1';
export function loadWorld(): CareerWorld | null {
  try { const raw = localStorage.getItem(WORLD_KEY); const w = raw ? (JSON.parse(raw) as CareerWorld) : null; return w && w.v === 1 ? w : null; } catch { return null; }
}
export function saveWorld(w: CareerWorld | null): void {
  try { if (w) localStorage.setItem(WORLD_KEY, JSON.stringify(w)); else localStorage.removeItem(WORLD_KEY); markChanged(); } catch { /* ignore */ }
}

export const driverById = (w: CareerWorld | null, id: string): WDriver | undefined => w?.drivers.find((d) => d.id === id);

/**
 * Campeonato salvo antes da carreira de 4 categorias (grid fixo dos 22 originais): vira a temporada
 * da F4 sem perder etapa nem pontos. Os pontos dos rivais passam, pela ordem, aos pilotos da F4.
 */
export function migrateLegacyChamp<T extends { round: number; points: Record<string, number>; quali?: { round: number; result: { rows: { id: string }[] } } | null }>(w0: CareerWorld, c: T): { world: CareerWorld; champ: T } {
  const ids = catDrivers(w0, w0.playerCat).sort((a, b) => b.rating - a.rating).map((d) => d.id);
  const old = Object.entries(c.points).filter(([id]) => id !== 'player' && !ids.includes(id)).sort((a, b) => b[1] - a[1]);
  const map: Record<string, string> = {};
  old.forEach(([id], i) => { if (ids[i]) map[id] = ids[i]; });
  RIVALS.forEach((r) => { if (!map[r.id]) map[r.id] = ids.find((x) => !Object.values(map).includes(x)) ?? ids[0]; });
  const points: Record<string, number> = {};
  for (const [id, p] of Object.entries(c.points)) points[map[id] ?? id] = p;
  const quali = c.quali ? { ...c.quali, result: { ...c.quali.result, rows: c.quali.result.rows.map((r) => ({ ...r, id: map[r.id] ?? r.id })) } } : c.quali;
  const world = c.round > 0 ? advanceOthers(w0, Math.min(c.round, ROUNDS[w0.playerCat])).world : w0;
  return { world, champ: { ...c, points, quali } };
}

/** Siglas da torre de tempos sem repetição dentro da categoria (TRE/TRE vira TRE/TRV). */
function uniqueCodes(w: CareerWorld) {
  for (const c of CATS) {
    const seen = new Set<string>();
    for (const d of catDrivers(w, c)) {
      if (!seen.has(d.code)) { seen.add(d.code); continue; }
      const last = d.name.split(' ').slice(-1)[0].normalize('NFD').replace(/[^a-zA-Z]/g, '').toUpperCase();
      const first = d.name.normalize('NFD').replace(/[^a-zA-Z]/g, '').toUpperCase();
      const tries = [last.slice(0, 2) + last.slice(-1), first[0] + last.slice(0, 2), last[0] + last.slice(2, 4)];
      d.code = tries.find((x) => x.length === 3 && !seen.has(x)) ?? d.code;
      seen.add(d.code);
    }
  }
}

/**
 * Convites de fim de ano para o jogador, pelo desempenho (meritocracia): quem vai bem é chamado pela
 * categoria de cima (equipes mais fracas arriscam mais), o campeão pode pular uma categoria, e bons
 * resultados trazem convites de equipes melhores na categoria onde ele vai correr.
 */
function makeOffers(w: CareerWorld, from: RacingCategory, pos: number, mostGained: boolean, r: () => number): Offer[] {
  const out: Offer[] = [];
  const k = CATS.indexOf(from);
  const byCar = (c: RacingCategory) => [...TEAMS].sort((a, b) => w.cats[c].cars[a.id] - w.cats[c].cars[b.id]).map((t) => t.id); // pior → melhor
  const salary = (c: RacingCategory) => Math.round((SIGNING[c] * (1 + Math.max(0, 10 - pos) / 20)) / 10_000) * 10_000;
  const add = (team: string, cat: RacingCategory, why: string) => {
    if (cat === w.playerCat && team === w.playerTeam) return;
    if (out.some((o) => o.team === team && o.cat === cat)) return;
    out.push({ team, cat, salary: salary(cat), why });
  };
  const up = CATS[k + 1], up2 = CATS[k + 2];
  if (up && (pos <= 10 || mostGained)) {
    const n = pos <= 3 ? 3 : pos <= 6 ? 2 : 1;
    const teams = byCar(up);
    const pool = pos <= 3 ? teams : teams.slice(0, 7); // só os primeiros atraem as equipes de cima do grid
    for (let i = 0; i < n; i++) add(pool[Math.floor(r() * pool.length)], up, pos <= 6 ? `P${pos} na ${from}` : 'ganhou muitas posições');
  }
  if (up2 && (pos === 1 || (pos <= 2 && mostGained))) {
    const teams = byCar(up2).slice(0, 4); // equipe pequena aposta no destaque
    add(teams[Math.floor(r() * teams.length)], up2, `${pos === 1 ? 'campeão' : 'vice'} da ${from}: pula a ${up}`);
  }
  if (pos <= 8) { // equipe melhor na categoria onde ele vai correr
    const c = w.playerCat;
    const better = byCar(c).filter((t) => w.cats[c].cars[t] > (w.cats[c].cars[w.playerTeam] ?? 0));
    if (better.length) add(better[Math.floor(r() * better.length)], c, 'equipe melhor quer você');
  }
  return out.slice(0, 5);
}

/** Jogador aceita um convite: muda de equipe/categoria (antes da 1ª corrida do ano), recebe as luvas. */
export function acceptOffer(w0: CareerWorld, offer: Offer): CareerWorld {
  const w = withExtras(structuredClone(w0));
  const r = rng(w.seed ^ (w.year * 31 + 7));
  const from = w.playerCat;
  if (CATS.indexOf(offer.cat) > CATS.indexOf(from)) {
    const cp = w.careerPts!;
    cp.player = (cp.player ?? 0) + CATS.slice(CATS.indexOf(from) + 1, CATS.indexOf(offer.cat) + 1).reduce((s, x) => s + PROMO_BONUS[x], 0);
  }
  w.money! += offer.salary;
  w.playerCat = offer.cat; w.playerTeam = offer.team;
  balance(w, r, offer.team);
  makeRoomForPlayer(w, offer.team, r);
  const h = w.history![w.history!.length - 1];
  if (h) { h.to = offer.cat; h.via = 'convite'; h.toTeam = offer.team; h.earned += offer.salary; }
  w.offers = [];
  uniqueCodes(w);
  return w;
}
