/**
 * Dinheiro da Formula V8 (fase 1, validada pelo Victor em 16/12):
 *
 * - Caixa de cada equipe (por marca: viaja com ela entre categorias). Entra: prêmio da categoria no fim
 *   do ano (posição no campeonato de equipes), dinheiro por pontos a cada corrida, patrocínios e o aporte
 *   do dono. Sai: operação e o investimento no carro.
 * - Estrutura (0 a 100): muda devagar. Carro do ano = estrutura + investimento + pouca sorte. Equipe
 *   grande fica grande (quase nunca cai); se cair, recebe "paraquedas" por 1 ano.
 * - Patrocinadoras (sponsors.ts) fecham com equipes e com pilotos: cada uma decide se entra e quanto
 *   oferece, alvo por alvo (fãs 40%, desempenho 40%, projeção/prestígio 20%). Janelas: pré-temporada,
 *   meio do ano e fim do ano (renova ou sai). Patrocínio da equipe: cada piloto recebe 5%.
 *   Patrocínio pessoal do jogador chega como proposta (aceita ou recusa).
 * - Salário: equipe rica paga mais (teto pelo caixa). Disputa por pilotos entre equipes.
 */
import type { RacingCategory } from './types';
import { CATS, ROUNDS, catDrivers, catStandings, type CareerWorld, type SimRace } from './world';
import { FAN_DRIVER, FAN_TEAM, brandAt, carRank, driverFans, hasMarket, market, nameOf, prestige, pushNews, teamFans, teamTable, VOCE } from './market';
import { SPONSOR_DB, TIER_CATS, TIER_DEALS, sponsorById, type Sponsor } from './sponsors';
import { rawTeam } from './catTeams';
import { exclusiveAt } from './asks';

// ------------------------------------------------------------------------------------------- tipos
export interface Deal {
  id: string; sp: string; kind: 'team' | 'driver';
  /** marca da equipe ('F4:kestrel') ou id do piloto */
  key: string;
  cat: RacingCategory; perYear: number; from: number; until: number;
  /** bônus por vitória */
  bonusWin: number;
  /** sai se a equipe cair de categoria */
  exitOnDrop: boolean;
}
export interface SpOffer { sp: string; perYear: number; years: number; bonusWin: number; cat: RacingCategory; why: string; year: number }
export interface FinState {
  cash: Record<string, number>;
  struct: Record<string, number>;
  deals: Deal[];
  /** propostas de patrocínio pessoal para o jogador */
  offers: SpOffer[];
  /** desempenho do ano que fechou (0..1) por marca e por piloto: base da janela da pré-temporada */
  lastTeam: Record<string, number>;
  lastDriver: Record<string, number>;
  /** paraquedas: marca → ano em que recebe */
  parachute: Record<string, number>;
  /** últimos ganhos do jogador por etapa: prêmio, salário, patrocínios */
  income?: { prize: number; salary: number; personal: number; team: number; bonus: number };
  seq: number;
}

