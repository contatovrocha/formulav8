import { describe, expect, it } from 'vitest';
import { applyRace, pointsFor } from '../weekend';
import { rivalsFor, codeOf, botPace, RIVALS } from '../teams';

describe('fim de semana', () => {
  it('todos pontuam: 25-20-17… até P22, abandono = 1', () => {
    expect(pointsFor(1, true)).toBe(25);
    expect(pointsFor(3, true)).toBe(17);
    expect(pointsFor(11, true)).toBe(7);
    expect(pointsFor(22, true)).toBe(1);
    expect(pointsFor(1, false)).toBe(1);
    const c = applyRace({ team: 'vantor', round: 0, points: {} }, [{ id: 'player', finished: true }, { id: 'r3', finished: true }]);
    expect(c.points.player).toBe(25);
    expect(c.points.r3).toBe(20);
    expect(c.round).toBe(1);
  });

  it('jogador ocupa uma vaga: 21 rivais', () => {
    expect(rivalsFor('kestrel')).toHaveLength(21);
    expect(codeOf('Ana Souza')).toBe('SOU');
  });

  it('ritmo dos bots fica numa faixa plausível', () => {
    for (const r of RIVALS) {
      expect(botPace(r, 'medio')).toBeGreaterThan(0.85);
      expect(botPace(r, 'dificil')).toBeLessThan(1);
    }
  });
});
