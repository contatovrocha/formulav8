import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { CarDamage, HIT_COOLDOWN, PART_LIMITS, STRUCTURAL_TOUGHNESS } from '../damage';
import { partPose } from '../../game/damageVisual';
import { Debris, DEBRIS_LIFE } from '../../game/debris';

describe('durabilidade e pista limpa', () => {
  test('resistência estrutural 3,2× sobre a calibração base', () => {
    expect(STRUCTURAL_TOUGHNESS).toBe(3.2);
    expect(PART_LIMITS.wingFL).toEqual([32_000, 96_000]);
    expect(PART_LIMITS.suspRR[1]).toBeCloseTo(352_000, 0);
  });

  test('raspão de vários quadros com o mesmo carro conta como um impacto só (janela de 0,65 s)', () => {
    // asa dianteira: [32k, 96k] J → cada 6,4 kJ acima de 32 kJ = 10% de avaria
    const once = new CarDamage(() => 1); once.hit({ zone: 'frontWingL', energy: 57_600, source: 'X', g: 13 });
    const many = new CarDamage(() => 1);
    for (let i = 0; i < 20; i++) { many.hit({ zone: 'frontWingL', energy: 57_600, source: 'X', g: 13 }); many.step(1 / 60); }
    expect(many.level.wingFL).toBeCloseTo(once.level.wingFL, 6); // 0,4
    expect(once.level.wingFL).toBeCloseTo(0.4, 6);
    // pancada maior dentro da janela soma só a diferença; depois da janela é outro impacto
    many.hit({ zone: 'frontWingL', energy: 70_400, source: 'X', g: 13 });
    expect(many.level.wingFL).toBeCloseTo(0.6, 6);
    for (let t = 0; t < HIT_COOLDOWN + 0.1; t += 0.05) many.step(0.05);
    many.hit({ zone: 'frontWingL', energy: 44_800, source: 'X', g: 13 });
    expect(many.level.wingFL).toBeCloseTo(0.8, 6);
  });

  test('faixas de G: < 3,5 g nada; 3,5–7,5 g só a asa dianteira perde 5–15%; nada solta abaixo do G de quebra', () => {
    const d = new CarDamage(() => 0); // random 0: furaria se pudesse
    d.hit({ zone: 'frontWingL', energy: 900_000, g: 3.4, otherZone: 'frontWheelR', jn: 30_000 });
    expect(d.any).toBe(false);                                                        // toque leve: elástico
    d.hit({ zone: 'sideL', energy: 900_000, g: 7 }); expect(d.any).toBe(false);        // médio de lado: nada
    d.hit({ zone: 'rearWheelR', energy: 900_000, g: 7 }); expect(d.any).toBe(false);   // médio na roda: nada
    d.hit({ zone: 'frontWingL', energy: 1, g: 3.5 });
    expect(d.frontLoss).toBeCloseTo(0.05, 3);                                          // 5% no começo da faixa
    d.hit({ zone: 'frontWingL', energy: 1, g: 7.49 });
    expect(d.frontLoss).toBeGreaterThan(0.13); expect(d.frontLoss).toBeLessThanOrEqual(0.15);
    expect(d.level.wingFL).toBeLessThan(1);
    const e = new CarDamage(() => 1);
    e.hit({ zone: 'frontWingL', energy: 300_000, g: 9 }); expect(e.level.wingFL).toBe(0.9);   // entorta (< 12 g)
    e.hit({ zone: 'sideL', energy: 300_000, g: 40 }); expect(e.level.mirrorL).toBe(0.9);       // raspão lateral não arranca retrovisor
    e.hit({ zone: 'rearWing', energy: 400_000, g: 10 }); expect(e.level.wingR).toBe(0.9);      // < 14 g
    e.hit({ zone: 'rearWheelR', energy: 1_000_000, g: 20 }); expect(e.level.suspRR).toBe(0.9); // eixo só entorta < 30 g
    e.hit({ zone: 'frontWingL', energy: 300_000, g: 13 }); expect(e.level.wingFL).toBe(1);
  });

  test('roda nunca se separa do carro (cabos de retenção): suspensão quebrada deixa a roda presa', () => {
    const d = new CarDamage(() => 1);
    d.hit({ zone: 'rearWheelL', energy: 5_000_000, g: 60 });
    expect(d.level.suspRL).toBe(1);
    for (const w of ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'] as const) expect(partPose(w, d).gone).toBe(false);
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