// ------------------------------------------------------------------------------------------- números
const M = 1e6;
/** prêmio da categoria às equipes no fim do ano (pela posição no campeonato de equipes) */
const CAT_PRIZE_F1 = [140, 115, 95, 80, 68, 58, 50, 43, 37, 32, 28].map((x) => x * M);
const CAT_SCALE: Record<RacingCategory, number> = { F1: 1, F2: 0.22, F3: 0.06, F4: 0.015 };
export const catPrize = (cat: RacingCategory, pos: number) => Math.round(CAT_PRIZE_F1[Math.min(10, pos - 1)] * CAT_SCALE[cat]);
/** por ponto (tabela 25-18-15...) que a equipe faz numa corrida */
const PT_VALUE: Record<RacingCategory, number> = { F1: 160e3, F2: 35e3, F3: 9e3, F4: 2.5e3 };
const RACE_PTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
/** custo de operação do ano e aporte do dono (antes da estrutura) */
const OP_COST: Record<RacingCategory, number> = { F1: 380 * M, F2: 80 * M, F3: 20 * M, F4: 4.5 * M };
const OWNER: Record<RacingCategory, number> = { F1: 300 * M, F2: 62 * M, F3: 15.5 * M, F4: 3.6 * M };
/** investimento que leva o carro ao topo (referência) */
const INVEST_REF: Record<RacingCategory, number> = { F1: 160 * M, F2: 32 * M, F3: 8 * M, F4: 1.8 * M };
/** salário anual de referência de um piloto na categoria (R$) */
export const SALARY_YEAR: Record<RacingCategory, number> = { F1: 6 * M, F2: 1.3 * M, F3: 0.36 * M, F4: 0.09 * M };
export const DRIVER_SHARE = 0.05;
const OWNERS = new Set(['falume', 'v8', 'million', 'hallschool', 'clubedoroi']);

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round10k = (v: number) => Math.round(v / 1e4) * 1e4;
const slotsOf = (w: CareerWorld, cat: RacingCategory) => Object.keys(w.cats[cat].cars);
const teamOf = (w: CareerWorld, id: string) => (id === 'player' ? w.playerTeam : w.drivers.find((d) => d.id === id)?.team ?? '');
const catOf = (w: CareerWorld, id: string): RacingCategory | null => (id === 'player' ? w.playerCat : w.drivers.find((d) => d.id === id)?.cat ?? null);
const logN = (v: number, [lo, hi]: [number, number]) => clamp((Math.log(Math.max(v, 1)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)), 0, 1);

/** Marca de uma das 5 marcas do criador: dona da equipe, nunca sai. */
export function isOwnerBrand(key: string): boolean {
  const [c, s] = key.split(':') as [RacingCategory, string];
  return c === 'F4' && OWNERS.has(rawTeam(c, s).sponsor ?? '');
}

export const hasFin = (w: CareerWorld | null) => !!(w && hasMarket(w) && (market(w) as { fin?: FinState }).fin);
export function fin(w: CareerWorld): FinState { return (market(w) as { fin?: FinState }).fin!; }

/** Onde está uma marca agora (categoria e vaga). */
export function whereBrand(w: CareerWorld, key: string): { cat: RacingCategory; slot: string } | null {
  for (const c of CATS) for (const s of slotsOf(w, c)) if (brandAt(w, c, s) === key) return { cat: c, slot: s };
  return null;
}

// ------------------------------------------------------------------------------------------- início
/** Cria o caixa, a estrutura e a 1ª rodada de patrocínios (uma vez; deduzido do mundo atual). */
export function ensureFinance(w: CareerWorld, r: () => number = Math.random): boolean {
  if (!hasMarket(w) || hasFin(w)) return false;
  const f: FinState = { cash: {}, struct: {}, deals: [], offers: [], lastTeam: {}, lastDriver: {}, parachute: {}, seq: 1 };
  (market(w) as { fin?: FinState }).fin = f;
  for (const c of CATS) {
    const n = slotsOf(w, c).length;
    for (const s of slotsOf(w, c)) {
      const b = brandAt(w, c, s);
      const rank = carRank(w, c, s);
      const titles = w.teamRec?.[`${c}:${s}`]?.constructors.length ?? 0;
      f.struct[b] = Math.round(clamp(28 + 62 * (1 - (rank - 1) / Math.max(1, n - 1)) + titles * 3 + (r() - 0.5) * 6, 10, 98));
      f.cash[b] = round10k(OWNER[c] * (0.15 + 0.25 * f.struct[b] / 100));
      f.lastTeam[b] = 1 - (rank - 1) / Math.max(1, n - 1);
    }
    const t = catStandings(w, c);
    const ds = catDrivers(w, c);
    for (const d of ds) {
      const i = t.findIndex((x) => x.id === d.id);
      f.lastDriver[d.id] = i >= 0 && w.cats[c].done ? 1 - i / Math.max(1, t.length - 1) : clamp((d.rating - 70) / 25, 0, 1);
    }
    if (c === w.playerCat) {
      const h = w.history?.[w.history.length - 1];
      const i = t.findIndex((x) => x.id === 'player');
      f.lastDriver.player = w.cats[c].done && i >= 0 ? 1 - i / Math.max(1, t.length - 1) : h ? clamp(1 - (h.pos - 1) / 21, 0, 1) : 0.4;
    }
  }
  sponsorWindow(w, 'pre', r, w.year);
  return true;
}

