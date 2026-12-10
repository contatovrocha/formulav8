import { describe, expect, it } from 'vitest';
import { FormulaVehicle } from '../FormulaVehicle';
import type { DriverInput, VehicleState } from '../types';

const DT = 1 / 120;
const ASPHALT = { grip: 1, extraDrag: 0 };
const start = (): VehicleState => ({ x: 0, z: 0, heading: 0, speed: 0, steer: 0, rpm: 4000, gear: 0, distance: 0 });

function run(seconds: number, input: DriverInput, s = start()) {
  const v = new FormulaVehicle();
  for (let i = 0; i < seconds / DT; i++) s = v.step(s, input, DT, ASPHALT);
  return s;
}

describe('FormulaVehicle (hipóteses documentadas em docs/FISICA.md)', () => {
  it('velocidade máxima fica entre 300 e 360 km/h', () => {
    const s = run(60, { throttle: 1, brake: 0, steering: 0 });
    expect(s.speed * 3.6).toBeGreaterThan(300);
    expect(s.speed * 3.6).toBeLessThan(360);
    expect(s.gear).toBe(8);
  });

  it('0-100 km/h entre 2 e 4 s', () => {
    const v = new FormulaVehicle(); let s = start(); let t = 0;
    while (s.speed < 100 / 3.6 && t < 10) { s = v.step(s, { throttle: 1, brake: 0, steering: 0 }, DT, ASPHALT); t += DT; }
    expect(t).toBeGreaterThan(2);
    expect(t).toBeLessThan(4);
  });

  it('freia de 300 km/h a 100 km/h em menos de 130 m', () => {
    const v = new FormulaVehicle(); let s = { ...start(), speed: 300 / 3.6, gear: 8 }; const z0 = s.z;
    while (s.speed > 100 / 3.6) s = v.step(s, { throttle: 0, brake: 1, steering: 0 }, DT, ASPHALT);
    expect(s.z - z0).toBeLessThan(130);
  });

  it('D (steering +1) vira à direita: heading diminui', () => {
    const s = run(2, { throttle: 0.5, brake: 0, steering: 1 }, { ...start(), speed: 20 });
    expect(s.heading).toBeLessThan(0);
  });

  it('grama tem menos aderência que asfalto em curva', () => {
    const v = new FormulaVehicle();
    let a = { ...start(), speed: 40 }; let g = { ...start(), speed: 40 };
    for (let i = 0; i < 240; i++) {
      a = v.step(a, { throttle: 0.3, brake: 0, steering: 1 }, DT, ASPHALT);
      g = v.step(g, { throttle: 0.3, brake: 0, steering: 1 }, DT, { grip: 0.5, extraDrag: 2.5 });
    }
    expect(Math.abs(a.heading)).toBeGreaterThan(Math.abs(g.heading));
  });

  it('volante cheio no asfalto contorna a curva sem derrapar (slip 0)', () => {
    for (const kmh of [80, 160, 250]) {
      const v = new FormulaVehicle(); let s = { ...start(), speed: kmh / 3.6, gear: 5 };
      let maxSlip = 0;
      for (let i = 0; i < 240; i++) { s = v.step(s, { throttle: 0.4, brake: 0, steering: 1 }, DT, ASPHALT); maxSlip = Math.max(maxSlip, s.slip ?? 0); }
      expect(maxSlip).toBe(0);
    }
  });

  it('é determinística: mesma entrada, mesmo resultado', () => {
    const a = run(5, { throttle: 1, brake: 0, steering: 0.3 });
    const b = run(5, { throttle: 1, brake: 0, steering: 0.3 });
    expect(a).toEqual(b);
  });
});
