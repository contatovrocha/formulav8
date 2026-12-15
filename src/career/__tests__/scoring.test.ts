import { describe, expect, test } from 'vitest';
import { POS_PTS, raceScore, scoreRace } from '../scoring';
import { applyRace } from '../weekend';
import { createWorld, rescoreSeason } from '../world';

describe('pontuação Formula V8 (v3): vitória vale mais que qualquer bônus', () => {
  test('cada posição do grid inteiro vale ponto, e quem chega na frente vale mais', () => {
    for (let p = 1; p <= 22; p++) expect(raceScore(p, true, p).total).toBeGreaterThan(0);
    for (let p = 1; p < 22; p++) expect(POS_PTS[p - 1]).toBeGreaterThanOrEqual(POS_PTS[p]);
    expect(raceScore(5, false, 5).total).toBe(1); // abandono: largou
  });
  test('quem venceu sempre faz mais que qualquer um que não venceu; pole + vitória é o máximo', () => {
    let minWin = Infinity, maxOther = 0, maxOtherWin = 0;
    for (let g = 1; g <= 22; g++) for (const f of [false, true]) {
      const win = raceScore(1, true, g, f).total;
      minWin = Math.min(minWin, win);
      if (g > 1) maxOtherWin = Math.max(maxOtherWin, win);
      for (let p = 2; p <= 22; p++) maxOther = Math.max(maxOther, raceScore(p, true, g, f).total, raceScore(p, false, g, f).total);
    }
    expect(minWin).toBeGreaterThan(maxOther);
    expect(raceScore(1, true, 1).total).toBe(50 + 15 + 5); // ponta a ponta
    expect(raceScore(1, true, 1).total).toBeGreaterThan(maxOtherWin + 5);
  });
  test('o caso do Victor: venceu da pole > P2 vindo de P22', () => {
    const sc = scoreRace(Array.from({ length: 22 }, (_, i) => ({ id: i === 0 ? 'player' : i === 1 ? 'x' : `r${i}`, finished: true })),
      ['player', ...Array.from({ length: 20 }, (_, i) => `r${i + 2}`), 'x']);
    expect(sc.player.total).toBe(70);
    expect(sc.x.total).toBeLessThan(50);
  });
  test('posições ganhas e remontadas ainda pagam bônus', () => {
    expect(raceScore(8, true, 10).total).toBe(13 + 2);
    expect(raceScore(8, true, 13).total).toBe(13 + 5 + 2);
    expect(raceScore(5, true, 22).total).toBe(19 + 5 + 5);
    expect(raceScore(1, true, 11).items.map((i) => i.label).join()).toContain('Vitória épica');
  });
  test('o campeonato soma posição + bônus e guarda a corrida', () => {
    const c = applyRace({ team: 'fc', round: 0, points: {} }, [{ id: 'player', finished: true }, { id: 'x', finished: true }], ['player', 'x'], 'x');
    expect(c.points.player).toBe(70);
    expect(c.points.x).toBe(32 + 1);
    expect(c.races?.length).toBe(1);
  });
});

describe('etapas já corridas passam para a pontuação nova', () => {
  test('tabela antiga: todos pontuam, ordem mantida, jogador exato', () => {
    const w = createWorld('fc', 'F4'); delete (w as { scoring?: number }).scoring;
    const ids = w.drivers.filter((d) => d.cat === 'F4').map((d) => d.id);
    const c = { team: 'fc', round: 1, points: { [ids[0]]: 25, [ids[1]]: 18, [ids[2]]: 15, player: 0 } as Record<string, number>, history: [{ round: 0, quali: 20, finish: 9, pts: 0 }] };
    const m = rescoreSeason(w, c);
    const p = m.champ!.points;
    expect(p[ids[0]]).toBeGreaterThan(p[ids[1]]);
    expect(ids.every((id) => (p[id] ?? 0) > 0)).toBe(true);
    expect(p.player).toBe(raceScore(9, true, 20).total);
    expect(m.world.scoring).toBe(3);
  });
  test('save v2: pole + vitória sobe, P2 de remontada desce', () => {
    const w = createWorld('fc', 'F4'); w.scoring = 2;
    const ids = w.drivers.filter((d) => d.cat === 'F4').map((d) => d.id);
    w.stats = { wins: {}, podiums: { [ids[0]]: 1 }, gained: { [ids[0]]: 20 }, teamPodiums: { F4: {}, F3: {}, F2: {}, F1: {} }, earned: 0 }; // P2 vindo de P22: 45 na v2
    const c = { team: 'fc', round: 1, scoring: 2 as const, points: { [ids[0]]: 45, player: 30 } as Record<string, number>,
      history: [{ round: 0, quali: 1, finish: 1, pts: 30, items: [{ k: 'pos' }, { k: 'pole' }, { k: 'fastest' }] }] };
    const m = rescoreSeason(w, c);
    expect(m.champ!.points.player).toBe(71);
    expect(m.champ!.points[ids[0]]).toBeLessThan(50);
    expect(m.champ!.history[0].pts).toBe(71);
  });
  test('com as corridas guardadas o recálculo é exato', () => {
    const w = createWorld('fc', 'F4'); w.scoring = 2;
    const c = { team: 'fc', round: 1, scoring: 2 as const, points: { a: 45, player: 30 } as Record<string, number>, history: [],
      races: [{ round: 0, order: [{ id: 'player', finished: true }, { id: 'a', finished: true }], grid: ['player', 'a'], fastest: null }] };
    const m = rescoreSeason(w, c);
    expect(m.champ!.points).toEqual({ player: 70, a: 32 });
  });
});
