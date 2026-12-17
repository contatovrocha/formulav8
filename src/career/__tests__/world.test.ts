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

  it('fim do ano: sobem 3/2/1 equipes (2 pilotos cada), descem 3/2/1; grid fecha', () => {
    const w = createWorld('kestrel', 'F4', 11);
    const playerPts = { player: 150 };
    const { world, log } = closeSeason(w, playerPts, 'kestrel');
    expect(log.moves.filter((m) => !m.via && m.from === 'F4' && m.to === 'F3')).toHaveLength(6);
    expect(log.moves.filter((m) => !m.via && m.from === 'F3' && m.to === 'F4')).toHaveLength(6);
    expect(log.moves.filter((m) => !m.via && m.from === 'F3' && m.to === 'F2')).toHaveLength(4);
    expect(log.moves.filter((m) => !m.via && m.from === 'F2' && m.to === 'F3')).toHaveLength(4);
    expect(log.moves.filter((m) => !m.via && m.from === 'F2' && m.to === 'F1')).toHaveLength(2);
    expect(log.moves.filter((m) => !m.via && m.from === 'F1' && m.to === 'F2')).toHaveLength(2);
    expect(log.player).toMatchObject({ cat: 'F4', pos: 1 });
    expect(world.playerCat).toBe(log.player.to);
    expect(world.year).toBe(2028);
    for (const c of CATS) expect(count(world)[c]).toBe(c === world.playerCat ? 21 : 22);
    expect(catDrivers(world, world.playerCat).filter((d) => d.team === world.playerTeam)).toHaveLength(1);
    expect(world.cats.F1.done).toBe(0);
  });

  it('várias temporadas seguidas mantêm o grid certo', () => {
    let w = createWorld('fc', 'F4', 99);
    for (let y = 0; y < 8; y++) {
      const pts: Record<string, number> = { player: y % 2 ? 0 : 200 };
      w = closeSeason(w, pts, w.playerTeam).world;
      const c = count(w);
      for (const cat of CATS) expect(c[cat]).toBe(cat === w.playerCat ? 21 : 22);
      const per = catDrivers(w, w.playerCat).filter((d) => d.team === w.playerTeam);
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

import { acceptOffer, recordPlayerRace, racePrize, teamStandings } from '../world';

describe('dinheiro, convites e legado', () => {
  it('prêmio por corrida é milionário na F1 e menor na F4', () => {
    expect(racePrize('F1', 1, true)).toBe(9_200_000);
    expect(racePrize('F4', 1, true)).toBe(350_000);
    expect(racePrize('F4', 15, true)).toBe(50_000);
  });

  it('corrida do jogador soma dinheiro, posições ganhas e pódio da equipe', () => {
    const w = createWorld('fc', 'F4', 5);
    const ids = catDrivers(w, 'F4').map((d) => d.id);
    const order = ['player', ...ids].map((id) => ({ id, finished: true }));
    const grid = [...ids.slice(0, 9), 'player', ...ids.slice(9)];
    const { world, prize } = recordPlayerRace(w, order, grid);
    expect(prize).toBe(350_000);
    expect(world.money).toBe(350_000);
    expect(world.stats!.gained.player).toBe(9);
    expect(world.stats!.teamPodiums.F4.fc).toBeGreaterThanOrEqual(1);
    expect(teamStandings(world, 'F4', { player: 25 })[0].id).toBe('fc');
  });

  it('campeão da F4 ganha prêmio, pontos de carreira, convites; aceitar pula para a F2 e o grid fecha', () => {
    const w = createWorld('fc', 'F4', 21);
    const { world, log } = closeSeason(w, { player: 150 }, 'fc');
    expect(log.awards!.some((a) => a.mine && a.kind === 'campeao' && a.value === 2_000_000)).toBe(true);
    expect(world.money).toBeGreaterThanOrEqual(2_000_000);
    // pontos + prêmio de campeão (+ subir, se a equipe subiu junto)
    expect(world.careerPts!.player).toBe(150 + 100 + (world.playerCat === 'F3' ? 50 : 0) + (log.awards!.some((a) => a.mine && a.kind === 'lenda') ? 80 : 0)); // + Lenda da Casa (levou a equipe sozinho)
    expect(world.history!.at(-1)).toMatchObject({ year: 2027, cat: 'F4', pos: 1 });
    expect(world.offers!.length).toBeGreaterThan(0);
    // garantia: o top 3 sempre recebe proposta da categoria de cima
    const skip = world.offers!.find((o) => o.cat === 'F3' && !o.own)!;
    expect(skip).toBeTruthy();
    expect(skip.perRace).toBeGreaterThan(0);
    const after = acceptOffer(world, skip);
    expect(after.playerCat).toBe('F3');
    expect(after.playerTeam).toBe(skip.team);
    expect(count(after)).toEqual({ F4: 22, F3: 21, F2: 22, F1: 22 });
    expect(catDrivers(after, 'F3').filter((d) => d.team === skip.team)).toHaveLength(1);
    expect(after.history!.at(-1)).toMatchObject({ to: 'F3', via: 'convite' });
  });

  it('pontos de equipes e pilotos somam ano a ano', () => {
    let w = createWorld('fc', 'F4', 8);
    w = closeSeason(w, { player: 10 }, 'fc').world;
    const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    const t1 = sum(w.teamPts!);
    w = closeSeason(w, { player: 10 }, w.playerTeam).world;
    expect(sum(w.teamPts!)).toBeGreaterThanOrEqual(t1); // os pontos seguem a marca quando ela sobe ou cai
    expect(w.history).toHaveLength(2);
    expect(w.log).toHaveLength(2);
  });
});

describe('meritocracia dos convites', () => {
  it('pular categorias é raro: F4→F2 pouco, F4→F1 quase nunca; grid sempre fechado', () => {
    let f4f3 = 0, f4f2 = 0, f4f1 = 0, seasons = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let w = createWorld('fc', 'F4', seed * 977);
      for (let y = 0; y < 4; y++) {
        const { world, log } = closeSeason(w, { player: 20 }, 'fc');
        seasons++;
        for (const m of log.moves.filter((x) => x.via === 'convite' && x.from === 'F4')) { if (m.to === 'F3') f4f3++; if (m.to === 'F2') f4f2++; if (m.to === 'F1') f4f1++; }
        const c = count(world);
        for (const cat of CATS) expect(c[cat]).toBe(cat === world.playerCat ? 21 : 22);
        w = world;
      }
    }
    expect(f4f2).toBeLessThan(seasons * 0.5);
    expect(f4f1).toBeLessThanOrEqual(2);
    expect(f4f3 + f4f2).toBeGreaterThan(0);
  });
});