// ------------------------------------------------------------------------------------------- atratividade
function teamPerfNow(w: CareerWorld, cat: RacingCategory): Record<string, number> {
  const t = teamTable(w, cat);
  const out: Record<string, number> = {};
  t.forEach((row, i) => { out[row.slot] = 1 - i / Math.max(1, t.length - 1); });
  return out;
}
function driverPerfNow(w: CareerWorld, cat: RacingCategory): Record<string, number> {
  const t = catStandings(w, cat);
  const out: Record<string, number> = {};
  t.forEach((row, i) => { out[row.id] = 1 - i / Math.max(1, t.length - 1); });
  return out;
}
/** Equipe: fãs 40% + desempenho 40% + prestígio 20%. */
export function teamAttr(w: CareerWorld, cat: RacingCategory, slot: string, perf: number): number {
  return 0.4 * logN(teamFans(w, cat, slot), FAN_TEAM[cat]) + 0.4 * perf + 0.2 * (prestige(w, cat, slot) - 1) / 4;
}
/** Piloto: fãs 40% + desempenho 40% + projeção (jovem e no topo: vai subir) 20%. */
export function driverAttr(w: CareerWorld, cat: RacingCategory, id: string, perf: number): { a: number; proj: number } {
  const age = id === 'player' ? 20 : w.drivers.find((d) => d.id === id)?.age ?? 25;
  const proj = clamp((perf - 0.6) * 2.5, 0, 1) * (age <= 22 ? 1 : age <= 26 ? 0.7 : 0.35) * (cat === 'F1' ? 0.5 : 1);
  return { a: 0.4 * logN(driverFans(w, id), FAN_DRIVER[cat]) + 0.4 * perf + 0.2 * proj, proj };
}
/** Quanto a empresa oferece por ano nesse alvo (cada alvo um valor). */
export function sponsorValue(sp: Sponsor, cat: RacingCategory, attr: number, kind: 'team' | 'driver', noise: number): number {
  const top = TIER_CATS[sp.tier][0];
  const catMult = cat === top ? 1 : 0.3;
  return round10k(sp.base * catMult * (kind === 'team' ? 1 : 0.3) * (0.55 + 0.75 * attr) * (0.9 + 0.2 * noise));
}

const activeDeals = (f: FinState, year: number) => f.deals.filter((d) => d.from <= year && d.until >= year);
export const dealsOfTeam = (w: CareerWorld, key: string, year = w.year) => hasFin(w) ? activeDeals(fin(w), year).filter((d) => d.kind === 'team' && d.key === key) : [];
export const dealsOfDriver = (w: CareerWorld, id: string, year = w.year) => hasFin(w) ? activeDeals(fin(w), year).filter((d) => d.kind === 'driver' && d.key === id) : [];
const sectorOf = (d: Deal) => sponsorById(d.sp)?.sector;

// ------------------------------------------------------------------------------------------- janelas
/**
 * Janela de patrocínio. 'pre': começo de ano (contratos vencidos saem, novos entram); 'mid': meio do ano,
 * só quem está surpreendendo atrai empresas. `year` = temporada dos contratos novos.
 */
