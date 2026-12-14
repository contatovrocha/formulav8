import { describe, expect, test } from 'vitest';
import { InputController, cornerSteerNeed } from '../../game/InputController';
import { DEFAULT_SETUP, FormulaVehicle } from '../FormulaVehicle';
import { cornerSpeed } from '../ai/racingLine';
import { TyreSet } from '../tyres';
import type { VehicleState } from '../types';
import { startReaction } from '../ai/driver';

// Volante no teclado do PC: o giro cresce enquanto a tecla fica apertada e volta ao soltar
// (antes ia ao batente em ~0,3 s e um toque curto jogava o carro para fora da pista).
function hold(speed: number, secs: number): number {
  const ic = new InputController() as unknown as { speed: number; keyboardSteer: (k: number, dt: number) => number };
  ic.speed = speed; let out = 0;
  for (let t = 0; t < secs; t += 1 / 120) out = ic.keyboardSteer(1, 1 / 120);
  return out;
}

describe('volante do teclado', () => {
  test('toque curto = correção fina; segurar = mais giro', () => {
    expect(hold(80, 0.1)).toBeLessThan(0.15);
    expect(hold(80, 0.3)).toBeGreaterThan(hold(80, 0.1));
    expect(hold(80, 0.6)).toBeGreaterThan(hold(80, 0.3));
  });
  test('na reta o efeito cresce em proporção ao tempo de tecla (sem salto) e devagar vai ao batente', () => {
    expect(hold(5, 0.4)).toBeCloseTo(1, 2);
    const a = hold(80, 0.3), b = hold(80, 0.6), c = hold(80, 1.0);
    expect(b).toBeGreaterThan(a); expect(c).toBeGreaterThan(b);
    expect(b - a).toBeLessThan(a * 1.2); // não explode segurando
  });
  test('soltou: volta ao centro em ~0,2 s', () => {
    const ic = new InputController() as unknown as { speed: number; keyboardSteer: (k: number, dt: number) => number };
    ic.speed = 50; for (let t = 0; t < 1; t += 1 / 120) ic.keyboardSteer(1, 1 / 120);
    let out = 1; for (let t = 0; t < 0.21; t += 1 / 120) out = ic.keyboardSteer(0, 1 / 120);
    expect(out).toBe(0); // volta em ~0,12 s
  });
});

// Curva: segurando a seta para o lado da curva, o volante vai logo ao giro que ela pede (14/12: o Victor
// não conseguia contornar em velocidade porque o giro só crescia com o tempo segurando)
function cornerRadius(R: number, secs: number): number {
  const ty = new TyreSet('mid'); ty.wheels.forEach((w) => (w.temp = 100));
  const car = new FormulaVehicle(DEFAULT_SETUP, ty);
  const ic = new InputController() as unknown as { speed: number; cornerNeed: number; keyboardSteer: (k: number, dt: number) => number };
  const v0 = Math.min(cornerSpeed(1 / R) * 0.9, 85); const dt = 1 / 120;
  let s: VehicleState = { x: 0, z: 0, heading: 0, speed: v0, steer: 0, rpm: 9000, gear: 5, distance: 0, vy: 0, yawRate: 0 };
  for (let t = 0; t < secs; t += dt) {
    ic.speed = s.speed; ic.cornerNeed = cornerSteerNeed(-1 / R, s.speed); // curva para a direita
    s = car.step(s, { throttle: Math.max(0, Math.min(1, 0.5 + v0 - s.speed)), brake: 0, steering: ic.keyboardSteer(1, dt) }, dt, { grip: 1, extraDrag: 0 });
  }
  return s.speed / Math.abs(s.yawRate ?? 1e-3);
}

describe('volante inteligente na curva', () => {
  test.each([30, 80, 200, 500])('curva de raio %i m: em 0,3 s o carro já faz o raio dela (±20%)', (R) => {
    const r = cornerRadius(R, 0.3);
    expect(r).toBeGreaterThan(R * 0.8); expect(r).toBeLessThan(R * 1.2);
  });
  test('segurando mais, fecha um pouco (sem atravessar)', () => {
    const r = cornerRadius(200, 1.5);
    expect(r).toBeLessThan(190); expect(r).toBeGreaterThan(110);
  });
  test('na reta (sem curva) continua progressivo', () => {
    expect(cornerSteerNeed(0, 60)).toBe(0);
    expect(cornerSteerNeed(1 / 2000, 60)).toBe(0);
  });
});

describe('largada dos rivais', () => {
  test('reação entre 0,15 e 0,7 s, quase sempre abaixo de 0,35 s', () => {
    const r = Array.from({ length: 2000 }, () => startReaction());
    expect(Math.min(...r)).toBeGreaterThanOrEqual(0.15);
    expect(Math.max(...r)).toBeLessThanOrEqual(0.7);
    expect(r.filter((x) => x > 0.35).length / r.length).toBeLessThan(0.15);
  });
});
