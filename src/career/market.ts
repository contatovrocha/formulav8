/**
 * Mercado Formula V8 (pedido do Victor, 15/12): prestígio, fãs, diretoria e torcida.
 *
 * - Equipe: fãs (por marca, viajam com ela entre categorias) e prestígio (1 a 5 estrelas).
 * - Piloto: fãs próprios (seguem o piloto; 30% vão junto quando ele troca de equipe).
 * - Piloto × equipe atual: Diretoria % (lenta, olha a temporada) e Torcida % (rápida, emocional).
 *   Torcida acima de 80% por 2 temporadas seguidas = ídolo da equipe.
 * - Renovação no fim do ano: confiança = 70% diretoria + 30% torcida (+10 se ídolo).
 *   ≥ 60 renova · 50–59 renova se não achar alguém melhor · < 50 ou torcida < 25 não renova.
 *   Vale para todos, o jogador inclusive (imparcial).
 * - Sobe e desce por EQUIPE: média dos 2 carros (pontos ÷ 2) com os dois até o 11º lugar.
 *   F4→F3 3 equipes, F3→F2 2, F2→F1 1; descem as piores médias na mesma quantidade.
 *   Desempate: média · soma · prêmios individuais do ano · pit stop médio · vitórias · pódios.
 * - Notícias: destaques a cada corrida (estilo rodada de campeonato) e no fim do ano.
 */
import type { RacingCategory } from './types';
import { CATS, ROUNDS, catDrivers, catStandings, seasonPitAvg, type CareerWorld, type SeasonLog, type SimRace, type WDriver } from './world';

// ------------------------------------------------------------------------------------------- tipos
export interface Rel { dir: number; tor: number; idol: number; warned?: number }
export interface NewsItem { b: number; year: number; cat: RacingCategory | null; round: number | null; kind: NewsKind; text: string; id?: string; me?: boolean }
export type NewsKind = 'campeao' | 'patrocinio' | 'leilao' | 'vitoria' | 'remontada' | 'idolo' | 'cobranca' | 'equipe' | 'mercado' | 'torcida' | 'temporada' | 'voce';
export interface Transfer {
  year: number; id: string; name: string;
  kind: 'equipe-sobe' | 'equipe-cai' | 'reforco' | 'dispensa' | 'convite' | 'troca' | 'torcida' | 'estreia' | 'aposentou' | 'voce';
  from?: { cat: RacingCategory; team: string } | null; to?: { cat: RacingCategory; team: string } | null; note?: string;
}
export interface SeasonArchive {
  year: number;
  cats: Record<RacingCategory, { drivers: { id: string; name: string; team: string; pts: number }[]; teams: { name: string; pts: number; avg: number; wins?: number; podiums?: number; drivers?: string[] }[] }>;
  geral: { id: string; name: string; pts: number }[];
  moves: { team: string; from: RacingCategory; to: RacingCategory }[];
}
/** Estado do mercado guardado no mundo da carreira. */
export interface MarketState {
  fin?: import('./finance').FinState;
  v: 1;
  /** fãs de cada marca de equipe (chave da marca: 'F3:ignis' = equipe nascida na F3, vaga ignis) */
  teamFans: Record<string, number>;
  /** fãs de cada piloto ('player' = você) */
  fans: Record<string, number>;
  /** relação de cada piloto com a equipe atual */
  rel: Record<string, Rel>;
  /** marca que ocupa cada vaga: 'F3:ignis' → 'F4:pulse' quando a equipe da F4 subiu para a vaga ignis */
  brands: Record<string, string>;
  news: NewsItem[];
  /** lote das notícias da última rodada (a tela de classificações mostra este lote) */
  batch: number;
  transfers: Transfer[];
  seasons: SeasonArchive[];
  /** salário por etapa do contrato atual do jogador (R$) */
  salary?: number;
  /** o jogador não foi renovado: precisa aceitar uma proposta antes da 1ª etapa */
  mustChoose?: boolean;
}

export const TEAM_SWAP: Record<'F4' | 'F3' | 'F2', number> = { F4: 3, F3: 2, F2: 1 };
export const RENEW = { dir: 0.7, tor: 0.3, idolBonus: 10, sure: 60, maybe: 50, torMin: 25 };
export const FAN_TEAM: Record<RacingCategory, [number, number]> = { F4: [20e3, 80e3], F3: [100e3, 300e3], F2: [300e3, 1e6], F1: [1e6, 10e6] };
export const FAN_DRIVER: Record<RacingCategory, [number, number]> = { F4: [1e3, 10e3], F3: [5e3, 40e3], F2: [20e3, 150e3], F1: [100e3, 3e6] };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const lerp = (r: [number, number], t: number) => r[0] + (r[1] - r[0]) * clamp(t, 0, 1);

