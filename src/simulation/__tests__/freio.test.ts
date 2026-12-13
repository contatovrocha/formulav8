import { describe, expect, test } from 'vitest';
import { DEFAULT_SETUP, FormulaVehicle } from '../FormulaVehicle';
import { TyreSet } from '../tyres';
import type { VehicleState } from '../types';

// Freada forte de 300 km/h: o freio segura e o carro responde ao volante, mesmo com o acelerador
// apertado junto (celular: um dedo em cada botão). Antes o motor empurrava contra o freio traseiro
// e o carro não descia de ~60 km/h.
function brake(v0: number, vEnd: number, steer: number, throttle: number) {
  const ty = new TyreSet('mid'); ty.wheels.forEach((w) => (w.temp = 95));
  const car = new FormulaVehicle(DEFAULT_SETUP, ty);
  let s: VehicleState = { x: 0, z: 0, heading: 0, speed: v0 / 3.6, steer: 0, rpm: 10000, gear: 8, distance: 0, vy: 0, yawRate: 0 };
  const dt = 1 / 120; let t = 0; let beta = 0;
  while (s.speed * 3.6 > vEnd && t < 10) {
    s = car.step(s, { throttle, brake: 1, steering: t > 0.6 ? steer : 0 }, dt, { grip: 1, extraDrag: 0 });
    beta = Math.max(beta, Math.abs(Math.atan2(s.vy ?? 0, s.speed)) * 180 / Math.PI); t += dt;
  }
  return { dist: s.distance, t, beta, turned: Math.abs(s.heading) * 180 / Math.PI };
}

describe('freio', () => {
  test('300 → 60 km/h em menos de 110 m em linha reta, com ou sem acelerador apertado', () => {
    for (const thr of [0, 1]) expect(brake(300, 60, 0, thr).dist).toBeLessThan(110);
  });
  test('freando e virando: o carro gruda (deriva < 4°) e faz a curva', () => {
    for (const thr of [0, 1]) {
      const r = brake(300, 70, 1, thr);
      expect(r.beta).toBeLessThan(4);
      expect(r.turned).toBeGreaterThan(45);
      expect(r.dist).toBeLessThan(150);
    }
  });
});
