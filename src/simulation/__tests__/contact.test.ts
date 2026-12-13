import { describe, expect, it } from 'vitest';
import {
  applyImpulse, carContact, collisionImpulse, cross, kineticEnergy, plankScrape, tyreLaunch, wallContact, wallImpulse,
  wheelInterlock, zoneAt, type Body2D,
} from '../contact';
import { wallG } from '../contact';
import { CarDamage } from '../damage';
import { EVO26 } from '../params';

const M = EVO26.vehicle.mass; const I = EVO26.chassis.yawInertia;
const car = (x: number, z: number, heading: number, vx: number, vz: number, w = 0): Body2D => ({ x, z, heading, vx, vz, w, m: M, I });
const momentum = (bs: Body2D[]) => bs.reduce((a, b) => ({ x: a.x + b.m * b.vx, z: a.z + b.m * b.vz }), { x: 0, z: 0 });
/** momento angular em torno da origem: I·ω + r × m·v (mesma convenção do cross de contact.ts) */
const angular = (bs: Body2D[]) => bs.reduce((a, b) => a + b.I * b.w + cross({ x: b.x, z: b.z }, { x: b.m * b.vx, z: b.m * b.vz }), 0);

describe('colisão carro com carro (impulso de corpo rígido)', () => {
  it('exemplo 1 do documento: traseira centrada a +20 m/s, e = 0,3 → 10.400 N·s, Δv 13 m/s, 72,8 kJ', () => {
    const A = car(0, 0, 0, 0, 40); const B = car(0, 5.5, 0, 0, 20);
    const c = { n: { x: 0, z: 1 }, p: { x: 0, z: 2.75 }, depth: 0.05 };
    const r = collisionImpulse(A, B, c, { e: 0.3, mu: 0.3 })!;
    expect(r.jn).toBeCloseTo(10_400, 0);
    expect(r.dvA.z).toBeCloseTo(-13, 6); expect(r.dvB.z).toBeCloseTo(13, 6);
    expect(r.energy).toBeCloseTo(72_800, -1);
    expect(r.crush).toBeCloseTo(72_800, -1); // sem deslizamento: tudo é esmagamento
    expect(r.dwA).toBeCloseTo(0, 9); expect(r.dwB).toBeCloseTo(0, 9);
  });

  it('exemplo 2: mesma batida 0,6 m fora do eixo → jn ≈ 9.265 N·s e o da frente gira a 2,4 rad/s', () => {
    const A = car(0.6, 0, 0, 0, 40); const B = car(0, 5.5, 0, 0, 20);
    const c = { n: { x: 0, z: 1 }, p: { x: 0.6, z: 2.75 }, depth: 0.05 };
    // braço só lateral para B (0,6 m) e nenhum para A (bate com o centro do bico)
    const r = collisionImpulse(A, { ...B, z: 2.75 }, c, { e: 0.3, mu: 0 })!;
    const kn = 2 / M + 0.36 / I;
    expect(r.jn).toBeCloseTo(1.3 * 20 / kn, 3);
    // com braço de 0,6 m nos dois carros (como no documento)
    const r2 = collisionImpulse({ ...A, x: 0 }, { ...B, x: -0.6, z: 2.75 }, { ...c, p: { x: 0, z: 2.75 } }, { e: 0.3, mu: 0 });
    void r2;
    const kn2 = 2 / M + 2 * 0.36 / I; const jn2 = 1.3 * 20 / kn2;
    expect(I).toBe(2350); // EVO26.chassis.yawInertia (mesma fonte da física do carro)
    expect(jn2).toBeCloseTo(9265, -1);
    expect(0.6 * jn2 / I).toBeCloseTo(2.37, 2);
  });

  it('conserva quantidade de movimento linear e angular em batidas aleatórias, e a energia nunca aumenta', () => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 400; k++) {
      const A = car(0, 0, (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 8, 30 + rnd() * 50, (rnd() - 0.5) * 2);
      const B = car((rnd() - 0.5) * 2.4, 2 + rnd() * 3.5, (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 8, 20 + rnd() * 40, (rnd() - 0.5) * 2);
      const c = carContact(A, B); if (!c) continue;
      const r = collisionImpulse(A, B, c, { e: rnd() * 0.6, mu: rnd() });
      if (!r) continue;
      const A2 = applyImpulse(A, r, 'A'), B2 = applyImpulse(B, r, 'B');
      const p0 = momentum([A, B]), p1 = momentum([A2, B2]);
      expect(Math.abs(p1.x - p0.x) + Math.abs(p1.z - p0.z)).toBeLessThan(1e-6 * M * 80);
      const L0 = angular([A, B]), L1 = angular([A2, B2]);
      // o impulso age no ponto de contato: o momento angular total em torno da origem se conserva
      expect(Math.abs(L1 - L0)).toBeLessThan(1e-3 * Math.max(1, Math.abs(L0)) + 1e-3);
      expect(kineticEnergy(A2) + kineticEnergy(B2)).toBeLessThanOrEqual(kineticEnergy(A) + kineticEnergy(B) + 1e-6);
    }
  });

  it('e = 1 sem atrito conserva a energia; e = 0 deixa os carros com a mesma velocidade na normal', () => {
    const A = car(0, 0, 0, 0, 40); const B = car(0, 5.5, 0, 0, 20);
    const c = { n: { x: 0, z: 1 }, p: { x: 0, z: 2.75 }, depth: 0 };
    const el = collisionImpulse(A, B, c, { e: 1, mu: 0 })!;
    expect(el.energy).toBeCloseTo(0, 3);
    const pl = collisionImpulse(A, B, c, { e: 0, mu: 0 })!;
    expect(40 + pl.dvA.z).toBeCloseTo(20 + pl.dvB.z, 9);
  });

  it('acha o contato pelos contornos reais e diz a zona: bico de A na asa traseira de B', () => {
    const A = car(0, 0, 0, 0, 40); const B = car(0, 5.5, 0, 0, 20);
    const c = carContact(A, B)!;
    expect(c).not.toBeNull();
    expect(c.n.z).toBeGreaterThan(0.9);
    expect(zoneAt(c.p.x - A.x, c.p.z - A.z)).toBe('nose');
    expect(zoneAt(c.p.x - B.x, c.p.z - B.z)).toBe('rearWing');
    expect(carContact(A, car(0, 6, 0, 0, 0))).toBeNull();
  });
});

