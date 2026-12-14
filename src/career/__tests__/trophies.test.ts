import { describe, expect, it } from 'vitest';
import { ROUNDS, advanceOthers, createWorld } from '../world';
import { CIRCUIT_TROPHIES, wonTrophies } from '../trophies';

describe('troféus de circuito', () => {
  it('um por circuito e o vencedor de cada corrida leva o do traçado', () => {
    expect(CIRCUIT_TROPHIES.map((t) => t.id)).toEqual(['vale', 'costa', 'serra', 'planicie', 'lago', 'porto']);
    let w = createWorld('fc', 'F4', 5);
    for (let k = 1; k <= ROUNDS.F4; k++) w = advanceOthers(w, k).world;
    // F1: 10 corridas → 10 troféus entregues (vale/costa/serra/planicie repetem)
    const f1 = w.drivers.filter((d) => d.cat === 'F1').map((d) => w.rec![d.id]?.circuits ?? {});
    const tot = (id: string) => f1.reduce((s, c) => s + (c[id] ?? 0), 0);
    expect(['vale', 'costa', 'serra', 'planicie'].map(tot)).toEqual([2, 2, 2, 2]);
    expect(tot('lago') + tot('porto')).toBe(2);
    // a ficha mostra só os ganhos
    expect(wonTrophies({ vale: 2, costa: 0 })).toEqual([{ t: CIRCUIT_TROPHIES[0], n: 2 }]);
  });
});
