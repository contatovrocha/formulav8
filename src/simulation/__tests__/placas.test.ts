import { describe, expect, test } from 'vitest';
import { buildPath, LAYOUT_LIST } from './pathFixture';
import { DEFAULT_LINE, speedProfile } from '../ai/racingLine';
import { DEFAULT_SETUP, FormulaVehicle, setupCoefficients } from '../FormulaVehicle';
import { TyreSet } from '../tyres';
import { cornerSigns } from '../track/cornerSigns';
import type { VehicleState } from '../types';

const coef = setupCoefficients(DEFAULT_SETUP);
const LP = { ...DEFAULT_LINE, mu: coef.mu, downforceK: coef.downforceK };

/**
 * Piloto "de placa": anda pelo MEIO da pista (sem linha de corrida), tanque cheio, e entra em cada
 * curva exatamente na velocidade da placa (freia o mais tarde que dá para chegar nela). Tem que dar
 * a volta sem sair do asfalto+zebra.
 */
function signLap(layout: (typeof LAYOUT_LIST)[number]) {
  const { path: P } = buildPath(layout);
  const n = P.n, step = P.step;
  const signs = cornerSigns(P.curv, step, LP);
  // alvo: placa da entrada ao ápice, livre no resto; com freada/aceleração possíveis
  const cap = new Array(n).fill(DEFAULT_LINE.vmax);
  for (const s of signs) for (let j = s.entry; j !== (s.apex + 1) % n; j = (j + 1) % n) cap[j] = s.kmh / 3.6;
  const fake = cap.map((v) => 1 / Math.max(1, v * v / (LP.mu * 9.81 * 0.6))); // só para reaproveitar a freada do perfil
  void fake;
  const prof = speedProfile(Array.from(P.curv), step, { ...LP, mu: LP.mu * 0.85 }, 1.0); // fora da placa: acelera só o que a curva deixa
  const target = cap.map((c, i) => Math.min(c, prof[i]));
  for (let pass = 0; pass < 2; pass++) for (let i = 2 * n - 1; i >= 0; i--) {
    const a = i % n, b = (i + 1) % n; const dec = 0.8 * LP.mu * (9.81 + LP.downforceK * target[b] * target[b]);
    target[a] = Math.min(target[a], Math.sqrt(target[b] * target[b] + 2 * dec * step));
  }
  const ty = new TyreSet('mid'); ty.wheels.forEach((w) => (w.temp = 95)); ty.mass += 70;
  const car = new FormulaVehicle(DEFAULT_SETUP, ty);
  const i0 = Math.round(n * 0.02);
  let s: VehicleState = { x: P.px[i0], z: P.pz[i0], heading: Math.atan2(P.tx[i0], P.tz[i0]), speed: target[i0], steer: 0, rpm: 10000, gear: 5, distance: 0, vy: 0, yawRate: 0 };
  let firstOff = ''; let idx = i0, worst = 0, worstAt = 0; const dt = 1 / 120;
  for (let t = 0; t < 140 && s.distance < P.length - 10; t += dt) {
    // índice mais perto
    for (let k = 0; k < 6; k++) {
      const a = (idx + 1) % n; const d0 = (s.x - P.px[idx]) ** 2 + (s.z - P.pz[idx]) ** 2, d1 = (s.x - P.px[a]) ** 2 + (s.z - P.pz[a]) ** 2;
      if (d1 < d0) idx = a; else break;
    }
    const lat = (s.x - P.px[idx]) * P.lx[idx] + (s.z - P.pz[idx]) * P.lz[idx];
    const over = Math.abs(lat) - (P.hw[idx] + P.kerbWidth);
    if (over > worst) { worst = over; worstAt = idx; }
    if (over > 0 && !firstOff) firstOff = `${Math.round(idx * step)}m v${(s.speed*3.6).toFixed(0)} alvo${(target[idx]*3.6).toFixed(0)} lat${lat.toFixed(1)} hw${P.hw[idx].toFixed(1)}`;
    const look = Math.max(10, s.speed * 0.4); const j = (idx + Math.round(look / step)) % n;
    const desired = Math.atan2(P.px[j] - s.x, P.pz[j] - s.z);
    let e = s.heading - desired; e = Math.atan2(Math.sin(e), Math.cos(e));
    const vt = target[(idx + 2) % n]; const dv = vt - s.speed;
    const input = { steering: Math.max(-1, Math.min(1, e * 5)), throttle: dv > 0 ? Math.min(1, dv / 3) : 0, brake: dv < -0.3 ? Math.min(1, -dv / 2) : 0 };
    s = car.step(s, input, dt, { grip: 1, extraDrag: 0, extraMass: 70 });
  }
  return { signs, worst, worstAt: Math.round(worstAt * step), done: s.distance, firstOff };
}

describe('placas de velocidade das curvas', () => {
  for (const L of LAYOUT_LIST) {
    test(`${L}: na velocidade da placa a curva sai limpa pelo meio da pista (tanque cheio)`, () => {
      const r = signLap(L);
      console.log('PLACAS', L, r.signs.map((s) => s.kmh).join(' '), 'pior saída', r.worst.toFixed(2), 'm em', r.worstAt, r.firstOff, r.signs.map((x) => Math.round(x.apex * 2)).join(','));
      expect(r.signs.length).toBeGreaterThanOrEqual(3);
      expect(r.worst).toBeLessThanOrEqual(0);
    });
  }
  test('o grampo do circuito estilo Mônaco fica perto de 50 km/h (real: ~48 km/h)', () => {
    const { path: P } = buildPath('costa');
    const min = Math.min(...cornerSigns(P.curv, P.step, LP).map((s) => s.kmh));
    expect(min).toBeGreaterThanOrEqual(40); expect(min).toBeLessThanOrEqual(60);
  });
});
