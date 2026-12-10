import { describe, expect, it } from 'vitest';
import { FormulaVehicle } from '../FormulaVehicle';
import type { VehicleState } from '../types';

/** Parado (ex.: depois de bater de bico no muro), pé no fundo com o volante virado para voltar à pista. */
function launch(steering: number, grip = 1, secs = 2): number {
  const v = new FormulaVehicle();
  let s: VehicleState = { x: 0, z: 0, heading: 0, speed: 0.02, steer: 0, rpm: 4000, gear: 1, distance: 0, vy: 0, yawRate: 0 };
  for (let i = 0; i < secs * 60; i++) s = v.step(s, { throttle: 1, brake: 0, steering }, 1 / 60, { grip, extraDrag: 0 });
  return s.speed;
}

describe('sair do lugar com o volante virado', () => {
  it('acelera com o volante todo virado quase como em linha reta (antes ficava a 0,2 m/s)', () => {
    const straight = launch(0);
    for (const steer of [-1, -0.7, 0.7, 1]) expect(launch(steer)).toBeGreaterThan(0.7 * straight);
  });
  it('na grama também sai: mais de 25 km/h em 2 s com o volante todo virado', () => {
    expect(launch(-1, 0.72) * 3.6).toBeGreaterThan(25);
  });
});