// ------------------------------------------------------------------------------------------- acesso
export function market(w: CareerWorld): MarketState {
  const m = (w as CareerWorld & { market?: MarketState }).market;
  if (m) return m;
  const fresh: MarketState = { v: 1, teamFans: {}, fans: {}, rel: {}, brands: {}, news: [], batch: 0, transfers: [], seasons: [] };
  (w as CareerWorld & { market?: MarketState }).market = fresh;
  return fresh;
}
export const hasMarket = (w: CareerWorld | null) => !!(w as (CareerWorld & { market?: MarketState }) | null)?.market;

/** Marca que ocupa a vaga `slot` na categoria `cat`. */
export const brandAt = (w: CareerWorld, cat: RacingCategory, slot: string) => market(w).brands[`${cat}:${slot}`] ?? `${cat}:${slot}`;
const slotsOf = (w: CareerWorld, cat: RacingCategory) => Object.keys(w.cats[cat].cars);
const teamOf = (w: CareerWorld, id: string) => (id === 'player' ? w.playerTeam : w.drivers.find((d) => d.id === id)?.team ?? '');
const catOf = (w: CareerWorld, id: string): RacingCategory | null => (id === 'player' ? w.playerCat : w.drivers.find((d) => d.id === id)?.cat ?? null);
export const nameOf = (w: CareerWorld, id: string) => (id === 'player' ? 'Você' : w.drivers.find((d) => d.id === id)?.name ?? id);
/** Nas notícias o jogador entra como {voce}: a tela troca pelo nome do piloto. */
export const VOCE = '{voce}';
const newsName = (w: CareerWorld, id: string) => (id === 'player' ? VOCE : nameOf(w, id));

/** Posição do carro da vaga no ranking de carros da categoria (1 = melhor). */
export function carRank(w: CareerWorld, cat: RacingCategory, slot: string): number {
  const cars = w.cats[cat].cars;
  return Object.keys(cars).sort((a, b) => cars[b] - cars[a]).indexOf(slot) + 1;
}
/** Chegada esperada pelo carro: carro 5º mais forte → P9,5. */
/**
 * Posição que a diretoria espera do carro (16/12): a média real de chegada de cada carro nas simulações
 * (melhor carro ~P6, pior ~P16, com abandonos e sorte). Antes era 2×ranking−0,5 (P1,5 para o melhor carro),
 * e quem pilotava os melhores carros vivia "em risco" mesmo indo bem.
 */
export const expectedPos = (w: CareerWorld, cat: RacingCategory, slot: string) => 5.8 + (carRank(w, cat, slot) - 1) * 1.06;

export const teamFans = (w: CareerWorld, cat: RacingCategory, slot: string) => market(w).teamFans[brandAt(w, cat, slot)] ?? 0;
export const driverFans = (w: CareerWorld, id: string) => market(w).fans[id] ?? 0;

