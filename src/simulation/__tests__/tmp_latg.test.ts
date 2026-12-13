import { test } from 'vitest';
import { DEFAULT_SETUP, FormulaVehicle, setupCoefficients } from '../FormulaVehicle';
import { TyreSet } from '../tyres';
import type { VehicleState } from '../types';
function lat(kmh: number, tyres: boolean) {
  const ty = new TyreSet('mid'); ty.wheels.forEach((w) => (w.temp = 100));
  const car = new FormulaVehicle(DEFAULT_SETUP, tyres ? ty : undefined);
  let s: VehicleState = { x: 0, z: 0, heading: 0, speed: kmh / 3.6, steer: 0, rpm: 10000, gear: 4, distance: 0, vy: 0, yawRate: 0 };
  let best = 0;
  for (let i = 0; i < 360; i++) { const thr = s.speed < kmh / 3.6 ? 0.5 : 0; s = car.step(s, { throttle: thr, brake: 0, steering: 1 }, 1 / 120, { grip: 1, extraDrag: 0 }); if (i > 200) best = Math.max(best, Math.abs((s.yawRate ?? 0) * s.speed)); }
  return [best / 9.81, s.alphaF! * 57.3, s.alphaR! * 57.3];
}
test('l', () => { const c = setupCoefficients(DEFAULT_SETUP); for (const v of [60, 100, 150, 200]) { const f = c.mu * (9.81 + c.downforceK * (v / 3.6) ** 2) / 9.81; console.log('LAT', v, 'formula', f.toFixed(2), 'pneus', lat(v, true).map((x) => x.toFixed(2)).join(' '), '| sem', lat(v, false).map((x) => x.toFixed(2)).join(' ')); } });