export function sponsorWindow(w: CareerWorld, phase: 'pre' | 'mid', r: () => number, year: number): void {
  const f = fin(w);
  if (phase === 'pre') {
    f.deals = f.deals.filter((d) => d.until >= year && (d.kind === 'team' ? !!whereBrand(w, d.key) : !!catOf(w, d.key)));
    f.offers = [];
  } else {
    f.offers = f.offers.filter((o) => o.year === year);
    // meio do ano: equipe no fundo da tabela pode perder patrocinador (fidelidade baixa sai antes)
    for (const c of CATS) { const pt = teamPerfNow(w, c);
      for (const sl of slotsOf(w, c)) { if ((pt[sl] ?? 1) >= 0.2) continue; const key = brandAt(w, c, sl);
        for (const d of activeDeals(f, year).filter((x) => x.kind === 'team' && x.key === key && x.until > year)) {
          const sp = sponsorById(d.sp); if (!sp || isOwnerBrand(key) && sp.tier === 'master' || r() > 0.3 / (sp.loyalty + 1)) continue;
          d.until = year;
          pushNews(w, { cat: c, round: null, kind: 'patrocinio', me: c === w.playerCat && sl === w.playerTeam || undefined, text: `${sp.name} anuncia que deixa a ${rawTeamName(w, c, sl)} no fim do ano por causa dos resultados.` });
        } } }
  }
  const live = activeDeals(f, year);
  const perfT: Partial<Record<RacingCategory, Record<string, number>>> = {};
  const perfD: Partial<Record<RacingCategory, Record<string, number>>> = {};
  for (const c of CATS) {
    if (phase === 'mid') { perfT[c] = teamPerfNow(w, c); perfD[c] = driverPerfNow(w, c); }
    else {
      perfT[c] = Object.fromEntries(slotsOf(w, c).map((s) => [s, f.lastTeam[brandAt(w, c, s)] ?? 0.5]));
      perfD[c] = Object.fromEntries([...catDrivers(w, c).map((d) => d.id), ...(c === w.playerCat ? ['player'] : [])].map((id) => [id, f.lastDriver[id] ?? 0.4]));
    }
  }
  const sponsors = [...SPONSOR_DB].sort((a, b) => b.base - a.base);
  for (const sp of sponsors) {
    let cap = TIER_DEALS[sp.tier] - live.filter((d) => d.sp === sp.id).length - f.offers.filter((o) => o.sp === sp.id).length;
    const act = phase === 'pre' ? 0.75 : 0.22;
    while (cap > 0 && r() < act) {
      cap--;
      type Cand = { kind: 'team' | 'driver'; cat: RacingCategory; key: string; slot?: string; attr: number; score: number };
      const cands: Cand[] = [];
      for (const c of TIER_CATS[sp.tier]) {
        if (sp.pref !== 'piloto') for (const s of slotsOf(w, c)) {
          const key = brandAt(w, c, s);
          const mine = live.filter((d) => d.kind === 'team' && d.key === key);
          if (mine.length >= 3 || mine.some((d) => d.sp === sp.id || sectorOf(d) === sp.sector)) continue;
          const a = teamAttr(w, c, s, perfT[c]![s] ?? 0.5);
          if (phase === 'mid' && (perfT[c]![s] ?? 0) < 0.6) continue;
          cands.push({ kind: 'team', cat: c, key, slot: s, attr: a, score: a + r() * 0.15 });
        }
        if (sp.pref !== 'equipe') for (const [id, p] of Object.entries(perfD[c]!)) {
          if (p < (phase === 'mid' ? 0.7 : 0.45)) continue;
          const mine = live.filter((d) => d.kind === 'driver' && d.key === id);
          const pend = id === 'player' ? f.offers.length : 0;
          if (mine.length + pend >= 3 || mine.some((d) => d.sp === sp.id || sectorOf(d) === sp.sector) || (id === 'player' && f.offers.some((o) => o.sp === sp.id))) continue;
          const { a, proj } = driverAttr(w, c, id, p);
          cands.push({ kind: 'driver', cat: c, key: id, attr: a, score: a * (1 + sp.risk * proj) + r() * 0.15 });
        }
      }
      const pick = cands.sort((a, b) => b.score - a.score)[0];
      if (!pick) break;
      const need = pick.kind === 'team' ? 0.18 : 0.3 + (1 - sp.risk) * 0.25;
      if (pick.attr < need) continue;
      const perYear = sponsorValue(sp, pick.cat, pick.attr, pick.kind, r());
      const years = 1 + Math.floor(r() * Math.min(3, sp.loyalty + 1));
      const bonusWin = Math.round(perYear * 0.03 / 1e3) * 1e3;
      if (pick.key === 'player') {
        f.offers.push({ sp: sp.id, perYear, years, bonusWin, cat: pick.cat, why: phase === 'mid' ? 'está surpreendendo na temporada' : pick.attr > 0.7 ? 'um dos destaques da categoria' : 'aposta no seu potencial', year });
        pushNews(w, { cat: pick.cat, round: null, kind: 'patrocinio', id: 'player', me: true, text: `${sp.name} quer patrocinar ${VOCE}: ${brlShort(perYear)} por ano. Veja na aba PATROCÍNIO.` });
        continue;
      }
      const deal: Deal = { id: `d${f.seq++}`, sp: sp.id, kind: pick.kind, key: pick.key, cat: pick.cat, perYear, from: year, until: year + years - 1, bonusWin, exitOnDrop: sp.risk < 0.4 };
      f.deals.push(deal); live.push(deal);
      announce(w, deal, sp);
      // combo: quem gosta de "ambos" às vezes leva também o melhor piloto da equipe
      if (pick.kind === 'team' && sp.pref === 'ambos' && cap > 0 && r() < 0.35 && pick.slot) {
        const best = catStandings(w, pick.cat).filter((s) => teamOf(w, s.id) === pick.slot && catOf(w, s.id) === pick.cat)[0];
        if (best && best.id !== 'player' && !live.some((d) => d.kind === 'driver' && d.key === best.id && (d.sp === sp.id || sectorOf(d) === sp.sector))) {
          cap--;
          const v = sponsorValue(sp, pick.cat, driverAttr(w, pick.cat, best.id, perfD[pick.cat]![best.id] ?? 0.5).a, 'driver', r());
          const d2: Deal = { ...deal, id: `d${f.seq++}`, kind: 'driver', key: best.id, perYear: v, bonusWin: Math.round(v * 0.03 / 1e3) * 1e3 };
          f.deals.push(d2); live.push(d2);
        }
      }
    }
  }
}

