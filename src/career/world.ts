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
import { basePitAvg, crewFrom, evolveForm, newCrewSeason, recordStop, rollPitStop, type CrewSeason } from '../simulation/pitCrew';
import { RIVALS, TEAMS, POINTS, type Rival } from './teams';
import type { RacingCategory } from './types';
import { markChanged } from './cloud';
import { catTeam } from './catTeams';
import { calendarFor } from './calendar';
import { POS_PTS, POS_PTS_V2, SCORING_V, raceScore, scoreRace } from './scoring';
import { askIncome, payTeamAsks, resolveAsks } from './asks';
import { biddingNews, carLevel, ensureFinance, fanFloor, financeAfterRace, financeSeasonEnd, hasFin, playerSponsorIncome, sponsorWindow, wealth } from './finance';
import { afterPlayerRace, rookieArrives } from './setbacks';
import { SPONSOR_DB, TIER_CATS } from './sponsors';
import { crownLegend, legendOf, legendPicks, interestsNow, applyTeamMoves, archiveSeason, brandName, ensureMarket, seasonHeadlines, fanRequests, hasMarket, market, marketAfterRace, newBatch, planTeamMoves, pushNews, renewalOf, settleMarket, snapshot, brandAt, prestige, driverFans, teamFans, type MarketState } from './market';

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
  /** dispensado no meio do ano: fora do grid até o mercado do fim do ano */
  bench?: boolean;
}

export interface SimRace { round: number; order: { id: string; finished: boolean }[]; grid?: string[]; fastest?: string | null }

/** Números do ano em curso (todas as categorias): posições ganhas, vitórias, pódios. */
export interface SeasonStats {
  gained: Record<string, number>;
  wins: Record<string, number>;
  podiums: Record<string, number>;
  /** maior número de posições ganhas numa única corrida do ano (desempate) */
  bestGain?: Record<string, number>;
  /** melhor volta do ano em segundos (só corridas na pista; desempate) */
  bestLap?: Record<string, number>;
  teamPodiums: Record<RacingCategory, Record<string, number>>;
  /** dinheiro que o jogador ganhou no ano (R$) */
  earned: number;
}
export type AwardKind = 'campeao' | 'vice' | 'terceiro' | 'posicoes' | 'podios' | 'construtores' | 'estrela' | 'pitstop' | 'lenda';
export interface Award { cat: RacingCategory; kind: AwardKind; who: string; value: number; mine: boolean; note?: string; id?: string; team?: string }
/** Ficha de carreira de um piloto (todas as temporadas, todas as categorias). */
export interface DriverRec {
  starts: number; wins: number; p2: number; p3: number; gained: number;
  bestGain?: { n: number; where: string; year: number; cat: RacingCategory };
  bestLap?: { t: number; where: string; year: number; cat: RacingCategory };
  titles: { year: number; cat: RacingCategory }[];
  awards: { year: number; cat: RacingCategory; kind: AwardKind; round?: number; where?: string }[];
  cats: RacingCategory[];
  /** troféus de circuito: vitórias por traçado (LayoutId → quantas vezes) */
  circuits?: Record<string, number>;
}
/** Ficha de uma equipe numa categoria (chave 'F3:slot'). */
export interface TeamRec { wins: number; podiums: number; driverTitles: { year: number; who: string }[]; constructors: number[]; awards: { year: number; kind: AwardKind }[] }
export interface Offer {
  team: string; cat: RacingCategory;
  /** luvas: pagas na assinatura (R$) */
  salary: number; why: string;
  /** salário por etapa corrida (R$) */
  perRace?: number;
  /** a sua equipe atual: "Quer continuar?" */
  own?: boolean;
  /** a torcida dessa equipe pediu você */
  requested?: boolean;
  label?: 'Possível' | 'Difícil' | 'Quase impossível';
  /** interesse da diretoria (0..100) */
  interest?: number;
  /** quem seria seu companheiro (id) */
  mate?: string | null;
  /** renovação extraordinária (17/12): a equipe subiu com você; patrocinadores grandes (ids) que chegam junto */
  extra?: 'subida' | 'lenda'; sponsors?: string[];
}
export interface PlayerSeason {
  year: number; cat: RacingCategory; team: string; pos: number; pts: number; wins: number; podiums: number; gained: number;
  /** ficou sem equipe em parte do ano (ou no ano todo) */
  free?: boolean;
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
  /** equipes que subiram/caíram (média dos 2 carros) */
  teamMoves?: { team: string; from: RacingCategory; to: RacingCategory; filled?: boolean }[];
  /** notícias do fim do ano (mercado) */
  news?: string[];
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
  /** Fichas de pilotos (id) e equipes ('F3:slot'), nunca apagadas. */
  rec?: Record<string, DriverRec>;
  teamRec?: Record<string, TeamRec>;
  /** Piloto Estrela de cada etapa (todas as categorias, todos os anos). */
  stars?: StarPick[];
  /** 1 = estrelas das etapas já corridas antes do prêmio existir foram entregues */
  starsV?: 1;
  /** Destaques da categoria do jogador recalculados com a regra da corrida perfeita (17/12). */
  starsR?: 1 | 2;
  /** versão da pontuação: 2 = todos pontuam + bônus, 3 = vitória vale mais que qualquer bônus; sem o campo, tabela antiga */
  scoring?: 2 | 3;
  /** fãs, diretoria, torcida, marcas das equipes, notícias, transferências e temporadas guardadas (market.ts) */
  market?: MarketState;
  /** pit stop do ano por equipe ('F3:slot'): fase (s a mais/menos que a média do carro) e paradas feitas */
  pitCrew?: Record<string, CrewSeason>;
  /** jogador sem equipe (free.ts): a temporada avança etapa por etapa no botão CONTINUAR */
  free?: FreeState;
  /** resultado de cada etapa de todos os anos e categorias (chave 'ano|cat|etapa'), nunca apagado */
  results?: Record<string, RoundRes>;
  /** nome e equipe de quem correu cada ano/categoria (chave 'ano|cat'): id → [nome, equipe] */
  resNames?: Record<string, Record<string, [string, string]>>;
  /** 1 = etapas do ano em curso de antes do arquivo foram recuperadas */
  resV?: 1;
}

/** Uma etapa guardada: chegada (ids), quem abandonou, grid da classificação e volta mais rápida. */
export interface RoundRes { o: string[]; dnf?: string[]; g?: string[] | null; f?: string | null }
export const resKey = (year: number, cat: RacingCategory, round: number) => `${year}|${cat}|${round}`;

/** Guarda o resultado da etapa (e o nome/equipe de quem correu, para sempre). */
export function saveResult(w: CareerWorld, cat: RacingCategory, round: number, race: { order: SimRace['order']; grid?: string[] | null; fastest?: string | null }): void {
  const res = (w.results ??= {});
  res[resKey(w.year, cat, round)] = { o: race.order.map((x) => x.id), ...(race.order.some((x) => !x.finished) ? { dnf: race.order.filter((x) => !x.finished).map((x) => x.id) } : {}), g: race.grid ?? null, ...(race.fastest ? { f: race.fastest } : {}) };
  const names = ((w.resNames ??= {})[`${w.year}|${cat}`] ??= {});
  for (const o of race.order) {
    if (o.id === 'player') { names.player = ['player', w.free ? '' : teamName(w, cat, w.playerTeam)]; continue; }
    const d = w.drivers.find((x) => x.id === o.id);
    if (d) names[o.id] = [d.name, teamName(w, cat, d.team)];
  }
}
const teamName = (w: CareerWorld, cat: RacingCategory, slot: string) => (slot ? (hasMarket(w) ? brandName(w, cat, slot) : catTeam(cat, slot).name) : '');

/** Carreiras de antes do arquivo de etapas: recupera o que ainda existe do ano em curso (a sua categoria inteira e as últimas das outras). */
export function backfillResults(w0: CareerWorld, champRaces?: { round: number; order: SimRace['order']; grid: string[] | null; fastest: string | null }[]): CareerWorld | null {
  if (w0.resV) return null;
  const w = structuredClone(w0);
  w.resV = 1;
  for (const c of CATS) {
    const list = c === w.playerCat && !w.free && champRaces?.length ? champRaces : w.cats[c].races;
    for (const r of list) if (!w.results?.[resKey(w.year, c, r.round)]) saveResult(w, c, r.round, r);
  }
  return w;
}

/** Proposta que chega no meio do ano (vaga aberta por uma demissão). */
export interface MidOffer { cat: RacingCategory; slot: string; perRace: number; salary: number; fired: string; why: string; round: number }
export interface FreeState {
  /** quando ficou sem equipe */
  since: { year: number; round: number };
  /** nota do jogador (0..1) que as equipes enxergam; cai um pouco a cada etapa parado */
  score: number;
  /** etapas sem correr */
  idle: number;
  /** proposta aberta (vale até o próximo CONTINUAR) */
  offer?: MidOffer | null;
}
/** O jogador está sem equipe. */
export const isFree = (w: CareerWorld | null | undefined): boolean => !!w?.free;
/** Pilotos de IA na categoria: 21 na do jogador (ele ocupa a 22ª vaga), 22 nas outras e quando ele está sem equipe. */
const seatsFor = (w: CareerWorld, c: RacingCategory) => (c === w.playerCat && !w.free ? 21 : 22);

/** Piloto Estrela de uma etapa: o destaque da corrida (ver starScores). */
export interface StarPick { year: number; cat: RacingCategory; round: number; id: string; score: number; note: string; where: string; est?: boolean }

