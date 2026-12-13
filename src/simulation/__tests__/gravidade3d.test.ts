import { describe, expect, test } from 'vitest';
import { FormulaVehicle } from '../FormulaVehicle';
import { gravity3D } from '../gravity3d';
import { slip3, slipZone, magic, peakSlip } from '../tyre';
import { EVO26 } from '../params';
import type { SurfaceEnv, VehicleState } from '../types';

const start = (v: number): VehicleState => ({ x: 0, z: 0, heading: 0, speed: v, steer: 0, rpm: 10000, gear: 6, distance: 0 });

/** Volante cheio em regime: aceleração lateral sustentada (g) na velocidade v. */
function lateralG(v: number, env: Partial<SurfaceEnv> = {}): number {
  const car = new FormulaVehicle();
  let s = start(v); let best = 0;
  for (let i = 0; i < 180; i++) {
    // acelerador dosado para segurar a velocidade
    s = car.step(s, { throttle: s.speed < v ? 1 : 0, brake: 0, steering: 1 }, 1 / 120, { grip: 1, extraDrag: 0, ...env });
    if (i > 60) best = Math.max(best, Math.abs((s.yawRate ?? 0) * s.speed) / 9.81);
  }
  return best;
}

describe('gravidade 3D (Bloco 2)', () => {
  test('decomposição: g∥ = g·sinθ, cosθ e compressão m·v²·κ no vale / alívio na crista', () => {
    const g = 9.81;
    const up = gravity3D(0.1, 0, 0, g);
    expect(up.parallel).toBeCloseTo(g * Math.sin(Math.atan(0.1)), 6);
    expect(up.slopeCos).toBeCloseTo(Math.cos(Math.atan(0.1)), 6);
    const valley = gravity3D(0, 1 / 600, 75, g);       // fundo da depressão, R_v 600 m, 270 km/h
    expect(valley.compression).toBeCloseTo((75 * 75) / 600 / g, 3); // ≈ +0,96 g de carga extra
    const crest = gravity3D(0, -1 / 600, 75, g);
    expect(crest.compression).toBeCloseTo(-0.4, 6);     // carro leve no topo, no máximo 40% (13/12)
    expect(crest.compression).toBeGreaterThanOrEqual(-0.7); // nunca decola sozinho
  });

  test('descida empurra, subida freia (sem acelerador)', () => {
    const roll = (grade: number) => {
      const car = new FormulaVehicle(); let s = start(30);
      const g3 = gravity3D(grade, 0, 30);
      for (let i = 0; i < 240; i++) s = car.step(s, { throttle: 0, brake: 0, steering: 0 }, 1 / 60, { grip: 1, extraDrag: g3.parallel, slopeCos: g3.slopeCos });
      return s.speed;
    };
    expect(roll(-0.08)).toBeGreaterThan(roll(0) + 2);
    expect(roll(0.08)).toBeLessThan(roll(0) - 2);
  });

  test('entre 240 e 290 km/h o carro segura pelo menos 4,5 g de lateral (plantado)', () => {
    for (const kmh of [240, 265, 290]) expect(lateralG(kmh / 3.6)).toBeGreaterThanOrEqual(4.5);
  });

  test('no fundo da depressão a compressão aumenta a aderência; na crista diminui', () => {
    const v = 270 / 3.6;
    const flat = lateralG(v);
    const valley = lateralG(v, { compression: 0.9 });
    const crest = lateralG(v, { compression: -0.5 });
    expect(valley).toBeGreaterThan(flat + 0.4);
    expect(crest).toBeLessThan(flat - 0.3);
  });
});

describe('curva de deriva em 3 zonas (Bloco 2)', () => {
  const D = Math.PI / 180;
  const k = EVO26.tyre.front; const pk = peakSlip(k);
  test('até 7° aderência ótima, 7–13° limite (93–100%), acima de 13° escapa suave até 78%', () => {
    expect(slip3(3 * D, k, pk)).toBeCloseTo(magic(3 * D, k), 6);
    expect(slip3(7 * D, k, pk)).toBeCloseTo(1, 6);
    expect(slip3(10 * D, k, pk)).toBeGreaterThan(0.95);
    expect(slip3(13 * D, k, pk)).toBeCloseTo(0.93, 3);
    expect(slip3(30 * D, k, pk)).toBeCloseTo(0.78, 3);
    expect(slip3(-10 * D, k, pk)).toBeCloseTo(-slip3(10 * D, k, pk), 6);
    expect([slipZone(5 * D), slipZone(9 * D), slipZone(20 * D)]).toEqual([0, 1, 2]);
  });

  test('sem efeito sabão: depois de um tranco lateral o carro volta a apontar para o bico', () => {
    const car = new FormulaVehicle();
    let s: VehicleState = { ...start(60), vy: 4 };
    for (let i = 0; i < 120; i++) s = car.step(s, { throttle: 0.6, brake: 0, steering: 0 }, 1 / 120, { grip: 1, extraDrag: 0 });
    expect(Math.abs(s.vy ?? 0)).toBeLessThan(0.6);
    expect(s.speed).toBeGreaterThan(58);
  });
});
