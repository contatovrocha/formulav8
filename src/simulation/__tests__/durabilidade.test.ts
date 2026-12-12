import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { CarDamage, HIT_COOLDOWN } from '../damage';
import { Debris, DEBRIS_LIFE } from '../../game/debris';

describe('durabilidade e pista limpa', () => {
  test('raspão de vários quadros com o mesmo carro conta como um impacto só (janela de 0,65 s)', () => {
    const once = new CarDamage(() => 1); once.hit({ zone: 'frontWingL', energy: 20_000, source: 'X', g: 9 });
    const many = new CarDamage(() => 1);
    for (let i = 0; i < 20; i++) { many.hit({ zone: 'frontWingL', energy: 20_000, source: 'X', g: 9 }); many.step(1 / 60); }
    expect(many.level.wingFL).toBeCloseTo(once.level.wingFL, 6);
    // pancada maior dentro da janela soma só a diferença; depois da janela é outro impacto
    many.hit({ zone: 'frontWingL', energy: 25_000, source: 'X', g: 9 });
    expect(many.level.wingFL).toBeCloseTo(0.75, 6);
    for (let t = 0; t < HIT_COOLDOWN + 0.1; t += 0.05) many.step(0.05);
    many.hit({ zone: 'frontWingL', energy: 12_000, source: 'X', g: 9 });
    expect(many.level.wingFL).toBeCloseTo(0.85, 6);
  });

  test('abaixo do limiar de G a peça entorta mas não se solta (asa 6,5 g, retrovisor 8,5 g, asa traseira 8 g)', () => {
    const d = new CarDamage(() => 1);
    d.hit({ zone: 'frontWingL', energy: 60_000, g: 5 }); expect(d.level.wingFL).toBe(0.9);
    d.hit({ zone: 'sideL', energy: 30_000, g: 6 }); expect(d.level.mirrorL).toBe(0.9);
    d.hit({ zone: 'rearWing', energy: 80_000, g: 7 }); expect(d.level.wingR).toBe(0.9);
    d.hit({ zone: 'frontWingL', energy: 60_000, g: 9 }); expect(d.level.wingFL).toBe(1);
  });

  test('no máximo 4 pedaços na pista e cada um some 4,5 s depois de tocar o asfalto', () => {
    const deb = new Debris();
    for (let i = 0; i < 7; i++) { const o = new THREE.Object3D(); o.position.set(i, 0.5, 0); deb.add(o, new THREE.Vector3(5, 1, 0), 0); }
    for (let t = 0; t < 1; t += 1 / 60) deb.update(1 / 60);
    expect(deb.count).toBeLessThanOrEqual(4);
    for (let t = 0; t < DEBRIS_LIFE; t += 1 / 60) deb.update(1 / 60);
    expect(deb.count).toBe(0);
  });
});
