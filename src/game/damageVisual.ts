/**
 * Dano visível por peça (asas, retrovisores, rodas), igual nos 22 carros.
 *
 * - Carro completo (CarModel): a carroceria do GLB é dividida por região em peças próprias
 *   (Group com pivô na fixação), que entortam, giram ou se soltam conforme o nível de dano.
 * - Rivais mesclados (bakedCar): as peças continuam na malha mesclada, mas cada uma guarda a faixa
 *   de vértices; o dano transforma só aquela faixa (cópia da geometria só no carro batido), sem
 *   nenhuma chamada de desenho a mais.
 * Peça que quebra devolve um pedaço de malha (no referencial do carro) para virar detrito na pista.
 */
import * as THREE from 'three';
import type { CarDamage, Corner, Part } from '../simulation/damage';

export type VisualPart = 'wingFL' | 'wingFR' | 'wingR' | 'mirrorL' | 'mirrorR' | 'wheelFL' | 'wheelFR' | 'wheelRL' | 'wheelRR';

/** Pivôs (m, referencial do carro: x esquerda, y cima, z frente): onde a peça está presa. */
export const PIVOTS: Record<VisualPart, [number, number, number]> = {
  wingFL: [0.24, 0.16, 2.45], wingFR: [-0.24, 0.16, 2.45],
  wingR: [0, 0.6, -2.42],
  mirrorL: [0.42, 0.68, 0.55], mirrorR: [-0.42, 0.68, 0.55],
  wheelFL: [0.8, 0.36, 1.7], wheelFR: [-0.8, 0.36, 1.7], wheelRL: [0.775, 0.36, -1.7], wheelRR: [-0.775, 0.36, -1.7],
};

/** Região da carroceria que pertence a cada peça (pelo centro do triângulo). */
export function bodyPartAt(x: number, y: number, z: number): VisualPart | null {
  if (z > 2.12 && y < 0.46 && Math.abs(x) > 0.24) return x > 0 ? 'wingFL' : 'wingFR';
  if (z < -2.1 && y > 0.5) return 'wingR';
  return null;
}

const splitCache = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();

/** Divide o índice de uma geometria por peça (atributos compartilhados: nada é copiado). */
function splitGeometry(g: THREE.BufferGeometry, m: THREE.Matrix4, forced?: (x: number) => VisualPart): Map<string, THREE.BufferGeometry> {
  let hit = splitCache.get(g);
  if (hit) return hit;
  hit = new Map();
  const pos = g.attributes.position; const idx = g.index;
  const tri = idx ? idx.count / 3 : pos.count / 3;
  const at = (k: number) => (idx ? idx.getX(k) : k);
  const lists = new Map<string, number[]>();
  const v = new THREE.Vector3(); const c = new THREE.Vector3();
  for (let t = 0; t < tri; t++) {
    c.set(0, 0, 0);
    for (let j = 0; j < 3; j++) c.add(v.fromBufferAttribute(pos, at(t * 3 + j)));
    c.multiplyScalar(1 / 3).applyMatrix4(m);
    const part = forced ? forced(c.x) : bodyPartAt(c.x, c.y, c.z);
    const key = part ?? 'main';
    let l = lists.get(key); if (!l) lists.set(key, (l = []));
    l.push(at(t * 3), at(t * 3 + 1), at(t * 3 + 2));
  }
  if (lists.size === 1 && lists.has('main')) { splitCache.set(g, hit); return hit; }
  for (const [key, l] of lists) {
    const s = new THREE.BufferGeometry();
    for (const name of Object.keys(g.attributes)) s.setAttribute(name, g.attributes[name]);
    s.setIndex(l); s.computeBoundingSphere();
    hit.set(key, s);
  }
  splitCache.set(g, hit);
  return hit;
}

/**
 * Separa as peças danificáveis de um nó do GLB já clonado (Body, FrontFlap, RearFlap). As
 * malhas originais ficam só com o resto; as peças vão para grupos com pivô, filhos de `car`.
 */
export function splitDamageParts(node: THREE.Object3D, car: THREE.Object3D, parts: Map<VisualPart, THREE.Group>, forced?: (x: number) => VisualPart, pivot?: [number, number, number]): void {
  node.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4(); // nó ainda solto: matrixWorld = referencial do carro
  const meshes: THREE.Mesh[] = [];
  node.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  for (const o of meshes) {
    const m = o.matrixWorld.clone().premultiply(rootInv);
    const split = splitGeometry(o.geometry as THREE.BufferGeometry, m, forced);
    if (split.size === 0) continue;
    const main = split.get('main');
    if (main) { o.geometry = main; o.userData.shared = true; }
    else { o.visible = false; o.userData.dmgEmpty = true; } // toda a malha virou peça: a original some
    for (const [key, g] of split) {
      if (key === 'main') continue;
      const part = key as VisualPart;
      let grp = parts.get(part);
      if (!grp) {
        grp = new THREE.Group(); grp.name = 'dmg:' + part; grp.position.set(...(pivot ?? PIVOTS[part]));
        grp.userData.dmgPart = part; grp.userData.base = grp.position.clone();
        parts.set(part, grp); car.add(grp);
      }
      const pm = new THREE.Mesh(g, o.material);
      pm.castShadow = o.castShadow; pm.receiveShadow = o.receiveShadow; pm.userData.shared = true;
      const pv = pivot ?? PIVOTS[part];
      new THREE.Matrix4().makeTranslation(-pv[0], -pv[1], -pv[2]).multiply(m)
        .decompose(pm.position, pm.quaternion, pm.scale);
      grp.add(pm);
    }
  }
}