// ---------------------------------------------------------------------------------- dinheiro e pontos de carreira
/** Prêmio ao vencedor de uma corrida (R$); os outros levam a fração dos pontos. */
export const RACE_WIN: Record<RacingCategory, number> = { F4: 300_000, F3: 800_000, F2: 2_000_000, F1: 8_000_000 };
/** Cachê por largar (R$), mesmo abandonando. */
export const RACE_FEE: Record<RacingCategory, number> = { F4: 50_000, F3: 120_000, F2: 300_000, F1: 1_200_000 };
export const PRIZE: Record<AwardKind, Record<RacingCategory, number>> = {
  campeao: { F4: 2_000_000, F3: 5_000_000, F2: 12_000_000, F1: 50_000_000 },
  vice: { F4: 800_000, F3: 2_000_000, F2: 5_000_000, F1: 20_000_000 },
  terceiro: { F4: 400_000, F3: 1_000_000, F2: 2_500_000, F1: 10_000_000 },
  construtores: { F4: 1_500_000, F3: 4_000_000, F2: 10_000_000, F1: 40_000_000 }, // da equipe; o jogador leva 10%
  estrela: { F4: 700_000, F3: 1_800_000, F2: 4_500_000, F1: 15_000_000 }, // mais vezes Piloto Estrela das etapas
  pitstop: { F4: 500_000, F3: 1_200_000, F2: 3_000_000, F1: 12_000_000 }, // da equipe; o jogador leva 10%
  posicoes: { F4: 500_000, F3: 1_200_000, F2: 3_000_000, F1: 10_000_000 },
  podios: { F4: 1_000_000, F3: 2_500_000, F2: 6_000_000, F1: 25_000_000 }, // da equipe; o jogador leva 10%
  lenda: { F4: 1_500_000, F3: 4_000_000, F2: 10_000_000, F1: 30_000_000 }, // Lenda da Casa (raro): levou a equipe para cima quase sozinho
};
/** Luvas por assinar com uma equipe (R$). */
export const SIGNING: Record<RacingCategory, number> = { F4: 300_000, F3: 1_500_000, F2: 4_000_000, F1: 15_000_000 };
/** Pontos de carreira: peso dos pontos do ano por categoria e bônus por subir para ela. */
export const CAREER_WEIGHT: Record<RacingCategory, number> = { F4: 1, F3: 1.5, F2: 2, F1: 3 };
/**
 * Ranking geral = só o que foi conquistado na carreira: os pontos de cada temporada (os mesmos da
 * tabela) + desempenho (Piloto Estrela da etapa, vitória, pódio, ultrapassagem) + cada troféu do ano,
 * valendo pelo nível do prêmio e da categoria (CAREER_AWARD).
 */
export const CAREER_PERF = { estrela: 10, vitoria: 10, podio: 4, posicao: 0.5 };
export const CAREER_AWARD: Record<AwardKind, Record<RacingCategory, number>> = {
  campeao: { F1: 300, F2: 200, F3: 150, F4: 100 },
  vice: { F1: 180, F2: 120, F3: 90, F4: 60 },
  terceiro: { F1: 120, F2: 80, F3: 60, F4: 40 },
  estrela: { F1: 150, F2: 100, F3: 75, F4: 50 },
  posicoes: { F1: 90, F2: 60, F3: 45, F4: 30 },
  construtores: { F1: 120, F2: 80, F3: 60, F4: 40 },
  podios: { F1: 60, F2: 40, F3: 30, F4: 20 },
  pitstop: { F1: 45, F2: 30, F3: 22, F4: 15 },
  lenda: { F1: 250, F2: 180, F3: 120, F4: 80 },
};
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

const emptyStats = (): SeasonStats => ({ gained: {}, wins: {}, podiums: {}, bestGain: {}, bestLap: {}, teamPodiums: { F4: {}, F3: {}, F2: {}, F1: {} }, earned: 0 });
/** Preenche os campos novos em carreiras criadas antes deles (nada se perde). */
export function withExtras(w: CareerWorld): CareerWorld {
  w.money ??= 0; w.careerPts ??= {}; w.teamPts ??= {}; w.stats ??= emptyStats(); w.offers ??= []; w.history ??= []; w.rec ??= {}; w.teamRec ??= {};
  return w;
}

/** Equipe de um piloto (o jogador: a equipe dele). */
const teamOf = (w: CareerWorld, id: string) => (id === 'player' ? w.playerTeam : w.drivers.find((d) => d.id === id)?.team ?? '');

export const drec = (w: CareerWorld, id: string): DriverRec => ((withExtras(w).rec![id] ??= { starts: 0, wins: 0, p2: 0, p3: 0, gained: 0, titles: [], awards: [], cats: [] }));
export const trec = (w: CareerWorld, cat: RacingCategory, slot: string): TeamRec => ((withExtras(w).teamRec![`${cat}:${slot}`] ??= { wins: 0, podiums: 0, driverTitles: [], constructors: [], awards: [] }));

/** Soma posições ganhas, vitórias e pódios (pilotos e equipes) de uma corrida, e as fichas de carreira. */
function recordRace(w: CareerWorld, cat: RacingCategory, round: number, order: SimRace['order'], grid?: string[], best?: Record<string, number | null>) {
  const st = withExtras(w).stats!;
  const ev = calendarFor(ROUNDS[cat])[round];
  const where = ev?.short ?? `Etapa ${round + 1}`;
  order.forEach((o, i) => {
    const rc = drec(w, o.id);
    rc.starts++;
    if (!rc.cats.includes(cat)) rc.cats.push(cat);
    const lap = best?.[o.id];
    if (lap) { const bl = (st.bestLap ??= {}); if (!bl[o.id] || lap < bl[o.id]) bl[o.id] = lap; }
    if (lap && (!rc.bestLap || lap < rc.bestLap.t)) rc.bestLap = { t: lap, where, year: w.year, cat };
    if (!o.finished) return;
    if (grid) {
      const g = grid.indexOf(o.id);
      const n = g >= 0 ? Math.max(0, g - i) : 0;
      st.gained[o.id] = (st.gained[o.id] ?? 0) + n;
      rc.gained += n;
      { const bg = (st.bestGain ??= {}); if (n > (bg[o.id] ?? 0)) bg[o.id] = n; }
      if (n > 0 && (!rc.bestGain || n > rc.bestGain.n)) rc.bestGain = { n, where, year: w.year, cat };
    }
    if (i === 0) {
      st.wins[o.id] = (st.wins[o.id] ?? 0) + 1; rc.wins++;
      if (ev) { rc.circuits ??= {}; rc.circuits[ev.layout] = (rc.circuits[ev.layout] ?? 0) + 1; }
    }
    if (i === 1) rc.p2++;
    if (i === 2) rc.p3++;
    if (i < 3) {
      st.podiums[o.id] = (st.podiums[o.id] ?? 0) + 1;
      const t = teamOf(w, o.id);
      st.teamPodiums[cat][t] = (st.teamPodiums[cat][t] ?? 0) + 1;
      const tr = trec(w, cat, t); tr.podiums++; if (i === 0) tr.wins++;
    }
  });
}

/** Corrida do jogador: números do ano e o prêmio em dinheiro. Convites que sobraram expiram. */
export function recordPlayerRace(w0: CareerWorld, order: SimRace['order'], grid: string[], best?: Record<string, number | null>, stops?: { slot: string; tyres: number; issues: string[] }[], injured = false): { world: CareerWorld; prize: number } {
  let w = withExtras(structuredClone(w0));
  recordRace(w, w.playerCat, w.cats[w.playerCat].done, order, grid, best);
  { const f = best ? Object.entries(best).filter(([, t]) => t != null).sort((a, b) => (a[1] as number) - (b[1] as number))[0]?.[0] ?? null : null; saveResult(w, w.playerCat, w.cats[w.playerCat].done, { order, grid, fastest: f }); }
  recordPitStops(w, w.playerCat, w.cats[w.playerCat].done, order, stops);
  const fast = best ? Object.entries(best).filter(([, t]) => t != null).sort((a, b) => (a[1] as number) - (b[1] as number))[0]?.[0] ?? null : null;
  awardStar(w, w.playerCat, { round: w.cats[w.playerCat].done, order, grid, fastest: fast });
  newBatch(w); // notícias desta rodada
  marketAfterRace(w, w.playerCat, { round: w.cats[w.playerCat].done, order, grid, fastest: fast });
  if (hasMarket(w)) ensureFinance(w);
  financeAfterRace(w, w.playerCat, { order });
  const i = order.findIndex((o) => o.id === 'player');
  const salary = hasMarket(w) ? market(w).salary ?? 0 : 0;
  const sp = playerSponsorIncome(w, i === 0 && !!order[0]?.finished);
  const base = i >= 0 ? racePrize(w.playerCat, i + 1, order[i].finished) : 0;
  // pedidos de patrocínio do piloto (asks.ts): pagam esta etapa e os que esperavam esta corrida recebem resposta
  const rd = w.cats[w.playerCat].done;
  const ak = injured ? { me: 0, team: 0, commission: 0 } : askIncome(w, rd);
  if (!injured) payTeamAsks(w, rd);
  resolveAsks(w, rd, injured || i < 0 ? 0 : i + 1, !injured && i >= 0 && !!order[i]?.finished);
  sp.personal += ak.me; sp.team += ak.commission;
  // lesionado: só o salário (o reserva corre; patrocínio e prêmio não vêm)
  const prize = injured ? salary : base + salary + sp.personal + sp.team + sp.bonus;
  if (hasFin(w)) {
    market(w).fin!.income = { prize: base, salary, ...sp };
    // janela do meio do ano: quem está surpreendendo atrai empresas
    if (w.cats[w.playerCat].done === Math.floor(ROUNDS[w.playerCat] / 2)) sponsorWindow(w, 'mid', Math.random, w.year);
  }
  w.money! += prize; w.stats!.earned += prize; w.offers = [];
  if (hasMarket(w)) { market(w).mustChoose = false; w = afterPlayerRace(w, order, Math.random, injured); }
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

// ---------------------------------------------------------------------------------- pit stop por equipe
/** Ano de pit stop da equipe (fase + paradas), criado na hora. */
export const crewSeason = (w: CareerWorld, cat: RacingCategory, slot: string): CrewSeason => ((w.pitCrew ??= {})[`${cat}:${slot}`] ??= newCrewSeason());
/** Média de pit da equipe AGORA (s): força do carro + fase da temporada (melhora e piora etapa a etapa). */
export function teamPitAvg(w: CareerWorld, cat: RacingCategory, slot: string): number {
  const cars = w.cats[cat].cars; const best = Math.max(...Object.values(cars));
  const form = w.pitCrew?.[`${cat}:${slot}`]?.form ?? 0;
  return Math.max(2.05, basePitAvg(cars[slot] ?? 90, best) + form);
}
/** Média do ano (paradas feitas); sem paradas ainda, a média atual. */
export function seasonPitAvg(w: CareerWorld, cat: RacingCategory, slot: string): number {
  const s = w.pitCrew?.[`${cat}:${slot}`];
  return s && s.n > 0 ? s.sum / s.n : teamPitAvg(w, cat, slot);
}
/**
 * Paradas de uma etapa: as do jogo (jogador e rivais na pista) ou sorteadas (categorias simuladas,
 * 1–2 por carro que terminou). Depois a fase de cada equipe muda (pitCrew.evolveForm).
 */
function recordPitStops(w: CareerWorld, cat: RacingCategory, round: number, order: SimRace['order'], real?: { slot: string; tyres: number; issues: string[] }[]) {
  const r = rng(w.seed ^ (w.year * 104729 + round * 977 + CATS.indexOf(cat) * 31));
  const bySlot = new Map<string, { tyres: number; err: boolean }[]>();
  if (real && real.length) {
    for (const st of real) (bySlot.get(st.slot) ?? bySlot.set(st.slot, []).get(st.slot)!).push({ tyres: st.tyres, err: st.issues.some((k) => k !== 'nose' && k !== 'susp') });
  } else {
    for (const o of order) {
      if (!o.finished) continue;
      const slot = teamOf(w, o.id); const crew = crewFrom(teamPitAvg(w, cat, slot));
      const n = r() < 0.7 ? 1 : 2;
      for (let k = 0; k < n; k++) { const p = rollPitStop(crew, { r }); (bySlot.get(slot) ?? bySlot.set(slot, []).get(slot)!).push({ tyres: p.tyres, err: p.issues.length > 0 }); }
    }
  }
  for (const slot of Object.keys(w.cats[cat].cars)) {
    const s = crewSeason(w, cat, slot); const avg = teamPitAvg(w, cat, slot);
    const list = bySlot.get(slot) ?? [];
    for (const x of list) recordStop(s, { tyres: x.tyres, issues: x.err ? [{ kind: 'wheel', wheel: 0, extra: 0, text: '' }] : [] });
    evolveForm(s, r, list.some((x) => x.err), list.length > 0 && list.every((x) => x.tyres < avg));
  }
}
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
  const w: CareerWorld = { v: 1, seed, year: 2027, playerCat, playerTeam, drivers, cats, log: [], scoring: SCORING_V, starsV: 1, starsR: 2 };
  // assentos: F1 mantém as duplas originais; nas outras, melhores pilotos nos melhores carros (com sorte)
  for (const cat of CATS) if (cat !== 'F1') seat(w, cat, drivers.filter((d) => d.cat === cat), r);
  // a vaga do jogador: um piloto da equipe dele na categoria dele troca de lugar com alguém de fora
  makeRoomForPlayer(w, playerTeam, r);
  uniqueCodes(w);
  return w;
}