/** Prestígio 1..5: fãs da equipe na escala da categoria + títulos de construtores. */
export function prestige(w: CareerWorld, cat: RacingCategory, slot: string): number {
  const f = teamFans(w, cat, slot);
  const [lo, hi] = FAN_TEAM[cat];
  const t = (Math.log(Math.max(f, 1)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
  const titles = w.teamRec?.[`${cat}:${slot}`]?.constructors.length ?? 0;
  return clamp(Math.round(1 + t * 3.6 + Math.min(1, titles * 0.5)), 1, 5);
}

export const relOf = (w: CareerWorld, id: string): Rel => market(w).rel[id] ?? { dir: 60, tor: 50, idol: 0 };
export const isIdol = (r: Rel) => r.idol >= 2;
/** Confiança da equipe no piloto: 70% diretoria + 30% torcida (+10 se ídolo) + crédito pelo histórico. */
export const confidence = (r: Rel, bonus = 0) => RENEW.dir * r.dir + RENEW.tor * r.tor + (isIdol(r) ? RENEW.idolBonus : 0) + bonus;
export type Renewal = 'renova' | 'talvez' | 'dispensa';
export function renewal(r: Rel, bonus = 0): Renewal {
  const c = confidence(r, bonus);
  // torcida contra só derruba quem não tem histórico que o segure
  if (c < RENEW.maybe || (r.tor < RENEW.torMin && bonus < 10)) return 'dispensa';
  return c >= RENEW.sure ? 'renova' : 'talvez';
}

/**
 * Crédito pelo histórico (pedido do Victor, 16/12, vale para todos os pilotos): a diretoria não olha só as
 * últimas corridas. Soma, até +20 na confiança:
 * - ranking geral de pilotos: top 3 +10, top 10 +6, top 25 +3;
 * - subir de categoria junto com a equipe atual: +5 por subida (até +10);
 * - equipe atual no top 10 do ranking geral de equipes: +4;
 * - títulos nos últimos 3 anos: +4 cada (até +8).
 */
export const CREDIT_MAX = 20;
let rankCache: { w: CareerWorld; cp: unknown; tp: unknown; n: number; d: Map<string, number>; t: Map<string, number> } | null = null;
function ranks(w: CareerWorld) {
  if (rankCache && rankCache.w === w && rankCache.cp === w.careerPts && rankCache.tp === w.teamPts && rankCache.n === w.drivers.length) return rankCache;
  const cp = w.careerPts ?? {};
  const ids = [...w.drivers.map((d) => d.id), 'player'].sort((a, b) => (cp[b] ?? 0) - (cp[a] ?? 0));
  const tp = w.teamPts ?? {};
  const keys = CATS.flatMap((c) => Object.keys(w.cats[c].cars).map((s) => `${c}:${s}`)).sort((a, b) => (tp[b] ?? 0) - (tp[a] ?? 0));
  rankCache = { w, cp: w.careerPts, tp: w.teamPts, n: w.drivers.length, d: new Map(ids.map((id, i) => [id, (cp[id] ?? 0) > 0 ? i + 1 : 999])), t: new Map(keys.map((k, i) => [k, (tp[k] ?? 0) > 0 ? i + 1 : 999])) };
  return rankCache;
}
export function credit(w: CareerWorld, id: string): { v: number; parts: string[] } {
  if (!hasMarket(w) || (id === 'player' && w.free)) return { v: 0, parts: [] };
  const parts: string[] = [];
  let v = 0;
  const rk = ranks(w);
  const rd = rk.d.get(id) ?? 999;
  const a = rd <= 3 ? 10 : rd <= 10 ? 6 : rd <= 25 ? 3 : 0;
  if (a) { v += a; parts.push(`${rd}º no ranking geral +${a}`); }
  const cat = catOf(w, id); const slot = teamOf(w, id);
  if (cat && slot) {
    const team = brandName(w, cat, slot);
    const ups = market(w).transfers.filter((t) => t.id === id && t.kind === 'equipe-sobe' && t.to?.team === team).length;
    if (ups) { const b = Math.min(10, ups * 5); v += b; parts.push(`subiu ${ups}x com a equipe +${b}`); }
    const rt = rk.t.get(`${cat}:${slot}`) ?? 999;
    if (rt <= 10) { v += 4; parts.push(`equipe ${rt}º no ranking de equipes +4`); }
  }
  const titles = (w.rec?.[id]?.titles ?? []).filter((t) => t.year >= w.year - 3).length;
  if (titles) { const b = Math.min(8, titles * 4); v += b; parts.push(`${titles} ${titles > 1 ? 'títulos' : 'título'} recente${titles > 1 ? 's' : ''} +${b}`); }
  return { v: Math.min(CREDIT_MAX, v), parts };
}
/** Confiança e status de renovação com o crédito pelo histórico. */
export const confOf = (w: CareerWorld, id: string) => confidence(relOf(w, id), credit(w, id).v);
export const renewalOf = (w: CareerWorld, id: string) => renewal(relOf(w, id), credit(w, id).v);
export const RENEWAL_LABEL: Record<Renewal, string> = { renova: 'Renova', talvez: 'Em risco', dispensa: 'Não renova' };

export function fmtFans(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',').replace(/,0$/, '')} mi`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} mil`;
  return `${Math.round(n)}`;
}

// ------------------------------------------------------------------------------------------- notícias
export function pushNews(w: CareerWorld, n: Omit<NewsItem, 'b' | 'year'> & { year?: number }): void {
  const m = market(w);
  m.news.push({ ...n, b: m.batch, year: n.year ?? w.year });
  if (m.news.length > 240) m.news = m.news.slice(-240);
}
/** Abre um lote novo de notícias (uma rodada). */
export function newBatch(w: CareerWorld): void { if (hasMarket(w)) market(w).batch++; }
export const latestNews = (w: CareerWorld) => { const m = market(w); return m.news.filter((n) => n.b === m.batch); };

// ------------------------------------------------------------------------------------------- início / dedução
/**
 * Uma vez por save: cria fãs de equipes e pilotos e deduz diretoria e torcida do que já aconteceu na
 * temporada (posição na tabela contra o que o carro promete, vitórias, pódios, posições ganhas).
 */
