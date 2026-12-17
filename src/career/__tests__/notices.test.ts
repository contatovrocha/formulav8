import { beforeEach, describe, expect, test, vi } from 'vitest';
import { advanceOthers, createWorld, recordPlayerRace, catDrivers } from '../world';
import { ensureMarket } from '../market';
import { ensureFinance } from '../finance';
import { loadNotices, markSeen, pushNotices, raceNotices } from '../notices';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
  key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; },
});

function race(order: string[], grid: string[], fastest: string | null) {
  const w = createWorld('fc', 'F4', 2027);
  ensureMarket(w); ensureFinance(w);
  const o = order.map((id) => ({ id, finished: true }));
  const best = Object.fromEntries(order.map((id, i) => [id, id === fastest ? 80 : 81 + i * 0.1]));
  const rec = recordPlayerRace(w, o, grid, best);
  const adv = advanceOthers(rec.world, 1);
  const pts = { player: order[0] === 'player' ? 50 : 10 };
  return raceNotices({ before: w, after: adv.world, cat: 'F4', round: 0, race: { order: o, grid, fastest }, best, ptsBefore: {}, ptsAfter: pts, prize: rec.prize });
}

describe('avisos de conquistas depois da corrida', () => {
  beforeEach(() => store.clear());
  test('vitória da pole com volta mais rápida: vitória, pole, estrela, volta, troféu do circuito, ganhos', () => {
    const ids = catDrivers(createWorld('fc', 'F4', 2027), 'F4').map((d) => d.id);
    const n = race(['player', ...ids], ['player', ...ids], 'player');
    const kinds = n.map((x) => x.kind);
    for (const k of ['win', 'pole', 'star', 'fastest', 'trophy', 'money'] as const) expect(kinds).toContain(k);
    expect(n.find((x) => x.kind === 'win')!.title).toMatch(/Primeira vitória/);
    expect(n.find((x) => x.kind === 'trophy')!.img).toMatch(/trofeus\/vale\.webp/);
    expect(kinds.at(-1)).toBe('money');
    expect(new Set(n.map((x) => x.id)).size).toBe(n.length);
  });
  test('corrida sem nada de especial não gera aviso (nem só o dinheiro)', () => {
    const ids = catDrivers(createWorld('fc', 'F4', 2027), 'F4').map((d) => d.id);
    const order = [...ids.slice(0, 14), 'player', ...ids.slice(14)];
    const grid = [...ids.slice(0, 13), 'player', ...ids.slice(13)];
    const n = race(order, grid, ids[0]).filter((x) => x.kind !== 'board' && x.kind !== 'fans' && x.kind !== 'scout' && x.kind !== 'sponsor');
    expect(n).toEqual([]);
  });
  test('fila de não vistos: guarda, não duplica e tira o que foi visto', () => {
    pushNotices([{ id: 'a', kind: 'win', title: 'A', text: '' }, { id: 'b', kind: 'pole', title: 'B', text: '' }]);
    pushNotices([{ id: 'a', kind: 'win', title: 'A', text: '' }]);
    expect(loadNotices().map((x) => x.id)).toEqual(['a', 'b']);
    markSeen(['a']);
    expect(loadNotices().map((x) => x.id)).toEqual(['b']);
    markSeen(['b']);
    expect(store.has('formula-career-notices-v1')).toBe(false);
  });
});