export const brlShort = (v: number) => v >= 1e9 ? `R$ ${(v / 1e9).toFixed(1).replace('.', ',')} bi` : v >= 1e6 ? `R$ ${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace('.', ',')} mi` : `R$ ${Math.round(v / 1e3)} mil`;

function announce(w: CareerWorld, d: Deal, sp: Sponsor): void {
  if (d.kind === 'team') {
    const at = whereBrand(w, d.key);
    if (!at) return;
    const name = rawTeamName(w, at.cat, at.slot);
    const mine = at.cat === w.playerCat && at.slot === w.playerTeam;
    const per = Math.round((d.perYear * DRIVER_SHARE) / ROUNDS[at.cat]);
    if (mine) pushNews(w, { cat: at.cat, round: null, kind: 'patrocinio', id: 'player', me: true, text: `Nova patrocinadora na ${name}: ${sp.name} fecha por ${brlShort(d.perYear)} por ano. Você recebe +${brlShort(per)} por etapa (5%).` });
    else if (sp.tier === 'master' || d.perYear >= SALARY_YEAR[at.cat] * 3) pushNews(w, { cat: at.cat, round: null, kind: 'patrocinio', text: `${sp.name} fecha com a ${name}: ${brlShort(d.perYear)} por ano.` });
  } else if (sp.tier === 'master' || sp.tier === 'oficial') {
    const c = catOf(w, d.key);
    if (c) pushNews(w, { cat: c, round: null, kind: 'patrocinio', id: d.key, text: `${sp.name} patrocina ${nameOf(w, d.key)}: ${brlShort(d.perYear)} por ano.` });
  }
}
const rawTeamName = (w: CareerWorld, cat: RacingCategory, slot: string) => { const [bc, bs] = brandAt(w, cat, slot).split(':') as [RacingCategory, string]; return rawTeam(bc, bs).name; };

