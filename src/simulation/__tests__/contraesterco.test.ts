import { describe, expect, test } from 'vitest';
import { DEFAULT_SETUP, FormulaVehicle } from '../FormulaVehicle';
import { TyreSet } from '../tyres';
import type { VehicleState } from '../types';

// Macio quente atrás (150 °C, janela 100) na grama: a traseira escapa. Um piloto de teclado (reação
// de 0,2 s, tecla para o lado em que o carro desliza) precisa conseguir segurar; sem mãos, roda.
function slide(grip: number, r0: number, vy0: number, hands: boolean) {
  const ty = new TyreSet('soft'); ty.wheels.forEach((w, i) => (w.temp = i < 2 ? 115 : 150));
  const car = new FormulaVehicle({ ...DEFAULT_SETUP, tyre: 'soft' }, ty);
  let s: VehicleState = { x: 0, z: 0, heading: 0, speed: 40, steer: 0, rpm: 10000, gear: 5, distance: 0, vy: vy0, yawRate: r0 };
  const dt = 1 / 60; let key = 0; const seen: number[] = []; let maxB = 0;
  for (let i = 0; i < 4 / dt; i++) {
    const beta = Math.atan2(s.vy ?? 0, s.speed); seen.push(beta);
    const b = seen[Math.max(0, seen.length - 13)];
    const want = hands && Math.abs(b) > 0.035 ? Math.sign(b) : 0;
    const rate = (want === 0 || Math.sign(want) !== Math.sign(key) ? 7 : 3.6) * dt; // rampa do InputController
    key += Math.max(-rate, Math.min(rate, want - key));
    s = car.step(s, { throttle: 0.3, brake: 0, steering: key }, dt, { grip, extraDrag: 0.6, assist: i * dt < 1.2 ? 0 : 1 });
    maxB = Math.max(maxB, Math.abs(beta));
  }
  return { maxB: maxB * 180 / Math.PI, v: s.speed * 3.6, endB: Math.abs(Math.atan2(s.vy ?? 0, s.speed)) * 180 / Math.PI };
}

describe('contra-esterço (drift controlável)', () => {
  test('com o volante para o lado da derrapagem o carro é seguro, sem pêndulo para o outro lado', () => {
    for (const grip of [0.72, 1]) for (const [r0, vy0] of [[0.6, -4], [0.8, -6], [1.0, -8]]) {
      const r = slide(grip, r0, vy0, true);
      expect(r.maxB).toBeLessThan(35);
      expect(r.endB).toBeLessThan(2);
      expect(r.v).toBeGreaterThan(100); // derrapagem de 30° custa velocidade, mas segue
    }
  });
  test('sem contra-esterço a derrapagem forte roda o carro (a física não segura sozinha)', () => {
    expect(slide(0.72, 0.8, -6, false).maxB).toBeGreaterThan(60);
  });
});
