/**
 * Pedidos de patrocínio feitos pelo piloto (pedido do Victor, 17/12).
 *
 * O jogador monta um pedido com 4 escolhas e manda:
 *   1. PARA ONDE VAI: a MINHA EQUIPE (o comercial da equipe avalia) ou o MERCADO (patrocinadoras com
 *      espaço livre e as parceiras das equipes que estão de olho nele).
 *   2. QUEM RECEBE: PARA MIM (patrocínio pessoal, cai na conta dele) ou PARA A EQUIPE (entra no caixa da
 *      equipe; ele leva 10% de comissão e a diretoria gosta).
 *   3. DURAÇÃO: UMA CORRIDA (patrocínio exclusivo de uma etapa escolhida) ou A TEMPORADA (o resto do ano,
 *      pago etapa por etapa).
 *   4. VALOR: ele digita quanto quer. A tela mostra o valor de mercado e a chance.
 *
 * A resposta chega depois da próxima corrida dele (as empresas olham como ele foi). Quem aceitar o valor
 * fecha na hora e o dinheiro entra; se ninguém aceitar, pode vir contraproposta (vale até a corrida
 * seguinte) ou recusa. Pedido exagerado à própria equipe irrita a diretoria.
 */
import type { RacingCategory } from './types';
import { ROUNDS, type CareerWorld } from './world';
import { brandAt, brandName, hasMarket, interestsNow, market, pushNews, relOf, VOCE } from './market';
import { brlShort, dealsOfTeam, driverAttr, fin, hasFin, sponsorValue, teamAttr, type FinState } from './finance';
import { SPONSOR_DB, TIER_CATS, TIER_DEALS, sponsorById, type Sponsor } from './sponsors';
import type { Notice } from './notices';

export type AskTo = 'equipe' | 'mercado';
export type AskFor = 'piloto' | 'equipe';
export type AskScope = 'corrida' | 'temporada';
export type AskStatus = 'aguardando' | 'fechado' | 'contraproposta' | 'recusado' | 'expirado' | 'cancelado';

export interface AskDraft { to: AskTo; for: AskFor; scope: AskScope; /** etapa (índice 0..N-1) do patrocínio exclusivo */ round?: number; /** valor total pedido (R$) */ amount: number }
export interface AskAnswer {
  sp: string;
  /** equipe de quem a patrocinadora é parceira (equipes de olho no jogador) ou a equipe dele */
  via?: string;
  value: number;
  kind: 'aceita' | 'contra' | 'recusa';
  note: string;
}
export interface Ask extends AskDraft {
  id: string; year: number; cat: RacingCategory; team: string;
  /** etapa (índice) da corrida depois da qual vem a resposta */
  answerAt: number;
  status: AskStatus;
  answers: AskAnswer[];
  /** contrato fechado */
  deal?: string;
}
export interface AskDeal {
  id: string; ask: string; sp: string; via?: string; for: AskFor; year: number; cat: RacingCategory;
  /** marca da equipe (patrocínio para a equipe) */
  brand?: string;
  /** etapas pagas (índices, inclusive) */
  from: number; to: number;
  total: number; perRace: number;
  exclusive: boolean;
}
type AskFin = FinState & { asks?: Ask[]; askDeals?: AskDeal[]; form?: number };

/** O exclusivo de uma corrida vale mais que uma etapa de contrato anual (logo principal no carro e no macacão). */
export const EXCL_DRIVER = 1.8;
export const EXCL_TEAM = 1.5;
/** comissão do piloto num patrocínio que ele trouxe para a equipe */
export const COMMISSION = 0.1;
/** pedidos aguardando resposta ao mesmo tempo */
export const MAX_PENDING = 3;

const af = (w: CareerWorld) => fin(w) as AskFin;
export const asksOf = (w: CareerWorld): Ask[] => (hasFin(w) ? af(w).asks ?? [] : []);
export const askDealsOf = (w: CareerWorld, year = w.year): AskDeal[] => (hasFin(w) ? (af(w).askDeals ?? []).filter((d) => d.year === year) : []);
const round10k = (v: number) => Math.max(1e4, Math.round(v / 1e4) * 1e4);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Fase do piloto (0..1): começa no ano anterior e anda com cada corrida (média móvel). */
export function formOf(w: CareerWorld): number {
  if (!hasFin(w)) return 0.4;
  const f = af(w);
  return f.form ?? f.lastDriver.player ?? 0.4;
}

