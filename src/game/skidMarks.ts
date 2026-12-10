/**
 * Marcas de pneu no asfalto: cada roda travada ou patinando deixa uma faixa escura (borracha
 * derretida) que fica na pista. Anel de N trechos reaproveitados, uma malha só (1 draw call).
 */
import * as THREE from 'three';

const N = 1600;

export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly alpha: Float32Array;
  private next = 0;
  private readonly last: (THREE.Vector3 | null)[] = [null, null, null, null];

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 6 * 3);
    this.alpha = new Float32Array(N * 6);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.025, 0.024, 0.022, vA); }',
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /**
   * Roda `i` em `p` (chão), andando na direção `dir` (unitária, no plano). `strength` 0 = sem marca
   * (solta o traço), 1 = travada forte.
   */
  add(i: number, p: THREE.Vector3, dir: THREE.Vector3, width: number, strength: number): void {
    const prev = this.last[i];
    if (strength <= 0) { this.last[i] = null; return; }
    if (!prev) { this.last[i] = p.clone(); return; }
    if (prev.distanceToSquared(p) < 0.25 * 0.25) return;
    if (prev.distanceToSquared(p) > 6 * 6) { prev.copy(p); return; }
    const sx = -dir.z * width / 2, sz = dir.x * width / 2;
    const k = this.next; this.next = (this.next + 1) % N;
    const v = [
      prev.x + sx, prev.y, prev.z + sz, prev.x - sx, prev.y, prev.z - sz, p.x - sx, p.y, p.z - sz,
      prev.x + sx, prev.y, prev.z + sz, p.x - sx, p.y, p.z - sz, p.x + sx, p.y, p.z + sz,
    ];
    this.pos.set(v, k * 18);
    const a = Math.min(0.85, 0.4 + 0.5 * strength);
    this.alpha.fill(a, k * 6, k * 6 + 6);
    const g = this.mesh.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
    prev.copy(p);
  }

  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
