import { describe, expect, test } from 'vitest';
import { buildPath, LAYOUT_LIST } from './pathFixture';
import { cornerSteerNeed } from '../../game/InputController';
import { DEFAULT_SETUP, FormulaVehicle, setupCoefficients } from '../FormulaVehicle';
import { DEFAULT_LINE, cornerSpeed } from '../ai/racingLine';
import { projectPath, AIDriver, carProfile, lineCurvature, teamCar } from '../ai/driver';
import { TyreSet } from '../tyres';
import { edgeSteer, trackGuard } from '../trackGuard';
import { brakeAssist, followLine } from '../brakeAssist';
import type { VehicleState } from '../types';

const DT = 1 / 120, KERB = 1.6;
function run(layout: any, mode: 'louco' | 'tarde' | 'ia', assist: boolean, laps = 1) {
  const { path: P } = buildPath(layout);
  const ty = new TyreSet('soft'); ty.wheels.forEach((w) => (w.temp = 100));
  const car = new FormulaVehicle(DEFAULT_SETUP, ty);
  const coef = setupCoefficients(DEFAULT_SETUP);
  const lp = { ...DEFAULT_LINE, mu: coef.mu, downforceK: coef.downforceK };
  const LC = lineCurvature(P); let follow = 0; // o jogo passa a curvatura da linha de corrida (a mesma dos rivais)
  const h0 = Math.atan2(P.tx[0], P.tz[0]);
  let s: VehicleState = { x: P.px[0], z: P.pz[0], heading: h0, speed: 30, steer: 0, rpm: 9000, gear: 3, distance: 0, vy: 0, yawRate: 0 };
  let idx = 0, hits = 0, off = 0, t = 0, dist = 0, cool = 0, maxHit = 0;
  const ai = mode === 'ia' ? new AIDriver(P, carProfile(lineCurvature(P), P.step, teamCar(0), false), teamCar(0), { margin: 0.95, spread: 0 }, () => 0.5) : null;
  while (dist < P.length * laps && t < 400) {
    const q = projectPath(P, s.x, s.z, idx); idx = q.index;
    const v = Math.abs(s.speed);
    let input;
    if (ai) input = ai.driveFor({ ...s }, idx, q.along, q.lateral, DT);
    else {
      const look = Math.max(6, Math.ceil((8 + v * 0.45) / P.step)); let k = 0;
      for (let j = 0; j <= look; j++) { const c = P.curv[(idx + j) % P.n]; if (Math.abs(c) > Math.abs(k)) k = c; }
      const need = cornerSteerNeed(k, v);
      const hp = Math.atan2(P.tx[idx], P.tz[idx]); let he = s.heading - hp; he = Math.atan2(Math.sin(he), Math.cos(he));
      const steer = Math.max(-1, Math.min(1, need + 0.06 * q.lateral + 1.0 * he));
      // louco: acelera tudo, nunca freia; tarde: freia forte só quando já está na curva
      let brake = 0, thr = 1;
      if (mode === 'tarde') { const kc = Math.abs(P.curv[idx]); if (kc > 1 / 150 && v > cornerSpeed(P.curv[idx], lp) * 1.05) { brake = 1; thr = 0; } }
      input = { throttle: thr, brake, steering: steer };
    }
    let over = v / cornerSpeed([-3, -2, -1, 0, 1, 2, 3].map((j) => P.curv[(idx + j + P.n) % P.n]).reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0), DEFAULT_LINE);
    input = { ...input, steering: edgeSteer(input.steering, q.lateral, P.hw[idx], KERB, 0, over) };
    if (assist) {
      follow = followLine(follow, P.line, idx, q.lateral, DT);
      const a = brakeAssist(LC, P.step, idx, q.along - idx * P.step, v, lp, 1, 9.81, { line: P.line, center: P.curv, lat: q.lateral, follow });
      input = { ...input, brake: Math.max(input.brake, a.brake), throttle: Math.min(input.throttle, a.throttleCap) };
    }
    if (input.brake > 0.05) input = { ...input, throttle: 0 };
    const absLat = Math.abs(q.lateral);
    const env = { grip: absLat > P.hw[idx] + KERB + 0.6 ? 0.7 : 1, extraDrag: 0 };
    const prevD = s.distance;
    s = car.step(s, input, DT, env);
    const q2 = projectPath(P, s.x, s.z, idx);
    trackGuard(s, { x: P.lx[q2.index], z: P.lz[q2.index] }, q2.lateral, P.hw[q2.index], KERB, over, DT);
    if (Math.abs(q2.lateral) > P.hw[q2.index] + KERB + 0.6) off += DT;
    const wl = q2.lateral > 0 ? P.wallL[q2.index] : P.wallR[q2.index];
    cool -= DT;
    if (Math.abs(q2.lateral) > wl - 0.9) {
      if (cool <= 0) { hits++; maxHit = Math.max(maxHit, v * 3.6); }
      cool = 1;
      const push = Math.sign(q2.lateral) * (wl - 0.9) - q2.lateral;
      s.x += P.lx[q2.index] * push; s.z += P.lz[q2.index] * push;
      s.heading = Math.atan2(P.tx[q2.index], P.tz[q2.index]); s.speed *= 0.5; s.vy = 0; s.yawRate = 0;
    }
    dist += Math.max(0, s.distance - prevD);
    t += DT;
  }
  return { hits, off: +off.toFixed(1), t: +t.toFixed(1), maxHit: Math.round(maxHit) };
}
// Auxílio de frenagem (16/12): piloto que entra rápido demais nas curvas de rua (pé cravado, nunca freia,
// ou freia só já dentro da curva) com o volante inteligente. Conta batidas no muro em 1 volta.
describe('auxílio de frenagem', () => {
  // costa (rua estreita, 11 batidas sem auxílio): este piloto de teste anda pelo meio e erra o volante na
  // saída; com o auxílio cai pela metade. Nos outros circuitos vai a zero.
  const cut = (L: string) => (L === 'costa' ? 2 : 3);
  test.each(['costa', 'porto', 'lago'])('%s: pé cravado batia no muro; com o auxílio bate bem menos', (L) => {
    const sem = run(L as any, 'louco', false), com = run(L as any, 'louco', true);
    expect(sem.hits).toBeGreaterThanOrEqual(5);
    expect(com.hits).toBeLessThanOrEqual(Math.floor(sem.hits / cut(L)));
  }, 120000);
  test.each(['costa', 'porto', 'lago'])('%s: freando tarde (já dentro da curva) também melhora', (L) => {
    const sem = run(L as any, 'tarde', false), com = run(L as any, 'tarde', true);
    expect(com.hits).toBeLessThanOrEqual(Math.floor(sem.hits / cut(L)));
  }, 120000);
  // 16/12: o auxílio freava antes dos rivais (curva pelo centro da pista a 95%, freada a 72% do máximo)
  // e custava até 5,5% da volta a quem freia certo. Na linha de corrida ele agora usa o limite dos rivais.
  test.each(LAYOUT_LIST)('%s: quem freia certo na linha (piloto virtual) perde < 1% com o auxílio', (L) => {
    const sem = run(L, 'ia', false), com = run(L, 'ia', true);
    expect(com.hits).toBe(0);
    expect(com.t).toBeLessThan(sem.t * 1.01);
  }, 120000);
  test('na reta, longe da curva, o auxílio não faz nada', () => {
    const curv = new Array(500).fill(0); curv[300] = 1 / 40;
    const a = brakeAssist(curv, 2, 0, 0, 80, DEFAULT_LINE);
    expect(a.brake).toBe(0); expect(a.throttleCap).toBe(1);
    // grampo de 40 m (~110 km/h) chegando a 288 km/h: a 200 m ainda acelera, a 120 m tira o pé, a 70 m freia forte
    // (na linha de corrida, no ponto de freada dos rivais: 288 → ~117 km/h em ~70 m)
    expect(brakeAssist(curv, 2, 200, 0, 80, DEFAULT_LINE).brake).toBe(0);
    const ac = brakeAssist(curv, 2, 255, 0, 80, DEFAULT_LINE);
    expect(ac.throttleCap).toBe(1); expect(ac.brake).toBe(0);
    const c = brakeAssist(curv, 2, 260, 0, 80, DEFAULT_LINE);
    expect(c.throttleCap).toBe(0); expect(c.brake).toBe(0);
    const b = brakeAssist(curv, 2, 265, 0, 80, DEFAULT_LINE);
    expect(b.brake).toBeGreaterThan(0.8);
  });
  test('fora da linha de corrida (meio da pista) o auxílio freia antes, com folga', () => {
    const curv = new Array(500).fill(0); curv[300] = 1 / 40;
    const line = new Array(500).fill(-4); // linha por fora; o carro vem pelo meio
    const fora = { line, center: curv, lat: 0, follow: followLine(0, line, 255, 0, 1) };
    expect(fora.follow).toBe(0);
    expect(brakeAssist(curv, 2, 255, 0, 80, DEFAULT_LINE, 1, 9.81, fora).brake).toBeGreaterThan(0.5);
    // seguindo a linha há 2 s: volta ao ponto de freada dos rivais
    let f = 0; for (let t = 0; t < 2; t += 1 / 60) f = followLine(f, line, 255, -4, 1 / 60);
    expect(f).toBeGreaterThan(0.7);
  });
});