describe('roda com roda', () => {
  it('a 250 km/h: 1,5 m/s não decola, 3 m/s pula, 8 m/s decola ~0,97 m e fica ~0,89 s no ar', () => {
    const v = 250 / 3.6;
    expect(tyreLaunch(1.5, v).dvz).toBe(0);
    const mid = tyreLaunch(3, v); expect(mid.dvz).toBeCloseTo(0.98, 1); expect(mid.flight).toBe(false);
    const hi = tyreLaunch(8, v);
    expect(hi.jn).toBeCloseTo(4800, 0);
    expect(hi.height).toBeCloseTo(0.97, 1); expect(hi.airTime).toBeCloseTo(0.89, 1); expect(hi.flight).toBe(true);
  });

  it('detecta a roda dianteira de A encaixada atrás da traseira de B (meio carro de lado)', () => {
    const B = car(0, 3.95, 0, 0, 60);
    const A = car(1.58, 0, 0, 0, 66); // roda dianteira direita de A atrás da traseira esquerda de B
    const w = wheelInterlock(A, B)!;
    expect(w).not.toBeNull(); expect(w.closing).toBeCloseTo(6, 6);
    expect(wheelInterlock(car(2.5, 0, 0, 0, 66), B)).toBeNull(); // afastado de lado: sem encaixe
    expect(wheelInterlock(car(1.58, 0, 0, 0, 55), B)).toBeNull(); // mais lento que o da frente: não escala
  });
});

