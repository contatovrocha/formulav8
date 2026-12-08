import { describe, expect, it } from 'vitest';
import { LapTimer } from '../track/LapTimer';

function drive(timer: LapTimer, from: number, to: number, seconds: number, t0: number, skip?: [number, number], offTrackAt?: number) {
  const steps = 2000; const dt = seconds / steps; const events = [];
  for (let i = 0; i <= steps; i++) {
    let p = from + ((to - from) * i) / steps;
    if (skip && p > skip[0] && p < skip[1]) continue;
    const off = offTrackAt !== undefined && Math.abs(p - offTrackAt) < 0.01;
    p = ((p % 1) + 1) % 1;
    events.push(...timer.update(p, t0 + i * dt, off, dt));
  }
  return events;
}

describe('LapTimer', () => {
  it('registra volta válida com 3 setores', () => {
    const t = new LapTimer(24);
    drive(t, -0.05, 0.001, 1, 0);
    const ev = drive(t, 0.001, 1.002, 90, 1);
    const lap = ev.find((e) => e.type === 'lap');
    expect(lap && lap.type === 'lap' && lap.valid).toBe(true);
    expect(lap && lap.type === 'lap' && Math.round(lap.lapTime)).toBe(90);
    expect(ev.filter((e) => e.type === 'sector')).toHaveLength(3);
    expect(t.bestLap).not.toBeNull();
  });

  it('invalida volta que pula checkpoint (corte)', () => {
    const t = new LapTimer(24);
    drive(t, -0.05, 0.001, 1, 0);
    const ev = drive(t, 0.001, 1.002, 80, 1, [0.4, 0.46]);
    const lap = ev.find((e) => e.type === 'lap');
    expect(lap && lap.type === 'lap' && lap.valid).toBe(false);
    expect(t.bestLap).toBeNull();
  });

  it('invalida volta fora dos limites de pista por mais de 1 s', () => {
    const t = new LapTimer(24, 1);
    drive(t, -0.05, 0.001, 1, 0);
    const ev = drive(t, 0.001, 1.002, 400, 1, undefined, 0.5);
    const lap = ev.find((e) => e.type === 'lap');
    expect(lap && lap.type === 'lap' && lap.invalidReason).toBe('track-limits');
  });
});
