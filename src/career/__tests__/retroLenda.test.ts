import { describe, expect, it } from 'vitest';
// @ts-expect-error tipos do Node não estão no tsconfig do app
import { existsSync, readFileSync } from 'node:fs';
import { retroLegend } from '../fixes';
import { createWorld, closeSeason, catStandings, type CareerWorld } from '../world';
import { ensureMarket, legendOf } from '../market';

const SAVE = '/mnt/project-files/premio-lenda/save-nuvem-victor.json';

describe('Prêmio Lendário retroativo', () => {
  it.runIf(existsSync(SAVE))('save do Victor: F4 2027 (campeão, 90% dos pontos da equipe) ganha uma vez', () => {
    const w: CareerWorld = JSON.parse(readFileSync(SAVE, 'utf8')).world;
    const money = w.money ?? 0;
    const res = retroLegend(w)!;
    const f4 = res.find((r) => r.year === 2027 && r.cat === 'F4')!;
    console.log(f4);
    expect(f4.won).toBe(true);
    expect(w.rec!.player.awards.some((a) => a.kind === 'lenda' && a.year === 2027)).toBe(true);
    expect(w.money).toBeGreaterThan(money);
    expect(legendOf(w, 'player').length).toBe(1);
    expect(retroLegend(w)).toBeNull(); // uma vez só
  });
  it('carreira nova não ganha nada sem motivo', () => {
    const w = createWorld('fc', 'F4', 5);
    ensureMarket(w);
    const pts = Object.fromEntries(catStandings(w, 'F4').map((s) => [s.id, s.pts]));
    const { world } = closeSeason(w, pts, 'fc');
    world.market!.legendR = undefined;
    const res = retroLegend(world) ?? [];
    expect(res.filter((r) => r.won).length).toBe(0);
  });
});
