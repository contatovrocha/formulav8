import { describe, expect, it } from 'vitest';
import { buildPath, LAYOUT_LIST, type Layout } from './pathFixture';
import { AIDriver, carProfile, driverMargin, laneChoice, lineCurvature, optimalLine, teamCar } from '../ai/driver';
import { Field, makeCar } from '../ai/field';
import { RIVALS, TEAMS } from '../../career/teams';

const DT = 1 / 120;
function ready(lay: Layout) { const { path } = buildPath(lay); path.line = optimalLine(path); return { path, lc: lineCurvature(path) }; }

/** Um rival sozinho na pista: tempo da 2ª volta lançada e tempo fora da pista. */
function soloLap(lay: Layout, teamGap: number, driverGap = 0, difficulty = 0) {
  const { path, lc } = ready(lay);
  const spec = teamCar(teamGap);
  const d = new AIDriver(path, carProfile(lc, path.step, spec, false), spec, { margin: driverMargin(driverGap, difficulty), spread: 0 }, () => 0.9);
  d.place(0, 0, 60);
  let t = 0, dist = 0, prev = d.along, off = 0, ls = 0; const laps: number[] = [];
  while (laps.length < 2 && t < 300) {
    d.step(DT, { running: true, offset: 0, cap: Infinity, finished: false, wet: false });
    let da = d.along - prev; if (da < -path.length / 2) da += path.length; prev = d.along; dist += da; t += DT;
    if (d.tel.offTrack) off += DT;
    if (dist >= path.length * (laps.length + 1)) { laps.push(t - ls); ls = t; }
  }
  return { lap: laps[1], off };
}

describe('rivais físicos (AIDriver)', () => {
  it('a linha de curvatura mínima fica dentro da pista', () => {
    const { path } = ready('porto');
    expect(Math.max(...path.line.map((l, i) => Math.abs(l) - (path.hw[i] - 1.3)))).toBeLessThanOrEqual(1e-9);
  });

  it.each(LAYOUT_LIST)('%s: dá a volta no limite sem sair da pista', (lay) => {
    const r = soloLap(lay, 0);
    expect(r.off).toBeLessThan(0.5); // 2 voltas; com a aderência de 13/12 o rival raspa a saída de 1 curva rápida (lago 3,06 km, porto 2,0 km)
    expect(r.lap).toBeGreaterThan(60);
    expect(r.lap).toBeLessThan(100);
  });

  it('diferença de equipe e de piloto vira diferença de volta parecida com a dos dados de 2026', () => {
    // calibrado num circuito misto (lago); nos traçados extremos (Monza/Mônaco) a diferença muda como na F1 real
    const base = soloLap('lago', 0).lap;
    for (const g of [1.88, 4.1]) expect(Math.abs((soloLap('lago', g).lap / base - 1) * 100 - g)).toBeLessThan(0.6);
    expect(Math.abs((soloLap('lago', 0, 0.5).lap / base - 1) * 100 - 0.5)).toBeLessThan(0.25);
  });

  it('largada com grid cheio: todos completam a corrida, poucos saem da pista', () => {
    const { path, lc } = ready('vale');
    const f = new Field({ length: path.length, step: path.step, profile: [], line: path.line, laps: 2 });
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const bots = RIVALS.map((r, slot) => {
      const t = TEAMS.find((x) => x.id === r.team)!; const spec = teamCar(t.gap);
      const ai = new AIDriver(path, carProfile(lc, path.step, spec, false), spec, { margin: driverMargin(r.gap, 0), spread: t.spread }, rnd);
      const dist = -(16 + slot * 8), lat = slot % 2 === 0 ? 2.8 : -2.8;
      ai.place(dist, lat, 0);
      const car = makeCar(r.code, false, dist, lat, 1, 0); car.external = true; f.cars.push(car);
      return { ai, car, a: ai.along, off: 0 };
    });
    let t = 0;
    while (t < 260 && !bots.every((b) => b.car.finishTime !== null)) {
      for (const b of bots) {
        const lane = laneChoice(b.car, f.cars, path.line[b.ai.index], path.length, false, b.ai.profile[b.ai.index] * b.ai.traits.margin, DT);
        b.ai.step(DT, { running: t > 1, offset: lane.offset, hold: lane.hold, cap: lane.cap, finished: b.car.finishTime !== null, wet: false });
        let da = b.ai.along - b.a; if (da > path.length / 2) da -= path.length; else if (da < -path.length / 2) da += path.length; b.a = b.ai.along;
        const prev = b.car.dist; b.car.dist += da; b.car.lateral = b.ai.lateral; b.car.speed = b.ai.state.speed; f.track(b.car, prev, t);
        if (b.ai.tel.offTrack) b.off += DT;
      }
      t += DT;
    }
    expect(bots.every((b) => b.car.finishTime !== null && Number.isFinite(b.ai.state.x))).toBe(true);
    const offs = bots.map((b) => b.off).sort((a, b) => a - b);
    expect(offs[Math.floor(offs.length / 2)]).toBeLessThan(4);
  });
});

describe('rival preso', () => {
  it('encostado no muro e parado, sai sozinho e volta para a pista', () => {
    const { path, lc } = ready('lago');
    const spec = teamCar(0);
    const d = new AIDriver(path, carProfile(lc, path.step, spec, false), spec, { margin: 1, spread: 0 }, () => 0.5);
    const i = 1557;
    d.place(i * path.step, path.wallL[i] - 0.9, 0);
    for (let k = 0; k < 120 * 6; k++) d.step(DT, { running: true, offset: 0, cap: Infinity, finished: false, wet: false });
    expect(Math.abs(d.lateral)).toBeLessThan(path.halfWidth);
    expect(d.state.speed).toBeGreaterThan(20);
  });
});