/** Próxima etapa da carreira do jogador (índice). */
const nextRound = (w: CareerWorld) => w.cats[w.playerCat].done;

/** Por que não dá para pedir agora (null = pode). */
export function askBlock(w: CareerWorld): string | null {
  if (!hasMarket(w) || !hasFin(w)) return 'Os pedidos abrem assim que a carreira carregar.';
  if (w.free) return 'Sem equipe, nenhuma empresa fecha patrocínio: assine com uma equipe primeiro.';
  if (nextRound(w) >= ROUNDS[w.playerCat]) return 'A temporada acabou. Os pedidos voltam na pré-temporada.';
  if (asksOf(w).filter((a) => a.status === 'aguardando').length >= MAX_PENDING) return `Você já tem ${MAX_PENDING} pedidos aguardando resposta.`;
  return null;
}
/** Etapas que podem ter patrocínio exclusivo: da corrida depois da próxima até a última (a resposta vem depois da próxima). */
export function raceTargets(w: CareerWorld): number[] {
  const n = ROUNDS[w.playerCat];
  const out: number[] = [];
  for (let k = nextRound(w) + 1; k < n; k++) out.push(k);
  return out;
}
/** Etapas pagas por um patrocínio da temporada pedido agora. */
export function seasonSpan(w: CareerWorld): [number, number] | null {
  const a = nextRound(w) + 1, b = ROUNDS[w.playerCat] - 1;
  return a <= b ? [a, b] : null;
}
/** O que está ocupado: só um pedido aguardando por combinação, e só um exclusivo por etapa. */
export function draftClash(w: CareerWorld, d: Pick<AskDraft, 'to' | 'for' | 'scope' | 'round'>): string | null {
  const open = asksOf(w).filter((a) => a.year === w.year && a.status === 'aguardando');
  if (open.some((a) => a.to === d.to && a.for === d.for && a.scope === d.scope && (d.scope === 'temporada' || a.round === d.round))) return 'Já existe um pedido igual aguardando resposta.';
  if (d.scope === 'corrida' && d.for === 'piloto' && askDealsOf(w).some((x) => x.exclusive && x.for === 'piloto' && x.from === d.round)) return 'Essa etapa já tem um patrocinador exclusivo seu.';
  return null;
}

// ------------------------------------------------------------------------------------------- quem responde
interface Cand { sp: Sponsor; via?: string; annual: number; warm: number }

function attrFor(w: CareerWorld, forWho: AskFor, form: number): { a: number; proj: number } {
  const cat = w.playerCat;
  const d = driverAttr(w, cat, 'player', form);
  if (forWho === 'piloto') return d;
  // patrocínio para a equipe trazido pelo piloto: metade é a equipe, metade é ele
  return { a: 0.5 * teamAttr(w, cat, w.playerTeam, form) + 0.5 * d.a, proj: d.proj };
}

