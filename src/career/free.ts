/**
 * Sem equipe (pedido do Victor, 16/12, no estilo dos jogos de gerência de futebol):
 * - demitido no meio do ano sem ninguém querer, ou sem proposta no fim do ano: você fica de fora e um
 *   reserva assume o carro;
 * - o botão CONTINUAR avança UMA etapa: as 4 categorias correm (classificação e corrida simuladas) e
 *   classificações, mercado, notícias, patrocínios e fãs se atualizam;
 * - durante o ano as equipes demitem pilotos que vão mal; com a vaga aberta, uma delas pode te chamar
 *   ("Você recebeu uma proposta"). A proposta vale até o próximo CONTINUAR;
 * - parado custa caro: sem salário, e a sua nota e os seus fãs caem um pouco a cada etapa fora.
 */
import type { RacingCategory } from './types';
import { CATS, ROUNDS, SALARY_RACE, SIGNING, advanceOthers, catDrivers, catStandings, fillSeat, rng, withExtras, type CareerWorld, type MidOffer, type SimRace } from './world';
import { brandAt, brandName, hasMarket, legendOf, market, nameOf, newBatch, pushNews, relOf, VOCE } from './market';
import { wealth } from './finance';
import { catTeam } from './catTeams';

/** Etapa (0-based) da categoria do jogador que o próximo CONTINUAR simula. */
export const freeRound = (w: CareerWorld) => w.cats[w.playerCat].done;
/** Ano acabou para quem está sem equipe: CONTINUAR fecha a temporada. */
export const freeSeasonOver = (w: CareerWorld) => !!w.free && w.cats[w.playerCat].done >= ROUNDS[w.playerCat];

/**
 * Depois da corrida em que o jogador foi demitido sem equipe nova: os pontos da categoria (campeonato
 * da pista) passam para o mundo, que a partir daí simula a categoria dele também.
 */
export function syncFreeAfterRace(w: CareerWorld, points: Record<string, number>, round: number): CareerWorld {
  if (!w.free || w.cats[w.playerCat].done >= round) return w;
  const st = w.cats[w.playerCat];
  st.points = { ...points };
  st.done = round;
  return w;
}

/** Recusar a proposta aberta: a vaga vai para um dispensado do ano ou um estreante. */
function decline(w: CareerWorld, r: () => number, silent = false) {
  const o = w.free?.offer;
  if (!o) return;
  const d = fillSeat(w, o.cat, o.slot, r);
  w.free!.offer = null;
  if (!hasMarket(w)) return;
  if (!silent) pushNews(w, { cat: o.cat, round: o.round, kind: 'voce', me: true, text: `${VOCE} recusou a proposta da ${catTeam(o.cat, o.slot).name}. A vaga ficou com ${d.name}.` });
  else pushNews(w, { cat: o.cat, round: o.round, kind: 'mercado', id: d.id, text: `${d.name} assume a vaga aberta na ${catTeam(o.cat, o.slot).name}.` });
}

export function declineOffer(w0: CareerWorld): CareerWorld {
  const w = structuredClone(w0);
  decline(w, rng(w.seed ^ (w.year * 613 + freeRound(w) * 29 + 3)));
  return w;
}

/**
 * Demissões da IA depois de uma etapa: em cada categoria que correu, às vezes uma equipe dispensa o
 * piloto que mais decepciona (diretoria baixa, poucos pontos perto do companheiro). Só com etapas pela frente.
 */
function aiFirings(w: CareerWorld, raced: RacingCategory[], r: () => number): { cat: RacingCategory; slot: string; fired: string }[] {
  const out: { cat: RacingCategory; slot: string; fired: string }[] = [];
  for (const cat of raced) {
    const st = w.cats[cat];
    if (st.done < 2 || ROUNDS[cat] - st.done < 1) continue;
    if (r() > 0.16) continue;
    const table = catStandings(w, cat);
    const pos = (id: string) => table.findIndex((s) => s.id === id);
    const pts = (id: string) => table.find((s) => s.id === id)?.pts ?? 0;
    const list = catDrivers(w, cat);
    const worst = list.map((d) => {
      const mate = list.find((x) => x.team === d.team && x.id !== d.id);
      const gap = mate ? pts(mate.id) - pts(d.id) : 0;
      const dir = hasMarket(w) ? relOf(w, d.id).dir : 50;
      return { d, bad: gap * 0.6 + pos(d.id) * 1.5 - dir * 0.4 + r() * 6 };
    }).sort((a, b) => b.bad - a.bad)[0];
    if (!worst) continue;
    const { d } = worst;
    const slot = d.team;
    d.bench = true; d.team = '';
    out.push({ cat, slot, fired: d.id });
    if (hasMarket(w)) {
      const m = market(w);
      m.transfers.push({ year: w.year, id: d.id, name: d.name, kind: 'dispensa', from: { cat, team: brandName(w, cat, slot) }, to: null, note: `demitido na etapa ${st.done}` });
      pushNews(w, { cat, round: st.done - 1, kind: 'mercado', id: d.id, text: `Demissão: a ${catTeam(cat, slot).name} dispensa ${d.name} no meio da temporada da ${cat}. A vaga está aberta.` });
    }
  }
  return out;
}

