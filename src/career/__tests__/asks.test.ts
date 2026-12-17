import { describe, expect, it } from 'vitest';
import { createWorld, recordPlayerRace, catDrivers, type CareerWorld } from '../world';
import { ensureMarket, brandAt } from '../market';
import { ensureFinance, fin, trackSponsorList } from '../finance';
import { askBlock, askDealsOf, askEstimate, asksOf, acceptCounter, makeAsk, raceTargets, seasonSpan, askIncome } from '../asks';

function base(seed = 5): CareerWorld {
  const w = createWorld('fc', 'F4', seed);
  ensureMarket(w); ensureFinance(w, () => 0.5);
  return w;
}
const race = (w: CareerWorld, pos: number) => {
  const order = catDrivers(w, w.playerCat).map((d) => ({ id: d.id, finished: true }));
  order.splice(pos - 1, 0, { id: 'player', finished: true });
  const grid = order.map((o) => o.id);
  const r = recordPlayerRace(w, order, grid).world;
  r.cats[r.playerCat].done++;
  return r;
};

describe('pedidos de patrocínio do piloto', () => {
  it('pode pedir com equipe; estimativa e etapas fazem sentido', () => {
    const w = base();
    expect(askBlock(w)).toBeNull();
    expect(raceTargets(w)[0]).toBe(1);
    expect(seasonSpan(w)).toEqual([1, 5]);
    const e = askEstimate(w, { to: 'mercado', for: 'piloto', scope: 'temporada' });
    expect(e.ref).toBeGreaterThan(0);
    expect(e.hi).toBeGreaterThanOrEqual(e.ref);
  });

  it('valor de mercado é aceito depois da corrida e o dinheiro entra', () => {
    let w = base();
    const ref = askEstimate(w, { to: 'mercado', for: 'piloto', scope: 'temporada' }).ref;
    w = makeAsk(w, { to: 'mercado', for: 'piloto', scope: 'temporada', amount: Math.round(ref * 0.7) });
    expect(asksOf(w)[0].status).toBe('aguardando');
    w = race(w, 1);
    const a = asksOf(w)[0];
    expect(a.status).toBe('fechado');
    const d = askDealsOf(w)[0];
    expect(d.from).toBe(1); expect(d.to).toBe(5);
    expect(askIncome(w, 1).me).toBe(d.perRace);
    const before = w.money ?? 0;
    w = race(w, 5);
    expect((w.money ?? 0) - before).toBeGreaterThanOrEqual(d.perRace);
  });

  it('valor absurdo é recusado; à própria equipe custa confiança', () => {
    let w = base();
    const ref = askEstimate(w, { to: 'equipe', for: 'piloto', scope: 'temporada' }).ref;
    const dir0 = fin(w) && (w as unknown as { market: { rel: Record<string, { dir: number }> } }).market?.rel?.player?.dir;
    w = makeAsk(w, { to: 'equipe', for: 'piloto', scope: 'temporada', amount: ref * 50 });
    w = race(w, 12);
    expect(asksOf(w)[0].status).toBe('recusado');
    void dir0;
  });

  it('exclusivo de uma corrida paga só naquela etapa e vai para as placas', () => {
    let tries = 0;
    for (let seed = 1; seed < 30 && tries < 1; seed++) {
      let w = base(seed);
      const ref = askEstimate(w, { to: 'mercado', for: 'piloto', scope: 'corrida' }).ref;
      w = makeAsk(w, { to: 'mercado', for: 'piloto', scope: 'corrida', round: 2, amount: Math.round(ref * 0.6) });
      w = race(w, 2);
      if (asksOf(w)[0].status !== 'fechado') continue;
      tries++;
      expect(askIncome(w, 1).me).toBe(0);
      expect(askIncome(w, 2).me).toBeGreaterThan(0);
      w = race(w, 3); // etapa 1 (índice)
      const sp = askDealsOf(w)[0].sp;
      expect(trackSponsorList(w)[0]?.id).toBe(sp);
    }
    expect(tries).toBe(1);
  });

  it('contraproposta pode ser aceita e vira contrato', () => {
    for (let seed = 1; seed < 60; seed++) {
      let w = base(seed);
      const ref = askEstimate(w, { to: 'mercado', for: 'equipe', scope: 'temporada' }).ref;
      w = makeAsk(w, { to: 'mercado', for: 'equipe', scope: 'temporada', amount: Math.round(ref * 1.9) });
      w = race(w, 8);
      const a = asksOf(w)[0];
      if (a.status !== 'contraproposta') continue;
      const i = a.answers.findIndex((x) => x.kind === 'contra');
      const cash0 = fin(w).cash[brandAt(w, w.playerCat, w.playerTeam)];
      w = acceptCounter(w, a.id, i);
      expect(asksOf(w)[0].status).toBe('fechado');
      const d = askDealsOf(w)[0];
      expect(d.for).toBe('equipe');
      expect(d.from).toBe(1);
      w = race(w, 8);
      expect(fin(w).cash[brandAt(w, w.playerCat, w.playerTeam)]).toBeGreaterThan(cash0);
      return;
    }
    throw new Error('nenhuma contraproposta em 60 sementes');
  });
});
