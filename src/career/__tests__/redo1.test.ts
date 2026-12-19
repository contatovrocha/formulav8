import { expect, test } from 'vitest';
import { applyRace, type Championship } from '../weekend';
import { advanceOthers, createWorld, recordPlayerRace, catDrivers } from '../world';
import { needsRedoFirstRace, redoFirstRace } from '../fixes';

test('apaga a corrida da etapa 1 e mantém o grid da classificação', () => {
  const w0 = createWorld('v8' as never);
  const ids = ['player', ...catDrivers(w0, w0.playerCat).map((d: { id: string }) => d.id).filter((id: string) => id !== 'player')].slice(0, 22);
  const grid = [...ids.slice(1, 21), 'player', ...ids.slice(21)];
  const order = [...grid].reverse().map((id) => ({ id, finished: true }));
  const c0: Championship = { team: 'v8', round: 0, points: {}, quali: { round: 0, result: { kind: 'quali', rows: grid.map((id) => ({ id, time: 80, gap: 0, laps: 2, best: 80 })) } } };
  const c1 = { ...applyRace(c0, order, grid, null), updated: Date.parse('2026-12-16T02:00:00Z') };
  const rec = recordPlayerRace(w0, order, grid, {});
  const w1 = advanceOthers(rec.world, 1).world;
  expect(needsRedoFirstRace(c1)).toBe(true);
  const r = redoFirstRace(c1, w1);
  expect(r.champ.round).toBe(0);
  expect(r.champ.quali?.result.rows.map((x) => x.id)).toEqual(grid);
  expect(r.champ.quali?.result.rows.findIndex((x) => x.id === 'player')).toBe(20);
  expect(r.champ.points).toEqual({});
  expect(r.world!.cats[r.world!.playerCat].done).toBe(0);
  expect(r.world!.money).toBe(w0.money ?? r.world!.money);
  expect(needsRedoFirstRace(r.champ)).toBe(false);
  expect(needsRedoFirstRace({ ...applyRace(r.champ, order, grid, null), updated: Date.parse('2026-12-16T02:00:00Z') })).toBe(false);
});

test('temporada nova: a 1ª corrida que acabou de terminar (campeonato sem updated) não é apagada', () => {
  const w0 = createWorld('v8' as never);
  const ids = ['player', ...catDrivers(w0, w0.playerCat).map((d: { id: string }) => d.id).filter((id: string) => id !== 'player')].slice(0, 22);
  const order = ids.map((id) => ({ id, finished: true }));
  const c0: Championship = { team: 'v8', round: 0, points: {}, quali: null, history: [], races: [] };
  expect(needsRedoFirstRace(applyRace(c0, order, ids, null))).toBe(false);
});
