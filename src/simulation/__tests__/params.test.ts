import { describe, expect, it } from 'vitest';
import exported from '../../../public/models/evo26-params.json';
import { EVO26, surfaceDrag } from '../params';

describe('EVO-26 · parâmetros (fonte única)', () => {
  it('trava de geometria: 5630 = 1229 + 3400 + 1001, pneus 720 mm (365/405), discos 270 mm', () => {
    const g = EVO26.geometry;
    expect(Math.round((g.frontOverhang + g.wheelbase + g.rearOverhang) * 1000)).toBe(5630);
    expect(Math.round(g.totalLength * 1000)).toBe(5630);
    expect([g.tyreDiameter, g.tyreWidthFront, g.tyreWidthRear, g.brakeDisc]).toEqual([0.72, 0.365, 0.405, 0.27]);
  });
  it('grama e brita não freiam o carro parado e freiam menos de 1 g a 300 km/h', () => {
    for (const s of [EVO26.surfaces.grass, EVO26.surfaces.gravel]) {
      expect(surfaceDrag(s, 0)).toBe(0);
      expect(surfaceDrag(s, 300 / 3.6)).toBeLessThan(EVO26.vehicle.gravity);
    }
  });
  it('o JSON do pacote de exportação está igual à fonte (rode npm run params)', () => {
    expect(exported).toEqual(JSON.parse(JSON.stringify(EVO26)));
  });
});
