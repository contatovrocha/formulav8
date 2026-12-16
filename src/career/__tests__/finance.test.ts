import { describe, expect, it } from 'vitest';
import { createWorld, closeSeason, ROUNDS } from '../world';
import { ensureMarket, brandAt } from '../market';
import { dealsOfTeam, ensureFinance, fin, hasFin, sponsorValue } from '../finance';
import { SPONSOR_DB } from '../sponsors';

describe('patrocínio e caixa', () => {
  it('cria caixa, estrutura e contratos com valores diferentes por equipe', () => {
    const w = createWorld('fc', 'F4', 7);
    ensureMarket(w); ensureFinance(w, () => 0.5);
    expect(hasFin(w)).toBe(true);
    const f = fin(w);
    expect(Object.keys(f.cash).length).toBeGreaterThan(40);
    const vals = Object.keys(w.cats.F1.cars).flatMap((s) => dealsOfTeam(w, brandAt(w, 'F1', s)).map((d) => d.perYear));
    expect(vals.length).toBeGreaterThan(3);
    expect(new Set(vals).size).toBeGreaterThan(1);
  });
  it('valor depende da atratividade', () => {
    const sp = SPONSOR_DB[0];
    expect(sponsorValue(sp, 'F1', 0.9, 'team', 0.5)).toBeGreaterThan(sponsorValue(sp, 'F1', 0.2, 'team', 0.5));
  });
  it('fecha a temporada com finanças sem quebrar', () => {
    const w = createWorld('fc', 'F4', 3);
    ensureMarket(w); ensureFinance(w);
    const pts: Record<string, number> = {};
    const { world } = closeSeason(w, pts, w.playerTeam);
    expect(hasFin(world)).toBe(true);
    expect(Object.values(fin(world).struct).every((v) => v >= 5 && v <= 100)).toBe(true);
    expect(ROUNDS.F1).toBeGreaterThan(0);
  });
});

describe('constância das equipes', () => {
  it('as 3 equipes mais fortes da F1 quase nunca caem', () => {
    let w = createWorld('fc', 'F4', 11);
    ensureMarket(w); ensureFinance(w);
    let top = 0, dropped = 0;
    for (let y = 0; y < 100; y++) {
      const f = fin(w);
      const slots = Object.keys(w.cats.F1.cars);
      const best = slots.map((s) => brandAt(w, 'F1', s)).sort((a, b) => (f.struct[b] ?? 0) - (f.struct[a] ?? 0)).slice(0, 3);
      const { world } = closeSeason(w, {}, w.playerTeam);
      w = world;
      const nowF1 = new Set(Object.keys(w.cats.F1.cars).map((s) => brandAt(w, 'F1', s)));
      top += 3; dropped += best.filter((b) => !nowF1.has(b)).length;
    }
    expect(dropped / top).toBeLessThan(0.03);
  }, 60000);
});
