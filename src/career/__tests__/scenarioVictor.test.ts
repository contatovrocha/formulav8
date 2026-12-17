import { describe, expect, it } from 'vitest';
import { advanceOthers, catStandings, closeSeason, createWorld, recordPlayerRace, simulateRace, type CareerWorld } from '../world';
import * as M from '../market';

/** Cenário do Victor (16/12): F3, 2º melhor carro (meta P4 no campeonato), etapa 5, P2 na tabela, à frente do companheiro. */
function run(seed: number, finishes = [3, 2, 4, 1, 3]) {
  const probe = createWorld('fc', 'F3', seed);
  const slot = Object.keys(probe.cats.F3.cars).sort((a, b) => probe.cats.F3.cars[b] - probe.cats.F3.cars[a])[1];
  let w: CareerWorld = createWorld(slot, 'F3', seed);
  M.ensureMarket(w);
  const pts: Record<string, number> = {};
  for (let k = 0; k < finishes.length; k++) {
    const sim = simulateRace(w, 'F3', k);
    const mate = sim.order.find((o) => w.drivers.find((d) => d.id === o.id)?.team === slot);
    let order = sim.order.filter((o) => o.id !== 'player' && o.id !== mate?.id).map((o) => ({ ...o, finished: true }));
    order.splice(finishes[k] - 1, 0, { id: 'player', finished: true });
    if (mate) order.splice(Math.min(order.length, finishes[k] + 3), 0, { ...mate, finished: true });
    order = order.slice(0, 22);
    const grid = order.map((o) => o.id);
    w = recordPlayerRace(w, order, grid).world;
    w = advanceOthers(w, k + 1).world;
  }
  const table = M.seasonTable(w, 'F3');
  return { w, slot, pos: table.findIndex((s) => s.id === 'player') + 1, rel: M.relOf(w, 'player'), conf: M.confOf(w, 'player'), interest: M.interestsNow(w), table, pts, catStandings };
}

describe('cenário Victor: nº2 superando meta e companheiro', () => {
  it('diretoria sobe e equipes de cima ficam de olho', () => {
    let withUp = 0;
    for (const seed of [3, 7, 11, 19, 23, 31, 42, 77]) {
      const r = run(seed);
      expect(Math.round(M.champMeta(r.w, 'F3', r.slot))).toBe(4);
      expect(r.pos).toBeLessThanOrEqual(3);
      expect(r.rel.dir).toBeGreaterThanOrEqual(70);
      expect(M.renewalOf(r.w, 'player')).toBe('renova');
      if (r.interest.some((i) => i.cat === 'F2')) withUp++;
      // console.log(seed, r.pos, r.rel, Math.round(r.conf), r.interest.map((i) => `${i.cat}:${i.slot}:${i.level}`));
    }
    expect(withUp).toBe(8); // top 3 a partir da 3ª etapa: sempre uma equipe da F2 de olho
  });

  it('save antigo com diretoria 56%: recalcula pela tabela e as interessadas viram proposta no fim do ano', () => {
    const r = run(11);
    const m = M.market(r.w);
    m.rel.player.dir = 56; m.relV = undefined; m.interest = [];
    expect(M.reanchorMarket(r.w)).toBe(true);
    expect(M.relOf(r.w, 'player').dir).toBeGreaterThanOrEqual(65);
    expect(M.interestsNow(r.w).some((i) => i.cat === 'F2')).toBe(true);
    expect(M.reanchorMarket(r.w)).toBe(false); // uma vez só
    const pts = Object.fromEntries(r.table.map((s) => [s.id, s.pts]));
    const { world } = closeSeason(r.w, pts, r.slot);
    expect(world.offers!.some((o) => o.why.startsWith('interesse'))).toBe(true);
  });
});
