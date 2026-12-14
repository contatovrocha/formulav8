import { describe, expect, it } from 'vitest';
import { applyRace, type Championship } from '../weekend';

describe('campeonato salvo', () => {
  it('corrida usa a classificação salva da etapa, grava histórico e limpa o grid', () => {
    const c: Championship = {
      team: 'fc', round: 2, points: { player: 30 },
      quali: { round: 2, result: { kind: 'quali', rows: [{ id: 'a', time: 80, gap: 0, laps: 3, best: 80 }, { id: 'player', time: 80.1, gap: 0.1, laps: 3, best: 80.1 }] } as never },
    };
    const n = applyRace(c, [{ id: 'player', finished: true }, { id: 'a', finished: true }]);
    expect(n.round).toBe(3);
    expect(n.points.player).toBe(30 + 25 + 1); // vitória largando P2: +1 posição ganha
    expect(n.quali).toBeNull();
    expect(n.history?.map(({ items: _i, ...h }) => h)).toEqual([{ round: 2, quali: 2, finish: 1, pts: 26 }]);
  });
});