export function ensureMarket(w: CareerWorld, playerPoints?: Record<string, number>): boolean {
  if (hasMarket(w)) return false;
  const m = market(w);
  const st = w.stats;
  for (const cat of CATS) {
    const cars = w.cats[cat].cars;
    const slots = slotsOf(w, cat);
    for (const slot of slots) {
      const rank = carRank(w, cat, slot);
      const titles = w.teamRec?.[`${cat}:${slot}`]?.constructors.length ?? 0;
      const t = 0.75 * (1 - (rank - 1) / Math.max(1, slots.length - 1)) + 0.25 * hash(`${w.seed}:${cat}:${slot}`) + titles * 0.08;
      m.teamFans[`${cat}:${slot}`] = Math.round(lerp(FAN_TEAM[cat], t) / 100) * 100;
    }
    void cars;
    const ds = catDrivers(w, cat);
    const ratings = ds.map((d) => d.rating).sort((a, b) => a - b);
    const done = w.cats[cat].done;
    const table = catStandings(w, cat, playerPoints);
    for (const id of [...ds.map((d) => d.id), ...(cat === w.playerCat ? ['player'] : [])]) {
      const d = ds.find((x) => x.id === id);
      const pct = d ? ratings.indexOf(d.rating) / Math.max(1, ratings.length - 1) : 0.35;
      const wins = st?.wins[id] ?? 0, pods = st?.podiums[id] ?? 0, gained = st?.gained[id] ?? 0;
      const base = lerp(FAN_DRIVER[cat], pct * 0.6 + 0.4 * hash(`${w.seed}:${id}`) * 0.5) * (1 + wins * 0.12 + pods * 0.05) + (d?.titles ?? 0) * FAN_DRIVER[cat][0] * 2;
      m.fans[id] = Math.round(base / 10) * 10;
      // dedução da temporada até aqui (sem corrida: ponto de partida neutro)
      const pos = table.findIndex((s) => s.id === id) + 1;
      const exp = expectedPos(w, cat, teamOf(w, id));
      const k = Math.min(1, done / 3);
      let dir = 60 + (exp - pos) * 2.2 * k + wins * 3 + pods * 1;
      let tor = 50 + wins * 12 + pods * 5 + gained * 0.8 + (exp - pos) * 1.2 * k;
      if (id === 'player' && done === 0) { // começo de ano: a temporada passada dá o tom (campeão chega em alta)
        const h = w.history?.[w.history.length - 1];
        if (h && h.year === w.year - 1) {
          dir = 62 + (h.pos === 1 ? 14 : h.pos <= 3 ? 8 : h.pos <= 6 ? 3 : 0);
          tor = 55 + (h.pos === 1 ? 20 : h.pos <= 3 ? 10 : 0) + Math.min(10, h.wins * 2);
          m.fans[id] = Math.round((m.fans[id] + FAN_DRIVER[cat][0] * (h.pos === 1 ? 3 : 1) * (1 + h.wins * 0.15)) / 10) * 10;
        }
      }
      m.rel[id] = { dir: Math.round(clamp(dir, 5, 95)), tor: Math.round(clamp(tor, 5, 95)), idol: 0 };
    }
  }
  newBatch(w);
  // carreira que chega entre temporadas: as manchetes do fim do ano que passou
  const last = w.log[w.log.length - 1];
  if (last && last.year === w.year - 1 && w.cats[w.playerCat].done === 0) seasonHeadlines(w, last);
  pushNews(w, { cat: null, round: null, kind: 'mercado', text: `Mercado ${w.year} aberto: diretorias e torcidas já avaliam todos os pilotos. Veja quem renova, quem está em risco e o que as torcidas pedem na aba MERCADO.` });
  return true;
}

const AWARD_TXT: Record<string, string> = {
  estrela: 'o troféu de Piloto Estrela do ano', posicoes: 'o troféu de Rei das Ultrapassagens', vice: 'o vice-campeonato', terceiro: 'o 3º lugar do campeonato',
  construtores: 'o título de Construtores', podios: 'o troféu de Mais Pódios', pitstop: 'o troféu de Pit Stop Mais Rápido',
};
/** Manchetes do fim de ano: campeões (com foto), os prêmios do jogador e para onde ele vai. */
export function seasonHeadlines(w: CareerWorld, log: SeasonLog): void {
  const champs = (log.awards ?? []).filter((a) => a.kind === 'campeao').sort((a, b) => (a.id === 'player' ? -1 : b.id === 'player' ? 1 : CATS.indexOf(b.cat) - CATS.indexOf(a.cat)));
  const h = w.history?.find((x) => x.year === log.year);
  for (const a of champs) {
    if (a.id === 'player') {
      pushNews(w, { cat: a.cat, round: null, kind: 'campeao', year: log.year, id: 'player', me: true, text: `${VOCE} é campeão da ${a.cat} ${log.year}!${h ? ` ${h.pts} pontos, ${h.wins} ${h.wins === 1 ? 'vitória' : 'vitórias'} e ${h.podiums} ${h.podiums === 1 ? 'pódio' : 'pódios'} com a ${brandName(w, a.cat, h.team)}.` : ''}${log.teamChamp?.[a.cat] ? ` A ${log.teamChamp[a.cat]} também leva o título de equipes.` : ''}` });
    } else {
      pushNews(w, { cat: a.cat, round: null, kind: 'campeao', year: log.year, id: a.id, text: `${a.who} é campeão da ${a.cat} ${log.year}${a.note ? ` (${a.note})` : ''}. Equipe campeã: ${log.teamChamp?.[a.cat] ?? '—'}.` });
    }
  }
  for (const a of (log.awards ?? []).filter((x) => x.mine && x.kind !== 'campeao')) {
    const team = a.team ? ` com a ${a.who}` : '';
    pushNews(w, { cat: a.cat, round: null, kind: 'voce', id: 'player', me: true, text: `${VOCE} leva ${AWARD_TXT[a.kind] ?? a.kind}${team}${a.note ? `: ${a.note.replace(' · você leva 10%', '')}` : ''}.` });
  }
  const p = log.player;
  if (p.to !== p.cat) pushNews(w, { cat: p.to, round: null, kind: 'voce', id: 'player', me: true, text: CATS.indexOf(p.to) > CATS.indexOf(p.cat) ? `${VOCE} sobe para a ${p.to} em ${log.year + 1}.` : `${VOCE} cai para a ${p.to} em ${log.year + 1}.` });
}

