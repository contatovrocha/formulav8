import { describe, expect, it } from 'vitest';
import { DEFAULT_SETUP, FormulaVehicle } from '../FormulaVehicle';
import { TyreSet, pacejka, PEAK_ALPHA, PEAK_KAPPA, TYRE_PHYS } from '../tyres';
import type { VehicleState } from '../types';

const DT = 1 / 120;
const ASPHALT = { grip: 1, extraDrag: 0 };
const start = (): VehicleState => ({ x: 0, z: 0, heading: 0, speed: 0, steer: 0, rpm: 4000, gear: 0, distance: 0 });
const warm = (t: TyreSet) => { t.wheels.forEach((w) => (w.temp = t.spec.window)); return t; };

describe('pneus (carga vertical, Pacejka, temperatura, desgaste)', () => {
  it('Magic Formula tem pico de deriva entre 4° e 9° e de slip ratio entre 6% e 16%', () => {
    expect(PEAK_ALPHA * 180 / Math.PI).toBeGreaterThan(4);
    expect(PEAK_ALPHA * 180 / Math.PI).toBeLessThan(9);
    expect(PEAK_KAPPA).toBeGreaterThan(0.06);
    expect(PEAK_KAPPA).toBeLessThan(0.16);
    expect(pacejka(PEAK_ALPHA, TYRE_PHYS.lat)).toBeCloseTo(1, 2);
  });

  it('carga: soma = m·g·cosθ + downforce; freada joga peso para a frente, curva para fora', () => {
    const out = [0, 0, 0, 0];
    TyreSet.loads(800, 9.81, 1, 0, 10000, 0, 0, out);
    expect(out.reduce((a, b) => a + b)).toBeCloseTo(800 * 9.81 + 10000, 3);
    const still = out[0];
    TyreSet.loads(800, 9.81, 1, 0, 10000, -40, 0, out); // freando a 4 g
    expect(out[0]).toBeGreaterThan(still);
    TyreSet.loads(800, 9.81, 1, 0, 10000, 0, 30, out);  // curva à direita: carga na esquerda
    expect(out[0]).toBeGreaterThan(out[1]);
    TyreSet.loads(800, 1.62, 1, 0, 0, 0, 0, out);       // na Lua pesa ~1/6
    expect(out.reduce((a, b) => a + b)).toBeCloseTo(800 * 1.62, 3);
  });

  it('pneu bom freia sem travar; pneu frio trava a roda (ω = 0)', () => {
    const run = (temp: number) => {
      const ty = new TyreSet('mid'); ty.wheels.forEach((w) => (w.temp = temp));
      const v = new FormulaVehicle(DEFAULT_SETUP, ty); let s = { ...start(), speed: 60, gear: 6 }; let locked = 0;
      for (let i = 0; i < 120; i++) { s = v.step(s, { throttle: 0, brake: 1, steering: 0 }, DT, ASPHALT); if (ty.wheels.some((w) => w.locked)) locked++; }
      return { locked, omega: ty.wheels[0].omega, flat: ty.wheels[0].flatSpot };
    };
    expect(run(104).locked).toBe(0);
    const cold = run(35);
    expect(cold.locked).toBeGreaterThan(60);
    expect(cold.omega).toBeCloseTo(0, 3);
    expect(cold.flat).toBeGreaterThan(0);
  });

  it('roda girando: ω = v/R rodando livre, maior que v/R patinando', () => {
    const ty = warm(new TyreSet('mid'));
    const v = new FormulaVehicle(DEFAULT_SETUP, ty); let s = { ...start(), speed: 40, gear: 4 };
    for (let i = 0; i < 60; i++) s = v.step(s, { throttle: 0, brake: 0, steering: 0 }, DT, ASPHALT);
    expect(ty.wheels[2].omega * (TYRE_PHYS.radius - ty.wheels[2].deflection / 3)).toBeCloseTo(s.speed, 0);
    const cold = new TyreSet('mid'); cold.wheels.forEach((w) => (w.temp = 25));
    const v2 = new FormulaVehicle(DEFAULT_SETUP, cold); let s2 = start();
    for (let i = 0; i < 30; i++) s2 = v2.step(s2, { throttle: 1, brake: 0, steering: 0 }, DT, ASPHALT);
    expect(cold.wheels[2].spinning).toBe(true);
    expect(cold.wheels[2].omega * TYRE_PHYS.radius).toBeGreaterThan(s2.speed + 1);
  });

  it('macio gasta mais rápido que o duro; desgaste tira aderência', () => {
    const wearOf = (c: 'soft' | 'hard') => {
      const ty = warm(new TyreSet(c)); const v = new FormulaVehicle({ ...DEFAULT_SETUP, tyre: c }, ty); let s = { ...start(), speed: 50, gear: 5 };
      for (let i = 0; i < 20 / DT; i++) s = v.step(s, { throttle: 0.6, brake: 0, steering: 0.8 }, DT, ASPHALT);
      return ty.wearAvg;
    };
    expect(wearOf('soft')).toBeGreaterThan(wearOf('hard') * 1.8);
    const ty = warm(new TyreSet('mid')); const fresh = ty.condition(ty.wheels[0]);
    ty.wheels[0].wear = 0.9;
    expect(ty.condition(ty.wheels[0])).toBeLessThan(fresh * 0.85);
  });

  it('superaquecido faz bolha; frio arrastando faz graining', () => {
    const ty = new TyreSet('soft');
    const inp = { speed: 60, latAcc: 30, brakePedal: 0, brakeMul: 1, brakeBias: 0.56, engineForce: 0, longAcc: 0, downforce: 15000, gravity: 9.81, slopeCos: 1, compression: 0, surfaceGrip: 1, wet: false };
    ty.wheels.forEach((w) => (w.temp = 160));
    for (let i = 0; i < 240; i++) ty.step(DT, 1.35, inp);
    expect(ty.wheels[0].blister).toBeGreaterThan(0);
    const c = new TyreSet('hard'); c.wheels.forEach((w) => (w.temp = 40));
    for (let i = 0; i < 240; i++) { c.step(DT, 1.35, inp); c.wheels.forEach((w) => (w.temp = 40)); }
    expect(c.wheels[0].graining).toBeGreaterThan(0);
  });

  it('com pneus o carro mantém os números: 300→100 km/h em < 130 m e curva sem derrapar', () => {
    const ty = warm(new TyreSet('mid'));
    const v = new FormulaVehicle(DEFAULT_SETUP, ty); let s = { ...start(), speed: 300 / 3.6, gear: 8 };
    while (s.speed > 100 / 3.6) s = v.step(s, { throttle: 0, brake: 1, steering: 0 }, DT, ASPHALT);
    expect(s.z).toBeLessThan(130);
    for (const kmh of [80, 160, 250]) {
      const t2 = warm(new TyreSet('mid')); const v2 = new FormulaVehicle(DEFAULT_SETUP, t2); let s2 = { ...start(), speed: kmh / 3.6, gear: 5 };
      let maxSlip = 0;
      for (let i = 0; i < 240; i++) { s2 = v2.step(s2, { throttle: 0.4, brake: 0, steering: 1 }, DT, ASPHALT); maxSlip = Math.max(maxSlip, s2.slip ?? 0); }
      expect(maxSlip).toBe(0);
    }
  });
});