/** Empresas que avaliam o pedido, com o valor anual que cada uma acha justo. */
function candidates(w: CareerWorld, to: AskTo, forWho: AskFor, form: number, noise: () => number): Cand[] {
  const f = fin(w);
  const cat = w.playerCat;
  const key = brandAt(w, cat, w.playerTeam);
  const { a, proj } = attrFor(w, forWho, form);
  const kind = forWho === 'piloto' ? 'driver' : 'team';
  const live = f.deals.filter((d) => d.from <= w.year && d.until >= w.year);
  const value = (sp: Sponsor) => sponsorValue(sp, cat, a, kind, noise()) * (1 + sp.risk * proj * 0.5);
  const myTeamName = brandName(w, cat, w.playerTeam);
  const out: Cand[] = [];
  const fits = (sp: Sponsor) => TIER_CATS[sp.tier].includes(cat);
  const room = (sp: Sponsor) => TIER_DEALS[sp.tier] - live.filter((d) => d.sp === sp.id).length > 0;
  const mineAlready = (sp: Sponsor) => live.some((d) => d.sp === sp.id && ((d.kind === 'driver' && d.key === 'player') || (d.kind === 'team' && d.key === key)));
  if (to === 'equipe') {
    // o comercial da equipe: as parceiras atuais aumentam o aporte; se não tiver, busca uma nova com você
    const partners = dealsOfTeam(w, key).map((d) => sponsorById(d.sp)).filter((s): s is Sponsor => !!s);
    for (const sp of partners) out.push({ sp, via: myTeamName, annual: value(sp), warm: 0.1 });
    if (out.length < 2) for (const sp of SPONSOR_DB.filter((s) => fits(s) && room(s) && !mineAlready(s) && s.pref !== (forWho === 'piloto' ? 'equipe' : 'piloto')).sort((x, y) => y.base - x.base).slice(0, 3 - out.length)) out.push({ sp, via: myTeamName, annual: value(sp), warm: 0 });
  } else {
    // mercado: parceiras das equipes que estão de olho em você (mais boa vontade) + patrocinadoras com espaço
    for (const it of interestsNow(w)) {
      const k2 = brandAt(w, it.cat, it.slot);
      for (const d of live.filter((x) => x.kind === 'team' && x.key === k2)) {
        const sp = sponsorById(d.sp);
        if (sp && TIER_CATS[sp.tier].includes(cat) && !mineAlready(sp) && !out.some((c) => c.sp.id === sp.id)) out.push({ sp, via: brandName(w, it.cat, it.slot), annual: value(sp) * 1.1, warm: 0.15 });
      }
    }
    const pref = forWho === 'piloto' ? 'equipe' : 'piloto';
    for (const sp of SPONSOR_DB.filter((s) => fits(s) && room(s) && !mineAlready(s) && s.pref !== pref && !out.some((c) => c.sp.id === s.id))) out.push({ sp, annual: value(sp), warm: 0 });
  }
  return out.sort((x, y) => y.annual - x.annual).slice(0, 4);
}

/** Quanto vale o pedido (total) para uma empresa com esse valor anual. */
function fairTotal(w: CareerWorld, d: Pick<AskDraft, 'for' | 'scope'>, annual: number): number {
  const n = ROUNDS[w.playerCat];
  const per = annual / n;
  if (d.scope === 'corrida') return per * (d.for === 'piloto' ? EXCL_DRIVER : EXCL_TEAM);
  const span = seasonSpan(w);
  return per * (span ? span[1] - span[0] + 1 : 0);
}
/** A própria equipe pagando: limite pelo caixa e pela diretoria. */
function teamCap(w: CareerWorld, d: Pick<AskDraft, 'scope'>): number {
  const cash = Math.max(0, fin(w).cash[brandAt(w, w.playerCat, w.playerTeam)] ?? 0);
  return cash * (d.scope === 'corrida' ? 0.03 : 0.12);
}

/** Valor de mercado do pedido agora (para a tela): faixa e referência. */
export function askEstimate(w: CareerWorld, d: Pick<AskDraft, 'to' | 'for' | 'scope'>): { ref: number; lo: number; hi: number; who: number } {
  if (!hasFin(w)) return { ref: 0, lo: 0, hi: 0, who: 0 };
  const cs = candidates(w, d.to, d.for, formOf(w), () => 0.5);
  if (!cs.length) return { ref: 0, lo: 0, hi: 0, who: 0 };
  let vals = cs.map((c) => fairTotal(w, d, c.annual));
  if (d.to === 'equipe' && d.for === 'piloto') vals = vals.map((v) => Math.min(v, teamCap(w, d)));
  vals.sort((x, y) => y - x);
  const ref = round10k(vals[Math.min(1, vals.length - 1)]);
  return { ref, lo: round10k(vals[vals.length - 1] * 0.9), hi: round10k(vals[0] * 1.1), who: cs.length };
}