// ------------------------------------------------------------------------------------------- a cada corrida
/**
 * Depois de cada corrida (jogador ou simulada): diretoria, torcida, fãs e as notícias da rodada.
 */
export function marketAfterRace(w: CareerWorld, cat: RacingCategory, race: Pick<SimRace, 'round' | 'order' | 'grid' | 'fastest'>): void {
  if (!hasMarket(w)) return;
  const m = market(w);
  const pos = new Map(race.order.map((o, i) => [o.id, i + 1]));
  const where = `etapa ${race.round + 1}`;
  for (const [i, o] of race.order.entries()) {
    const id = o.id; const p = i + 1;
    const slot = teamOf(w, id);
    if (!slot) continue;
    const r = m.rel[id] ?? (m.rel[id] = { dir: 60, tor: 50, idol: 0 });
    const exp = expectedPos(w, cat, slot);
    const mate = race.order.find((x) => x.id !== id && teamOf(w, x.id) === slot);
    const matePos = mate ? pos.get(mate.id)! : null;
    const g = race.grid ? race.grid.indexOf(id) : -1;
    const gained = o.finished && g >= 0 ? Math.max(0, g - i) : 0;
    const big = prestige(w, cat, slot) >= 5;
    // diretoria: lenta, compara com o que o carro permite
    let dd = o.finished ? clamp((exp - p) / 6, -1, 1) * 4 : -2;
    if (matePos !== null && o.finished) dd += p < matePos ? 1.5 : -1;
    if (dd < 0 && big) dd *= 1.5;
    r.dir = Math.round(clamp(r.dir + clamp(dd, -6, 6), 0, 100) * 10) / 10;
    // torcida: rápida, gosta de espetáculo
    let mood = 50;
    if (!o.finished) mood -= 25;
    else {
      if (p === 1) mood += 40; else if (p <= 3) mood += 25;
      if (gained >= 5) mood += clamp(15 + (gained - 5) * 1.5, 15, 30);
      mood += gained * 2;
      if (race.fastest === id) mood += 5;
      if (matePos !== null && matePos < p) mood -= 10;
      if (p > exp && gained <= 0) mood -= 15;
    }
    r.tor = Math.round(clamp(0.65 * r.tor + 0.35 * clamp(mood, 0, 100), 0, 100) * 10) / 10;
    // fãs do piloto e da equipe
    const f = m.fans[id] ?? 1000;
    const gf = o.finished ? (p === 1 ? 0.06 : p <= 3 ? 0.03 : 0.005) + (gained >= 5 ? 0.02 : 0) : -0.01;
    m.fans[id] = Math.round(f * (1 + gf));
    const bk = brandAt(w, cat, slot);
    if (o.finished && p <= 3) m.teamFans[bk] = Math.round((m.teamFans[bk] ?? 0) * (p === 1 ? 1.01 : 1.005));
    // cobrança da diretoria (uma vez por temporada, abaixo de 30%)
    if (r.dir < 30 && r.warned !== w.year && (id === 'player' || p > 15)) {
      r.warned = w.year;
      const team = brandName(w, cat, slot);
      pushNews(w, { cat, round: race.round, kind: 'cobranca', id, me: id === 'player', text: `${id === 'player' ? 'A diretoria' : `${nameOf(w, id)}: a diretoria`} da ${team} cobra resultado nas próximas 2 etapas (confiança ${Math.round(r.dir)}%).` });
    }
    if (r.tor >= 80 && (r as Rel & { hot?: number }).hot !== w.year && p <= 3) {
      (r as Rel & { hot?: number }).hot = w.year;
      pushNews(w, { cat, round: race.round, kind: 'idolo', id, me: id === 'player', text: `Torcida da ${brandName(w, cat, slot)} em festa com ${newsName(w, id)}: aprovação de ${Math.round(r.tor)}%.` });
    }
  }
  // manchetes da corrida
  const win = race.order[0];
  if (win?.finished) {
    const g = race.grid ? race.grid.indexOf(win.id) + 1 : 0;
    pushNews(w, { cat, round: race.round, kind: 'vitoria', id: win.id, me: win.id === 'player', text: `${cat} · ${where}: ${newsName(w, win.id)} vence${g > 1 ? ` largando de P${g}` : g === 1 ? ' da pole' : ''} (${brandName(w, cat, teamOf(w, win.id))}).` });
  }
  let best: { id: string; n: number; p: number } | null = null;
  race.order.forEach((o, i) => {
    const g = race.grid ? race.grid.indexOf(o.id) : -1;
    const n = o.finished && g >= 0 ? g - i : 0;
    if (n >= 5 && (!best || n > best.n)) best = { id: o.id, n, p: i + 1 };
  });
  const b = best as { id: string; n: number; p: number } | null;
  if (b) pushNews(w, { cat, round: race.round, kind: 'remontada', id: b.id, me: b.id === 'player', text: `${cat} · Remontada: ${newsName(w, b.id)} ganhou ${b.n} posições e terminou em P${b.p}.` });
  const mine = race.order.findIndex((o) => o.id === 'player');
  if (mine >= 0 && cat === w.playerCat) {
    const r = m.rel.player;
    if (r) pushNews(w, { cat, round: race.round, kind: 'voce', id: 'player', me: true, text: `${VOCE}: P${mine + 1}${race.order[mine].finished ? '' : ' (abandono)'} · diretoria ${Math.round(r.dir)}% · torcida ${Math.round(r.tor)}% · ${fmtFans(m.fans.player ?? 0)} fãs.` });
  }
}

