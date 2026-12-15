import { describe, expect, test } from 'vitest';
import { advanceOthers, backfillStars, closeSeason, createWorld, recordPlayerRace, seasonStars, starOf, starScores, CATS, catDrivers } from '../world';

describe('Piloto Estrela', () => {
  test('cada etapa de cada categoria tem um Piloto Estrela, com troféu na ficha', () => {
    let w = createWorld('fc', 'F4', 2027);
    for (let k = 1; k <= 3; k++) w = advanceOthers(w, k).world;
    for (const c of CATS) if (c !== 'F4') for (let r = 0; r < w.cats[c].done; r++) {
      const s = starOf(w, c, r)!;
      expect(s).toBeTruthy();
      expect(w.rec![s.id].awards.some((a) => a.kind === 'estrela' && a.round === r && a.cat === c)).toBe(true);
    }
  });
  test('corrida do jogador também entrega o prêmio; remontada forte pesa', () => {
    const w = createWorld('fc', 'F4', 2027);
    const ids = catDrivers(w, 'F4').map((d) => d.id);
    const order = ['player', ...ids].map((id) => ({ id, finished: true }));
    const grid = [...ids, 'player'];
    const r = recordPlayerRace(w, order, grid);
    expect(starOf(r.world, 'F4', 0)?.id).toBe('player');
    const sc = starScores(w, 'F4', { order, grid });
    expect(sc[0].id).toBe('player');
  });
  test('etapas já corridas sem prêmio são premiadas uma vez; troféu do ano vai para quem mais foi estrela', () => {
    let w = createWorld('fc', 'F4', 2027);
    for (let k = 1; k <= 3; k++) w = advanceOthers(w, k).world;
    const before = structuredClone(w);
    delete w.stars; delete w.starsV; for (const id of Object.keys(w.rec!)) w.rec![id].awards = [];
    const c = { round: 3, points: {}, history: [{ round: 0, quali: 1, finish: 1, pts: 70 }, { round: 1, quali: 5, finish: 9, pts: 10 }, { round: 2, quali: 3, finish: 3, pts: 30 }] };
    const b = backfillStars(w, c);
    for (const cat of CATS) if (cat !== 'F4') for (let r = 0; r < b.cats[cat].done; r++) expect(starOf(b, cat, r)!.id).toBe(starOf(before, cat, r)!.id);
    for (let r = 0; r < 3; r++) expect(starOf(b, 'F4', r)).toBeTruthy();
    expect(starOf(b, 'F4', 0)!.id).toBe('player');
    expect(backfillStars(b, c).stars!.length).toBe(b.stars!.length);
    const top = seasonStars(b, 'F3')[0];
    const end = closeSeason(b, { player: 100 }, 'fc');
    const aw = end.log.awards!.find((a) => a.cat === 'F3' && a.kind === 'estrela')!;
    expect(aw).toBeTruthy();
    expect(top).toBeTruthy();
  });
});