/** Pose de cada peça para um nível de dano (rotação em torno do pivô, deslocamento, escala). */
export interface PartPose { rx: number; ry: number; rz: number; dy: number; sy: number; gone: boolean }

const PART_OF: Record<VisualPart, Part | null> = {
  wingFL: 'wingFL', wingFR: 'wingFR', wingR: 'wingR', mirrorL: 'mirrorL', mirrorR: 'mirrorR',
  wheelFL: 'suspFL', wheelFR: 'suspFR', wheelRL: 'suspRL', wheelRR: 'suspRR',
};

export function partPose(p: VisualPart, d: CarDamage): PartPose {
  const l = Math.min(1, d.level[PART_OF[p]!]);
  const pose: PartPose = { rx: 0, ry: 0, rz: 0, dy: 0, sy: 1, gone: false };
  const sx = p.endsWith('L') ? 1 : -1;
  if (p === 'wingFL' || p === 'wingFR') {
    if (l >= 1) pose.gone = true;
    else { pose.rz = -sx * 0.32 * l; pose.rx = 0.14 * l; pose.dy = -0.03 * l; }
  } else if (p === 'wingR') {
    if (l >= 1) pose.gone = true;
    else { pose.rx = -0.4 * l; pose.rz = 0.12 * l; }
  } else if (p === 'mirrorL' || p === 'mirrorR') {
    if (l >= 1) pose.gone = true; else pose.rz = -sx * 0.5 * l;
  } else {
    const corner = p.slice(5) as Corner;
    const press = d.pressure[corner];
    // suspensão torta: cambagem (topo para dentro); quebrada: roda pendurada
    pose.rz = l >= 1 ? sx * 0.55 : sx * 0.16 * l;
    pose.dy = (l >= 1 ? -0.1 : 0) - 0.05 * (1 - press);
    pose.sy = 0.86 + 0.14 * press; // pneu murcho achata
  }
  return pose;
}

