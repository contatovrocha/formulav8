import { describe, expect, it } from 'vitest';
import { ROUNDS, advanceOthers, createWorld } from '../world';
import { CIRCUIT_TROPHIES, wonTrophies } from '../trophies';

describe('troféus de circuito', () => {
  it('um por circuito e o vencedor de cada corrida leva o do traçado', () => {
    expect(CIRCUIT_TROPHIES.map((t) => t.id)).toEqual(['vale', 'costa', 'serra', 'planicie', 'lago', 'porto', 'baia', 'jardim', 'selva', 'neon']);
    let w = createWorld('fc', 'F4', 5);
    for (let k = 1; k <= ROUNDS.F4; k++) w = advanceOthers(w, k).world;
    // F1: 10 corridas → 10 troféus, um de cada circuito (as etapas 7–10 são os circuitos novos)
    const f1 = w.drivers.filter((d) => d.cat === 'F1').map((d) => w.rec![d.id]?.circuits ?? {});
    const tot = (id: string) => f1.reduce((s, c) => s + (c[id] ?? 0), 0);
    expect(['vale', 'costa', 'serra', 'planicie', 'lago', 'porto', 'baia', 'jardim', 'selva', 'neon'].map(tot)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    // a ficha mostra só os ganhos
    expect(wonTrophies({ vale: 2, costa: 0 })).toEqual([{ t: CIRCUIT_TROPHIES[0], n: 2 }]);
  });
});
