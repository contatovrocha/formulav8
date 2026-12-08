import { describe, expect, it } from 'vitest';
import { brakeZones, cornerSpeed, racingLine, speedProfile } from '../ai/racingLine';
import { Field, makeCar } from '../ai/field';

// pista de teste: oval 1000 m, retas de 300 m e curvas de raio ~63.7 m
const STEP = 2;
const curv: number[] = [];
for (let d = 0; d < 1000; d += STEP) {
  const inCorner = (d >= 300 && d < 500) || (d >= 800);
  curv.push(inCorner ? 1 / 63.66 : 0);
}

describe('IA: perfil de velocidade', () => {
  it('curva mais fechada = mais lenta', () => {
    expect(cornerSpeed(1 / 50)).toBeLessThan(cornerSpeed(1 / 150));
    expect(cornerSpeed(0)).toBeGreaterThan(80);
  });

  it('perfil freia antes da curva e não excede a velocidade de curva', () => {
    const p = speedProfile(curv, STEP);
    const cornerV = cornerSpeed(curv[200] * 0.8);
    expect(p[200]).toBeLessThanOrEqual(cornerV + 1e-6);
    expect(p[140]).toBeGreaterThan(p[150]); // freando no fim da reta
    expect(brakeZones(p).length).toBe(2);
  });

  it('linha de corrida fica dentro da pista', () => {
    const line = racingLine(curv);
    expect(Math.max(...line.map(Math.abs))).toBeLessThanOrEqual(5.2 + 1e-9);
  });

  it('bots completam a volta, o mais rápido vence e a diferença é medida', () => {
    const profile = speedProfile(curv, STEP); const line = racingLine(curv);
    const field = new Field({ length: 1000, step: STEP, profile, line, laps: 2, random: () => 0.5 });
    field.cars.push(makeCar('fast', false, -16, 2.8, 0.95), makeCar('slow', false, -24, -2.8, 0.85));
    const t = field.fastForward(0, 300);
    expect(t).toBeLessThan(300);
    const [first, second] = field.order();
    expect(first.id).toBe('fast');
    expect(first.bestLap).toBeGreaterThan(15);
    expect(first.bestLap).toBeLessThan(40);
    expect(field.gapToLeader(second, first)).toBeGreaterThan(0);
  });
});