/** Uma das vagas abertas pode virar proposta para você: quanto melhor a sua nota, maior a chance. */
function pickOffer(w: CareerWorld, open: { cat: RacingCategory; slot: string; fired: string }[], r: () => number): MidOffer | null {
  const f = w.free!;
  const k = CATS.indexOf(w.playerCat);
  const fans = hasMarket(w) ? market(w).fans.player ?? 0 : 0;
  const fanBoost = Math.min(0.1, Math.log10(Math.max(10, fans)) / 60);
  let best: { o: (typeof open)[number]; p: number } | null = null;
  for (const o of open) {
    const gap = CATS.indexOf(o.cat) - k;
    if (gap > 1 || gap < -1) continue;
    if (gap === 1 && f.score < 0.7) continue; // subir parado: só quem vinha muito bem
    const mult = gap === 0 ? 1 : gap < 0 ? 1.3 : 0.4;
    const p = Math.max(0.05, Math.min(0.85, (0.15 + 0.6 * f.score + fanBoost - 0.008 * f.idle) * mult));
    if (!best || p > best.p) best = { o, p };
  }
  if (!best || r() > best.p) return null;
  const { cat, slot, fired } = best.o;
  const w01 = wealth(w, cat, slot);
  const perRace = Math.round((SALARY_RACE[cat] * (0.55 + 0.45 * f.score) * (0.8 + 0.4 * w01)) / 1000) * 1000;
  const salary = Math.round((SIGNING[cat] * 0.3 * (0.5 + f.score)) / 10_000) * 10_000;
  const why = CATS.indexOf(cat) < k ? `vaga aberta na ${cat}: um passo atrás para voltar a correr` : CATS.indexOf(cat) > k ? `vaga aberta na ${cat}: chance de subir` : `vaga aberta na ${cat} depois da demissão de ${nameOf(w, fired)}`;
  return { cat, slot, perRace, salary, fired, why, round: w.cats[cat].done };
}

/**
 * Lenda da Casa (17/12): sem equipe, a equipe onde você é lenda abre uma vaga e te chama de volta
 * (o piloto mais fraco dela vai para o banco). Vale em qualquer categoria em que a marca esteja.
 */
function legendCall(w: CareerWorld, r: () => number): MidOffer | null {
  if (freeSeasonOver(w)) return null;
  for (const b of legendOf(w, 'player')) {
    const at = CATS.flatMap((c) => Object.keys(w.cats[c].cars).map((s) => ({ c, s }))).find(({ c, s }) => brandAt(w, c, s) === b);
    if (!at || w.cats[at.c].done >= ROUNDS[at.c]) continue;
    const d = catDrivers(w, at.c).filter((x) => x.team === at.s).sort((a, b2) => a.rating - b2.rating)[0];
    if (!d) continue;
    d.bench = true; d.team = '';
    const team = catTeam(at.c, at.s).name;
    if (hasMarket(w)) {
      market(w).transfers.push({ year: w.year, id: d.id, name: d.name, kind: 'dispensa', from: { cat: at.c, team: brandName(w, at.c, at.s) }, to: null, note: 'abriu a vaga para a Lenda da Casa' });
      pushNews(w, { cat: at.c, round: w.cats[at.c].done - 1, kind: 'idolo', id: 'player', me: true, text: `A ${team} abre a vaga de ${d.name} para chamar de volta a sua Lenda da Casa: ${VOCE}.` });
    }
    const perRace = Math.round((SALARY_RACE[at.c] * 1.2) / 1000) * 1000;
    const salary = Math.round((SIGNING[at.c] * 0.6) / 10_000) * 10_000;
    void r;
    return { cat: at.c, slot: at.s, perRace, salary, fired: d.id, why: `Lenda da Casa: a ${team} te chama de volta`, round: w.cats[at.c].done };
  }
  return null;
}

