import { describe, expect, it } from 'vitest';
import { createWorld } from '../world';
import { credit, ensureMarket, expectedPos, market, renewal, renewalOf } from '../market';

describe('renovação com crédito pelo histórico', () => {
  it('top 3 do ranking geral, subida com a equipe e equipe no top 10 seguram quem está em risco', () => {
    const w = createWorld('fc', 'F4', 9); ensureMarket(w);
    w.careerPts = { player: 900 }; w.teamPts = { [`F4:${w.playerTeam}`]: 500 };
    market(w).rel.player = { dir: 50, tor: 50, idol: 0 }; // confiança 50: em risco sem histórico
    expect(renewal(market(w).rel.player)).toBe('talvez');
    const c = credit(w, 'player');
    expect(c.v).toBeGreaterThanOrEqual(14); // 1º no ranking +10, equipe 1ª no ranking de equipes +4
    expect(renewalOf(w, 'player')).toBe('renova');
  });
  it('meta da diretoria realista: melhor carro ~P6, pior ~P16', () => {
    const w = createWorld('fc', 'F4', 9);
    const slots = Object.keys(w.cats.F4.cars).sort((a, b) => w.cats.F4.cars[b] - w.cats.F4.cars[a]);
    expect(Math.round(expectedPos(w, 'F4', slots[0]))).toBe(6);
    expect(Math.round(expectedPos(w, 'F4', slots[10]))).toBe(16);
  });
});
