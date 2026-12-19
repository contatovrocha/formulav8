/**
 * Correção pontual pedida pelo Victor (16/12): a corrida da etapa 1 foi feita com o pneu que acabava
 * em 2 voltas (bug do desgaste, corrigido no mesmo dia). Ela é apagada uma vez: volta para a etapa 1
 * com a classificação salva (o grid em que ele largou), sem pontos dessa corrida, e os números do ano
 * que ela somou (largadas, vitórias, pódios, posições ganhas, Piloto Estrela, prêmio) são devolvidos.
 * Só vale para um save que terminou a etapa 1 antes desta versão; depois disso a marca `redo1` impede
 * de rodar de novo.
 */
import type { Championship } from './weekend';
import { CAREER_AWARD, CATS, PRIZE, drec, racePrize, type CareerWorld } from './world';
import { LEGEND, TEAM_SWAP, brandAt, brandName, hasMarket, market, pushNews } from './market';
import type { RacingCategory } from './types';

const DEPLOY = Date.parse('2026-12-16T12:00:00Z');

export function needsRedoFirstRace(c: Championship | null): boolean {
  if (!c || c.redo1 || c.round !== 1) return false;
  // só um save gravado antes da correção: o campeonato da memória (temporada nova, corrida que acabou
  // de terminar) não tem `updated` e NUNCA é refeito (bug de 19/12: apagou a etapa 1 da F1 2030)
  if (c.updated == null) return false;
  const r = c.races?.find((x) => x.round === 0);
  if (!r || (c.races?.length ?? 0) !== 1) return false;
  return (c.updated ?? 0) < DEPLOY;
}

export function redoFirstRace(c: Championship, w: CareerWorld | null): { champ: Championship; world: CareerWorld | null } {
  const race = c.races!.find((x) => x.round === 0)!;
  const grid = race.grid ?? race.order.map((o) => o.id);
  const champ: Championship = {
    ...c, round: 0, points: {}, history: (c.history ?? []).filter((h) => h.round !== 0), races: [], redo1: true,
    quali: { round: 0, result: { kind: 'quali', rows: grid.map((id) => ({ id, time: null, gap: null, laps: 0, best: null })) } },
  };
  if (!w || w.cats[w.playerCat].done !== 1) return { champ, world: w };
  const nw: CareerWorld = structuredClone(w);
  const cat = nw.playerCat;
  nw.cats[cat].done = 0;
  const st = nw.stats;
  race.order.forEach((o, i) => {
    const rc = nw.rec?.[o.id];
    if (rc) {
      rc.starts = Math.max(0, rc.starts - 1);
      if (o.finished && i === 0) rc.wins = Math.max(0, rc.wins - 1);
      if (o.finished && i === 1) rc.p2 = Math.max(0, rc.p2 - 1);
      if (o.finished && i === 2) rc.p3 = Math.max(0, rc.p3 - 1);
    }
    if (!o.finished || !st) return;
    const g = grid.indexOf(o.id); const n = g >= 0 ? Math.max(0, g - i) : 0;
    if (n) { st.gained[o.id] = Math.max(0, (st.gained[o.id] ?? 0) - n); if (rc) rc.gained = Math.max(0, rc.gained - n); }
    if (i === 0) st.wins[o.id] = Math.max(0, (st.wins[o.id] ?? 0) - 1);
    if (i < 3) st.podiums[o.id] = Math.max(0, (st.podiums[o.id] ?? 0) - 1);
  });
  if (st?.bestGain) delete st.bestGain; // recalculado a partir das corridas (fillTieData)
  nw.stars = (nw.stars ?? []).filter((s) => !(s.year === nw.year && s.cat === cat && s.round === 0));
  const me = race.order.findIndex((o) => o.id === 'player');
  if (me >= 0 && nw.money !== undefined) {
    const prize = racePrize(cat, me + 1, race.order[me].finished);
    nw.money -= prize; if (nw.stats) nw.stats.earned = Math.max(0, nw.stats.earned - prize);
  }
  return { champ, world: nw };
}

/**
 * Prêmio Lendário retroativo (pedido do Victor, 17/12): as temporadas que ele fechou antes do prêmio
 * existir são conferidas uma vez. Com o arquivo do ano (market.seasons): equipe subiu, ≥58% dos pontos
 * dela e, sozinho, pontos/2 ≥ 80% da média da 1ª equipe que não subiu. Anos de antes do arquivo (sem
 * sobe/desce por equipe ainda): vale se a equipe dele foi campeã de construtores (a maior média, que hoje
 * subiria), ele fez ≥58% dos pontos dela e pontos/2 ≥ 80% da média da própria equipe (a de corte é menor).
 * A meta do campeonato usa o ranking do carro de hoje naquela categoria (o daquele ano não foi guardado).
 */
