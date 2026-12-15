import { describe, expect, test } from 'vitest';
import { catDrivers, catStandings, createWorld } from '../world';

describe('desempate da classificação', () => {
  const setup = () => {
    const w = createWorld('fc', 'F4', 2027);
    const [a, b] = catDrivers(w, 'F3').map((d) => d.id);
    w.cats.F3.points = { [a]: 61, [b]: 61 };
    w.stats = { wins: {}, podiums: {}, gained: {}, teamPodiums: { F4: {}, F3: {}, F2: {}, F1: {} }, earned: 0 };
    return { w, a, b, order: () => catStandings(w, 'F3').slice(0, 2).map((s) => s.id) };
  };
  test('vitórias, depois pódios, depois ultrapassagens', () => {
    const { w, a, b, order } = setup();
    w.stats!.wins[b] = 1; expect(order()).toEqual([b, a]);
    w.stats!.wins[a] = 1; w.stats!.podiums[a] = 3; w.stats!.podiums[b] = 2; expect(order()).toEqual([a, b]);
    w.stats!.podiums[b] = 3; w.stats!.gained[b] = 9; w.stats!.gained[a] = 4; expect(order()).toEqual([b, a]);
  });
  test('maior ganho numa corrida, melhor volta, ranking geral', () => {
    const { w, a, b, order } = setup();
    w.stats!.bestGain = { [a]: 7, [b]: 5 }; expect(order()).toEqual([a, b]);
    w.stats!.bestGain[b] = 7; w.stats!.bestLap = { [a]: 81.2, [b]: 80.9 }; expect(order()).toEqual([b, a]);
    w.stats!.bestLap = {}; w.careerPts = { [a]: 300, [b]: 100 }; expect(order()).toEqual([a, b]);
  });
});

import { advanceOthers, liveCareer } from '../world';
describe('ranking geral ao vivo', () => {
  test('conta as corridas do ano antes do fim da temporada', () => {
    let w = createWorld('fc', 'F4', 2027);
    for (let k = 1; k <= 2; k++) w = advanceOthers(w, k).world;
    const live = liveCareer(w, { player: 70 });
    expect(live.drivers.player).toBe(70);
    expect(Object.values(live.drivers).filter((v) => v > 0).length).toBeGreaterThan(40);
    expect(Object.values(live.teams).some((v) => v > 0)).toBe(true);
  });
});

describe('ranking geral conta desempenho', () => {
  test('vitórias, estrelas e ultrapassagens desempatam pontos iguais', () => {
    const w = createWorld('fc', 'F4', 2027);
    const [a, b] = catDrivers(w, 'F4').map((d) => d.id);
    w.stats = { wins: { [a]: 2 }, podiums: { [a]: 3 }, gained: { [a]: 10 }, teamPodiums: { F4: {}, F3: {}, F2: {}, F1: {} }, earned: 0 };
    w.stars = [{ year: w.year, cat: 'F4', round: 0, id: a, score: 70, note: '', where: '' }];
    const live = liveCareer(w, { [a]: 100, [b]: 100 });
    expect(live.drivers[a]).toBe(100 + 10 + 20 + 12 + 5);
    expect(live.drivers[b]).toBe(100);
  });
});
