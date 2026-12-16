/**
 * Correção pontual pedida pelo Victor (16/12): a corrida da etapa 1 foi feita com o pneu que acabava
 * em 2 voltas (bug do desgaste, corrigido no mesmo dia). Ela é apagada uma vez: volta para a etapa 1
 * com a classificação salva (o grid em que ele largou), sem pontos dessa corrida, e os números do ano
 * que ela somou (largadas, vitórias, pódios, posições ganhas, Piloto Estrela, prêmio) são devolvidos.
 * Só vale para um save que terminou a etapa 1 antes desta versão; depois disso a marca `redo1` impede
 * de rodar de novo.
 */
import type { Championship } from './weekend';
import { racePrize, type CareerWorld } from './world';

const DEPLOY = Date.parse('2026-12-16T12:00:00Z');

export function needsRedoFirstRace(c: Championship | null): boolean {
  if (!c || c.redo1 || c.round !== 1) return false;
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