export interface RetroLegend { year: number; cat: RacingCategory; team: string; share: number; pos: number; pts: number; teamPts: number; meta: number | null; won: boolean }
export function retroLegend(w: CareerWorld): RetroLegend[] | null {
  if (!hasMarket(w)) return null;
  const m = market(w);
  if (m.legendR) return null;
  m.legendR = 1;
  const out: (RetroLegend & { slot: string | null })[] = [];
  const done = new Set<number>();
  for (const s of m.seasons ?? []) {
    for (const lo of ['F4', 'F3', 'F2'] as const) {
      const c = s.cats?.[lo]; if (!c) continue;
      const me = c.drivers.findIndex((d) => d.id === 'player'); if (me < 0) continue;
      done.add(s.year);
      const team = c.drivers[me].team;
      if (!s.moves.some((mv) => mv.team === team && mv.from === lo && CATS.indexOf(mv.to) > CATS.indexOf(lo))) continue;
      const sum = c.drivers.filter((d) => d.team === team).reduce((a, d) => a + d.pts, 0);
      const pts = c.drivers[me].pts;
      const share = sum > 0 ? pts / sum : 0;
      const cut = c.teams[TEAM_SWAP[lo]]?.avg ?? 0;
      out.push({ year: s.year, cat: lo, team, share, pos: me + 1, pts, teamPts: sum, meta: null, won: share >= LEGEND.share && pts / 2 >= cut * LEGEND.alone, slot: null });
    }
  }
  for (const h of w.history ?? []) {
    if (done.has(h.year) || h.cat === 'F1' || h.free) continue;
    const log = w.log.find((l) => l.year === h.year);
    const cons = log?.awards?.find((a) => a.kind === 'construtores' && a.cat === h.cat && a.team === h.team);
    const sum = cons ? Number(/(\d+) pts/.exec(cons.note ?? '')?.[1] ?? 0) : 0;
    if (!sum) continue;
    const share = h.pts / sum;
    const cars = w.cats[h.cat].cars;
    const rank = Object.keys(cars).sort((a, b) => cars[b] - cars[a]).indexOf(h.team) + 1;
    const meta = rank > 0 ? 2 * rank - 0.5 : null;
    const won = share >= LEGEND.share && h.pts / 2 >= (sum / 2) * LEGEND.alone && (meta == null || h.pos <= meta - LEGEND.beat);
    out.push({ year: h.year, cat: h.cat, team: brandName(w, h.cat, h.team), share, pos: h.pos, pts: h.pts, teamPts: sum, meta, won, slot: h.team });
  }
  for (const r of out) {
    if (!r.won) continue;
    const rec = drec(w, 'player');
    if (rec.awards.some((a) => a.year === r.year && a.kind === 'lenda')) continue;
    rec.awards.push({ year: r.year, cat: r.cat, kind: 'lenda' });
    const pct = Math.round(r.share * 100);
    const log = w.log.find((l) => l.year === r.year);
    if (log) (log.awards ??= []).push({ cat: r.cat, kind: 'lenda', who: 'Você', id: 'player', value: PRIZE.lenda[r.cat], mine: true, note: `${pct}% dos pontos da ${r.team} · P${r.pos}${r.meta ? ` com meta P${Math.round(r.meta)}` : ''} · entregue depois (17/12)` });
    w.money = (w.money ?? 0) + PRIZE.lenda[r.cat];
    const cp = (w.careerPts ??= {}); cp.player = Math.round((cp.player ?? 0) + CAREER_AWARD.lenda[r.cat]);
    let brand: string | null = r.slot && w.cats[r.cat].cars[r.slot] != null ? brandAt(w, r.cat, r.slot) : null;
    for (const cat of CATS) for (const slot of Object.keys(w.cats[cat].cars)) if (!brand && brandName(w, cat, slot) === r.team) brand = brandAt(w, cat, slot);
    if (brand) { const l = ((m.legend ??= {}).player ??= []); if (!l.includes(brand)) l.push(brand); }
    pushNews(w, { cat: r.cat, round: null, kind: 'idolo', id: 'player', me: true, text: `PRÊMIO LENDÁRIO (temporada ${r.year}): você levou a ${r.team} praticamente sozinho (${pct}% dos pontos). A ${r.team} nunca vai esquecer.` });
  }
  return out.map(({ slot: _s, ...r }) => r);
}