/** Jogador aceita uma proposta de patrocínio pessoal. */
export function acceptSponsor(w0: CareerWorld, i: number): CareerWorld {
  const w = structuredClone(w0);
  const f = fin(w); const o = f.offers[i];
  if (!o) return w0;
  f.offers.splice(i, 1);
  f.deals.push({ id: `d${f.seq++}`, sp: o.sp, kind: 'driver', key: 'player', cat: o.cat, perYear: o.perYear, from: w.year, until: w.year + o.years - 1, bonusWin: o.bonusWin, exitOnDrop: false });
  // um setor por piloto: propostas do mesmo setor caem
  const sec = sponsorById(o.sp)?.sector;
  f.offers = f.offers.filter((x) => sponsorById(x.sp)?.sector !== sec);
  if (dealsOfDriver(w, 'player').length >= 3) f.offers = [];
  pushNews(w, { cat: o.cat, round: null, kind: 'patrocinio', id: 'player', me: true, text: `${VOCE} fecha com ${sponsorById(o.sp)?.name}: ${brlShort(o.perYear)} por ano até ${w.year + o.years - 1}.` });
  return w;
}
export function declineSponsor(w0: CareerWorld, i: number): CareerWorld {
  const w = structuredClone(w0);
  fin(w).offers.splice(i, 1);
  return w;
}

// ------------------------------------------------------------------------------------------- a cada corrida
/** Corrida feita numa categoria: patrocínio (90% equipe, 5% cada piloto), pontos e bônus de vitória entram no caixa. */
export function financeAfterRace(w: CareerWorld, cat: RacingCategory, race: Pick<SimRace, 'order'>): void {
  if (!hasFin(w)) return;
  const f = fin(w);
  const n = ROUNDS[cat];
  const winner = race.order[0]?.finished ? race.order[0].id : null;
  for (const s of slotsOf(w, cat)) {
    const key = brandAt(w, cat, s);
    const deals = dealsOfTeam(w, key);
    let add = deals.reduce((a, d) => a + d.perYear * (1 - 2 * DRIVER_SHARE), 0) / n;
    race.order.forEach((o, i) => { if (o.finished && teamOf(w, o.id) === s && catOf(w, o.id) === cat) add += (RACE_PTS[i] ?? 0) * PT_VALUE[cat]; });
    if (winner && teamOf(w, winner) === s) add += deals.reduce((a, d) => a + d.bonusWin, 0);
    f.cash[key] = Math.round((f.cash[key] ?? 0) + add);
  }
  // patrocínio dá visibilidade: piloto com patrocinador grande ganha fãs
  const m = market(w);
  for (const o of race.order) {
    const big = dealsOfDriver(w, o.id).some((d) => { const t = sponsorById(d.sp)?.tier; return t === 'master' || t === 'oficial'; });
    if (big && m.fans[o.id]) m.fans[o.id] = Math.round(m.fans[o.id] * 1.004);
  }
}

/** Quanto o jogador recebe de patrocínio nesta etapa (pessoal + 5% da equipe + bônus de vitória). */
export function playerSponsorIncome(w: CareerWorld, won: boolean): { personal: number; team: number; bonus: number } {
  if (!hasFin(w)) return { personal: 0, team: 0, bonus: 0 };
  const n = ROUNDS[w.playerCat];
  const mine = dealsOfDriver(w, 'player');
  const team = dealsOfTeam(w, brandAt(w, w.playerCat, w.playerTeam));
  return {
    personal: Math.round(mine.reduce((a, d) => a + d.perYear, 0) / n),
    team: Math.round(team.reduce((a, d) => a + d.perYear * DRIVER_SHARE, 0) / n),
    bonus: won ? mine.reduce((a, d) => a + d.bonusWin, 0) : 0,
  };
}

// ------------------------------------------------------------------------------------------- fim do ano
/**
 * Fecha as contas do ano (antes de zerar a temporada): prêmio da categoria, aporte do dono, operação,
 * investimento no carro, estrutura, paraquedas de quem caiu, saída de patrocinador de quem caiu,
 * e o desempenho do ano para a janela da pré-temporada.
 */
