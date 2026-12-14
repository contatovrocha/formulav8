import { describe, expect, test } from 'vitest';
import { POS_PTS, raceScore, scoreRace } from '../scoring';
import { applyRace } from '../weekend';
import { createWorld, rescoreSeason } from '../world';

describe('pontuação Formula V8: todos pontuam', () => {
  test('cada posição do grid inteiro vale ponto, e quem chega na frente vale mais', () => {
    for (let p = 1; p <= 22; p++) expect(raceScore(p, true, p).total).toBeGreaterThan(0);
    for (let p = 1; p < 22; p++) expect(POS_PTS[p - 1]).toBeGreaterThanOrEqual(POS_PTS[p]);
    expect(raceScore(12, true, 12).total).toBe(6); // P12 antes não fazia nada
    expect(raceScore(5, false, 5).total).toBe(1); // abandono: largou
  });
  test('posições ganhas e remontadas pagam bônus em faixas', () => {
    expect(raceScore(8, true, 10).total).toBe(10 + 2); // +2 posições
    expect(raceScore(8, true, 13).total).toBe(10 + 5 + 3); // +5 = Remontada
    expect(raceScore(8, true, 18).total).toBe(10 + 10 + 6); // +10 = Super remontada
    expect(raceScore(5, true, 22).total).toBe(13 + 10 + 10); // P22 → P5 = Remontada histórica
  });
  test('vitória e pódio vindo de trás valem mais que vitória da pole', () => {
    const pole = raceScore(1, true, 1).total; // 25 + pole 3
    const epic = raceScore(1, true, 11); // P11 → P1
    expect(pole).toBe(28);
    expect(epic.total).toBe(25 + 10 + 6 + 10);
    expect(epic.items.map((i) => i.label).join()).toContain('Vitória épica');
    expect(raceScore(3, true, 12).items.some((i) => i.k === 'podium')).toBe(true);
  });
  test('volta mais rápida +2', () => {
    const sc = scoreRace([{ id: 'a', finished: true }, { id: 'b', finished: true }], ['a', 'b'], 'b');
    expect(sc.b.total).toBe(20 + 2);
  });
  test('o campeonato soma posição + bônus pela largada', () => {
    const c = applyRace({ team: 'fc', round: 0, points: {} }, [{ id: 'x', finished: true }, { id: 'player', finished: true }], ['player', 'x']);
    expect(c.points.player).toBe(20 + 3); // P2 da pole
    expect(c.points.x).toBe(25 + 1); // largou P2, venceu: +1 posição
  });
});

describe('etapas já corridas passam para a pontuação nova', () => {
  test('todos ficam com pontos, a ordem da tabela se mantém e o jogador é exato', () => {
    const w = createWorld('fc', 'F4'); delete (w as { scoring?: 2 }).scoring;
    const ids = w.drivers.filter((d) => d.cat === 'F4').map((d) => d.id);
    const old: Record<string, number> = { [ids[0]]: 25, [ids[1]]: 18, [ids[2]]: 15 };
    const c = { team: 'fc', round: 1, points: { ...old, player: 0 } as Record<string, number>, history: [{ round: 0, quali: 20, finish: 9, pts: 0 }] };
    const m = rescoreSeason(w, c);
    const p: Record<string, number> = m.champ!.points;
    expect(p[ids[0]]).toBeGreaterThan(p[ids[1]]);
    expect(p[ids[1]]).toBeGreaterThan(p[ids[2]]);
    expect(ids.every((id) => (p[id] ?? 0) > 0)).toBe(true);
    expect(p.player).toBe(raceScore(9, true, 20).total); // P20 → P9: 9 + 10 + 6
    expect(m.world.scoring).toBe(2);
  });
});