/** Chance de alguém aceitar o valor (para a tela). */
export function askChance(amount: number, ref: number): { label: string; tone: 'top' | 'ok' | 'mid' | 'bad'; p: number } {
  if (!ref || amount <= 0) return { label: '—', tone: 'mid', p: 0 };
  const p = acceptP(amount / ref);
  return p >= 0.7 ? { label: 'ALTA', tone: 'top', p } : p >= 0.4 ? { label: 'MÉDIA', tone: 'ok', p } : p >= 0.12 ? { label: 'BAIXA', tone: 'mid', p } : { label: 'QUASE NULA', tone: 'bad', p };
}
function acceptP(ratio: number): number {
  return ratio <= 0.9 ? 0.95 : ratio <= 1.05 ? 0.75 : ratio <= 1.2 ? 0.45 : ratio <= 1.4 ? 0.2 : ratio <= 1.7 ? 0.06 : 0;
}

// ------------------------------------------------------------------------------------------- ações
export function makeAsk(w0: CareerWorld, d: AskDraft): CareerWorld {
  if (askBlock(w0) || draftClash(w0, d) || !(d.amount > 0)) return w0;
  if (d.scope === 'corrida' && (d.round == null || !raceTargets(w0).includes(d.round))) return w0;
  if (d.scope === 'temporada' && !seasonSpan(w0)) return w0;
  const w = structuredClone(w0);
  const f = af(w);
  const ask: Ask = { ...d, amount: round10k(d.amount), id: `p${f.seq++}`, year: w.year, cat: w.playerCat, team: w.playerTeam, answerAt: nextRound(w), status: 'aguardando', answers: [] };
  if (d.scope === 'temporada') delete ask.round;
  (f.asks ??= []).push(ask);
  return w;
}
export function cancelAsk(w0: CareerWorld, id: string): CareerWorld {
  const w = structuredClone(w0);
  const a = asksOf(w).find((x) => x.id === id);
  if (!a || (a.status !== 'aguardando' && a.status !== 'contraproposta')) return w0;
  a.status = 'cancelado';
  return w;
}
/** Aceita uma contraproposta (o valor da empresa). */
export function acceptCounter(w0: CareerWorld, id: string, i: number): CareerWorld {
  const w = structuredClone(w0);
  const a = asksOf(w).find((x) => x.id === id);
  const ans = a?.answers[i];
  if (!a || a.status !== 'contraproposta' || !ans || ans.kind !== 'contra') return w0;
  close(w, a, ans, ans.value);
  return w;
}

function close(w: CareerWorld, a: Ask, ans: AskAnswer, total: number): void {
  const f = af(w);
  const span: [number, number] = a.scope === 'corrida' ? [a.round!, a.round!] : [Math.max(a.answerAt + 1, nextRound(w)), ROUNDS[a.cat] - 1];
  const races = Math.max(1, span[1] - span[0] + 1);
  const deal: AskDeal = {
    id: `pd${f.seq++}`, ask: a.id, sp: ans.sp, via: ans.via, for: a.for, year: a.year, cat: a.cat,
    brand: a.for === 'equipe' ? brandAt(w, a.cat, a.team) : undefined,
    from: span[0], to: span[1], total, perRace: Math.round(total / races), exclusive: a.scope === 'corrida',
  };
  (f.askDeals ??= []).push(deal);
  a.status = 'fechado'; a.deal = deal.id;
  const sp = sponsorById(ans.sp);
  const what = a.scope === 'corrida' ? `patrocínio exclusivo na etapa ${a.round! + 1}` : `patrocínio até o fim da temporada (${races} ${races > 1 ? 'etapas' : 'etapa'})`;
  pushNews(w, { cat: a.cat, round: null, kind: 'patrocinio', id: 'player', me: true,
    text: a.for === 'piloto' ? `${VOCE} fecha com ${sp?.name}: ${brlShort(total)} de ${what}.` : `${VOCE} leva ${sp?.name} para a ${brandName(w, a.cat, a.team)}: ${brlShort(total)} de ${what}. Comissão de ${Math.round(COMMISSION * 100)}% para o piloto.` });
  if (a.for === 'equipe' && hasMarket(w)) { const r = market(w).rel.player; if (r) r.dir = clamp(r.dir + (a.scope === 'temporada' ? 5 : 2), 0, 100); }
}