export function financeSeasonEnd(w: CareerWorld, playerPoints: Record<string, number>, moves: { lo: RacingCategory; hi: RacingCategory; up: string; down: string }[], r: () => number): void {
  if (!hasFin(w)) return;
  const f = fin(w);
  const year = w.year;
  for (const c of CATS) {
    const t = teamTable(w, c, c === w.playerCat ? playerPoints : undefined);
    t.forEach((row, i) => {
      const key = brandAt(w, c, row.slot);
      const st = f.struct[key] ?? 50;
      const perf = 1 - i / Math.max(1, t.length - 1);
      f.lastTeam[key] = perf;
      let cash = (f.cash[key] ?? 0) + catPrize(c, i + 1) + OWNER[c] * (0.7 + 0.6 * st / 100) * (isOwnerBrand(key) ? 1.08 : 1) - OP_COST[c] * (0.8 + 0.4 * st / 100);
      if (f.parachute[key] === year) cash += OWNER[c] * 0.35;
      // investimento: metade do que sobrou vai para o carro do ano que vem
      const invest = Math.max(0, cash * 0.5);
      cash -= invest;
      const inv = clamp(invest / INVEST_REF[c], 0, 1.5);
      // retorno decrescente: o alvo puxa para o meio (ninguém fica imbatível para sempre)
      f.struct[key] = Math.round(clamp(st + ((inv / 1.5) * 100 * 0.5 + perf * 100 * 0.3 + 50 * 0.2 - st) * 0.16, 5, 100) * 10) / 10;
      f.cash[key] = round10k(Math.max(cash, -OWNER[c] * 0.1));
      (f as FinState & { inv?: Record<string, number> }).inv = { ...((f as FinState & { inv?: Record<string, number> }).inv ?? {}), [key]: inv };
    });
    const ds = catStandings(w, c, c === w.playerCat ? playerPoints : undefined);
    ds.forEach((s, i) => { f.lastDriver[s.id] = 1 - i / Math.max(1, ds.length - 1); });
    // campeão ganha um salto de fãs
    const champ = ds[0]?.id;
    const m = market(w);
    if (champ && m.fans[champ]) m.fans[champ] = Math.round(m.fans[champ] * 1.3);
  }
  for (const mv of moves) {
    const upKey = brandAt(w, mv.lo, mv.up), downKey = brandAt(w, mv.hi, mv.down);
    // quem cai recebe paraquedas no ano seguinte e a estrutura pesa mais na categoria de baixo
    f.parachute[downKey] = year + 1;
    f.struct[downKey] = Math.min(100, (f.struct[downKey] ?? 50) * 1.05 + 8);
    f.struct[upKey] = Math.max(10, (f.struct[upKey] ?? 50) * 0.8);
    // patrocinador com cláusula de rebaixamento sai
    for (const d of f.deals.filter((x) => x.kind === 'team' && x.key === downKey && x.exitOnDrop && x.until > year)) {
      d.until = year;
      pushNews(w, { cat: mv.hi, round: null, kind: 'patrocinio', text: `${sponsorById(d.sp)?.name} deixa a ${rawTeamName(w, mv.hi, mv.down)} depois do rebaixamento.` });
    }
  }
  // fidelidade: equipe no fundo da tabela pode perder patrocinador antes do fim do contrato
  for (const d of f.deals.filter((x) => x.kind === 'team' && x.until > year)) {
    const sp = sponsorById(d.sp);
    if (sp && (f.lastTeam[d.key] ?? 0.5) < 0.2 && r() < 1 / (sp.loyalty + 1)) d.until = year;
  }
  void r;
}

/** Força do carro do ano novo pela estrutura e pelo investimento (0..1 dentro da faixa da categoria). */
export function carLevel(w: CareerWorld, cat: RacingCategory, slot: string, noise: number): number | null {
  if (!hasFin(w)) return null;
  const f = fin(w) as FinState & { inv?: Record<string, number> };
  const key = brandAt(w, cat, slot);
  const st = (f.struct[key] ?? 50) / 100;
  const inv = Math.min(1, (f.inv?.[key] ?? 0.5) / 1.2);
  return clamp(0.62 * st + 0.23 * inv + 0.08 + noise * 0.1, 0, 1);
}

