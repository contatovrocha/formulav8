import { describe, expect, test } from 'vitest';
import { FormulaVehicle } from '../FormulaVehicle';
import { ThermalModel } from '../thermal';
import type { VehicleState } from '../types';

// Auditoria "o carro gruda?": freio + volante e volante cheio não podem soltar a traseira nem ir reto
function drive(v0: number, brake: (t: number) => number, throttle: number, grip = 1) {
  const car = new FormulaVehicle();
  let s: VehicleState = { x: 0, z: 0, heading: 0, speed: v0, steer: 0, rpm: 10000, gear: 6, distance: 0 };
  let maxBeta = 0; let maxSlip = 0; let maxAR = 0;
  for (let i = 0; i < 240; i++) {
    s = car.step(s, { throttle, brake: brake(i / 60), steering: 1 }, 1 / 60, { grip, extraDrag: 0 });
    maxBeta = Math.max(maxBeta, Math.abs(Math.atan2(s.vy ?? 0, s.speed)));
    maxSlip = Math.max(maxSlip, s.slip ?? 0); maxAR = Math.max(maxAR, Math.abs(s.alphaR ?? 0));
  }
  return { s, maxBeta: maxBeta * 180 / Math.PI, maxSlip, maxAR: maxAR * 180 / Math.PI };
}

describe('aderência no asfalto e na zebra', () => {
  test('freando e virando a 250 km/h o carro contorna (não vai reto) e não roda', () => {
    const r = drive(70, (t) => (t < 1.5 ? 1 : 0), 0);
    expect(Math.abs(r.s.heading)).toBeGreaterThan(1.0); // virou mais de ~57°
    expect(r.maxBeta).toBeLessThan(5);
    expect(r.maxSlip).toBeLessThan(0.05);
  });
  test('volante cheio, sem gás, a 200 km/h: traseira abaixo do pico de deriva', () => {
    const r = drive(55, () => 0, 0);
    expect(r.maxAR).toBeLessThan(6);
    expect(r.maxSlip).toBe(0);
  });
  test('na zebra (aderência 0,8) o carro continua grudado', () => {
    const r = drive(42, () => 0, 1, 0.8);
    expect(r.maxBeta).toBeLessThan(4);
    expect(r.maxSlip).toBe(0);
  });
  test('pneus entram na janela de temperatura em uma volta de corrida', () => {
    const th = new ThermalModel();
    for (let i = 0; i < 80 * 60; i++) {
      const t = (i / 60) % 16; const corner = t > 10;
      th.step(1 / 60, { speed: corner ? 40 : 75, brakeDecel: t > 9 && t < 10.5 ? 40 : 0, driveAccel: corner ? 0 : 6, latAcc: corner ? 30 : 0, slip: 0 });
    }
    expect(th.grip).toBeGreaterThan(0.97);
  });
});