/**
 * Depois da corrida `round` do jogador: atualiza a fase dele, responde os pedidos que esperavam essa
 * corrida e vence as contrapropostas antigas. `pos` 1.. (0 = não correu).
 */
export function resolveAsks(w: CareerWorld, round: number, pos: number, finished: boolean, r: () => number = Math.random): void {
  if (!hasFin(w)) return;
  const f = af(w);
  if (pos > 0) { const rp = finished ? 1 - (pos - 1) / 21 : 0.05; f.form = 0.65 * formOf(w) + 0.35 * rp; }
  for (const a of f.asks ?? []) {
    if (a.year !== w.year) continue;
    if (a.status === 'contraproposta' && a.answerAt < round) { a.status = 'expirado'; continue; }
    if (a.status !== 'aguardando' || a.answerAt > round) continue;
    // mudou de equipe ou de categoria no meio: o pedido cai
    if (a.cat !== w.playerCat || a.team !== w.playerTeam || w.free) { a.status = 'expirado'; continue; }
    if (a.scope === 'corrida' && (a.round == null || a.round <= round)) { a.status = 'expirado'; continue; }
    const cs = candidates(w, a.to, a.for, formOf(w), r);
    const answers: AskAnswer[] = [];
    let best: { ans: AskAnswer } | null = null;
    for (const c of cs.slice(0, 3)) {
      let fair = fairTotal(w, a, c.annual);
      if (a.to === 'equipe' && a.for === 'piloto') fair = Math.min(fair, teamCap(w, a));
      if (a.to === 'equipe') fair *= 0.75 + 0.5 * relOf(w, 'player').dir / 100; // a diretoria pesa
      const ratio = a.amount / Math.max(1, fair);
      // parceria ajuda só dentro da realidade: valor absurdo (acima de 1,7× o justo) nunca é aceito
      const p0 = acceptP(ratio);
      const p = p0 > 0 ? clamp(p0 + c.warm, 0, 0.97) : 0;
      const via = c.via;
      if (r() < p) {
        const ans: AskAnswer = { sp: c.sp.id, via, value: a.amount, kind: 'aceita', note: c.warm && a.to === 'mercado' ? `parceira da ${via}, que está de olho em você` : 'aceitou o seu valor' };
        answers.push(ans); if (!best) best = { ans };
      } else if (ratio <= 2.5 && r() < 0.75) {
        const v = round10k(Math.min(a.amount * 0.95, fair * (0.92 + 0.12 * r())));
        answers.push({ sp: c.sp.id, via, value: v, kind: 'contra', note: ratio > 1.7 ? 'achou o valor alto demais' : 'gostou, mas oferece menos' });
      } else answers.push({ sp: c.sp.id, via, value: 0, kind: 'recusa', note: ratio > 2.5 ? 'nem respondeu: valor fora da realidade' : 'não tem verba agora' });
    }
    a.answers = answers;
    if (best) close(w, a, best.ans, a.amount);
    else if (answers.some((x) => x.kind === 'contra')) { a.status = 'contraproposta'; a.answerAt = round; a.answers.sort((x, y) => y.value - x.value); }
    else a.status = 'recusado';
    // pedido exagerado à própria equipe: a diretoria não gosta
    if (a.to === 'equipe' && (a.status as AskStatus) !== 'fechado' && hasMarket(w)) {
      const ref = askEstimate(w, a).ref;
      if (ref && a.amount > ref * 2) { const rl = market(w).rel.player; if (rl) rl.dir = clamp(rl.dir - 3, 0, 100); a.answers.push({ sp: '', value: 0, kind: 'recusa', note: 'a diretoria achou o pedido exagerado (−3 de confiança)' }); }
    }
  }
}

