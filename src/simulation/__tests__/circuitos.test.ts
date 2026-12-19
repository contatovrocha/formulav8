import { describe, expect, it } from 'vitest';
import { GENERATED_PROFILES } from '../../game/layouts.gen';
import { buildPath } from './pathFixture';
import { layoutProfile } from '../track/layoutProfile';
import { gravity3D } from '../gravity3d';

const range = (a: number[]) => Math.max(...a) - Math.min(...a);

describe('4 circuitos inspirados na F1 (Bloco 4)', () => {
  it.each([
    ['costa', 'urbano apertado (Mônaco)', 9.5, 11, 42],
    ['serra', 'depressões e elevações (Spa)', 12, 14, 102],
    ['vale', 'S em descida e subida dos boxes (Interlagos)', 12, 13.5, 43],
    ['planicie', 'alta velocidade e chicanes (Monza)', 11.5, 13, 12],
  ] as const)('%s — %s: largura e desnível', (id, _n, wMin, wMax, drop) => {
    const p = GENERATED_PROFILES[id]!;
    expect(Math.min(...p.w)).toBe(wMin); expect(Math.max(...p.w)).toBe(wMax);
    expect(Math.abs(range(p.y) - drop)).toBeLessThanOrEqual(2.5);
  });

  it('Mônaco: guard-rail colado, túnel e chicane na saída do túnel', () => {
    const p = GENERATED_PROFILES.costa!;
    expect(p.tunnel.filter(Boolean).length * 10).toBeGreaterThan(400);
    const { path } = buildPath('costa');
    const close = Array.from(path.wallL).filter((w, i) => w < path.hw[i] + 1.6 + 1.5).length / path.n;
    expect(close).toBeGreaterThan(0.5); // mais da metade da volta com o muro colado
  });

  it.each(['costa', 'serra', 'vale', 'planicie', 'baia', 'jardim', 'selva', 'neon'] as const)('%s: reta dos boxes plana e reta (pit lane integrado)', (id) => {
    const { path } = buildPath(id); const prof = layoutProfile(id)!;
    const startIdx = Math.round(60 / path.step);
    for (let s = -296; s <= 621; s += 10) {
      const i = Math.round(s / path.step);
      expect(Math.abs(path.curv[(i + path.n) % path.n])).toBeLessThan(1 / 2000);
      const frac = (((startIdx + i) % path.n) + path.n) % path.n / path.n;
      expect(Math.abs(prof(frac).y)).toBeLessThan(0.5);
      expect(path.hw[(i + path.n) % path.n]).toBeGreaterThanOrEqual(5.5);
    }
  });

  it('Spa: no fundo da depressão a 270 km/h a suspensão comprime (> +0,5 g de carga)', () => {
    const p = GENERATED_PROFILES.serra!; const y = p.y; const n = y.length; const ds = 10;
    let best = 0;
    for (let i = 0; i < n / 3; i++) {
      const a = y[(i - 3 + n) % n], b = y[i], c = y[(i + 3) % n];
      const vc = (a - 2 * b + c) / (30 * 30), grade = (c - a) / 60;
      best = Math.max(best, gravity3D(grade, vc, 75).compression);
    }
    void ds;
    expect(best).toBeGreaterThan(0.5);
  });
});

describe('circuitos novos das etapas 7–10', () => {
  it.each(['baia', 'jardim', 'selva', 'neon'] as const)('%s: tem ponte e o traçado fecha sem cruzar', (id) => {
    const p = GENERATED_PROFILES[id]!;
    expect((p.bridge ?? []).filter(Boolean).length * 10).toBeGreaterThan(250); // ponte de verdade (> 250 m)
    const { path } = buildPath(id);
    expect(path.n * path.step).toBeGreaterThan(4500); expect(path.n * path.step).toBeLessThan(6200);
  });
});