// ------------------------------------------------------------------------------------------- salários
/** Riqueza relativa da equipe na categoria (0 = mais pobre, 1 = mais rica). */
export function wealth(w: CareerWorld, cat: RacingCategory, slot: string): number {
  if (!hasFin(w)) return 0.5;
  const f = fin(w);
  const all = slotsOf(w, cat).map((s) => f.cash[brandAt(w, cat, s)] ?? 0).sort((a, b) => a - b);
  const v = f.cash[brandAt(w, cat, slot)] ?? 0;
  return all.length > 1 ? all.indexOf(v) / (all.length - 1) : 0.5;
}
/** Teto de salário anual que a equipe paga a um piloto. */
export const salaryCap = (w: CareerWorld, cat: RacingCategory, slot: string) => round10k(SALARY_YEAR[cat] * (0.6 + 1.0 * wealth(w, cat, slot)));
/** Valor de mercado do piloto (0..1): desempenho, fãs e idade. */
export function driverValue(w: CareerWorld, id: string): number {
  const c = catOf(w, id); if (!c) return 0;
  const f = fin(w);
  const age = id === 'player' ? 20 : w.drivers.find((d) => d.id === id)?.age ?? 25;
  return clamp(0.55 * (f.lastDriver[id] ?? 0.4) + 0.3 * logN(driverFans(w, id), FAN_DRIVER[c]) + 0.15 * (age <= 24 ? 1 : age <= 30 ? 0.6 : 0.2), 0, 1);
}

// ------------------------------------------------------------------------------------------- fãs e leilão
/** Quem sobe chega pelo menos ao piso de fãs da nova categoria (o jogador, com folga de 50%). */
export function fanFloor(w: CareerWorld): void {
  if (!hasMarket(w)) return;
  const m = market(w);
  for (const d of w.drivers) if (d.cat && m.fans[d.id] != null) m.fans[d.id] = Math.max(m.fans[d.id], FAN_DRIVER[d.cat][0]);
  if (m.fans.player != null) m.fans.player = Math.max(m.fans.player, Math.round(FAN_DRIVER[w.playerCat][0] * 1.5));
}

/** Disputa salarial: os melhores reforços do ano viram notícia ("recusa A e assina com B por R$"). */
export function biddingNews(w: CareerWorld, year: number, r: () => number): void {
  if (!hasFin(w)) return;
  const moves = market(w).transfers.filter((t) => t.year === year && (t.kind === 'convite' || t.kind === 'troca' || t.kind === 'reforco') && t.to && t.id !== 'player');
  const top = moves.map((t) => ({ t, v: driverValue(w, t.id) })).sort((a, b) => b.v - a.v).slice(0, 4);
  for (const { t, v } of top) {
    const to = t.to!;
    const pay = round10k(salaryCap(w, to.cat, to.team) * (0.7 + 0.6 * v));
    const losers = slotsOf(w, to.cat).filter((s) => s !== to.team && wealth(w, to.cat, s) < wealth(w, to.cat, to.team));
    const lost = losers[Math.floor(r() * losers.length)];
    const name = rawTeamName(w, to.cat, to.team);
    pushNews(w, { cat: to.cat, round: null, kind: 'leilao', id: t.id, text: lost
      ? `${nameOf(w, t.id)} recusa a ${rawTeamName(w, to.cat, lost)} e assina com a ${name} por ${brlShort(pay)} por ano.`
      : `${nameOf(w, t.id)} assina com a ${name} por ${brlShort(pay)} por ano.` });
  }
}

/** Patrocinadoras que aparecem nas placas da pista: as de maior contrato na categoria do jogador (e as dele). */
export function trackSponsorList(w: CareerWorld): Sponsor[] {
  if (!hasFin(w)) return [];
  const cat = w.playerCat;
  const keys = new Set(slotsOf(w, cat).map((s) => brandAt(w, cat, s)));
  const ds = activeDeals(fin(w), w.year).filter((d) => (d.kind === 'team' && keys.has(d.key)) || d.key === 'player').sort((a, b) => (b.key === 'player' ? 1e12 : b.perYear) - (a.key === 'player' ? 1e12 : a.perYear));
  const out: Sponsor[] = [];
  const ex = exclusiveAt(w, w.cats[cat].done);
  if (ex) out.push(ex);
  for (const d of ds) { const sp = sponsorById(d.sp); if (sp && !out.includes(sp)) out.push(sp); if (out.length >= 8) break; }
  return out;
}
