import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { CarDamage, HIT_COOLDOWN } from '../damage';
import { Debris, DEBRIS_LIFE } from '../../game/debris';

describe('durabilidade e pista limpa', () => {
  test('raspão de vários quadros com o mesmo carro conta como um impacto só (janela de 0,65 s)', () => {
    const once = new CarDamage(() => 1); once.hit({ zone: 'frontWingL', energy: 34_000, source: 'X', g: 13 });
    const many = new CarDamage(() => 1);
    for (let i = 0; i < 20; i++) { many.hit({ zone: 'frontWingL', energy: 34_000, source: 'X', g: 13 }); many.step(1 / 60); }
    expect(many.level.wingFL).toBeCloseTo(once.level.wingFL, 6); // 0,4
    // pancada maior dentro da janela soma só a diferença; depois da janela é outro impacto
    many.hit({ zone: 'frontWingL', energy: 41_000, source: 'X', g: 13 });
    expect(many.level.wingFL).toBeCloseTo(0.6, 6);
    for (let t = 0; t < HIT_COOLDOWN + 0.1; t += 0.05) many.step(0.05);
    many.hit({ zone: 'frontWingL', energy: 27_000, source: 'X', g: 13 });
    expect(many.level.wingFL).toBeCloseTo(0.8, 6);
  });

  test('abaixo do G elástico nada estraga; abaixo do G de quebra a peça entorta mas não solta', () => {
    const d = new CarDamage(() => 1);
    d.hit({ zone: 'frontWingL', energy: 90_000, g: 4 }); expect(d.level.wingFL).toBe(0);     // flexiona e volta
    d.hit({ zone: 'frontWingL', energy: 90_000, g: 9 }); expect(d.level.wingFL).toBe(0.9);   // entorta (< 12 g)
    d.hit({ zone: 'sideL', energy: 30_000, g: 8 }); expect(d.level.mirrorL).toBe(0.9);       // < 10 g
    d.hit({ zone: 'rearWing', energy: 150_000, g: 10 }); expect(d.level.wingR).toBe(0.9);    // < 14 g
    d.hit({ zone: 'rearWheelR', energy: 400_000, g: 20 }); expect(d.level.suspRR).toBe(0.9); // eixo só quebra > 30 g
    d.hit({ zone: 'frontWingL', energy: 90_000, g: 13 }); expect(d.level.wingFL).toBe(1);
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