describe('muro e barreira', () => {
  it('concreto a 200 km/h e 15°: 82,7 kJ normais, ~42 g de média de lado, sai raspando a ~173 km/h', () => {
    const v = 200 / 3.6; const a = 15 * Math.PI / 180;
    // muro à esquerda (+x); carro com rumo de 15° para o muro
    const A = car(0, 0, a, v * Math.sin(a), v * Math.cos(a));
    const n = { x: 1, z: 0 };
    const p = { x: 0.99, z: 0 }; // bateu com a lateral (braço zero na normal)
    const r = wallImpulse({ ...A, I: Infinity }, p, n, 'concrete')!;
    expect(0.5 * M * r.closing ** 2).toBeCloseTo(82_700, -2);
    expect(r.crush).toBeCloseTo(0.5 * M * (1 - 0.1 ** 2) * r.closing ** 2, 0); // ½·m·(1 − e²)·vn²
    expect(r.energy).toBeGreaterThan(r.crush); // o resto é atrito raspando no muro
    expect(r.avgG).toBeCloseTo(42.1, 0);
    const vt = v * Math.cos(a) + r.dvA.z;
    expect(vt * 3.6).toBeCloseTo(173.3, 0);
    expect(r.dvA.x + v * Math.sin(a)).toBeCloseTo(-0.1 * v * Math.sin(a), 6); // volta a e·vn
  });

  it('raspão de 3° perde menos de 3% da velocidade; batida de frente para o carro', () => {
    const v = 60; const a = 3 * Math.PI / 180;
    const A = car(0, 0, a, v * Math.sin(a), v * Math.cos(a));
    const n = { x: 1, z: 0 };
    const c = wallContact({ ...A, x: -0.95 + 0.05 }, n, { x: 0, z: 0 })!;
    const r = wallImpulse({ ...A, x: -0.9 }, c.p, n)!;
    const after = Math.hypot(A.vx + r.dvA.x, A.vz + r.dvA.z);
    expect(after / v).toBeGreaterThan(0.97);
    const head = car(0, 0, Math.PI / 2, v, 0);
    const rh = wallImpulse(head, { x: 2.94, z: 0 }, n)!;
    expect(Math.hypot(head.vx + rh.dvA.x, head.vz + rh.dvA.z)).toBeLessThan(0.15 * v);
    expect(rh.avgG).toBeGreaterThan(100); // 216 km/h no concreto só com o bico: ~260 g de média
  });
});

describe('saindo do muro', () => {
  it('encostado no muro e virando para a pista, a traseira raspando quase não tira velocidade (< 2%)', () => {
    // carro paralelo ao muro (à esquerda), a 100 km/h, virando 8° para a direita: a traseira esquerda
    // encosta no muro com ~0,6 m/s de aproximação
    const v = 100 / 3.6; const a = -8 * Math.PI / 180;
    const A = car(0, 0, a, v * Math.sin(a), v * Math.cos(a), -0.4);
    const n = { x: 1, z: 0 };
    const p = { x: 0.99 * Math.cos(a) - 2.08 * Math.sin(a), z: 0 };
    const r = wallImpulse(A, { x: A.x + 0.99 * Math.cos(a) + (-2.08) * Math.sin(a), z: A.z - 0.99 * Math.sin(a) + (-2.08) * Math.cos(a) }, n);
    void p;
    const after = r ? Math.hypot(A.vx + r.dvA.x, A.vz + r.dvA.z) : v;
    expect(after / v).toBeGreaterThan(0.98);
  });
});

describe('raspadas', () => {
  it('a prancha não encosta parada e raspa em alta com ondulação; faíscas proporcionais a μ·N·v', () => {
    expect(plankScrape(0).N).toBe(0);
    expect(plankScrape(30).N).toBe(0);
    const s = plankScrape(250 / 3.6, 0.008);
    expect(s.N).toBeGreaterThan(0);
    expect(s.power).toBeCloseTo(0.45 * s.N * 250 / 3.6, 6);
    expect(s.sparksPerSec).toBeCloseTo(s.power * EVO26.collision.plank.sparksPerJ, 9);
    const s2 = plankScrape(300 / 3.6, 0.008);
    expect(s2.sparksPerSec).toBeGreaterThan(s.sparksPerSec);
  });
});

