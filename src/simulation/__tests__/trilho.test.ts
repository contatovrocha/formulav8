import { describe, expect, test } from 'vitest';
import { InputController, cornerSteerNeed } from '../../game/InputController';
import { DEFAULT_SETUP, FormulaVehicle } from '../FormulaVehicle';
import { cornerSpeed } from '../ai/racingLine';
import { TyreSet } from '../tyres';
import { edgeSteer, trackGuard } from '../trackGuard';
import type { VehicleState } from '../types';

// Linha invisível (15/12): o carro fica na pista a não ser que o piloto force demais.
const HW = 6, KERB = 1.6, DT = 1 / 120;
function car() { const ty = new TyreSet('soft'); ty.wheels.forEach((w) => (w.temp = 100)); return new FormulaVehicle(DEFAULT_SETUP, ty); }
function kb() { return new InputController() as unknown as { speed: number; cornerNeed: number; keyboardSteer: (k: number, dt: number) => number }; }

/** reta no eixo +z, esquerda = +x: segura a seta para a direita (fora) por `secs` */
function straight(kmh: number, secs: number, guard: boolean) {
  const c = car(); const ic = kb(); const v0 = kmh / 3.6;
  let s: VehicleState = { x: -2, z: 0, heading: 0, speed: v0, steer: 0, rpm: 9000, gear: 7, distance: 0, vy: 0, yawRate: 0 };
  let minX = 0;
  for (let t = 0; t < secs; t += DT) {
    ic.speed = s.speed; ic.cornerNeed = 0;
    let st = ic.keyboardSteer(1, DT); if (guard) st = edgeSteer(st, s.x, HW, KERB, 0, 0.9);
    s = c.step(s, { throttle: 0.8, brake: 0, steering: st }, DT, { grip: 1, extraDrag: 0 });
    if (guard) trackGuard(s, { x: 1, z: 0 }, s.x, HW, KERB, 0.9, DT);
    minX = Math.min(minX, s.x);
  }
  // depois solta e vira para a esquerda: o carro obedece e volta para dentro
  for (let t = 0; t < 0.8; t += DT) {
    ic.speed = s.speed;
    s = c.step(s, { throttle: 0.8, brake: 0, steering: ic.keyboardSteer(-1, DT) }, DT, { grip: 1, extraDrag: 0 });
    if (guard) trackGuard(s, { x: 1, z: 0 }, s.x, HW, KERB, 0.9, DT);
  }
  return { minX, back: s.x, speed: s.speed * 3.6 };
}

/** curva para a direita de raio R a `mul` × a velocidade dela, segurando a seta da curva */
function corner(R: number, mul: number, guard: boolean) {
  const c = car(); const ic = kb(); const v0 = Math.min(cornerSpeed(1 / R) * mul, 92);
  let s: VehicleState = { x: 0, z: 0, heading: 0, speed: v0, steer: 0, rpm: 9000, gear: 6, distance: 0, vy: 0, yawRate: 0 };
  let maxOut = 0; const cx = -R;
  const T = Math.min(4, (Math.PI / 2) * R / v0);
  for (let t = 0; t < T; t += DT) {
    const r = Math.hypot(s.x - cx, s.z); const lat = r - R;
    ic.speed = s.speed; ic.cornerNeed = cornerSteerNeed(-1 / R, s.speed);
    let st = ic.keyboardSteer(1, DT); if (guard) st = edgeSteer(st, lat, HW, KERB, ic.cornerNeed, s.speed / cornerSpeed(1 / R));
    s = c.step(s, { throttle: Math.max(0, Math.min(1, 0.5 + v0 - s.speed)), brake: 0, steering: st }, DT, { grip: 1, extraDrag: 0 });
    const r2 = Math.hypot(s.x - cx, s.z); const lat2 = r2 - R;
    if (guard) trackGuard(s, { x: (s.x - cx) / r2, z: s.z / r2 }, lat2, HW, KERB, s.speed / cornerSpeed(1 / R), DT);
    maxOut = Math.max(maxOut, lat, lat2);
  }
  return maxOut;
}

describe('linha invisível na borda', () => {
  test.each([120, 220, 300])('%i km/h: segurando a seta para fora 1,5 s, o carro fica na pista e depois obedece', (kmh) => {
    const r = straight(kmh, 1.5, true);
    expect(r.minX).toBeGreaterThan(-(HW + KERB)); // no máximo com as rodas na zebra
    expect(r.back).toBeGreaterThan(r.minX + 0.5); // voltou para dentro quando virou
    expect(r.speed).toBeGreaterThan(kmh * 0.85); // sem frear o carro
  });
  test('sem a linha, o mesmo movimento tirava o carro da pista', () => {
    expect(straight(220, 1.5, false).minX).toBeLessThan(-(HW + KERB + 2));
  });
  test.each([30, 60])('curva de %i m até 15%% acima da velocidade: fica na pista', (R) => {
    expect(corner(R, 1.15, true)).toBeLessThan(HW + KERB);
  });
  test('sem a linha, a curva de 60 m 10% acima saía da pista', () => {
    expect(corner(60, 1.1, false)).toBeGreaterThan(HW + KERB);
  });
  test('curva rápida de 100 m a ~330 km/h: fica na pista', () => {
    expect(corner(100, 1.0, true)).toBeLessThan(HW + KERB);
  });
  test.each([30, 60])('curva de %i m 35%% acima da velocidade: sai da pista (forçou demais)', (R) => {
    expect(corner(R, 1.35, true)).toBeGreaterThan(HW + KERB);
  });
});
