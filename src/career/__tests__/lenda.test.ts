import { describe, expect, it } from 'vitest';
import { ROUNDS, advanceOthers, catStandings, closeSeason, createWorld } from '../world';
import { ensureMarket, legendHere, legendOf, market, renewalOf } from '../market';

describe('Prêmio Lendário', () => {
  it('é rara (menos de 2% dos pilotos por temporada) e quem ganha vira lenda da marca, com renovação garantida', () => {
    let n = 0, seasons = 0, checked = false;
    for (const seed of [1, 8, 15, 22, 29, 36, 43, 50, 57, 64, 71, 78, 85, 92]) {
      let w = createWorld('fc', 'F4', seed); ensureMarket(w);
      for (let y = 0; y < 2 && !w.free; y++) {
        for (let k = 1; k <= ROUNDS[w.playerCat]; k++) w = advanceOthers(w, k).world;
        const pts = Object.fromEntries(catStandings(w, w.playerCat).map((s) => [s.id, s.pts]));
        const { world, log } = closeSeason(w, pts, w.playerTeam);
        const l = (log.awards ?? []).filter((a) => a.kind === 'lenda');
        n += l.length; seasons++;
        for (const a of l) {
          expect(legendOf(world, a.id!).length).toBe(1);
          expect(a.note).toMatch(/% dos pontos da/);
          if (legendHere(world, a.id!) && !checked) { market(world).rel[a.id!].dir = 5; expect(renewalOf(world, a.id!)).toBe('renova'); checked = true; }
        }
        w = world;
      }
    }
    expect(n).toBeGreaterThan(0);
    expect(checked).toBe(true);
    expect(n / (seasons * 87)).toBeLessThan(0.02);
  }, 300000);
});
