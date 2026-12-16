import { describe, it, expect } from 'vitest';
import { rollPitStop, crewFrom, basePitAvg } from '../pitCrew';
import { rng } from '../../career/world';

describe('pit stop real', () => {
  it('parada limpa fica perto da média da equipe e a melhor equipe é mais rápida', () => {
    const stats = (avg: number) => {
      const r = rng(7); const c = crewFrom(avg); const t: number[] = []; let err = 0;
      for (let i = 0; i < 2000; i++) { const p = rollPitStop(c, { r }); t.push(p.tyres); if (p.issues.length) err++; }
      t.sort((a, b) => a - b);
      return { med: t[1000], min: t[0], max: t[1999], err: err / 2000 };
    };
    const top = stats(2.4), back = stats(3.2);
    expect(top.med).toBeGreaterThan(2.25); expect(top.med).toBeLessThan(2.6);
    expect(back.med).toBeGreaterThan(3.0); expect(back.med).toBeLessThan(3.45);
    expect(top.min).toBeGreaterThan(1.8);
    expect(top.err).toBeLessThan(back.err);
    expect(back.err).toBeLessThan(0.2);
  });
  it('troca de bico soma segundos e a ordem dos tempos de cada roda é coerente', () => {
    const p = rollPitStop(crewFrom(2.6), { nose: true, r: rng(3) });
    expect(p.total).toBeGreaterThan(7); expect(p.total).toBeLessThan(12);
    for (const w of p.wheels) expect(w.gunOn < w.nutOff && w.nutOff < w.off && w.off < w.on && w.on < w.nutOn && w.nutOn < w.done).toBe(true);
  });
  it('média base pelo carro', () => { expect(basePitAvg(100)).toBeCloseTo(2.35); expect(basePitAvg(60)).toBeCloseTo(3.3); });
});

import { createWorld, advanceOthers, teamPitAvg, seasonPitAvg } from '../../career/world';
describe('pit stop na temporada', () => {
  it('cada equipe tem paradas registradas e a fase muda etapa a etapa', () => {
    let w = createWorld('fc', 'F4', 9);
    const before = teamPitAvg(w, 'F1', Object.keys(w.cats.F1.cars)[0]);
    for (let k = 1; k <= 4; k++) w = advanceOthers(w, k).world;
    const slots = Object.keys(w.cats.F1.cars);
    const crews = slots.map((s) => w.pitCrew![`F1:${s}`]);
    expect(crews.every((c) => c.n > 0)).toBe(true);
    expect(new Set(crews.map((c) => c.form.toFixed(3))).size).toBeGreaterThan(3);
    const avgs = slots.map((s) => seasonPitAvg(w, 'F1', s));
    expect(Math.min(...avgs)).toBeGreaterThan(2.0); expect(Math.max(...avgs)).toBeLessThan(4.2);
    expect(teamPitAvg(w, 'F1', slots[0])).not.toBe(before);
  });
});
