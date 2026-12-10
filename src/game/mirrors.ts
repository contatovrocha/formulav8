/**
 * Retrovisores de verdade no carro do jogador: uma câmera atrás de cada lâmina olha para trás
 * (levemente para fora, como o espelho regulado pelo piloto) e renderiza a pista numa textura
 * pequena, que vira a imagem da lâmina. Para não pesar, cada quadro atualiza só um espelho
 * (cada um a ~30 fps), sem refazer o mapa de sombras e com alcance de 160 m. No celular, um espelho a cada 3 quadros.
 */
import * as THREE from 'three';
import { MIRROR, type CarModel } from './CarModel';

export class RearMirrors {
  private readonly rts = new Map<number, THREE.WebGLRenderTarget>();
  private readonly cams = new Map<number, THREE.PerspectiveCamera>();
  private frame = 0;
  private readonly every: number;
  private on = false;
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly car: CarModel, mobile: boolean) {
    this.every = mobile ? 3 : 1;
    if (!car.mirrorGlass.length) return;
    const w = mobile ? 256 : 384;
    for (const sx of [1, -1]) {
      this.rts.set(sx, new THREE.WebGLRenderTarget(w, Math.round(w * MIRROR.h / MIRROR.w), { type: THREE.HalfFloatType, samples: mobile ? 0 : 2 }));
      this.cams.set(sx, new THREE.PerspectiveCamera(15, MIRROR.w / MIRROR.h, 0.05, 160));
    }
  }

  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, active: boolean): void {
    if (!this.rts.size) return;
    if (active !== this.on) {
      this.on = active;
      this.car.setMirrorTextures(active ? (sx) => this.rts.get(sx)!.texture : null);
      if (active) { this.renderSide(renderer, scene, 1); this.renderSide(renderer, scene, -1); }
    }
    if (!active) return;
    const f = this.frame++;
    if (f % this.every) return;
    this.renderSide(renderer, scene, (f / this.every) % 2 === 0 ? 1 : -1);
  }

  private renderSide(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sx: number): void {
    const g = this.car.group;
    g.updateMatrixWorld();
    const cam = this.cams.get(sx)!;
    const M = this.car.mirrorPos;
    cam.position.copy(g.localToWorld(this.tmp.set(sx * M.cx, M.cy, M.zBack - 0.04)));
    cam.up.set(0, 1, 0);
    cam.lookAt(g.localToWorld(this.tmp.set(sx * (M.cx + 1.1), M.cy - 0.55, -9)));
    const prev = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rts.get(sx)!);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    renderer.shadowMap.autoUpdate = shadows;
  }

  /** Imagem viva do espelho (sx = 1: esquerdo do piloto). */
  texture(sx: number): THREE.Texture | null { return this.rts.get(sx)?.texture ?? null; }

  dispose(): void { this.rts.forEach((r) => r.dispose()); }
}