/**
 * CONTINUAR: avança uma etapa da sua categoria (as outras na mesma proporção), com demissões e,
 * talvez, uma proposta. Clicar com uma proposta aberta = recusar.
 */
export function advanceFree(w0: CareerWorld): { world: CareerWorld; fresh: Partial<Record<RacingCategory, SimRace[]>>; offer: MidOffer | null } {
  if (!w0.free || freeSeasonOver(w0)) return { world: w0, fresh: {}, offer: null };
  let w = withExtras(structuredClone(w0));
  const round = freeRound(w);
  const r = rng(w.seed ^ (w.year * 977 + round * 61 + 5));
  if (w.free!.offer) decline(w, r);
  w.offers = []; // propostas do fim do ano valem até a 1ª etapa
  newBatch(w);
  const adv = advanceOthers(w, round + 1);
  w = adv.world;
  const f = w.free!;
  f.idle++;
  f.score = Math.max(0.05, Math.round(f.score * 0.97 * 1000) / 1000);
  if (hasMarket(w)) {
    const m = market(w);
    if (m.fans.player) m.fans.player = Math.round(m.fans.player * 0.98);
    m.salary = 0;
    if (f.idle === 1 || f.idle % 3 === 0) pushNews(w, { cat: w.playerCat, round, kind: 'voce', me: true, text: `${VOCE} segue sem equipe (${f.idle} ${f.idle > 1 ? 'etapas' : 'etapa'} fora). Sem correr, a torcida esquece e as equipes olham menos.` });
  }
  const raced = (Object.keys(adv.fresh) as RacingCategory[]).filter((c) => adv.fresh[c]?.length);
  const open = aiFirings(w, raced, r);
  let offer = open.length ? pickOffer(w, open, r) : null;
  if (!offer && (f.idle === 1 || f.idle % 3 === 0)) offer = legendCall(w, r);
  // vagas que não viraram proposta são preenchidas já
  for (const o of open) if (!offer || o.cat !== offer.cat || o.slot !== offer.slot) {
    const d = fillSeat(w, o.cat, o.slot, r);
    if (hasMarket(w)) pushNews(w, { cat: o.cat, round: w.cats[o.cat].done - 1, kind: 'mercado', id: d.id, text: `${d.name} assume a vaga na ${catTeam(o.cat, o.slot).name}.` });
  }
  f.offer = offer;
  if (offer && hasMarket(w)) pushNews(w, { cat: offer.cat, round: offer.round - 1, kind: 'voce', me: true, text: `Você recebeu uma proposta: a ${catTeam(offer.cat, offer.slot).name} (${offer.cat}) quer ${VOCE} na vaga aberta.` });
  // a última etapa: a vaga aberta não tem mais corrida, então nada de proposta
  if (offer && freeSeasonOver(w)) { decline(w, r, true); }
  return { world: w, fresh: adv.fresh, offer: w.free?.offer ?? null };
}

/** Aceitar a proposta do meio do ano: você volta a correr pela equipe já na próxima etapa. */
export function acceptMidOffer(w0: CareerWorld): CareerWorld {
  const o = w0.free?.offer;
  if (!o) return w0;
  const w = withExtras(structuredClone(w0));
  const fromCat = w.playerCat;
  w.free = undefined;
  w.playerCat = o.cat; w.playerTeam = o.slot;
  w.money! += o.salary; w.stats!.earned += o.salary;
  if (hasMarket(w)) {
    const m = market(w);
    m.salary = o.perRace; m.mustChoose = false;
    m.rel.player = { ...(m.rel.player ?? { tor: 50, idol: 0 }), dir: 55 } as typeof m.rel.player;
    m.transfers.push({ year: w.year, id: 'player', name: 'Você', kind: 'voce', from: null, to: { cat: o.cat, team: brandName(w, o.cat, o.slot) }, note: `contratado na etapa ${o.round + 1}` });
    pushNews(w, { cat: o.cat, round: o.round, kind: 'voce', me: true, text: `${VOCE} assina com a ${catTeam(o.cat, o.slot).name}${o.cat !== fromCat ? ` e vai para a ${o.cat}` : ''}: volta a correr na etapa ${o.round + 1}.` });
  }
  return w;
}