/** Pilotos de uma categoria sem o jogador. */
export const catDrivers = (w: CareerWorld, cat: RacingCategory) => w.drivers.filter((d) => d.cat === cat && !d.bench);

/** Na categoria do jogador são 21 pilotos + ele. Se a equipe dele tem 2, o pior deles vai para a vaga livre. */
function makeRoomForPlayer(w: CareerWorld, team: string, r: () => number, keep = false) {
  const cat = w.playerCat;
  const list = catDrivers(w, cat);
  if (list.length >= 22) {
    // sobra um: sai o mais fraco da equipe do jogador para a categoria de baixo... ou de cima (F4: sai para a reserva)
    const mates = list.filter((d) => d.team === team).sort((a, b) => a.rating - b.rating);
    const out = mates[0] ?? list[0];
    // keep: fica no banco até o mercado do fim do ano (nada se perde)
    if (keep) { out.bench = true; out.team = ''; } else w.drivers = w.drivers.filter((d) => d !== out);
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
function seat(w: CareerWorld, cat: RacingCategory, free0: WDriver[], r: () => number, reserved: Record<string, number> = {}, want: Record<string, string> = {}) {
  const st = w.cats[cat];
  const counts: Record<string, number> = { ...reserved };
  for (const d of catDrivers(w, cat)) if (d.team && !free0.includes(d)) counts[d.team] = (counts[d.team] ?? 0) + 1;
  // primeiro quem assinou com uma equipe (convite), se ainda houver vaga nela
  const free = free0.filter((d) => {
    const t = want[d.id];
    if (!t || (counts[t] ?? 0) >= 2) return true;
    counts[t] = (counts[t] ?? 0) + 1; d.team = t; d.cat = cat;
    return false;
  });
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

/** Soma os pontos de uma corrida (posição de todos + bônus de desempenho, ver scoring.ts). */
function addPoints(points: Record<string, number>, order: SimRace['order'], grid?: string[]) {
  const sc = scoreRace(order, grid);
  order.forEach((o) => { points[o.id] = (points[o.id] ?? 0) + sc[o.id].total; });
}

type ChampLike = {
  round: number; points: Record<string, number>; scoring?: 2 | 3;
  history?: { round: number; quali: number | null; finish: number | null; pts: number; items?: { k: string }[] }[];
  races?: { round: number; order: SimRace['order']; grid: string[] | null; fastest: string | null }[];
};

/**
 * Recalcula as etapas já corridas do ano na pontuação atual (scoring.ts, v3):
 * - exato onde o jogo tem a corrida guardada (chegada + largada): categorias simuladas e, daqui
 *   para frente, a do jogador (Championship.races);
 * - o jogador é sempre exato pelo histórico dele (largada e chegada de cada etapa);
 * - o resto é estimado: saves da v2 pelas vitórias, pódios e posições ganhas do ano de cada piloto;
 *   saves da tabela antiga (só top 10) pela ordem da classificação.
 */
export function rescoreSeason<C extends ChampLike>(w0: CareerWorld, c: C | null): { world: CareerWorld; champ: C | null } {
  const w = withExtras(structuredClone(w0));
  const from = w.scoring;
  const st = w.stats!;
  const rating = (id: string) => w.drivers.find((d) => d.id === id)?.rating ?? 0;
  const byOrder = (old: Record<string, number>, ids: string[], k: number) => {
    const out: Record<string, number> = {};
    [...ids].sort((a, b) => (old[b] ?? 0) - (old[a] ?? 0) || rating(b) - rating(a))
      .forEach((id, r) => { out[id] = (POS_PTS[r] ?? 1) * k; });
    return out;
  };
  // v2 → v3 sem as corridas: vitória 25→50, pódio ~18,5→~29, resto pela média de pontos por etapa;
  // bônus de posições ganhas encolhem (teto 10→5, remontadas menores) ≈ metade
  const deltaAt = (v2: number) => {
    let k = POS_PTS_V2.length - 1;
    for (let i = 0; i < POS_PTS_V2.length; i++) if (POS_PTS_V2[i] <= v2) { k = i; break; }
    return POS_PTS[k] - POS_PTS_V2[k];
  };
  const fromV2 = (old: Record<string, number>, ids: string[], n: number) => {
    const out: Record<string, number> = {};
    for (const id of ids) {
      const T = old[id] ?? 0, W = Math.min(n, st.wins[id] ?? 0), P = Math.min(n, Math.max(W, st.podiums[id] ?? 0)), G = st.gained[id] ?? 0;
      const other = n - P;
      const perOther = other > 0 ? Math.max(0, (T - G - W * 25 - (P - W) * 18.5) / other) : 0;
      const delta = W * 25 + (P - W) * 10.5 + other * deltaAt(perOther) - G * 0.5;
      out[id] = Math.max(n, Math.round(T + delta));
    }
    return out;
  };
  const convert = (old: Record<string, number>, ids: string[], n: number) => (from === 2 ? fromV2(old, ids, n) : byOrder(old, ids, n));
  const exact = (races: { order: SimRace['order']; grid?: string[] | null; fastest?: string | null }[]) => {
    const pts: Record<string, number> = {};
    for (const r of races) {
      const sc = scoreRace(r.order, r.grid ?? null, r.fastest ?? null);
      r.order.forEach((o) => { pts[o.id] = (pts[o.id] ?? 0) + sc[o.id].total; });
    }
    return pts;
  };
  for (const cat of CATS) {
    const cs = w.cats[cat];
    if (cat === w.playerCat || cs.done === 0) continue;
    const ids = catDrivers(w, cat).map((d) => d.id);
    cs.points = cs.races.length === cs.done && cs.races.every((r) => r.grid) ? exact(cs.races) : convert(cs.points, ids, cs.done);
  }
  let champ = c;
  if (c && c.scoring !== SCORING_V && c.round > 0) {
    const ids = [...catDrivers(w, w.playerCat).map((d) => d.id), 'player'];
    const races = c.races ?? [];
    const full = races.length >= c.round && races.every((r) => r.grid);
    const points = full ? exact(races) : convert(c.points, ids, c.round);
    const history = (c.history ?? []).map((h) => {
      const fast = !!h.items?.some((i) => i.k === 'fastest');
      const sc = h.finish ? raceScore(h.finish, true, h.quali, fast) : raceScore(22, false, h.quali);
      return { ...h, pts: sc.total, items: sc.items };
    });
    if (history.length && !full) points.player = history.reduce((s, h) => s + h.pts, 0);
    champ = { ...c, points, history, scoring: SCORING_V };
  } else if (c) champ = { ...c, scoring: SCORING_V };
  w.scoring = SCORING_V;
  return { world: w, champ };
}

// ---------------------------------------------------------------------------------- Piloto Estrela
/**
 * Nota de destaque de cada piloto numa corrida (Piloto Estrela da etapa):
 * pontos da corrida + 2 por posição ganha (para a equipe) + 1,5 por posição acima do que o carro e o
 * piloto prometiam (ranking de força na categoria) + estratégia (volta mais rápida +3, cuidado com pneu
 * até +3). Abandono não concorre.
 */
export function starScores(w: CareerWorld, cat: RacingCategory, race: { order: SimRace['order']; grid?: string[] | null; fastest?: string | null }): { id: string; score: number; note: string }[] {
  const cars = w.cats[cat].cars;
  const ds = catDrivers(w, cat);
  const midRating = [...ds].map((d) => d.rating).sort((a, b) => a - b)[Math.floor(ds.length / 2)] ?? 85;
  const strength = (id: string) => {
    if (id === 'player') return (cars[w.playerTeam] ?? 90) * 0.5 + midRating * 0.5;
    const d = w.drivers.find((x) => x.id === id);
    return d ? (cars[d.team] ?? 90) * 0.5 + d.rating * 0.5 : 0;
  };
  const expRank = new Map([...race.order].map((o) => o.id).sort((a, b) => strength(b) - strength(a)).map((id, i) => [id, i + 1]));
  const sc = scoreRace(race.order, race.grid ?? null, race.fastest ?? null);
  const out: { id: string; score: number; note: string; feat?: boolean }[] = [];
  race.order.forEach((o, i) => {
    if (!o.finished) return;
    const pos = i + 1;
    const g = race.grid ? race.grid.indexOf(o.id) : -1;
    const gained = g >= 0 ? Math.max(0, g + 1 - pos) : 0;
    const over = (expRank.get(o.id) ?? pos) - pos;
    const d = w.drivers.find((x) => x.id === o.id);
    const tyre = d ? Math.max(0, (1.12 - personaFor(d.id, d.age, d.rating).tyreWear) * 12) : 1.5;
    const strat = (race.fastest === o.id ? 3 : 0) + Math.min(3, tyre);
    const score = Math.round((sc[o.id].total + gained * 2 + over * 1.5 + strat) * 10) / 10;
    const bits = [`P${pos}`, `${sc[o.id].total} pts`];
    if (gained) bits.push(`+${gained} ${gained === 1 ? 'posição' : 'posições'}`);
    if (over > 0) bits.push(`${over} acima do carro`);
    if (race.fastest === o.id) bits.push('volta mais rápida');
    const feat = starFeat(pos, g >= 0 ? g + 1 : null);
    if (feat) bits.push(feat);
    if (g === 0 && pos === 1) bits.push(race.fastest === o.id ? 'corrida perfeita (pole + vitória + volta mais rápida)' : 'ponta a ponta');
    out.push({ id: o.id, score, note: bits.join(' · '), feat: !!feat || undefined });
  });
  out.sort((a, b) => b.score - a.score);
  // Regra do ponta a ponta: quem larga na pole e vence é o Piloto Estrela, a não ser que alguém tenha
  // feito um feito histórico (ver starFeat); aí o melhor feito histórico fica com a estrela.
  const win = race.order[0];
  // Pole + vitória + volta mais rápida (corrida perfeita): ninguém tira, nem com feito histórico.
  if (race.grid && win?.finished && race.grid[0] === win.id) {
    const perfect = race.fastest === win.id;
    const best = (perfect ? undefined : out.find((x) => x.feat)) ?? out.find((x) => x.id === win.id);
    if (best) { out.splice(out.indexOf(best), 1); out.unshift(best); }
  }
  return out.map(({ feat: _f, ...x }) => x);
}

/**
 * Feito histórico numa corrida (o que tira a estrela de quem venceu de ponta a ponta):
 * ganhar 15 ou mais posições da largada à chegada, ou subir ao pódio largando da metade de trás do grid (P12 ou pior).
 */
export const FEAT_GAIN = 15;
export const FEAT_PODIUM_FROM = 12;
export function starFeat(pos: number, grid: number | null): string | null {
  if (!grid || pos === 1 && grid === 1) return null;
  if (grid - pos >= FEAT_GAIN) return `feito histórico: +${grid - pos} posições`;
  if (pos <= 3 && grid >= FEAT_PODIUM_FROM) return `feito histórico: pódio largando de P${grid}`;
  return null;
}

const whereOf = (cat: RacingCategory, round: number) => calendarFor(ROUNDS[cat])[round]?.short ?? `Etapa ${round + 1}`;

/** Dá o troféu de Piloto Estrela da etapa (uma vez por etapa). */
function giveStar(w: CareerWorld, pick: StarPick) {
  w.stars ??= [];
  if (w.stars.some((s) => s.year === pick.year && s.cat === pick.cat && s.round === pick.round)) return;
  w.stars.push(pick);
  drec(w, pick.id).awards.push({ year: pick.year, cat: pick.cat, kind: 'estrela', round: pick.round, where: pick.where });
}

function awardStar(w: CareerWorld, cat: RacingCategory, race: { round: number; order: SimRace['order']; grid?: string[] | null; fastest?: string | null }) {
  const top = starScores(w, cat, race)[0];
  if (top) giveStar(w, { year: w.year, cat, round: race.round, id: top.id, score: top.score, note: top.note, where: whereOf(cat, race.round) });
}

/**
 * Uma vez por save (17/12): refaz o Piloto Estrela das etapas do ano já corridas na categoria do
 * jogador com a regra atual (corrida perfeita e ponta a ponta acima de feito histórico). Onde a
 * corrida está guardada é exato; onde só há o histórico, quem fez pole + vitória + volta mais rápida
 * fica com a estrela. O troféu muda de ficha junto.
 */
export function restarPlayerRaces<C extends ChampLike>(w0: CareerWorld, c: C | null): CareerWorld {
  const w = withExtras(structuredClone(w0));
  if (w.starsR === 2) return w;
  const cat = w.playerCat;
  const move = (round: number, pick: Omit<StarPick, 'year' | 'cat' | 'round' | 'where'>) => {
    const old = starOf(w, cat, round);
    if (old?.id === pick.id && !old.est) return;
    if (old) {
      w.stars = w.stars!.filter((s) => s !== old);
      const aw = drec(w, old.id).awards;
      const i = aw.findIndex((a) => a.kind === 'estrela' && a.year === w.year && a.cat === cat && a.round === round);
      if (i >= 0) aw.splice(i, 1);
    }
    giveStar(w, { year: w.year, cat, round, where: whereOf(cat, round), ...pick });
  };
  const n = Math.max(c?.round ?? 0, w.cats[cat].done); // o campeonato conta as etapas do jogador
  for (let k = 0; k < n; k++) {
    const race = c?.races?.find((r) => r.round === k) ?? w.cats[cat].races.find((r) => r.round === k && r.grid);
    if (race) { const top = starScores(w, cat, race)[0]; if (top) move(k, { id: top.id, score: top.score, note: top.note }); continue; }
    const h = c?.history?.find((x) => x.round === k);
    if (h?.quali === 1 && h.finish === 1 && h.items?.some((i) => i.k === 'fastest')) {
      move(k, { id: 'player', score: h.pts, note: 'P1 · corrida perfeita (pole + vitória + volta mais rápida)' });
    }
  }
  w.starsR = 2;
  return w;
}

/** Ranking do ano: quantas vezes cada piloto foi Piloto Estrela da etapa (desempate: soma das notas). */
export function seasonStars(w: CareerWorld, cat: RacingCategory): { id: string; n: number; sum: number }[] {
  const m = new Map<string, { id: string; n: number; sum: number }>();
  for (const s of w.stars ?? []) {
    if (s.year !== w.year || s.cat !== cat) continue;
    const e = m.get(s.id) ?? { id: s.id, n: 0, sum: 0 };
    e.n++; e.sum += s.score; m.set(s.id, e);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || b.sum - a.sum);
}

/** Piloto Estrela de uma etapa já entregue (ou undefined). */
export const starOf = (w: CareerWorld, cat: RacingCategory, round: number, year = w.year) => (w.stars ?? []).find((s) => s.year === year && s.cat === cat && s.round === round);

/**
 * Uma vez por save: entrega o Piloto Estrela das etapas do ano que já foram corridas antes do prêmio.
 * Categorias simuladas: a corrida é refeita igual (mesma semente, mesmos pilotos e carros), então o
 * destaque e os pontos ficam exatos. Categoria do jogador: exata se a corrida está guardada no
 * campeonato; senão, você leva se a sua nota bate a de um vencedor típico, e as outras vão para os
 * rivais que mais se destacaram no ano (marcadas como estimadas).
 */
export function backfillStars<C extends ChampLike>(w0: CareerWorld, c: C | null): CareerWorld {
  const w = withExtras(structuredClone(w0));
  if (w.starsV === 1) return w;
  for (const cat of CATS) {
    const cs = w.cats[cat];
    if (cat !== w.playerCat) {
      const races: SimRace[] = [];
      for (let k = 0; k < cs.done; k++) races.push(cs.races.find((r) => r.round === k && r.grid) ?? simulateRace(w, cat, k));
      races.forEach((r) => awardStar(w, cat, r));
      if (races.length) { // pontos exatos das etapas refeitas
        const pts: Record<string, number> = {};
        for (const r of races) { const sc = scoreRace(r.order, r.grid ?? null, r.fastest ?? null); r.order.forEach((o) => { pts[o.id] = (pts[o.id] ?? 0) + sc[o.id].total; }); }
        cs.points = pts;
      }
      continue;
    }
    const n = c ? c.round : cs.done;
    const st = w.stats!;
    const given = new Map<string, number>();
    const rivals = catDrivers(w, cat).map((d) => ({ id: d.id, v: (st.wins[d.id] ?? 0) * 3 + (st.podiums[d.id] ?? 0) * 1.5 + (st.gained[d.id] ?? 0) * 0.3 + d.rating * 0.01 }));
    for (let k = 0; k < n; k++) {
      const race = c?.races?.find((r) => r.round === k);
      if (race) { awardStar(w, cat, race); continue; }
      const h = c?.history?.find((x) => x.round === k);
      const mine = h?.finish ? raceScore(h.finish, true, h.quali, !!h.items?.some((i) => i.k === 'fastest')).total + Math.max(0, (h.quali ?? h.finish) - h.finish) * 2 : 0;
      const where = whereOf(cat, k);
      if (h?.finish && mine >= 55) {
        giveStar(w, { year: w.year, cat, round: k, id: 'player', score: mine, note: `P${h.finish} · largou P${h.quali ?? '?'}`, where, est: true });
        continue;
      }
      const pick = [...rivals].sort((a, b) => b.v / (1 + (given.get(b.id) ?? 0)) - a.v / (1 + (given.get(a.id) ?? 0)))[0];
      if (!pick) continue;
      given.set(pick.id, (given.get(pick.id) ?? 0) + 1);
      giveStar(w, { year: w.year, cat, round: k, id: pick.id, score: 0, note: 'destaque do ano até aqui (estimado)', where, est: true });
    }
  }
  w.starsV = 1;
  return w;
}

/**
 * Uma vez por save: maior número de posições ganhas numa corrida do ano (desempate). Categorias
 * simuladas: corridas refeitas com a mesma semente; a do jogador: corridas guardadas + histórico dele.
 */
export function fillTieData<C extends ChampLike>(w0: CareerWorld, c: C | null): CareerWorld {
  const w = withExtras(structuredClone(w0));
  const st = w.stats!;
  if (st.bestGain) return w;
  const bg: Record<string, number> = {};
  const take = (r: { order: SimRace['order']; grid?: string[] | null }) => r.order.forEach((o, i) => {
    const g = r.grid ? r.grid.indexOf(o.id) : -1;
    const n = o.finished && g >= 0 ? g - i : 0;
    if (n > (bg[o.id] ?? 0)) bg[o.id] = n;
  });
  for (const cat of CATS) {
    if (cat === w.playerCat) {
      (c?.races ?? []).forEach(take);
      for (const h of c?.history ?? []) if (h.finish && h.quali && h.quali - h.finish > (bg.player ?? 0)) bg.player = h.quali - h.finish;
      continue;
    }
    for (let k = 0; k < w.cats[cat].done; k++) take(w.cats[cat].races.find((r) => r.round === k && r.grid) ?? simulateRace(w, cat, k));
  }
  st.bestGain = bg;
  return w;
}

/**
 * Ranking geral AO VIVO: pontos de carreira das temporadas fechadas + os do ano em curso (pontos do
 * ano × peso da categoria), atualizado a cada corrida. No fim do ano closeSeason grava o ano em
 * careerPts/teamPts e a conta continua igual.
 */
export function liveCareer(w: CareerWorld, playerPoints?: Record<string, number>): { drivers: Record<string, number>; teams: Record<string, number> } {
  const drivers: Record<string, number> = { ...(w.careerPts ?? {}) };
  const teams: Record<string, number> = { ...(w.teamPts ?? {}) };
  const year = seasonCareer(w, playerPoints);
  for (const [id, v] of Object.entries(year.drivers)) drivers[id] = Math.round((drivers[id] ?? 0) + v);
  for (const [k, v] of Object.entries(year.teams)) teams[k] = Math.round((teams[k] ?? 0) + v);
  return { drivers, teams };
}

/** Pontos de carreira do ano em curso: pontos do ano (iguais aos da tabela) + desempenho (CAREER_PERF). */
export function seasonCareer(w: CareerWorld, playerPoints?: Record<string, number>): { drivers: Record<string, number>; teams: Record<string, number>; detail: Record<string, { pts: number; estrelas: number; vitorias: number; podios: number; posicoes: number }> } {
  const st = w.stats ?? emptyStats();
  const drivers: Record<string, number> = {}, teams: Record<string, number> = {};
  const detail: Record<string, { pts: number; estrelas: number; vitorias: number; podios: number; posicoes: number }> = {};
  for (const c of CATS) {
    const stars = new Map(seasonStars(w, c).map((x) => [x.id, x.n]));
    for (const s of catStandings(w, c, playerPoints)) {
      const d = { pts: s.pts, estrelas: stars.get(s.id) ?? 0, vitorias: st.wins[s.id] ?? 0, podios: st.podiums[s.id] ?? 0, posicoes: st.gained[s.id] ?? 0 };
      const v = (d.pts + d.estrelas * CAREER_PERF.estrela + d.vitorias * CAREER_PERF.vitoria + d.podios * CAREER_PERF.podio + d.posicoes * CAREER_PERF.posicao);
      if (!v) continue;
      drivers[s.id] = v; detail[s.id] = d;
      const t = `${c}:${teamOf(w, s.id)}`;
      teams[t] = (teams[t] ?? 0) + v;
    }
  }
  return { drivers, teams, detail };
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
    if (cat === next.playerCat && !next.free) { next.cats[cat].done = playerDone; continue; }
    const st = next.cats[cat];
    const target = cat === next.playerCat ? Math.min(ROUNDS[cat], playerDone) : Math.min(ROUNDS[cat], Math.floor((playerDone * ROUNDS[cat]) / N));
    while (st.done < target) {
      const race = simulateRace(next, cat, st.done);
      addPoints(st.points, race.order, race.grid);
      recordRace(next, cat, race.round, race.order, race.grid);
      recordPitStops(next, cat, race.round, race.order);
      awardStar(next, cat, race);
      marketAfterRace(next, cat, race);
      financeAfterRace(next, cat, race);
      st.races = [...st.races, race].slice(-3);
      saveResult(next, cat, race.round, race);
      (fresh[cat] ??= []).push(race);
      st.done++;
    }
  }
  return { world: next, fresh };
}

/** Classificação do ano de uma categoria. Na do jogador, `playerPoints` são os pontos do campeonato físico. */
export function catStandings(w: CareerWorld, cat: RacingCategory, playerPoints?: Record<string, number>): { id: string; pts: number }[] {
  const pts = cat === w.playerCat && playerPoints && !w.free ? playerPoints : w.cats[cat].points;
  const ids = catDrivers(w, cat).map((d) => d.id);
  // sem equipe: você continua na tabela só com os pontos que fez antes de sair
  if (cat === w.playerCat && (!w.free || (pts.player ?? 0) > 0)) ids.push('player');
  return ids.map((id) => ({ id, pts: pts[id] ?? 0 })).sort((a, b) => b.pts - a.pts || tieBreak(w, cat, a.id, b.id));
}

/**
 * Desempate da classificação (pedido do Victor, 15/12), em todas as categorias:
 * 1) vitórias, 2) pódios, 3) ultrapassagens (posições ganhas no ano), 4) maior número de posições
 * ganhas numa única corrida, 5) melhor volta do ano, 6) posição no ranking geral (pontos de carreira).
 */
export function tieBreak(w: CareerWorld, cat: RacingCategory, a: string, b: string): number {
  const st = w.stats ?? emptyStats();
  const rec = (id: string) => w.rec?.[id];
  const bestGain = (id: string) => st.bestGain?.[id] ?? (rec(id)?.bestGain?.year === w.year && rec(id)?.bestGain?.cat === cat ? rec(id)!.bestGain!.n : 0);
  const bestLap = (id: string) => st.bestLap?.[id] ?? (rec(id)?.bestLap?.year === w.year && rec(id)?.bestLap?.cat === cat ? rec(id)!.bestLap!.t : Infinity);
  const n = (m: Record<string, number> | undefined, id: string) => m?.[id] ?? 0;
  return n(st.wins, b) - n(st.wins, a)
    || n(st.podiums, b) - n(st.podiums, a)
    || n(st.gained, b) - n(st.gained, a)
    || bestGain(b) - bestGain(a)
    || (bestLap(a) === bestLap(b) ? 0 : bestLap(a) < bestLap(b) ? -1 : 1)
    || n(w.careerPts, b) - n(w.careerPts, a)
    || (w.drivers.find((d) => d.id === b)?.rating ?? 0) - (w.drivers.find((d) => d.id === a)?.rating ?? 0);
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
export function closeSeason(w0: CareerWorld, playerPoints0: Record<string, number>, playerTeam: string): { world: CareerWorld; log: SeasonLog } {
  let w: CareerWorld = advanceOthers(w0, ROUNDS[w0.playerCat]).world;
  const wasFree = !!w.free;
  // sem equipe: a categoria dele foi simulada; os pontos dele (de antes de sair) estão lá
  const playerPoints = wasFree ? { ...w.cats[w.playerCat].points } : playerPoints0;
  w = withExtras(structuredClone(w));
  ensureMarket(w, playerPoints); // carreiras antigas: o mercado nasce deduzido da temporada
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
  for (const c of CATS) {
    const tName = (id: string) => catTeam(c, id).name;
    (['campeao', 'vice', 'terceiro'] as const).forEach((kind, k) => {
      const s = table[c][k];
      if (!s || !s.pts) return;
      awards.push({ cat: c, kind, who: nameOf(s.id), id: s.id, value: PRIZE[kind][c], mine: s.id === 'player', note: `${s.pts} pts` });
      if (kind === 'campeao') { drec(w, s.id).titles.push({ year: w.year, cat: c }); trec(w, c, teamOf(w, s.id)).driverTitles.push({ year: w.year, who: nameOf(s.id) }); }
    });
    const g = table[c].map((s) => ({ id: s.id, n: stats.gained[s.id] ?? 0 })).sort((a, b) => b.n - a.n)[0];
    if (g && g.n > 0) awards.push({ cat: c, kind: 'posicoes', who: nameOf(g.id), id: g.id, value: PRIZE.posicoes[c], mine: g.id === 'player', note: `${g.n} posições` });
    const ts = teamStandings(w, c, playerPoints);
    teamChamp[c] = tName(ts[0].id);
    if (ts[0].pts > 0) {
      const mine = c === w.playerCat && ts[0].id === playerTeam;
      awards.push({ cat: c, kind: 'construtores', who: tName(ts[0].id), team: ts[0].id, value: PRIZE.construtores[c], mine, note: `${ts[0].pts} pts${mine ? ' · você leva 10%' : ''}` });
      trec(w, c, ts[0].id).constructors.push(w.year);
    }
    const tp = [...ts].sort((a, b) => b.podiums - a.podiums)[0];
    if (tp && tp.podiums > 0) {
      const mine = c === w.playerCat && tp.id === playerTeam;
      awards.push({ cat: c, kind: 'podios', who: tName(tp.id), team: tp.id, value: PRIZE.podios[c], mine, note: `${tp.podiums} pódios${mine ? ' · você leva 10%' : ''}` });
    }
  }
  for (const c of CATS) {
    // Piloto Estrela do ano: quem mais foi Piloto Estrela das etapas (desempate: soma das notas)
    const sp = seasonStars(w, c)[0];
    if (sp) awards.push({ cat: c, kind: 'estrela', who: nameOf(sp.id), id: sp.id, value: PRIZE.estrela[c], mine: sp.id === 'player', note: `${sp.n} ${sp.n === 1 ? 'vez' : 'vezes'} Piloto Estrela da etapa` });
    else {
      const st = table[c].map((x) => ({ id: x.id, v: (stats.wins[x.id] ?? 0) * 10 + (stats.podiums[x.id] ?? 0) })).sort((a, b) => b.v - a.v)[0];
      if (st && st.v > 0) awards.push({ cat: c, kind: 'estrela', who: nameOf(st.id), id: st.id, value: PRIZE.estrela[c], mine: st.id === 'player', note: `${stats.wins[st.id] ?? 0} vitórias` });
    }
    // Pit Stop Mais Rápido: média do ano de cada equipe (equipes melhores param mais rápido, com variação)
    // média das paradas de verdade do ano (jogo + simuladas); equipe sem paradas registradas usa a média atual
    const pit = TEAMS.map((t) => ({ id: t.id, s: ((g) => (w.pitCrew?.[`${c}:${t.id}`]?.n ? seasonPitAvg(w, c, t.id) : teamPitAvg(w, c, t.id) + g * 0.12))(gauss(r)) })).sort((a, b) => a.s - b.s)[0];
    const mine = c === w.playerCat && pit.id === playerTeam;
    awards.push({ cat: c, kind: 'pitstop', who: catTeam(c, pit.id).name, team: pit.id, value: PRIZE.pitstop[c], mine, note: `média ${pit.s.toFixed(2).replace('.', ',')} s${mine ? ' · você leva 10%' : ''}` });
  }
  // Lenda da Casa (17/12): quem levou a equipe para cima quase sozinho, acima de todas as expectativas
  const legends = hasMarket(w) ? legendPicks(w, planTeamMoves(w, playerPoints, awards), playerPoints) : [];
  for (const p of legends) awards.push({ cat: p.cat, kind: 'lenda', who: nameOf(p.id), id: p.id, value: PRIZE.lenda[p.cat], mine: p.id === 'player', note: `${Math.round(p.share * 100)}% dos pontos da ${p.team} · P${p.pos} com meta P${Math.round(p.meta)}` });
  for (const a of awards) {
    if (a.id) drec(w, a.id).awards.push({ year: w.year, cat: a.cat, kind: a.kind });
    if (a.team) trec(w, a.cat, a.team).awards.push({ year: w.year, kind: a.kind });
  }
  const teamKind = (k: AwardKind) => k === 'podios' || k === 'construtores' || k === 'pitstop';
  const myPrize = awards.filter((a) => a.mine).reduce((s, a) => s + (teamKind(a.kind) ? a.value * 0.1 : a.value), 0);
  w.money! += myPrize; stats.earned += myPrize;

  // pontos de carreira: pontos do ano × peso da categoria (pilotos e equipes), somando com os anos anteriores
  const cp = w.careerPts!, tp = w.teamPts!;
  { // o ano inteiro: pontos + desempenho (estrelas, vitórias, pódios, ultrapassagens) + prêmios do ano
    const year = seasonCareer(w, playerPoints);
    for (const [id, v] of Object.entries(year.drivers)) cp[id] = Math.round((cp[id] ?? 0) + v);
    for (const [key, v] of Object.entries(year.teams)) tp[key] = Math.round((tp[key] ?? 0) + v);
    for (const a of awards) {
      const v = CAREER_AWARD[a.kind][a.cat];
      if (a.id) cp[a.id] = Math.round((cp[a.id] ?? 0) + v);
      if (a.team) tp[`${a.cat}:${a.team}`] = Math.round((tp[`${a.cat}:${a.team}`] ?? 0) + v);
    }
  }

  // sobe e desce por EQUIPE (market.ts): média dos 2 carros (só a média decide), desempates
  const mk = hasMarket(w);
  if (mk) newBatch(w); // notícias do fim de ano num lote só
  for (const p of legends) crownLegend(w, p);
  const before = snapshot(w);
  const teamMoves = planTeamMoves(w, playerPoints, awards.filter((a) => a.kind !== 'lenda'));
  if (mk) { ensureFinance(w, r); financeSeasonEnd(w, playerPoints, teamMoves, r); }
  if (mk) archiveSeason(w, playerPoints, { ...cp }, teamMoves);
  const requests = mk ? fanRequests(w, playerPoints) : [];
  const decision = Object.fromEntries([...w.drivers.map((d) => d.id), 'player'].map((id) => [id, mk ? renewalOf(w, id) : 'renova'])) as Record<string, 'renova' | 'talvez' | 'dispensa'>;
  const moves: Move[] = [];
  const newCat: Record<string, RacingCategory> = {};
  const teamAfter: Record<string, string> = {};
  const moved = new Set<string>();
  const slotAfter = (cat: RacingCategory, slot: string): [RacingCategory, string] => {
    for (const mv of teamMoves) { if (mv.lo === cat && mv.up === slot) return [mv.hi, mv.down]; if (mv.hi === cat && mv.down === slot) return [mv.lo, mv.up]; }
    return [cat, slot];
  };
  for (const mv of teamMoves) {
    const go = (cat: RacingCategory, slot: string, to: RacingCategory, toSlot: string) => {
      for (const d of catDrivers(w, cat).filter((x) => x.team === slot)) { newCat[d.id] = to; teamAfter[d.id] = toSlot; moved.add(d.id); moves.push({ id: d.id, name: nameOf(d.id), from: cat, to }); }
      if (!wasFree && w.playerCat === cat && playerTeam === slot) { newCat.player = to; teamAfter.player = toSlot; moved.add('player'); moves.push({ id: 'player', name: nameOf('player'), from: cat, to }); }
    };
    go(mv.lo, mv.up, mv.hi, mv.down); go(mv.hi, mv.down, mv.lo, mv.up);
    if (mk) pushNews(w, { cat: mv.hi, round: null, kind: 'equipe', text: `${mv.upName} sobe da ${mv.lo} para a ${mv.hi}${mv.filled ? ' (vaga herdada: as equipes aptas não bastaram)' : ''}; ${mv.downName} cai para a ${mv.lo}.` });
  }
  // convites (meritocracia): todo piloto recebe propostas pelo desempenho do ano; a IA decide sozinha
  const score: Record<string, number> = {};
  for (const c of CATS) for (const sx of table[c]) score[sx.id] = seasonScore(table[c], sx.id, stats.gained);
  const want: Record<string, string> = {}; // equipe escolhida por convite
  for (const c of CATS) {
    table[c].forEach((sx, i) => {
      if (sx.id === 'player') return;
      const d = w.drivers.find((x) => x.id === sx.id)!;
      const dest = newCat[sx.id] ?? c;
      const offers = offersFor(w, c, dest, i + 1, score[sx.id], d.team, r);
      const best = offers.sort((a, b) => CATS.indexOf(b.cat) - CATS.indexOf(a.cat) || w.cats[b.cat].cars[b.team] - w.cats[a.cat].cars[a.team])[0];
      if (!best) return;
      if (CATS.indexOf(best.cat) > CATS.indexOf(dest) && r() < 0.85) {
        newCat[sx.id] = best.cat; want[sx.id] = best.team;
        const m = moves.find((x) => x.id === sx.id);
        if (m) { m.to = best.cat; m.via = 'convite'; } else moves.push({ id: sx.id, name: nameOf(sx.id), from: c, to: best.cat, via: 'convite' });
      } else if (best.cat === dest && dest === c && w.cats[c].cars[best.team] > (w.cats[c].cars[d.team] ?? 0) && r() < 0.5) want[sx.id] = best.team;
    });
  }
  // dispensas (diretoria 70% + torcida 30%): "talvez" sai se a equipe achar alguém melhor (metade das vezes)
  const dropped = new Set<string>();
  for (const [id, dec] of Object.entries(decision)) if (dec === 'dispensa' || (dec === 'talvez' && r() < 0.5)) dropped.add(id);
  const invited = new Set(Object.keys(want));
  const reinforced = new Set<string>();
  const requested = new Map<string, string>();
  if (mk) {
    // torcida pede: a equipe tenta trazer o piloto pedido (se ele estiver livre ou numa equipe que não segura)
    for (const q of requests) {
      if (q.id === 'player') { requested.set('player', brandAt(w, q.cat, q.slot)); continue; }
      const d = w.drivers.find((x) => x.id === q.id);
      if (!d || want[d.id]) continue;
      const [toCat, toSlot] = slotAfter(q.cat, q.slot);
      if (CATS.indexOf(toCat) < CATS.indexOf(newCat[d.id] ?? d.cat)) continue; // ninguém desce por pedido
      if (!(dropped.has(d.id) || r() < 0.3)) continue;
      want[d.id] = toSlot; newCat[d.id] = toCat; requested.set(d.id, brandAt(w, q.cat, q.slot));
      const weak = catDrivers(w, q.cat).filter((x) => x.team === q.slot && x.id !== d.id).sort((a, b) => a.rating - b.rating)[0];
      if (weak) dropped.add(weak.id);
      pushNews(w, { cat: toCat, round: null, kind: 'torcida', id: d.id, text: `A torcida pediu e foi atendida: ${d.name} chega à ${catTeam(q.cat, q.slot).name}.` });
    }
    // reforço: cada equipe que subiu troca o piloto mais fraco por um melhor (como time que sobe e se reforça)
    for (const mv of teamMoves) {
      const mates = catDrivers(w, mv.lo).filter((x) => x.team === mv.up && !want[x.id]);
      const weak = mates.sort((a, b) => a.rating - b.rating)[0];
      if (!weak) continue;
      const pool = [...catDrivers(w, mv.hi).filter((x) => dropped.has(x.id) && !want[x.id]), ...table[mv.lo].slice(0, 6).map((s) => w.drivers.find((x) => x.id === s.id)).filter((x): x is WDriver => !!x && !moved.has(x.id) && !want[x.id])];
      const cand = pool.sort((a, b) => b.rating - a.rating)[0];
      if (!cand || cand.rating < weak.rating + 2) continue;
      want[cand.id] = mv.down; newCat[cand.id] = mv.hi; reinforced.add(cand.id); dropped.add(weak.id);
      pushNews(w, { cat: mv.hi, round: null, kind: 'mercado', id: cand.id, text: `Reforço: ${catTeam(mv.lo, mv.up).name} (recém-promovida à ${mv.hi}) contrata ${cand.name} no lugar de ${weak.name}.` });
    }
  }
  const playerPos = table[w.playerCat].findIndex((s) => s.id === 'player') + 1;
  const playerTo = newCat.player ?? w.playerCat;
  const playerTeamNew = teamAfter.player ?? playerTeam;
  // bônus de acesso nos pontos de carreira
  for (const [id, c] of Object.entries(newCat)) {
    const from = id === 'player' ? w.playerCat : w.drivers.find((d) => d.id === id)?.cat;
    if (from && CATS.indexOf(c) > CATS.indexOf(from)) cp[id] = (cp[id] ?? 0) + CATS.slice(CATS.indexOf(from) + 1, CATS.indexOf(c) + 1).reduce((s, x) => s + PROMO_BONUS[x], 0);
  }
  const mySeason: PlayerSeason = {
    year: w.year, cat: w.playerCat, team: playerTeam, pos: playerPos, pts: playerPoints.player ?? 0, wins: stats.wins.player ?? 0,
    podiums: stats.podiums.player ?? 0, gained: stats.gained.player ?? 0, earned: stats.earned, to: playerTo, via: playerTo === w.playerCat ? 'fica' : 'zona',
    ...(wasFree ? { free: true } : {}),
  };

  // evolução por idade e resultado
  for (const d of w.drivers) {
    const pos = table[d.cat].findIndex((s) => s.id === d.id) + 1;
    const form = pos > 0 ? (11 - pos) * 0.08 : 0; // bom ano dá confiança, ano ruim derruba um pouco
    const growth = d.age < 20 ? 2.6 : d.age < 23 ? 1.8 : d.age < 27 ? 0.7 : d.age < 31 ? 0 : d.age < 34 ? -1 : -2;
    d.rating = Math.round(clamp(d.rating + growth + form + gauss(r) * 1.3, 40, 97) * 10) / 10;
    d.age++;
    if (newCat[d.id]) d.cat = newCat[d.id];
    if (teamAfter[d.id] && !want[d.id]) d.team = teamAfter[d.id];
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
      // com o caixa: carro do ano = estrutura + investimento + pouca sorte (equipe grande fica grande)
      const lv = carLevel(w, c, t.id, gauss(r));
      if (lv != null) { st.cars[t.id] = 100 - CAR_SPREAD[c] * 8 * (1 - lv); continue; }
      const base = 100 - CAR_SPREAD[c] * 4;
      st.cars[t.id] = clamp(st.cars[t.id] + (base - st.cars[t.id]) * 0.15 + gauss(r) * CAR_SPREAD[c] * 1.6, 100 - CAR_SPREAD[c] * 8, 100);
    }
    // o melhor carro fica em 100 (referência do ritmo)
    const best = Math.max(...Object.values(st.cars));
    for (const t of TEAMS) st.cars[t.id] = Math.round((st.cars[t.id] + 100 - best) * 10) / 10;
    st.points = {}; st.done = 0; st.races = [];
  }
  applyTeamMoves(w, teamMoves, r); // marcas trocam de vaga; carro fraco para quem sobe, forte para quem cai

  // mercado: quem mudou de categoria procura equipe; 25% dos outros também trocam
  w.playerCat = playerTo;
  w.playerTeam = playerTeamNew;
  // dispensados no meio do ano voltam ao mercado
  for (const d of w.drivers) if (d.bench) { d.bench = false; d.team = ''; }
  if (w.free) w.free.offer = null;
  for (const c of CATS) {
    const list = catDrivers(w, c);
    // livres: dispensados (diretoria + torcida), convidados, reforços e pedidos da torcida
    const free = mk ? list.filter((d) => dropped.has(d.id) || !!want[d.id] || !d.team) : list.filter((d) => moves.some((m) => m.id === d.id) || r() < 0.25 || !d.team);
    // a categoria nova do jogador: a equipe dele tem uma vaga reservada
    const reserved: Record<string, number> = c === playerTo && !wasFree ? { [playerTeamNew]: 1 } : {};
    if (c === playerTo && !wasFree) {
      const mates = list.filter((d) => d.team === playerTeamNew && !free.includes(d)).sort((a, b) => b.rating - a.rating);
      mates.slice(1).forEach((d) => free.push(d));
    }
    for (const d of list) if (want[d.id] && !free.includes(d)) free.push(d);
    seat(w, c, free, r, reserved, want);
  }
  // quantidade certa: 22 por categoria fora a do jogador (21); quem sobra é quem teve o pior ano
  balance(w, r, playerTeamNew, score);
  repairSlots(w);

  uniqueCodes(w);
  // convites para o jogador (o histórico do ano decide): ele escolhe na tela do fim do ano
  // sem equipe: as equipes olham a nota de quando você correu (que cai com o tempo parado) e o que fez no ano
  const myScore = wasFree ? Math.max(w.free!.score, playerPos ? (score.player ?? 0) * 0.8 : 0) : score.player ?? 0;
  const myPos = playerPos || 22;
  let offers = offersFor(w0, w0.playerCat, playerTo, myPos, myScore, wasFree ? '' : playerTeamNew, r, true);
  if (mk) {
    settleMarket(w, before, { moved, requested, reinforced, dropped, invited, retired, year: w.year + 1 });
    if (hasFin(w)) { fanFloor(w); biddingNews(w, w.year + 1, r); rookieArrives(w, w.playerCat); sponsorWindow(w, 'pre', r, w.year + 1); }
    offers = playerOffers(w, offers, { renewed: !wasFree && !dropped.has('player'), playerPos: myPos, from: w0.playerCat, score: myScore, requested: requested.get('player') ?? null, free: wasFree, boost: !wasFree && teamMoves.some((mv) => mv.lo === w0.playerCat && mv.up === playerTeam) ? (legends.some((p) => p.id === 'player') ? 'lenda' : 'subida') : undefined }, r);
    const lost = wasFree || dropped.has('player');
    market(w).mustChoose = !wasFree && dropped.has('player') && offers.length > 0;
    market(w).salary = undefined;
    pushNews(w, { cat: w.playerCat, round: null, kind: 'voce', me: true, text: !lost ? `A ${catTeam(playerTo, playerTeamNew).name} quer continuar com você. Veja as propostas antes da 1ª etapa.`
      : offers.length ? (wasFree ? `Você recebeu ${offers.length} ${offers.length > 1 ? 'propostas' : 'proposta'} para voltar a correr. Elas valem até a 1ª etapa.` : `A ${catTeam(w0.playerCat, playerTeam).name} não renovou com você. Escolha uma das propostas antes da 1ª etapa.`)
      : `Nenhuma equipe te chamou para ${w.year + 1}. Você começa o ano sem equipe: clique em CONTINUAR etapa por etapa e espere uma vaga abrir.` });
  }
  // dispensado e sem proposta nenhuma: começa o ano sem equipe (um reserva fica com a vaga)
  if (!wasFree && dropped.has('player') && offers.length === 0) makeFree(w, r, myScore, { year: w.year + 1, round: 0 });
  w.offers = offers;
  w.history = [...w.history!, mySeason];
  w.stats = emptyStats();
  const log: SeasonLog = { year: w.year, champions, moves, retired, player: { cat: w0.playerCat, pos: playerPos, to: playerTo }, awards, teamChamp, offers,
    teamMoves: teamMoves.flatMap((mv) => [{ team: mv.upName, from: mv.lo, to: mv.hi, filled: mv.filled }, { team: mv.downName, from: mv.hi, to: mv.lo }]),
    news: mk ? market(w).news.filter((n) => n.b === market(w).batch).map((n) => n.text) : undefined };
  w.log = [...w.log, log];
  if (mk) { seasonHeadlines(w, log); log.news = market(w).news.filter((n) => n.b === market(w).batch).map((n) => n.text); }
  w.year++;
  // pit stop: ano novo zera as paradas; a fase volta a meio caminho (a equipe de boxes muda pouco)
  for (const k of Object.keys(w.pitCrew ?? {})) { const f = w.pitCrew![k].form * 0.5; w.pitCrew![k] = { ...newCrewSeason(), form: f }; }
  return { world: w, log };
}

/** Garante 22 pilotos por categoria (21 na do jogador): o jogador ocupa a vaga de quem desce/sobe no lugar dele. */
function balance(w: CareerWorld, r: () => number, playerTeam: string, score: Record<string, number> = {}) {
  for (let pass = 0; pass < 4; pass++) {
    for (let k = 0; k < CATS.length; k++) {
      const c = CATS[k];
      const want = seatsFor(w, c);
      const list = catDrivers(w, c);
      if (list.length > want) {
        // sobra: o mais fraco desce (ou sobe, se for a F4 com falta em cima)
        const sc = (d: WDriver) => score[d.id] ?? d.rating / 100;
        const extra = list.sort((a, b) => sc(a) - sc(b)).slice(0, list.length - want);
        const other = [...CATS].sort((a, b) => Math.abs(CATS.indexOf(a) - k) - Math.abs(CATS.indexOf(b) - k)).find((x) => catDrivers(w, x).length < seatsFor(w, x));
        if (!other) { w.drivers = w.drivers.filter((d) => !extra.includes(d)); continue; }
        seat(w, other, extra, r, other === w.playerCat && !w.free ? { [playerTeam]: 1 } : {});
      }
    }
  }
}

/** Garante 2 por equipe (1 + você na sua): quem sobra numa equipe cheia vai para uma vaga aberta da mesma categoria. */
function repairSlots(w: CareerWorld) {
  for (const c of CATS) {
    const list = catDrivers(w, c);
    const cap = (slot: string) => (c === w.playerCat && slot === w.playerTeam && !w.free ? 1 : 2);
    const slots = Object.keys(w.cats[c].cars);
    const counts = teamCounts(list);
    for (const slot of Object.keys(counts)) {
      while ((counts[slot] ?? 0) > cap(slot)) {
        const open = slots.filter((x) => (counts[x] ?? 0) < cap(x)).sort((a, b) => w.cats[c].cars[a] - w.cats[c].cars[b])[0];
        if (!open) break;
        const out = list.filter((d) => d.team === slot).sort((a, b) => a.rating - b.rating)[0];
        out.team = open; counts[slot]--; counts[open] = (counts[open] ?? 0) + 1;
      }
    }
    for (const d of list) if (!slots.includes(d.team)) { const open = slots.find((x) => (counts[x] ?? 0) < cap(x)); if (open) { d.team = open; counts[open] = (counts[open] ?? 0) + 1; } }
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

// ---------------------------------------------------------------------------------- sem equipe
/**
 * Põe alguém na vaga `slot` da categoria: o melhor dispensado do ano dessa categoria volta; se não houver,
 * sobe um estreante. Devolve o piloto.
 */
export function fillSeat(w: CareerWorld, cat: RacingCategory, slot: string, r: () => number): WDriver {
  const back = w.drivers.filter((d) => d.bench && d.cat === cat).sort((a, b) => b.rating - a.rating)[0];
  if (back) { back.bench = false; back.team = slot; return back; }
  const used = new Set(w.drivers.map((d) => d.name));
  const nums = new Set(catDrivers(w, cat).map((d) => d.number));
  const n = w.drivers.reduce((m, d) => Math.max(m, Number(d.id.replace(/\D/g, '')) || 0), 100) + 1;
  const d = newDriver(r, `w${n}`, cat, used, nums, true);
  d.team = slot;
  w.drivers.push(d);
  uniqueCodes(w);
  return d;
}

/** O jogador fica sem equipe: um reserva assume a vaga dele (a categoria segue com 22 pilotos de IA). */
export function makeFree(w: CareerWorld, r: () => number, score: number, since: { year: number; round: number }): WDriver {
  w.free = { since, score: Math.max(0.05, Math.min(1, score)), idle: 0, offer: null };
  const res = fillSeat(w, w.playerCat, w.playerTeam, r);
  w.offers = [];
  if (hasMarket(w)) {
    const m = market(w);
    m.salary = 0; m.mustChoose = false;
    const neg = (m as { neg?: { injury: number } }).neg; if (neg) neg.injury = 0;
  }
  return res;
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

/** Nota do ano (0..1): posição no campeonato, pontos em relação ao campeão e posições ganhas. */
function seasonScore(list: { id: string; pts: number }[], id: string, gained: Record<string, number>): number {
  const i = list.findIndex((x) => x.id === id);
  const top = list[0]?.pts || 1;
  const gMax = Math.max(1, ...list.map((x) => gained[x.id] ?? 0));
  return 0.55 * (1 - i / Math.max(1, list.length - 1)) + 0.25 * ((list[i]?.pts ?? 0) / top) + 0.2 * ((gained[id] ?? 0) / gMax);
}

/**
 * Convites de fim de ano, iguais para o jogador e para a IA (meritocracia):
 * - todo piloto recebe 1 ou 2 propostas de equipes da categoria onde vai correr, do nível do ano dele;
 * - subir uma categoria por convite, fora da zona de acesso, só com ano muito forte (nota ≥ 0,62, chance pequena);
 * - pular duas (F4 → F2) só o campeão dominante, e nem sempre (~35%);
 * - pular três (F4 → F1) é raríssimo (~4%, campeão quase perfeito, equipe fraca).
 */
function offersFor(w: CareerWorld, from: RacingCategory, dest: RacingCategory, pos: number, score: number, myTeam: string, r: () => number, forPlayer = false): Offer[] {
  const out: Offer[] = [];
  const k = CATS.indexOf(from);
  const best = (c: RacingCategory) => [...TEAMS].sort((a, b) => w.cats[c].cars[b.id] - w.cats[c].cars[a.id]).map((t) => t.id); // melhor → pior
  const salary = (c: RacingCategory) => Math.round((SIGNING[c] * (0.6 + score * 0.8)) / 10_000) * 10_000;
  const add = (team: string | undefined, cat: RacingCategory, why: string) => {
    if (!team || (cat === dest && team === myTeam) || out.some((o) => o.team === team && o.cat === cat)) return;
    out.push({ team, cat, salary: salary(cat), why });
  };
  const pickNear = (list: string[], idx: number) => list[Math.max(0, Math.min(list.length - 1, Math.round(idx + (r() - 0.5) * 4)))];
  // mesma categoria (a de destino): equipes do nível do ano do piloto
  const same = best(dest);
  const nSame = forPlayer ? 2 : r() < 0.5 ? 1 : 2;
  for (let i = 0; i < nSame; i++) add(pickNear(same, (1 - score) * 10), dest, `proposta da ${dest}`);
  const up1 = CATS[k + 1], up2 = CATS[k + 2], up3 = CATS[k + 3];
  const inZone = up1 && dest === up1;
  if (up1) {
    if (inZone) { // já sobe: outras equipes de cima disputam o piloto
      const n = pos <= 2 ? 3 : pos <= 4 ? 2 : 1;
      const teams = best(up1);
      for (let i = 0; i < n; i++) add(pickNear(teams, pos <= 2 ? 2 : 6), up1, `P${pos} na ${from}`);
    } else if (score >= 0.62 && r() < Math.min(0.5, (score - 0.6) * 2.5)) { // sem a zona: só com um ano muito forte
      add(best(up1).slice(-5)[Math.floor(r() * 5)], up1, `ano forte na ${from} (P${pos})`);
    }
  }
  if (up2 && pos === 1 && score >= 0.9 && r() < 0.35) add(best(up2).slice(-4)[Math.floor(r() * 4)], up2, `campeão da ${from}: pula a ${up1}`);
  if (up3 && pos === 1 && score >= 0.96 && r() < 0.04) add(best(up3).slice(-2)[Math.floor(r() * 2)], up3, `campeão dominante da ${from}: direto para a ${up3}!`);
  return out.slice(0, 5);
}

/** Salário por etapa: base da categoria, mais prestígio paga mais. */
export const SALARY_RACE: Record<RacingCategory, number> = { F4: 15_000, F3: 60_000, F2: 160_000, F1: 600_000 };

/**
 * Propostas do jogador com o mercado: renovação da própria equipe ("Quer continuar?"), interesse imparcial
 * (50% desempenho, 20% fãs, 15% pedido da torcida, 15% encaixe de prestígio), rótulo, luvas, salário e companheiro real.
 */
function playerOffers(w: CareerWorld, base: Offer[], ctx: { renewed: boolean; playerPos: number; from: RacingCategory; score: number; requested: string | null; free?: boolean; boost?: 'subida' | 'lenda' }, r: () => number): Offer[] {
  const k = CATS.indexOf(ctx.from);
  const myLevel = 1 + ctx.score * 4;
  const fans = driverFans(w, 'player');
  const mateOf = (cat: RacingCategory, slot: string) => catDrivers(w, cat).filter((d) => d.team === slot).sort((a, b) => b.rating - a.rating)[0]?.id ?? null;
  const decorate = (o: Offer): Offer | null => {
    const gap = CATS.indexOf(o.cat) - k;
    const pr = prestige(w, o.cat, o.team);
    const perf = Math.max(0, Math.min(100, ctx.score * 100 - Math.max(0, gap) * 18 + (ctx.playerPos <= 3 ? 10 : 0)));
    const fanN = Math.max(0, Math.min(100, (Math.log10(Math.max(1, fans)) / Math.log10(Math.max(10, teamFans(w, o.cat, o.team)))) * 100));
    const req = ctx.requested && brandAt(w, o.cat, o.team) === ctx.requested ? 100 : 0;
    const fit = Math.max(0, 100 - Math.abs(pr - myLevel) * 25);
    const watched = o.why.startsWith('Lenda') ? 30 : o.why.startsWith('interesse') ? (o.why.includes('quer') ? 20 : 10) : 0; // olheiros do meio do ano / Lenda da Casa
    const interest = Math.min(100, Math.round(0.5 * perf + 0.2 * fanN + 0.15 * req + 0.15 * fit) + watched);
    const label: Offer['label'] = gap >= 2 ? 'Quase impossível' : interest >= 70 || o.own ? 'Possível' : 'Difícil';
    if (label === 'Quase impossível' && ctx.playerPos !== 1) return null;
    if (label === 'Difícil' && !o.why.startsWith('garantia') && !o.why.startsWith('interesse') && !o.why.startsWith('Lenda') && r() < 0.5) return null; // metade das difíceis não se concretiza
    // equipe rica paga mais (caixa)
    const ex = o.own && ctx.boost ? (ctx.boost === 'lenda' ? { luvas: 4, etapa: 2.2 } : { luvas: 2.5, etapa: 1.6 }) : { luvas: 1, etapa: 1 };
    const perRace = Math.round((SALARY_RACE[o.cat] * (0.7 + 0.15 * pr) * (0.8 + ctx.score * 0.4) * (0.75 + 0.5 * wealth(w, o.cat, o.team)) * ex.etapa) / 1000) * 1000;
    const salary = o.own ? Math.round(o.salary * (ctx.boost ? 1 : 0.4) * ex.luvas / 10_000) * 10_000 : Math.round(o.salary * (0.8 + 0.1 * pr) / 10_000) * 10_000;
    const mate = o.own ? catDrivers(w, o.cat).filter((d) => d.team === o.team).sort((a, b) => b.rating - a.rating)[0]?.id ?? null : mateOf(o.cat, o.team);
    return { ...o, interest, label, perRace, salary, mate, requested: req > 0 || undefined };
  };
  const list: Offer[] = [];
  if (ctx.renewed) {
    if (ctx.boost) { // a equipe subiu com você: patrocinadores grandes da categoria nova bancam uma renovação fora da curva
      const big = SPONSOR_DB.filter((x) => (x.tier === 'master' || x.tier === 'oficial') && TIER_CATS[x.tier].includes(w.playerCat));
      const pick: string[] = [];
      while (pick.length < 3 && pick.length < big.length) { const c = big[Math.floor(r() * big.length)].id; if (!pick.includes(c)) pick.push(c); }
      list.push({ team: w.playerTeam, cat: w.playerCat, salary: SIGNING[w.playerCat] * (0.6 + ctx.score * 0.8), why: ctx.boost === 'lenda' ? 'renovação extraordinária do Prêmio Lendário' : 'renovação extraordinária: a equipe subiu com você', own: true, extra: ctx.boost, sponsors: pick });
    } else list.push({ team: w.playerTeam, cat: w.playerCat, salary: SIGNING[w.playerCat] * (0.6 + ctx.score * 0.8), why: 'renovação', own: true });
  }
  // equipes que ficaram de olho durante o ano: a proposta vem (a marca pode ter mudado de categoria)
  if (!ctx.free) for (const it of interestsNow(w)) {
    const at = CATS.flatMap((c) => Object.keys(w.cats[c].cars).map((s) => ({ c, s }))).find(({ c, s }) => brandAt(w, c, s) === it.brand);
    if (!at || (at.c === w.playerCat && at.s === w.playerTeam) || CATS.indexOf(at.c) < k) continue;
    const i = base.findIndex((b) => b.cat === at.c && b.team === at.s);
    if (i >= 0) base.splice(i, 1);
    list.push({ team: at.s, cat: at.c, salary: SIGNING[at.c] * (0.6 + ctx.score * 0.8), why: `interesse desde a etapa ${it.round + 1}${it.level === 2 ? ' (quer você)' : ''}` });
  }
  // Lenda da Casa: a equipe onde você é lenda sempre te chama de volta (se você não estiver nela)
  for (const b of legendOf(w, 'player')) {
    const at = CATS.flatMap((c) => Object.keys(w.cats[c].cars).map((s) => ({ c, s }))).find(({ c, s }) => brandAt(w, c, s) === b);
    if (!at || (!ctx.free && at.c === w.playerCat && at.s === w.playerTeam) || list.some((o) => o.cat === at.c && o.team === at.s)) continue;
    const i = base.findIndex((x) => x.cat === at.c && x.team === at.s);
    if (i >= 0) base.splice(i, 1);
    list.push({ team: at.s, cat: at.c, salary: SIGNING[at.c] * (0.8 + ctx.score * 0.8) * 2, why: 'Lendário: a equipe te quer de volta' });
  }
  list.push(...base);
  let out = list.map(decorate).filter((o): o is Offer => !!o);
  // garantia: top 3 da categoria sempre recebe ao menos uma proposta da categoria de cima (conferida depois do sorteio das difíceis)
  const up = CATS[k + 1];
  if (up && ctx.playerPos <= 3 && w.playerCat !== up && !out.some((o) => o.cat === up && !o.own)) {
    const teams = Object.keys(w.cats[up].cars).sort((a, b) => w.cats[up].cars[a] - w.cats[up].cars[b]);
    const g = decorate({ team: teams[Math.floor(r() * Math.min(4, teams.length))], cat: up, salary: SIGNING[up] * (0.6 + ctx.score * 0.8), why: `garantia: P${ctx.playerPos} na ${ctx.from}` });
    if (g) out.splice(out[0]?.own ? 1 : 0, 0, g);
  }
  // vaga garantida só para quem fez um ano razoável; quem foi mal (ou está parado) pode ficar sem equipe
  if (!ctx.free && ctx.score >= 0.5 && !out.some((o) => !o.own)) {
    const c = w.playerCat;
    const t = Object.keys(w.cats[c].cars).filter((x) => x !== w.playerTeam).sort((a, b) => w.cats[c].cars[a] - w.cats[c].cars[b])[0];
    const d = decorate({ team: t, cat: c, salary: SIGNING[c] * 0.5, why: 'garantia: vaga aberta' });
    if (d) out.push({ ...d, label: 'Possível' });
  }
  out = out.slice(0, 6);
  return out;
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
  if (hasMarket(w)) { market(w).salary = offer.perRace; market(w).mustChoose = false; }
  if (offer.own) { w.offers = []; return w; } // fica: só assina (luvas + salário)
  const before = hasMarket(w) ? snapshot(w) : null;
  w.playerCat = offer.cat; w.playerTeam = offer.team;
  const wasFree = !!w.free;
  w.free = undefined; // volta a correr
  if (!wasFree) balance(w, r, offer.team);
  makeRoomForPlayer(w, offer.team, r, wasFree);
  repairSlots(w);
  if (before) {
    settleMarket(w, before, { moved: new Set(), requested: offer.requested ? new Map([['player', brandAt(w, offer.cat, offer.team)]]) : new Map(), reinforced: new Set(), dropped: new Set(), invited: new Set(['player']), retired: [] });
    fanFloor(w);
    pushNews(w, { cat: offer.cat, round: null, kind: 'mercado', me: true, id: 'player', text: `{voce} assina com a ${catTeam(offer.cat, offer.team).name} (${offer.cat}).` });
  }
  const h = w.history![w.history!.length - 1];
  if (h) { h.to = offer.cat; h.via = 'convite'; h.toTeam = offer.team; h.earned += offer.salary; }
  w.offers = [];
  uniqueCodes(w);
  return w;
}