// ------------------------------------------------------------------------------------------- equipes
let brandSync: (m: Record<string, string>) => void = () => {};
/** catTeams registra como aplicar o mapa de marcas (os nomes seguem a marca que ocupa a vaga). */
export function setBrandSync(f: (m: Record<string, string>) => void) { brandSync = f; }
export const brandName = (w: CareerWorld, cat: RacingCategory, slot: string) => { if (hasMarket(w)) brandSync(market(w).brands); return teamLabel(cat, slot); };
let teamLabel: (cat: RacingCategory, slot: string) => string = (_c, s) => s;
/** catTeams registra como dar nome a uma vaga (evita import circular). */
export function setTeamLabel(f: (cat: RacingCategory, slot: string) => string) { teamLabel = f; }

export interface TeamRow { slot: string; name: string; sum: number; avg: number; ok: boolean; awards: number; pit: number; wins: number; podiums: number; drivers: string[] }
/** Pit stop médio do ano da equipe (s): carro melhor, equipe melhor nos boxes. */
export const pitAvg = (w: CareerWorld, cat: RacingCategory, slot: string) => seasonPitAvg(w, cat, slot);

/** Tabela de equipes pela MÉDIA dos 2 carros, com a regra dos dois no top 11 e os desempates. */
export function teamTable(w: CareerWorld, cat: RacingCategory, playerPoints?: Record<string, number>, awards: { id?: string; cat: RacingCategory }[] = []): TeamRow[] {
  const table = catStandings(w, cat, playerPoints);
  const half = Math.ceil(table.length / 2);
  const st = w.stats;
  const rows: TeamRow[] = slotsOf(w, cat).map((slot) => {
    const ids = table.filter((s) => teamOf(w, s.id) === slot).map((s) => s.id);
    const sum = ids.reduce((a, id) => a + (table.find((s) => s.id === id)?.pts ?? 0), 0);
    const ok = ids.length === 2 && ids.every((id) => table.findIndex((s) => s.id === id) < half);
    return {
      slot, name: brandName(w, cat, slot), sum, avg: ids.length ? Math.round((sum / 2) * 10) / 10 : 0, ok,
      awards: awards.filter((a) => a.cat === cat && a.id && ids.includes(a.id)).length,
      pit: pitAvg(w, cat, slot),
      wins: ids.reduce((a, id) => a + (st?.wins[id] ?? 0), 0), podiums: ids.reduce((a, id) => a + (st?.podiums[id] ?? 0), 0), drivers: ids,
    };
  });
  return rows.sort((a, b) => b.avg - a.avg || b.sum - a.sum || b.awards - a.awards || a.pit - b.pit || b.wins - a.wins || b.podiums - a.podiums);
}

export interface TeamMove { lo: RacingCategory; hi: RacingCategory; up: string; down: string; upName: string; downName: string; filled?: boolean }
/**
 * Quem sobe e quem desce: em cada passagem, as melhores médias com os dois carros no top 11 sobem; se
 * não houver equipes aptas suficientes, a vaga vai para a próxima melhor média. Descem as piores médias.
 */
export function planTeamMoves(w: CareerWorld, playerPoints?: Record<string, number>, awards: { id?: string; cat: RacingCategory }[] = []): TeamMove[] {
  const out: TeamMove[] = [];
  for (let k = 0; k < 3; k++) {
    const lo = CATS[k], hi = CATS[k + 1];
    const n = TEAM_SWAP[lo as 'F4' | 'F3' | 'F2'];
    const lt = teamTable(w, lo, lo === w.playerCat ? playerPoints : undefined, awards);
    const ht = teamTable(w, hi, hi === w.playerCat ? playerPoints : undefined, awards);
    const ups = [...lt.filter((t) => t.ok), ...lt.filter((t) => !t.ok)].slice(0, n);
    const downs = ht.slice(-n).reverse();
    ups.forEach((u, i) => out.push({ lo, hi, up: u.slot, down: downs[i].slot, upName: u.name, downName: downs[i].name, filled: !u.ok }));
  }
  return out;
}

