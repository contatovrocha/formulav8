import { expect, test } from 'vitest';
import { TyreSet, WEAR_RACE_SCALE, type Compound } from '../tyres';

/** Piloto abusando a volta inteira (rodas travadas/patinando e no limite): o pneu ainda aguenta 4 voltas. */
function abusedLap(c: Compound): number {
  const t = new TyreSet(c, false); t.wearScale = WEAR_RACE_SCALE;
  const lap = 5207, v = 60, dt = 1 / 120; let d = 0;
  while (d < lap * 4) {
    t.prepare(1.6, { ax: 0, ay: 30, downforce: 8000, gravity: 9.81, slopeCos: 1, compression: 0, surfaceGrip: 1 });
    t.wheels.forEach((w) => { w.locked = true; });
    t.update(dt, { speed: v, fxF: -20000, fxR: 15000, fyF: 25000, fyR: 25000, kappaR: 0.6 });
    d += v * dt;
  }
  return t.wearAvg;
}

test('na corrida todo pneu seco aguenta 4 voltas mesmo abusando', () => {
  expect(abusedLap('hard')).toBeLessThan(0.75);
  expect(abusedLap('mid')).toBeLessThan(0.85);
  expect(abusedLap('soft')).toBeLessThan(0.97);
});