const ALL: VisualPart[] = ['wingFL', 'wingFR', 'wingR', 'mirrorL', 'mirrorR', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'];

/** Aplica o dano num carro completo (peças como objetos). `onBreak` recebe a peça que soltou. */
export class GroupDamageLook {
  private gone = new Set<VisualPart>();
  constructor(private readonly parts: Map<VisualPart, THREE.Object3D>) {
    for (const o of parts.values()) {
      o.userData.base ??= o.position.clone();
      o.userData.baseRot ??= o.rotation.clone();
      o.userData.baseScale ??= o.scale.clone();
    }
  }

  apply(d: CarDamage, onBreak?: (p: VisualPart, debris: THREE.Object3D) => void): void {
    for (const p of ALL) {
      const o = this.parts.get(p); if (!o) continue;
      const pose = partPose(p, d);
      const base = o.userData.base as THREE.Vector3; const br = o.userData.baseRot as THREE.Euler; const bs = o.userData.baseScale as THREE.Vector3;
      if (pose.gone) {
        if (!this.gone.has(p)) {
          this.gone.add(p);
          if (onBreak) onBreak(p, o.clone(true)); // no referencial do carro (quem recebe aplica a pose do carro)
        }
        o.visible = false; continue;
      }
      o.visible = true;
      o.position.set(base.x, base.y + pose.dy, base.z);
      if (o.userData.y0 !== undefined) o.userData.y0 = base.y + pose.dy; // CarModel.setRoadFeel sacode a roda em torno de y0
      // rodas dianteiras: rotation.y é o esterço (CarModel.update); só mexe em x e z
      if (p.startsWith('wheel')) { o.rotation.z = br.z + pose.rz; }
      else o.rotation.set(br.x + pose.rx, br.y + pose.ry, br.z + pose.rz);
      o.scale.set(bs.x, bs.y * pose.sy, bs.z);
    }
  }

  reset(): void {
    this.gone.clear();
    for (const o of this.parts.values()) {
      o.visible = true; o.position.copy(o.userData.base); o.rotation.copy(o.userData.baseRot); o.scale.copy(o.userData.baseScale);
    }
  }
}

/** Faixa de vértices de uma peça dentro de uma geometria mesclada. */
export interface BakedRange { mesh: number; part: VisualPart; start: number; count: number }

/** Aplica o dano num rival mesclado, transformando só a faixa de vértices de cada peça. */
export class BakedDamageLook {
  private originals = new Map<number, { pos: Float32Array; nor: Float32Array | null }>();
  private gone = new Set<VisualPart>();
  private last = new Map<VisualPart, string>();
  constructor(private readonly meshes: THREE.Mesh[], private readonly ranges: BakedRange[]) {}

  private own(i: number): { pos: Float32Array; nor: Float32Array | null } {
    let o = this.originals.get(i);
    if (!o) {
      // cópia na primeira batida: a geometria mesclada é compartilhada por todos os rivais
      const g = this.meshes[i].geometry.clone();
      this.meshes[i].geometry = g; this.meshes[i].userData.ownGeo = true;
      o = { pos: (g.attributes.position.array as Float32Array).slice(), nor: g.attributes.normal ? (g.attributes.normal.array as Float32Array).slice() : null };
      this.originals.set(i, o);
    }
    return o;
  }

  apply(d: CarDamage, onBreak?: (p: VisualPart, debris: THREE.Object3D) => void): void {
    const m = new THREE.Matrix4(); const nm = new THREE.Matrix3(); const v = new THREE.Vector3();
    for (const p of ALL) {
      const pose = partPose(p, d);
      const key = `${pose.rx.toFixed(3)},${pose.rz.toFixed(3)},${pose.dy.toFixed(3)},${pose.sy.toFixed(3)},${pose.gone}`;
      if ((this.last.get(p) ?? '0.000,0.000,0.000,1.000,false') === key) continue;
      this.last.set(p, key);
      const rs = this.ranges.filter((r) => r.part === p);
      if (!rs.length) continue;
      if (pose.gone && !this.gone.has(p)) { this.gone.add(p); if (onBreak) onBreak(p, this.debris(p)); }
      const pv = PIVOTS[p];
      m.makeTranslation(pv[0], pv[1] + pose.dy, pv[2])
        .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pose.rx, pose.ry, pose.rz)))
        .multiply(new THREE.Matrix4().makeScale(1, pose.sy, 1))
        .multiply(new THREE.Matrix4().makeTranslation(-pv[0], -pv[1], -pv[2]));
      nm.getNormalMatrix(m);
      for (const r of rs) {
        const o = this.own(r.mesh);
        const g = this.meshes[r.mesh].geometry;
        const pos = g.attributes.position as THREE.BufferAttribute; const nor = g.attributes.normal as THREE.BufferAttribute | undefined;
        for (let k = r.start; k < r.start + r.count; k++) {
          if (pose.gone) { pos.setXYZ(k, pv[0], pv[1], pv[2]); continue; } // triângulos degenerados: some
          v.set(o.pos[k * 3], o.pos[k * 3 + 1], o.pos[k * 3 + 2]).applyMatrix4(m); pos.setXYZ(k, v.x, v.y, v.z);
          if (nor && o.nor) { v.set(o.nor[k * 3], o.nor[k * 3 + 1], o.nor[k * 3 + 2]).applyMatrix3(nm).normalize(); nor.setXYZ(k, v.x, v.y, v.z); }
        }
        pos.needsUpdate = true; if (nor) nor.needsUpdate = true;
        g.computeBoundingSphere();
      }
    }
  }

  /** Pedaço de malha da peça (posições originais), para virar detrito. */
  private debris(p: VisualPart): THREE.Object3D {
    const grp = new THREE.Group();
    for (const r of this.ranges.filter((x) => x.part === p)) {
      const src = this.own(r.mesh);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(src.pos.slice(r.start * 3, (r.start + r.count) * 3), 3));
      if (src.nor) g.setAttribute('normal', new THREE.BufferAttribute(src.nor.slice(r.start * 3, (r.start + r.count) * 3), 3));
      const index = this.meshes[r.mesh].geometry.index;
      if (index) {
        // malha indexada: só os triângulos da peça, com os índices rebaixados para o pedaço
        const ix: number[] = []; const a = index.array; const end = r.start + r.count;
        for (let k = 0; k + 2 < a.length; k += 3) if (a[k] >= r.start && a[k] < end && a[k + 1] >= r.start && a[k + 1] < end && a[k + 2] >= r.start && a[k + 2] < end) ix.push(a[k] - r.start, a[k + 1] - r.start, a[k + 2] - r.start);
        g.setIndex(ix);
      }
      const mesh = new THREE.Mesh(g, this.meshes[r.mesh].material); mesh.castShadow = true;
      grp.add(mesh);
    }
    return grp;
  }

  reset(): void {
    for (const [i, o] of this.originals) {
      const g = this.meshes[i].geometry;
      (g.attributes.position.array as Float32Array).set(o.pos); g.attributes.position.needsUpdate = true;
      if (o.nor && g.attributes.normal) { (g.attributes.normal.array as Float32Array).set(o.nor); g.attributes.normal.needsUpdate = true; }
    }
    this.gone.clear(); this.last.clear();
  }

  dispose(): void { for (const m of this.meshes) if (m.userData.ownGeo) m.geometry.dispose(); }
}

/** Peça danificável à qual um objeto pertence (subindo pelos pais). */
export function partOf(o: THREE.Object3D, stop: THREE.Object3D): VisualPart | null {
  for (let p: THREE.Object3D | null = o; p && p !== stop; p = p.parent) if (p.userData.dmgPart) return p.userData.dmgPart as VisualPart;
  return null;
}
