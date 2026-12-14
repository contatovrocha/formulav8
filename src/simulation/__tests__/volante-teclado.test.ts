import { describe, expect, test } from 'vitest';
import { InputController } from '../../game/InputController';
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
    expect(hold(80, 0.25)).toBeLessThan(0.15);
    expect(hold(80, 0.5)).toBeGreaterThan(hold(80, 0.25));
    expect(hold(80, 1.0)).toBeGreaterThan(hold(80, 0.5));
  });
  test('chega ao batente: ~0,5 s devagar, ~1,4 s em alta', () => {
    expect(hold(5, 0.55)).toBeCloseTo(1, 2);
    expect(hold(80, 1.0)).toBeLessThan(0.7);
    expect(hold(80, 1.45)).toBeCloseTo(1, 2);
  });
  test('soltou: volta ao centro em ~0,2 s', () => {
    const ic = new InputController() as unknown as { speed: number; keyboardSteer: (k: number, dt: number) => number };
    ic.speed = 50; for (let t = 0; t < 1; t += 1 / 120) ic.keyboardSteer(1, 1 / 120);
    let out = 1; for (let t = 0; t < 0.21; t += 1 / 120) out = ic.keyboardSteer(0, 1 / 120);
    expect(out).toBe(0);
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