/** Dinheiro dos pedidos fechados nesta etapa: o seu, o da equipe e a sua comissão. */
export function askIncome(w: CareerWorld, round: number): { me: number; team: number; commission: number } {
  let me = 0, team = 0;
  for (const d of askDealsOf(w)) {
    if (d.cat !== w.playerCat || round < d.from || round > d.to) continue;
    if (d.for === 'piloto') me += d.perRace; else team += d.perRace;
  }
  return { me, team, commission: Math.round(team * COMMISSION) };
}
/** Põe no caixa da equipe o que os pedidos dela renderam nesta etapa (menos a comissão do piloto). */
export function payTeamAsks(w: CareerWorld, round: number): void {
  if (!hasFin(w)) return;
  const f = fin(w);
  for (const d of askDealsOf(w)) {
    if (d.for !== 'equipe' || !d.brand || d.cat !== w.playerCat || round < d.from || round > d.to) continue;
    f.cash[d.brand] = Math.round((f.cash[d.brand] ?? 0) + d.perRace * (1 - COMMISSION));
  }
}
/** Patrocinador exclusivo do jogador numa etapa (vai para as placas da pista). */
export function exclusiveAt(w: CareerWorld, round: number): Sponsor | null {
  const d = askDealsOf(w).find((x) => x.exclusive && x.cat === w.playerCat && x.from === round);
  return d ? sponsorById(d.sp) ?? null : null;
}

// ------------------------------------------------------------------------------------------- avisos
const scopeTxt = (a: Ask) => (a.scope === 'corrida' ? `exclusivo da etapa ${a.round! + 1}` : 'da temporada');
const forTxt = (a: Ask) => (a.for === 'piloto' ? 'para você' : 'para a equipe');
/** Cartões pós-corrida para os pedidos que mudaram de situação. */
export function askNotices(b: CareerWorld, a: CareerWorld, idOf: (k: string) => string): Omit<Notice, 'at' | 'tag'>[] {
  const before = new Map(asksOf(b).map((x) => [x.id, x.status]));
  const out: Omit<Notice, 'at' | 'tag'>[] = [];
  for (const x of asksOf(a)) {
    const was = before.get(x.id);
    if (was === x.status || x.year !== a.year) continue;
    if (x.status === 'fechado') {
      const d = askDealsOf(a).find((k) => k.id === x.deal);
      const sp = sponsorById(d?.sp ?? '');
      out.push({ id: idOf(`ask-${x.id}`), kind: 'sponsor', celebrate: true, big: brlShort(d?.total ?? x.amount), title: `${sp?.name ?? 'Patrocínio'} aceitou`,
        text: `Seu pedido ${scopeTxt(x)} ${forTxt(x)} foi aceito${d?.via && x.to === 'mercado' ? ` (parceira da ${d.via})` : ''}.${x.for === 'equipe' ? ` Você leva ${Math.round(COMMISSION * 100)}% de comissão.` : ' O dinheiro entra etapa por etapa.'}` });
    } else if (x.status === 'contraproposta') {
      const c = x.answers.find((k) => k.kind === 'contra');
      out.push({ id: idOf(`ask-${x.id}`), kind: 'sponsor', big: c ? brlShort(c.value) : undefined, title: 'Contraproposta de patrocínio',
        text: `Ninguém topou ${brlShort(x.amount)}, mas ${sponsorById(c?.sp ?? '')?.name ?? 'uma empresa'} oferece ${c ? brlShort(c.value) : 'menos'}. Responda em Carreira → Patrocínio até a próxima corrida.` });
    } else if (x.status === 'recusado') {
      out.push({ id: idOf(`ask-${x.id}`), kind: 'sponsor', bad: true, title: 'Pedido de patrocínio recusado', text: `Ninguém aceitou ${brlShort(x.amount)} ${scopeTxt(x)} ${forTxt(x)}. Tente um valor mais perto do de mercado.` });
    } else if (x.status === 'expirado' && was === 'contraproposta') {
      out.push({ id: idOf(`ask-${x.id}`), kind: 'sponsor', bad: true, title: 'Contraproposta expirou', text: 'Você não respondeu a tempo e a empresa retirou a oferta.' });
    }
  }
  return out;
}
