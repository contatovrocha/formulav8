import { describe, expect, test } from 'vitest';
import { buildPath, LAYOUT_LIST } from './pathFixture';
import { AIDriver, carProfile, lineCurvature, optimalLine, teamCar } from '../ai/driver';
import { PIT, boxS, pitLaneLat, pitPathLat } from '../pitLane';

describe('pit lane', () => {
  test('planta: entra pela borda, fast lane atrás do muro, volta para a pista', () => {
    expect(pitLaneLat(-400)).toBeCloseTo(PIT.edge);
    expect(pitLaneLat(0)).toBeCloseTo(PIT.lane);
    expect(pitLaneLat(400)).toBeCloseTo(PIT.edge);
    expect(pitPathLat(boxS(3), boxS(3))).toBeCloseTo(PIT.box);
  });
  for (const lay of LAYOUT_LIST) {
    test(`rival faz o pit stop em ${lay} sem bater nem sair`, () => {
      const { path } = buildPath(lay); path.line = optimalLine(path);
      const spec = teamCar(0);
      let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      const d = new AIDriver(path, carProfile(lineCurvature(path), path.step, spec, false), spec, { margin: 0.96, spread: 0 }, rnd);
      const team = 6; const sb = boxS(team);
      d.place(path.length - 900, 0, 70);
      d.pit = { box: sb, service: 3, served: false, stopped: false };
      let t = 0, wall = 0, stopAt = -1, entry = -1, exit = -1, maxLimiter = 0;
      while (t < 120) {
        d.step(1 / 120, { running: true, offset: 0, cap: Infinity, finished: false, wet: false });
        t += 1 / 120;
        const s = d.pitS;
        if (d.tel.wall > 0 && s > PIT.inStart - 150) wall++;
        if (entry < 0 && s > PIT.inStart && s < 0) entry = t;
        if (d.pit && s > PIT.limitIn + 10 && s < PIT.limitOut) maxLimiter = Math.max(maxLimiter, d.state.speed);
        if (d.pit?.stopped && !d.pit.served) {
          if (stopAt < 0) stopAt = t;
          d.pit.service -= 1 / 120;
          if (d.pit.service <= 0) d.pit.served = true;
        }
        if (!d.pit) { exit = t; break; }
      }
      expect(stopAt).toBeGreaterThan(0);
      expect(exit).toBeGreaterThan(0);
      expect(wall).toBe(0);
      expect(maxLimiter * 3.6).toBeLessThan(81);
      // tempo da entrada ao fim da blend line: ~25–32 s (16 s no limitador + freada/parada/serviço)
      expect(exit - entry).toBeGreaterThan(20); expect(exit - entry).toBeLessThan(36);
      console.log(lay, 'pit lane', (exit - entry).toFixed(1), 's');
    });
  }
});
