import { describe, expect, test } from 'vitest';
import { advanceOthers, backfillStars, closeSeason, createWorld, recordPlayerRace, seasonStars, restarPlayerRaces, starFeat, starOf, starScores, CATS, catDrivers } from '../world';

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

describe('Piloto Estrela: ponta a ponta', () => {
  const setup = () => {
    const w = createWorld('fc', 'F4', 2027);
    const st = w.cats.F4.cars;
    const ids = catDrivers(w, 'F4').sort((a, b) => (st[b.team] ?? 90) + b.rating - (st[a.team] ?? 90) - a.rating).map((d) => d.id);
    return { w, best: ids[0], worst: ids[ids.length - 1], mid: ids.slice(1, -1) };
  };
  test('pole + vitória é o destaque mesmo quando a nota de outro é maior, se ninguém fez feito histórico', () => {
    const { w, best, worst, mid } = setup();
    // o carro mais fraco larga P11 e chega P2 (sem feito histórico, mas muito acima do carro)
    const grid = [best, ...mid.slice(0, 9), worst, ...mid.slice(9)];
    const order = [best, worst, ...mid].map((id) => ({ id, finished: true }));
    const sc = starScores(w, 'F4', { order, grid });
    expect(Math.max(...sc.map((x) => x.score))).toBeGreaterThan(sc.find((x) => x.id === best)!.score);
    expect(sc[0].id).toBe(best);
    expect(sc[0].note).toContain('ponta a ponta');
    expect(recordPlayerRace(w, [best, 'player', worst, ...mid].map((id) => ({ id, finished: true })), [best, ...mid.slice(0, 3), 'player', worst, ...mid.slice(3)]).world.stars!.at(-1)!.id).toBe(best);
  });
  test('feito histórico (pódio de P12 ou pior, ou +15 posições) tira a estrela do ponta a ponta', () => {
    const { w, best, worst, mid } = setup();
    const grid = [best, ...mid.slice(0, 10), worst, ...mid.slice(10)];
    const order = [best, ...mid.slice(0, 1), worst, ...mid.slice(1)].map((id) => ({ id, finished: true }));
    const sc = starScores(w, 'F4', { order, grid });
    expect(sc[0].id).toBe(worst);
    expect(sc[0].note).toContain('feito histórico');
    expect(starFeat(3, 12)).toBeTruthy();
    expect(starFeat(3, 11)).toBeNull();
    expect(starFeat(5, 20)).toBeTruthy();
    expect(starFeat(5, 19)).toBeNull();
    expect(starFeat(1, 1)).toBeNull();
  });
  test('sem pole + vitória, vale a maior nota (como antes)', () => {
    const { w, best, worst, mid } = setup();
    const grid = [mid[0], best, ...mid.slice(1), worst];
    const order = [best, ...mid, worst].map((id) => ({ id, finished: true }));
    const sc = starScores(w, 'F4', { order, grid });
    expect(sc.map((x) => x.score)).toEqual([...sc.map((x) => x.score)].sort((a, b) => b - a));
  });
});

describe('Piloto Estrela: corrida perfeita', () => {
  test('pole + vitória + volta mais rápida vence até quem ganhou 16 posições; o save antigo é corrigido uma vez', () => {
    const w = createWorld('fc', 'F4', 2027);
    const ids = catDrivers(w, 'F4').map((d) => d.id);
    const grid = ['player', ...ids.slice(0, 16), ids[16], ...ids.slice(17)];
    const order = ['player', ids[16], ...ids.slice(0, 16), ...ids.slice(17)].map((id) => ({ id, finished: true }));
    // sem a volta mais rápida, o feito histórico (+16) leva
    expect(starScores(w, 'F4', { order, grid })[0].id).toBe(ids[16]);
    const sc = starScores(w, 'F4', { order, grid, fastest: 'player' });
    expect(sc[0].id).toBe('player');
    expect(sc[0].note).toContain('corrida perfeita');
    // save feito com a regra anterior: a estrela da etapa 0 foi para o rival
    const old = structuredClone(w);
    old.cats.F4.done = 1; delete old.starsR;
    old.stars = [{ year: old.year, cat: 'F4', round: 0, id: ids[16], score: 90, note: 'x', where: 'y' }];
    old.rec ??= {};
    const r = restarPlayerRaces(old, { round: 1, points: {}, races: [{ round: 0, order, grid, fastest: 'player' }] });
    expect(starOf(r, 'F4', 0)!.id).toBe('player');
    expect(r.rec!.player.awards.filter((a) => a.kind === 'estrela').length).toBe(1);
    expect((r.rec![ids[16]]?.awards ?? []).some((a) => a.kind === 'estrela')).toBe(false);
    expect(restarPlayerRaces(r, null).stars!.length).toBe(1);
    // etapa contada só no campeonato (mundo ainda com done 0) e save já marcado pela versão anterior
    const old2 = structuredClone(old); old2.cats.F4.done = 0; old2.starsR = 1;
    expect(starOf(restarPlayerRaces(old2, { round: 1, points: {}, races: [{ round: 0, order, grid, fastest: 'player' }] }), 'F4', 0)!.id).toBe('player');
  });
});