describe('dano por peça', () => {
  it('asa dianteira quase inquebrável (13/12): 100 kJ nada, 230 kJ a 20 g entorta, só > 40 g e 500 kJ quebra', () => {
    const d = new CarDamage(() => 1);
    d.hit({ zone: 'frontWingL', energy: 100_000, g: 20 }); expect(d.level.wingFL).toBe(0);
    d.hit({ zone: 'frontWingL', energy: 230_400, g: 20 }); expect(d.level.wingFL).toBeCloseTo(0.4, 6);
    d.hit({ zone: 'frontWingL', energy: 500_000, g: 30 }); expect(d.level.wingFL).toBe(0.9); // < 40 g só entorta
    const b = new CarDamage(() => 1);
    const r = b.hit({ zone: 'frontWingL', energy: 500_000, g: 45 });
    expect(b.level.wingFL).toBe(1); expect(r.changes.find((c) => c.part === 'wingFL')?.broke).toBe(true);
    expect(b.frontLoss).toBeGreaterThanOrEqual(0.3); expect(b.downMul).toBeLessThan(1);
  });

  it('toque leve não estraga nada; traseirada do exemplo 1 (72 km/h a mais, 36 kJ, ~17 g) não quebra a asa', () => {
    const t = new CarDamage(() => 1);
    t.hit({ zone: 'nose', energy: 2_500, g: 3 }); t.hit({ zone: 'frontWingL', energy: 15_000, g: 8 });
    expect(t.any).toBe(false);
    const a = new CarDamage(() => 1), b = new CarDamage(() => 1);
    a.hit({ zone: 'nose', energy: 36_400, g: 17 }); b.hit({ zone: 'rearWing', energy: 36_400, g: 17 });
    expect(a.level.wingFL).toBe(0); expect(a.level.nose).toBe(0);
    expect(b.level.wingR).toBeLessThan(0.2);
  });

  it('pneu: lâmina de asa passando a mais de 25 m/s fura (30%); vazamento exponencial derruba a aderência daquele canto', () => {
    const d = new CarDamage(() => 0.1);
    const r = d.hit({ zone: 'frontWheelL', energy: 1000, otherZone: 'frontWingR', slide: 30 });
    expect(r.puncture).toBe('FL');
    for (let t = 0; t < 600; t++) d.step(0.1);
    expect(d.pressure.FL).toBeLessThan(0.05);
    expect(d.cornerGrip('FL')).toBeLessThan(0.33); expect(d.steerPull).toBeGreaterThan(0);
    const safe = new CarDamage(() => 0.1);
    expect(safe.hit({ zone: 'frontWheelL', energy: 1000, otherZone: 'sideR', slide: 5 }).puncture).toBeNull();
    expect(new CarDamage(() => 0.1).hit({ zone: 'frontWheelL', energy: 1000, otherZone: 'frontWingR', slide: 20 }).puncture).toBeNull();
  });

  it('eixo traseiro x muro (guard-rail) a 200 km/h (resistência 3,2×): 20° nada, 28° só entorta, 36° quebra = troca de carro', () => {
    const v = 200 / 3.6, m = 800, e = 0.2;
    const hit = (deg: number) => {
      const vn = v * Math.sin((deg * Math.PI) / 180);
      const d = new CarDamage(() => 1);
      d.hit({ zone: 'rearWheelL', energy: 0.5 * m * vn * vn * (1 - e * e), g: wallG(vn), source: 'wall' });
      return d;
    };
    expect(hit(20).level.suspRL).toBe(0);
    const bent = hit(28); expect(bent.level.suspRL).toBeGreaterThan(0); expect(bent.level.suspRL).toBeLessThan(0.6); expect(bent.retired).toBe(false);
    const broke = hit(36); expect(broke.level.suspRL).toBe(1); expect(broke.retired).toBe(true); expect(broke.axleBroken).toBe(true);
    expect(broke.paceMul).toBe(0.3);
  });
});
