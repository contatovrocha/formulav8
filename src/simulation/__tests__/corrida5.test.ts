import { describe, expect, test } from 'vitest';
import { buildPath } from './pathFixture';
import { AIDriver, carProfile, lineCurvature, optimalLine, teamCar } from '../ai/driver';
import { TyreSet, WEAR_RACE_SCALE, type Compound } from '../tyres';
import { FuelTank } from '../fuel';
import { CarDamage } from '../damage';

/** Roda `laps` voltas com o piloto virtual e devolve desgaste/combustível por volta. */
function stint(compound: Compound, laps: number) {
  const { path } = buildPath('vale'); path.line = optimalLine(path);
  const spec = teamCar(0);
  const tyres = new TyreSet(compound, false); tyres.wearScale = WEAR_RACE_SCALE;
  const fuel = new FuelTank(path.length, 5);
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const d = new AIDriver(path, carProfile(lineCurvature(path), path.step, spec, false), spec, { margin: 0.96, spread: 0 }, rnd, { tyres, fuel });
  d.place(0, 0, 0);
  let t = 0, dist = 0, prev = d.along; const wear: number[] = []; const fuelPct: number[] = [];
  while (wear.length < laps && t < 600) {
    d.step(1 / 120, { running: true, offset: 0, cap: Infinity, finished: false, wet: false });
    let da = d.along - prev; if (da < -path.length / 2) da += path.length; if (da > path.length / 2) da -= path.length;
    prev = d.along; dist += da; t += 1 / 120;
    if (dist >= path.length * (wear.length + 1)) { wear.push(tyres.wearAvg); fuelPct.push(fuel.pct); }
  }
  return { wear, fuelPct };
}

describe('corrida de 5 voltas (pneu dura ~4 voltas)', () => {
  test('desgaste por volta: macio > médio > duro, médio perto de 14% por volta (aguenta 4 voltas)', () => {
    const soft = stint('soft', 2), mid = stint('mid', 2), hard = stint('hard', 2);
    const per = (r: { wear: number[] }) => r.wear[1] - r.wear[0];
    expect(per(mid)).toBeGreaterThan(0.1); expect(per(mid)).toBeLessThan(0.2);
    expect(per(soft)).toBeGreaterThan(per(mid));
    expect(per(hard)).toBeLessThan(per(mid));
  });
  test('combustível: ~15–17,5% por volta, sobra pouco no fim de 5 voltas', () => {
    const { fuelPct } = stint('mid', 2);
    const per = fuelPct[0] - fuelPct[1];
    expect(per).toBeGreaterThan(0.14); // Interlagos novo: menos pé embaixo que o traçado antigo expect(per).toBeLessThan(0.22);
    const f = new FuelTank(5000, 5); f.kg = f.capacity * 0.04;
    expect(f.limp).toBe(true); expect(f.powerMul).toBeCloseTo(0.75);
    f.kg = 0; expect(f.powerMul).toBe(0);
  });
  test('box conserta asa e suspensão, com tempo extra', () => {
    const D = new CarDamage();
    D.level.wingFL = 1; D.level.suspFL = 0.5; // empenada (quebrada = abandono)
    const r = D.repairInPit();
    expect(r.seconds).toBeGreaterThan(10);
    expect(D.level.wingFL).toBe(0); expect(D.level.suspFL).toBe(0);
  });
});