/**
 * Aplica o sobe e desce às marcas: a equipe que sobe passa a ocupar a vaga da que caiu (e vice-versa),
 * levando nome, fãs, histórico e pontos de carreira. Carro: quem sobe começa entre os 3 piores da
 * categoria nova; quem cai, entre os 3 melhores.
 */
export function applyTeamMoves(w: CareerWorld, moves: TeamMove[], r: () => number): void {
  const m = market(w);
  for (const mv of moves) {
    const kLo = `${mv.lo}:${mv.up}`, kHi = `${mv.hi}:${mv.down}`;
    const bLo = m.brands[kLo] ?? kLo, bHi = m.brands[kHi] ?? kHi;
    m.brands[kHi] = bLo; m.brands[kLo] = bHi;
    for (const rec of [w.teamRec, w.teamPts] as Record<string, unknown>[]) {
      if (!rec) continue;
      const a = rec[kLo], b = rec[kHi];
      if (a === undefined) delete rec[kHi]; else rec[kHi] = a;
      if (b === undefined) delete rec[kLo]; else rec[kLo] = b;
    }
    const hiCars = w.cats[mv.hi].cars, loCars = w.cats[mv.lo].cars;
    const asc = Object.values(hiCars).sort((a, b) => a - b), desc = Object.values(loCars).sort((a, b) => b - a);
    hiCars[mv.down] = Math.round((asc[Math.floor(r() * 3)] - 0.3 - r() * 0.4) * 10) / 10;
    loCars[mv.up] = Math.round(Math.min(100, desc[Math.floor(r() * 3)] + 0.2 * r()) * 10) / 10;
  }
}

// ------------------------------------------------------------------------------------------- torcida pede
/**
 * No fim do ano a torcida de cada equipe pede 1 piloto: muitos fãs e boa temporada, da mesma categoria
 * (de outra equipe) ou top 3 da categoria de baixo; de 2 categorias abaixo, só o campeão.
 */
