import { describe, expect, test } from 'vitest';
import { DEFAULT_SETUP, FormulaVehicle } from '../FormulaVehicle';
import { TyreSet } from '../tyres';
import type { DriverInput, VehicleState } from '../types';

// Carro firme como na referência onboard (Monza): freia virando sem travar a roda de dentro,
// pouca deriva e giro que entra redondo (sem tranco nem sobra de giro)
function sim(v0: number, inp: (t: number) => DriverInput, T: number, temp = 95, dt = 1 / 60) {
  const ty = new TyreSet('mid'); ty.wheels.forEach((w) => (w.temp = temp));
  const car = new FormulaVehicle(DEFAULT_SETUP, ty);
  let s: VehicleState = { x: 0, z: 0, heading: 0, speed: v0, steer: 0, rpm: 10000, gear: 6, distance: 0 };
  let locked = 0, beta = 0; const yaw: number[] = [];
  for (let i = 0; i < T / dt; i++) {
    s = car.step(s, inp(i * dt), dt, { grip: 1, extraDrag: 0 });
    if (ty.wheels.some((w) => w.locked)) locked++;
    beta = Math.max(beta, Math.abs(Math.atan2(s.vy ?? 0, s.speed)) * 180 / Math.PI); yaw.push(Math.abs(s.yawRate ?? 0));
  }
  return { s, locked, beta, yaw };
}

describe('carro firme', () => {
  test('freando forte e virando com pneu na temperatura, nenhuma roda trava', () => {
    for (const st of [0.3, 1]) expect(sim(80, () => ({ throttle: 0, brake: 1, steering: st }), 2.5).locked).toBe(0);
  });
  test('deriva da carroceria fica abaixo de 3° em curva no limite (200–270 km/h)', () => {
    for (const v of [55, 75]) expect(sim(v, () => ({ throttle: 0, brake: 0, steering: 1 }), 4).beta).toBeLessThan(3);
  });
  test('giro entra redondo: sem passar 20% do giro final e sem tranco (> 0,1 s até 63%)', () => {
    for (const v of [55, 75]) {
      const { yaw } = sim(v, () => ({ throttle: 0.3, brake: 0, steering: 0.5 }), 1.5, 95, 1 / 120);
      const fin = yaw[yaw.length - 1];
      expect(Math.max(...yaw) / fin).toBeLessThan(1.2);
      expect(yaw.findIndex((r) => r > 0.63 * fin) / 120).toBeGreaterThan(0.1);
    }
  });
});
