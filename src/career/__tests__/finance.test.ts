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

import { recordPlayerRace } from '../world';
import { injuredFor, setbacks } from '../setbacks';
describe('pontos negativos', () => {
  const base = () => { const w = createWorld('fc', 'F4', 5); ensureMarket(w); ensureFinance(w); return w; };
  const dnfOrder = (w: ReturnType<typeof base>) => [{ id: 'player', finished: false }, ...Object.values(w.drivers).filter((d) => d.cat === 'F4').map((d) => ({ id: d.id, finished: true }))];
  it('abandonos podem lesionar e a etapa lesionada só paga salário', () => {
    let w = base(); let hurt = false;
    for (let k = 0; k < 5 && !hurt; k++) { const o = dnfOrder(w); w = recordPlayerRace(w, o, o.map((x) => x.id)).world; hurt = injuredFor(w) > 0; }
    expect(setbacks(w).badRun).toBeGreaterThan(0);
    if (hurt) { const before = injuredFor(w); const o = dnfOrder(w); const r = recordPlayerRace(w, o, o.map((x) => x.id), undefined, [], true); expect(injuredFor(r.world)).toBe(before - 1); }
  });
  it('diretoria baixa por 3 etapas demite: muda de equipe ou fica sem equipe', () => {
    let w = base(); const from = w.playerTeam;
    for (let k = 0; k < 3; k++) { (w.market!.rel.player ??= { dir: 10, tor: 50, idol: 0 }).dir = 10; const o = dnfOrder(w); w = recordPlayerRace(w, o, o.map((x) => x.id)).world; if (w.playerTeam !== from || w.free) break; }
    expect(w.playerTeam !== from || !!w.free).toBe(true);
  });
});
