import { describe, expect, it } from 'vitest';
import { CATS, ROUNDS, advanceOthers, catDrivers, catStandings, closeSeason, createWorld, paceGaps, zoneOf } from '../world';

const count = (w: ReturnType<typeof createWorld>) => Object.fromEntries(CATS.map((c) => [c, catDrivers(w, c).length]));

describe('carreira F4 → F1', () => {
  it('cria 4 categorias fixas: 21 + jogador na F4, 22 nas outras, 2 por equipe', () => {
    const w = createWorld('fc', 'F4', 42);
    expect(count(w)).toEqual({ F4: 21, F3: 22, F2: 22, F1: 22 });
    expect(catDrivers(w, 'F4').filter((d) => d.team === 'fc')).toHaveLength(1);
    for (const c of ['F3', 'F2', 'F1'] as const) {
      const per = catDrivers(w, c).reduce<Record<string, number>>((m, d) => ({ ...m, [d.team]: (m[d.team] ?? 0) + 1 }), {});
      expect(Object.values(per).every((n) => n === 2)).toBe(true);
    }
    expect(createWorld('fc', 'F4', 42).drivers.map((d) => d.name)).toEqual(w.drivers.map((d) => d.name)); // mesmo sorteio
  });

  it('F1 mais forte que a F4 na pista', () => {
    const w = createWorld('fc', 'F4', 7);
    const avg = (c: 'F4' | 'F1') => { const l = catDrivers(w, c).map((d) => paceGaps(w, d)); return l.reduce((s, g) => s + g.teamGap + g.driverGap, 0) / l.length; };
    expect(avg('F1')).toBeLessThan(avg('F4'));
  });

  it('as outras categorias andam junto com a do jogador e terminam o ano', () => {
    let w = createWorld('fc', 'F4', 3);
    for (let k = 1; k <= ROUNDS.F4; k++) w = advanceOthers(w, k).world;
    expect(w.cats.F1.done).toBe(10);
    expect(w.cats.F2.done).toBe(8);
    expect(w.cats.F3.done).toBe(6);
    const pts = catStandings(w, 'F1');
    expect(pts[0].pts).toBeGreaterThan(60);
  });

  it('fim do ano: sobem 6/4/2, descem 6/4/2; jogador campeão da F4 vai para a F3', () => {
    const w = createWorld('kestrel', 'F4', 11);
    const playerPts = { player: 150 };
    const { world, log } = closeSeason(w, playerPts, 'kestrel');
    expect(log.moves.filter((m) => m.from === 'F4' && m.to === 'F3')).toHaveLength(6);
    expect(log.moves.filter((m) => m.from === 'F3' && m.to === 'F4')).toHaveLength(6);
    expect(log.moves.filter((m) => m.from === 'F3' && m.to === 'F2')).toHaveLength(4);
    expect(log.moves.filter((m) => m.from === 'F2' && m.to === 'F3')).toHaveLength(4);
    expect(log.moves.filter((m) => m.from === 'F2' && m.to === 'F1')).toHaveLength(2);
    expect(log.moves.filter((m) => m.from === 'F1' && m.to === 'F2')).toHaveLength(2);
    expect(log.player).toMatchObject({ cat: 'F4', pos: 1, to: 'F3' });
    expect(world.playerCat).toBe('F3');
    expect(world.year).toBe(2028);
    expect(count(world)).toEqual({ F4: 22, F3: 21, F2: 22, F1: 22 });
    expect(catDrivers(world, 'F3').filter((d) => d.team === 'kestrel')).toHaveLength(1);
    expect(world.cats.F1.done).toBe(0);
  });

  it('várias temporadas seguidas mantêm o grid certo', () => {
    let w = createWorld('fc', 'F4', 99);
    for (let y = 0; y < 8; y++) {
      const pts: Record<string, number> = { player: y % 2 ? 0 : 200 };
      w = closeSeason(w, pts, 'fc').world;
      const c = count(w);
      for (const cat of CATS) expect(c[cat]).toBe(cat === w.playerCat ? 21 : 22);
      const per = catDrivers(w, w.playerCat).filter((d) => d.team === 'fc');
      expect(per.length).toBe(1);
    }
  });

  it('zonas: F4 top 6 sobe; F3 top 4 sobe e últimos 6 descem; F1 últimos 2 descem', () => {
    expect(zoneOf('F4', 6)).toBe('up');
    expect(zoneOf('F4', 7)).toBeNull();
    expect(zoneOf('F3', 4)).toBe('up');
    expect(zoneOf('F3', 17)).toBe('down');
    expect(zoneOf('F3', 16)).toBeNull();
    expect(zoneOf('F1', 21)).toBe('down');
    expect(zoneOf('F1', 1)).toBeNull();
  });
});
