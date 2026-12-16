import { describe, expect, it } from 'vitest';
import { CATS, ROUNDS, advanceOthers, backfillResults, closeSeason, createWorld, recordPlayerRace, resKey, simulateRace } from '../world';
import { ensureMarket } from '../market';

describe('arquivo de etapas', () => {
  it('guarda classificação e corrida de todas as etapas de todas as categorias, ano após ano', () => {
    let w = createWorld('fc', 'F4', 4); ensureMarket(w);
    const y0 = w.year;
    for (let k = 0; k < ROUNDS.F4; k++) {
      const sim = simulateRace(w, 'F4', k);
      const order = [{ id: 'player', finished: true }, ...sim.order];
      const grid = ['player', ...(sim.grid ?? [])];
      w = recordPlayerRace(w, order, grid, { player: 80.1 }).world;
      w = advanceOthers(w, k + 1).world;
    }
    w = closeSeason(w, { player: 100 }, w.playerTeam).world;
    for (const c of CATS) for (let r = 0; r < ROUNDS[c]; r++) {
      const res = w.results![resKey(y0, c, r)];
      expect(res, `${c} ${r}`).toBeTruthy();
      expect(res.o).toHaveLength(22);
      expect(res.g).toHaveLength(22);
    }
    expect(w.results![resKey(y0, 'F4', 0)].o[0]).toBe('player');
    expect(w.results![resKey(y0, 'F4', 0)].f).toBe('player');
    const names = w.resNames![`${y0}|F3`];
    expect(Object.keys(names).length).toBeGreaterThanOrEqual(22);
    expect(backfillResults({ ...w, resV: undefined })?.resV).toBe(1);
    expect(JSON.stringify(w.results).length).toBeLessThan(15000); // cabe anos e anos no navegador
  });
});
