import { describe, expect, it } from 'vitest';
import { FormulaVehicle } from '../FormulaVehicle';
import { EVO26 } from '../params';
import { magic, peakSlip } from '../tyre';
import type { VehicleState } from '../types';

const start = (speed = 0): VehicleState => ({ x: 0, z: 0, heading: 0, speed, steer: 0, rpm: 4000, gear: 0, distance: 0 });
const ASPHALT = { grip: 1, extraDrag: 0 };

describe('pneu de Pacejka e carro dinâmico', () => {
  it('o pico de força lateral vem entre 4° e 8° de deriva, e depois cai', () => {
    const pk = peakSlip(EVO26.tyre.front) * 180 / Math.PI;
    expect(pk).toBeGreaterThan(4); expect(pk).toBeLessThan(8);
    expect(magic(0.35, EVO26.tyre.front)).toBeLessThan(magic(peakSlip(EVO26.tyre.front), EVO26.tyre.front));
  });

  it('em curva no limite a aceleração lateral fica entre 80% e 105% de μ·(g + k·v²)', () => {
    for (const kmh of [120, 220]) {
      const v = new FormulaVehicle(); let s = start(kmh / 3.6);
      for (let i = 0; i < 360; i++) s = v.step(s, { throttle: 0.35, brake: 0, steering: 1 }, 1 / 120, ASPHALT);
      const lat = Math.abs(s.speed * (s.yawRate ?? 0));
      const cap = EVO26.vehicle.mu * (9.81 + EVO26.vehicle.downforceK * s.speed * s.speed);
      expect(lat / cap).toBeGreaterThan(0.8); expect(lat / cap).toBeLessThan(1.05);
    }
  });

  it('largada com pé no fundo: as traseiras patinam (κ > 0,1) e giram mais que as dianteiras', () => {
    const v = new FormulaVehicle(); let s = start(0); let maxK = 0;
    for (let i = 0; i < 60; i++) { s = v.step(s, { throttle: 1, brake: 0, steering: 0 }, 1 / 120, ASPHALT); maxK = Math.max(maxK, s.wheelSlip ?? 0); }
    expect(maxK).toBeGreaterThan(0.1);
    expect(s.distanceRear!).toBeGreaterThan(s.distance);
  });

  it('na grama, volante cheio desliza para fora (sai pela tangente) sem rodar', () => {
    const v = new FormulaVehicle(); let s = start(40);
    for (let i = 0; i < 240; i++) s = v.step(s, { throttle: 0.3, brake: 0, steering: 1 }, 1 / 120, { grip: 0.5, extraDrag: 2.5 });
    expect(Math.abs(s.vy ?? 0)).toBeGreaterThan(1);          // escorrega de lado
    expect(Math.abs(s.heading)).toBeLessThan(Math.PI / 2);    // não rodou
  });

  it('um impulso lateral é absorvido pelos pneus em menos de 2 s', () => {
    const v = new FormulaVehicle(); let s: VehicleState = { ...start(50), vy: 4 };
    for (let i = 0; i < 240; i++) s = v.step(s, { throttle: 0.5, brake: 0, steering: 0 }, 1 / 120, ASPHALT);
    expect(Math.abs(s.vy ?? 0)).toBeLessThan(0.5);
  });
});
