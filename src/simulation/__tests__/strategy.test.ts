import { describe, expect, test } from 'vitest';
import { allPlans, choosePlan, planKey, shouldStopNow, teamStyle } from '../strategy';

function race(seed: number) {
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const taken = new Map<string, number>();
  const plans = [];
  for (let pos = 0; pos < 22; pos++) {
    const p = choosePlan(5, pos, 22, teamStyle(pos % 11, rnd), rnd, taken);
    taken.set(planKey(p), (taken.get(planKey(p)) ?? 0) + 1);
    plans.push(p);
  }
  return plans;
}

describe('estratégia de pneus por equipe', () => {
  test('uma parada é melhor que nenhuma, mas não parar não é absurdo', () => {
    const ps = allPlans(5).sort((a, b) => a.cost - b.cost);
    expect(ps[0].stop).not.toBeNull();
    const none = ps.filter((p) => !p.stop).sort((a, b) => a.cost - b.cost)[0];
    expect(none.cost - ps[0].cost).toBeLessThan(25);
  });
  test('varia entre equipes e entre corridas', () => {
    for (const seed of [3, 11, 99]) {
      const plans = race(seed);
      const keys = new Set(plans.map(planKey));
      console.log(seed, plans.map(planKey).join(' '));
      expect(keys.size).toBeGreaterThanOrEqual(5);
      expect(new Set(plans.map((p) => p.start)).size).toBeGreaterThanOrEqual(2);
      expect(new Set(plans.map((p) => p.stop?.lap ?? 0)).size).toBeGreaterThanOrEqual(3);
    }
    expect(race(3).map(planKey).join()).not.toBe(race(11).map(planKey).join());
  });
  test('antecipa quando o pneu vai acabar, para no plano, e não para na última volta', () => {
    expect(shouldStopNow({ lapNow: 3, laps: 5, plannedLap: 3, wear: 0.5, wearPerLap: 0.2 })).toBe('plan');
    expect(shouldStopNow({ lapNow: 2, laps: 5, plannedLap: 4, wear: 0.66, wearPerLap: 0.31 })).toBe('early');
    expect(shouldStopNow({ lapNow: 2, laps: 5, plannedLap: 4, wear: 0.4, wearPerLap: 0.2 })).toBeNull();
    expect(shouldStopNow({ lapNow: 5, laps: 5, plannedLap: 4, wear: 0.9, wearPerLap: 0.2 })).toBeNull();
    expect(shouldStopNow({ lapNow: 3, laps: 5, plannedLap: null, wear: 0.75, wearPerLap: 0.2 })).toBe('cliff');
  });
});
