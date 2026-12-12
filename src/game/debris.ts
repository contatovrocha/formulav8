/**
 * Detritos de batida: peça que quebra (asa, retrovisor) sai do carro com a velocidade dele mais o
 * impulso do choque, gira, quica (e = 0,3, atrito no asfalto) e fica na pista. Quem passa por
 * cima leva DEBRIS_WING_STRIKE e pode furar o pneu. Como nos fiscais de pista: no máximo 4 pedaços
 * na pista ao mesmo tempo (o mais antigo some) e cada um some 4,5 s depois de tocar o asfalto.
 */
import * as THREE from 'three';

interface Piece { obj: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; ground: number; rest: boolean; age: number; hits: number; landed: number; scale: THREE.Vector3 }

/** Tempo no chão até os fiscais tirarem o pedaço (s) e quanto dura o sumiço (s). */
export const DEBRIS_LIFE = 4.5;
const FADE = 0.5;

export class Debris {
  readonly group = new THREE.Group();
  private readonly pieces: Piece[] = [];
  constructor(private readonly max = 4) { this.group.name = 'debris'; }

  /** `obj` já no mundo; `v` em m/s; `ground` = altura do asfalto ali. */
  add(obj: THREE.Object3D, v: THREE.Vector3, ground: number): void {
    const w = new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
    obj.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.frustumCulled = false; } });
    this.group.add(obj);
    this.pieces.push({ obj, v: v.clone(), w, ground, rest: false, age: 0, hits: 0, landed: -1, scale: obj.scale.clone() });
    // pool fixo: chegando o 5º, o mais antigo começa a sumir já
    for (let i = 0; i < this.pieces.length - this.max; i++) { const p = this.pieces[i]; if (p.landed < 0 || p.landed < DEBRIS_LIFE - FADE) p.landed = DEBRIS_LIFE - FADE; }
  }

  update(dt: number): void {
    for (const p of this.pieces) {
      p.age += dt;
      if (p.landed >= 0) {
        p.landed += dt;
        const k = Math.max(0, Math.min(1, (DEBRIS_LIFE - p.landed) / FADE));
        p.obj.scale.copy(p.scale).multiplyScalar(k); // fiscal recolhe: encolhe até sumir
      }
      if (p.rest) continue;
      p.v.y -= 9.81 * dt;
      p.obj.position.addScaledVector(p.v, dt);
      p.obj.rotation.x += p.w.x * dt; p.obj.rotation.y += p.w.y * dt; p.obj.rotation.z += p.w.z * dt;
      if (p.obj.position.y < p.ground + 0.03) {
        p.obj.position.y = p.ground + 0.03;
        if (p.landed < 0) p.landed = 0;
        if (p.v.y < 0) p.v.y = -p.v.y * 0.3;
        const f = Math.exp(-dt * 6); // arrasta no asfalto (μ ≈ 0,6)
        p.v.x *= f; p.v.z *= f; p.w.multiplyScalar(Math.exp(-dt * 5));
        if (Math.abs(p.v.y) < 0.4 && Math.hypot(p.v.x, p.v.z) < 0.3) { p.rest = true; p.obj.rotation.x = Math.round(p.obj.rotation.x / Math.PI) * Math.PI; p.obj.rotation.z = Math.round(p.obj.rotation.z / Math.PI) * Math.PI; }
      }
    }
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      if (p.landed >= DEBRIS_LIFE) { this.group.remove(p.obj); this.pieces.splice(i, 1); }
    }
  }

  /** Carro passando por cima (x, z, raio): devolve a peça atropelada e a chuta para frente. */
  runOver(x: number, z: number, vx: number, vz: number, radius = 1.1): boolean {
    for (const p of this.pieces) {
      if (p.hits > 2 || p.age < 0.4 || p.landed > DEBRIS_LIFE - FADE) continue;
      const dx = p.obj.position.x - x, dz = p.obj.position.z - z;
      if (dx * dx + dz * dz > radius * radius) continue;
      p.hits++; p.rest = false;
      p.v.set(vx * 0.6 + (Math.random() - 0.5) * 4, 2 + Math.random() * 3, vz * 0.6 + (Math.random() - 0.5) * 4);
      p.w.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
      return true;
    }
    return false;
  }

  get count(): number { return this.pieces.length; }

  dispose(): void { this.group.clear(); this.pieces.length = 0; }
}
