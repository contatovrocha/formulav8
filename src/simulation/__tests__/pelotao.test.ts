import { describe, expect, it } from 'vitest';
import { buildPath } from './pathFixture';
import { AIDriver, carProfile, driverMargin, laneChoice, lineCurvature, optimalLine, sideMargin, SIDE_MARGIN, START_LANE_DIST, teamCar } from '../ai/driver';
import { Field, makeCar } from '../ai/field';
import { RIVALS, TEAMS } from '../../career/teams';
import { collisionImpulse, leftOf, lightTouch, pairMaterial, type Body2D } from '../contact';
import { FormulaVehicle } from '../FormulaVehicle';
import { EVO26 } from '../params';
import { personaFor } from '../ai/persona';

const DT = 1 / 120;

describe('pelotão (Bloco 3)', () => {
  it('margem lateral de cada piloto entre 0,38 e 0,60 m, diferente entre pilotos', () => {
    const m = RIVALS.map((r) => sideMargin(r.code));
    for (const x of m) { expect(x).toBeGreaterThanOrEqual(SIDE_MARGIN[0]); expect(x).toBeLessThanOrEqual(SIDE_MARGIN[1]); }
    expect(new Set(m.map((x) => x.toFixed(3))).size).toBeGreaterThan(RIVALS.length / 2);
  });

  it('largada coesa: nos primeiros 400 m cada carro segue a faixa do grid e ninguém se sobrepõe', () => {
    const { path } = buildPath('vale'); path.line = optimalLine(path); const lc = lineCurvature(path);
    const f = new Field({ length: path.length, step: path.step, profile: [], line: path.line, laps: 1 });
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const bots = RIVALS.map((r, slot) => {
      const t = TEAMS.find((x) => x.id === r.team)!; const spec = teamCar(t.gap);
      const ai = new AIDriver(path, carProfile(lc, path.step, spec, false), spec, { margin: driverMargin(r.gap, 0), spread: t.spread }, rnd);
      const dist = -(16 + slot * 8), lat = slot % 2 === 0 ? 2.8 : -2.8;
      ai.place(dist, lat, 0);
      const car = makeCar(r.code, false, dist, lat, 1, 0); car.external = true; f.cars.push(car);
      return { ai, car, a: ai.along, grid: lat, dev: 0 };
    });
    let t = 0; let overlaps = 0; const L = EVO26.geometry.collisionLength, W = EVO26.geometry.collisionWidth;
    while (t < 30 && bots.some((b) => b.car.dist < START_LANE_DIST)) {
      for (const b of bots) {
        const lane = laneChoice(b.car, f.cars, path.line[b.ai.index], path.length, false, b.ai.profile[b.ai.index] * b.ai.traits.margin, DT, b.ai.laneOpts(true));
        b.ai.step(DT, { running: t > 0.5, offset: lane.offset, hold: lane.hold, cap: lane.cap, finished: false, wet: false });
        let da = b.ai.along - b.a; if (da > path.length / 2) da -= path.length; else if (da < -path.length / 2) da += path.length; b.a = b.ai.along;
        const prev = b.car.dist; b.car.dist += da; b.car.lateral = b.ai.lateral; b.car.speed = b.ai.state.speed; f.track(b.car, prev, t);
        if (b.car.dist > 0 && b.car.dist < 250) b.dev = Math.max(b.dev, Math.abs(b.car.lateral - b.grid));
      }
      for (let i = 0; i < bots.length; i++) for (let j = i + 1; j < bots.length; j++) {
        const A = bots[i].car, B = bots[j].car;
        if (Math.abs(A.dist - B.dist) < L * 0.9 && Math.abs(A.lateral - B.lateral) < W) overlaps++;
      }
      t += DT;
    }
    expect(overlaps).toBe(0);
    const devs = bots.map((b) => b.dev).sort((a, b) => a - b);
    expect(devs[Math.floor(devs.length / 2)]).toBeLessThan(1.2); // a maioria segue a própria faixa
  });

  it('largada com estilo: cada um vai por dentro, por fora ou segura a faixa, sem se sobrepor', () => {
    const { path } = buildPath('vale'); path.line = optimalLine(path); const lc = lineCurvature(path);
    const f = new Field({ length: path.length, step: path.step, profile: [], line: path.line, laps: 1 });
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const bots = RIVALS.map((r, slot) => {
      const t = TEAMS.find((x) => x.id === r.team)!; const spec = teamCar(t.gap);
      const ai = new AIDriver(path, carProfile(lc, path.step, spec, false), spec, { margin: driverMargin(r.gap, 0), spread: t.spread }, rnd, { persona: personaFor(r.id) });
      const dist = -(16 + slot * 8), lat = slot % 2 === 0 ? 2.8 : -2.8;
      ai.place(dist, lat, 0);
      const car = makeCar(r.code, false, dist, lat, 1, 0); car.external = true; f.cars.push(car);
      return { ai, car, a: ai.along, lat300: NaN };
    });
    let t = 0; let overlaps = 0; const L = EVO26.geometry.collisionLength, W = EVO26.geometry.collisionWidth;
    while (t < 30 && bots.some((b) => b.car.dist < 400)) {
      for (const b of bots) {
        const lane = laneChoice(b.car, f.cars, b.ai.line[b.ai.index], path.length, false, b.ai.profile[b.ai.index] * b.ai.traits.margin, DT, b.ai.laneOpts(true));
        b.ai.step(DT, { running: t > b.ai.react, offset: lane.offset, hold: lane.hold, cap: lane.cap, finished: false, wet: false });
        let da = b.ai.along - b.a; if (da > path.length / 2) da -= path.length; else if (da < -path.length / 2) da += path.length; b.a = b.ai.along;
        const prev = b.car.dist; b.car.dist += da; b.car.lateral = b.ai.lateral; b.car.speed = b.ai.state.speed; f.track(b.car, prev, t);
        if (Number.isNaN(b.lat300) && b.car.dist > 300) b.lat300 = b.car.lateral;
      }
      for (let i = 0; i < bots.length; i++) for (let j = i + 1; j < bots.length; j++) {
        const A = bots[i].car, B = bots[j].car;
        if (Math.abs(A.dist - B.dist) < L * 0.9 && Math.abs(A.lateral - B.lateral) < W) overlaps++;
      }
      t += DT;
    }
    expect(overlaps).toBe(0);
    // espalhados pela largura (nem todos cruzando para a linha): faixas bem diferentes aos 300 m
    const lats = bots.map((b) => b.lat300).filter((x) => !Number.isNaN(x));
    expect(Math.max(...lats) - Math.min(...lats)).toBeGreaterThan(6);
    expect(lats.filter((x) => x > 1).length).toBeGreaterThan(3);
    expect(lats.filter((x) => x < -1).length).toBeGreaterThan(3);
  });

  it('toque leve lado a lado (< 2,5 m/s): e = 0,08, sem girar nem arremessar', () => {
    const mk = (x: number, vx: number): Body2D => ({ x, z: 0, heading: 0, vx, vz: 60, w: 0, m: 800, I: EVO26.chassis.yawInertia });
    // carros indo em +z; esquerda = +x. A à direita (x = −0,95) indo para a esquerda a 1,5 m/s
    const A = mk(-0.95, 1.5), B = mk(0.95, 0);
    const n = { x: 1, z: 0 }; const c = { n, p: { x: 0, z: 0.4 }, depth: 0.01 };
    const mat = lightTouch(A, B, c, pairMaterial('sideL', 'sideR'));
    expect(mat.light).toBe(true); expect(mat.e).toBe(0.08);
    const r = collisionImpulse(A, B, c, mat)!;
    const vA = A.vx + r.dvA.x, vB = B.vx + r.dvB.x;
    expect(vB - vA).toBeLessThanOrEqual(0.08 * 1.5 + 1e-6);   // quase não quicam
    expect(Math.abs(r.dwA)).toBeLessThan(0.15);                // não gira (0,1 rad/s: o pneu absorve em décimos de segundo)
    expect(Math.abs(r.dvA.z)).toBeLessThan(0.3);              // não freia/arremessa
    expect(leftOf(0).x).toBe(1);
    // de frente com a traseira continua o material normal
    expect(lightTouch(A, B, { n: { x: 0, z: 1 }, p: { x: 0, z: 0 }, depth: 0.01 }, pairMaterial('nose', 'rearWing')).light).toBe(false);
  });

  it('vácuo: −18% de arrasto dá +12 a +18 km/h no fim de uma reta de 600–1000 m', () => {
    const run = (dm: number, Ls: number) => {
      const c = new FormulaVehicle(); let s = { x: 0, z: 0, heading: 0, speed: 160 / 3.6, steer: 0, rpm: 9000, gear: 4, distance: 0 };
      while (s.distance < Ls) s = c.step(s, { throttle: 1, brake: 0, steering: 0 }, DT, { grip: 1, extraDrag: 0, dragMul: dm });
      return s.speed * 3.6;
    };
    for (const Ls of [600, 800, 1000]) {
      const gain = run(0.82, Ls) - run(1, Ls);
      expect(gain).toBeGreaterThan(11); expect(gain).toBeLessThan(18.5);
    }
  });

  it('cada rival tem ponto de frenagem, ataque de zebra e defesa próprios', () => {
    const { path } = buildPath('vale'); path.line = optimalLine(path); const lc = lineCurvature(path);
    let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const spec = teamCar(0);
    const st = Array.from({ length: 10 }, () => new AIDriver(path, carProfile(lc, path.step, spec, false), spec, { margin: 1, spread: 0 }, rnd).style);
    const spread = (k: 'brake' | 'kerb' | 'defend') => Math.max(...st.map((s) => s[k])) - Math.min(...st.map((s) => s[k]));
    expect(spread('brake')).toBeGreaterThan(0.8); expect(spread('kerb')).toBeGreaterThan(0.4); expect(spread('defend')).toBeGreaterThan(0.4);
  });

  it('cada piloto com estilo tem a própria linha (ápice cedo/tarde, largura) e o próprio plano', () => {
    const { path } = buildPath('vale'); path.line = optimalLine(path); const lc = lineCurvature(path);
    const spec = teamCar(0);
    const ds = RIVALS.slice(0, 10).map((r) => new AIDriver(path, carProfile(lc, path.step, spec, false), spec, { margin: 1, spread: 0 }, Math.random, { persona: personaFor(r.id) }));
    // as linhas diferem entre si em algum ponto da volta por mais de 1 m
    let maxDiff = 0;
    for (let i = 0; i < path.n; i += 5) { const v = ds.map((d) => d.line[i]); maxDiff = Math.max(maxDiff, Math.max(...v) - Math.min(...v)); }
    expect(maxDiff).toBeGreaterThan(1);
    expect(new Set(ds.map((d) => d.persona.start)).size).toBeGreaterThan(1);
    expect(new Set(ds.map((d) => d.persona.attackSide)).size).toBeGreaterThan(1);
  });
});