export function fanRequests(w: CareerWorld, playerPoints?: Record<string, number>): { cat: RacingCategory; slot: string; id: string }[] {
  const out: { cat: RacingCategory; slot: string; id: string }[] = [];
  const tables = Object.fromEntries(CATS.map((c) => [c, catStandings(w, c, c === w.playerCat ? playerPoints : undefined)])) as Record<RacingCategory, { id: string; pts: number }[]>;
  const taken = new Set<string>();
  for (const cat of [...CATS].reverse()) {
    const k = CATS.indexOf(cat);
    const pool: { id: string; v: number }[] = [];
    const add = (c: RacingCategory, ids: string[], lvl: number) => ids.forEach((id) => {
      const pos = tables[c].findIndex((s) => s.id === id) + 1;
      const v = Math.log10(Math.max(10, driverFans(w, id))) * 10 + (23 - pos) * 2 - lvl * 6;
      pool.push({ id, v });
    });
    add(cat, tables[cat].slice(0, 10).map((s) => s.id), 0);
    if (k > 0) add(CATS[k - 1], tables[CATS[k - 1]].slice(0, 3).map((s) => s.id), 1);
    if (k > 1) add(CATS[k - 2], tables[CATS[k - 2]].slice(0, 1).map((s) => s.id), 2);
    for (const slot of slotsOf(w, cat)) {
      const pick = pool.filter((p) => !taken.has(p.id) && !(catOf(w, p.id) === cat && teamOf(w, p.id) === slot))
        .sort((a, b) => b.v + hash(`${w.year}:${slot}:${b.id}`) * 8 - (a.v + hash(`${w.year}:${slot}:${a.id}`) * 8))[0];
      if (!pick || hash(`${w.year}:${cat}:${slot}:pede`) < 0.35) continue; // nem toda torcida pede alguém
      taken.add(pick.id);
      out.push({ cat, slot, id: pick.id });
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------- arquivo
export function archiveSeason(w: CareerWorld, playerPoints: Record<string, number>, geral: Record<string, number>, moves: TeamMove[]): void {
  const m = market(w);
  const cats = {} as SeasonArchive['cats'];
  for (const c of CATS) {
    const t = catStandings(w, c, c === w.playerCat ? playerPoints : undefined);
    cats[c] = {
      drivers: t.map((s) => ({ id: s.id, name: nameOf(w, s.id), team: brandName(w, c, teamOf(w, s.id)), pts: s.pts })),
      teams: teamTable(w, c, c === w.playerCat ? playerPoints : undefined).map((x) => ({ name: x.name, pts: x.sum, avg: x.avg, wins: x.wins, podiums: x.podiums, drivers: x.drivers })),
    };
  }
  const all = Object.entries(geral).sort((a, b) => b[1] - a[1]);
  const top = all.slice(0, 40); const me = all.findIndex(([id]) => id === 'player');
  if (me >= 40) top.push(all[me]);
  m.seasons = [...m.seasons.filter((s) => s.year !== w.year), {
    year: w.year, cats, geral: top.map(([id, pts]) => ({ id, name: nameOf(w, id), pts })),
    moves: moves.map((mv) => [{ team: mv.upName, from: mv.lo, to: mv.hi }, { team: mv.downName, from: mv.hi, to: mv.lo }]).flat(),
  }];
}

/** Antes de mexer no mercado do fim do ano: quem está em qual equipe (para listar as transferências). */
export function snapshot(w: CareerWorld): Map<string, { cat: RacingCategory; brand: string; team: string }> {
  const s = new Map<string, { cat: RacingCategory; brand: string; team: string }>();
  for (const d of w.drivers) s.set(d.id, { cat: d.cat, brand: brandAt(w, d.cat, d.team), team: brandName(w, d.cat, d.team) });
  s.set('player', { cat: w.playerCat, brand: brandAt(w, w.playerCat, w.playerTeam), team: brandName(w, w.playerCat, w.playerTeam) });
  return s;
}

/**
 * Depois do mercado: lista quem trocou de equipe/categoria, zera a relação de quem mudou (diretoria 60,
 * torcida 50 ou 65 se a torcida pediu), leva 30% dos fãs do piloto para a equipe nova e conta o ídolo.
 */
export function settleMarket(w: CareerWorld, before: ReturnType<typeof snapshot>, ctx: { moved: Set<string>; requested: Map<string, string>; reinforced: Set<string>; dropped: Set<string>; invited: Set<string>; retired: string[]; year?: number }): void {
  const m = market(w);
  /** temporada para a qual a transferência vale */
  const year = ctx.year ?? w.year;
  for (const d of [...w.drivers.map((x) => x.id), 'player']) {
    const a = before.get(d);
    const cat = catOf(w, d)!; const slot = teamOf(w, d);
    const brand = brandAt(w, cat, slot);
    const r = m.rel[d] ?? (m.rel[d] = { dir: 60, tor: 50, idol: 0 });
    if (!a) { m.transfers.push({ year, id: d, name: nameOf(w, d), kind: 'estreia', to: { cat, team: brandName(w, cat, slot) } }); m.rel[d] = { dir: 60, tor: 50, idol: 0 }; m.fans[d] ??= Math.round(FAN_DRIVER[cat][0] * 1.2); continue; }
    if (a.brand === brand) { // mesma equipe: conta o ídolo e a diretoria começa o ano um pouco mais perto do meio
      r.idol = r.tor > 80 ? r.idol + 1 : 0; r.dir = Math.round(r.dir * 0.8 + 60 * 0.2);
      if (a.cat !== cat) m.transfers.push({ year, id: d, name: nameOf(w, d), kind: CATS.indexOf(cat) > CATS.indexOf(a.cat) ? 'equipe-sobe' : 'equipe-cai', from: { cat: a.cat, team: a.team }, to: { cat, team: brandName(w, cat, slot) }, note: CATS.indexOf(cat) > CATS.indexOf(a.cat) ? 'subiu com a equipe' : 'caiu com a equipe' });
      continue;
    }
    const asked = ctx.requested.get(d) === brand;
    const kind: Transfer['kind'] = d === 'player' ? 'voce' : ctx.moved.has(d) ? (CATS.indexOf(cat) > CATS.indexOf(a.cat) ? 'equipe-sobe' : 'equipe-cai')
      : asked ? 'torcida' : ctx.reinforced.has(d) ? 'reforco' : ctx.invited.has(d) ? 'convite' : ctx.dropped.has(d) ? 'dispensa' : 'troca';
    if (ctx.moved.has(d) && a.cat !== cat) { // a equipe inteira mudou de categoria: a relação continua
      r.idol = r.tor > 80 ? r.idol + 1 : 0;
    } else {
      m.rel[d] = { dir: 60, tor: asked ? 65 : 50, idol: 0 };
      m.teamFans[brand] = Math.round((m.teamFans[brand] ?? 0) + (m.fans[d] ?? 0) * 0.3);
    }
    const note = kind === 'equipe-sobe' ? 'subiu com a equipe' : kind === 'equipe-cai' ? 'caiu com a equipe' : kind === 'torcida' ? 'pedido da torcida' : kind === 'reforco' ? 'reforço da equipe que subiu' : kind === 'dispensa' ? 'não renovado' : kind === 'convite' ? 'aceitou convite' : undefined;
    m.transfers.push({ year, id: d, name: nameOf(w, d), kind, from: { cat: a.cat, team: a.team }, to: { cat, team: brandName(w, cat, slot) }, note });
  }
  for (const n of ctx.retired) m.transfers.push({ year, id: n, name: n, kind: 'aposentou' });
  if (m.transfers.length > 600) m.transfers = m.transfers.slice(-600);
}

/** Etapas que faltam na categoria do jogador (0 = temporada encerrada). */
export const roundsLeft = (w: CareerWorld) => ROUNDS[w.playerCat] - w.cats[w.playerCat].done;
export type { WDriver };
