import { describe, expect, it } from 'vitest';
import { edgeSteer, facingTrack } from '../trackGuard';

/** Pista no sentido +z (heading 0); carro rodado depois de levar batida. */
describe('carro rodado volta livre para a pista', () => {
  const tan = { x: 0, z: 1 };
  it('no sentido da pista (até ~78°) a assistência de borda vale', () => {
    expect(facingTrack(0, 50, tan)).toBe(true);
    expect(facingTrack(1.2, 20, tan)).toBe(true);
  });
  it('de lado demais, de ré ou andando para trás ela desliga (volante livre)', () => {
    expect(facingTrack(Math.PI, 10, tan)).toBe(false);
    expect(facingTrack(Math.PI / 2, 10, tan)).toBe(false);
    expect(facingTrack(0, -3, tan)).toBe(false);
  });
  it('edgeSteer sozinho trava um lado perto da borda: por isso só vale com o carro no sentido da pista', () => {
    // na borda esquerda, devagar: girar para a esquerda (para fora no referencial da pista) é cortado
    expect(edgeSteer(-1, 5.5, 6.3, 1.6, 0, 0.3)).toBeGreaterThan(-0.2);
  });
});
