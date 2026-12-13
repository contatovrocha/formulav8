import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Caixas com um material por face (placas, painéis, cavaletes: 5 faces lisas + 1 com a arte)
 * custavam 6 chamadas de desenho cada; ~150 delas davam ~870 chamadas por quadro. Aqui as faces
 * que usam o mesmo material são juntadas num grupo só (a caixa passa a custar 2).
 */
export function collapseMaterialGroups(root: THREE.Object3D): void {
  const cache = new Map<string, { geo: THREE.BufferGeometry; mats: THREE.Material[] }>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !Array.isArray(o.material)) return;
    const mats = o.material as THREE.Material[];
    const g = o.geometry as THREE.BufferGeometry;
    if (!g.groups.length || g.morphAttributes.position) return;
    const uniq: THREE.Material[] = [];
    for (const gr of g.groups) { const m = mats[gr.materialIndex ?? 0]; if (m && !uniq.includes(m)) uniq.push(m); }
    if (uniq.length >= g.groups.length) return;
    const key = g.uuid + ':' + g.groups.map((gr) => uniq.indexOf(mats[gr.materialIndex ?? 0])).join(',');
    let hit = cache.get(key);
    if (!hit) {
      const src = g.index ? g.index.array : null;
      const total = g.groups.reduce((a, gr) => a + gr.count, 0);
      const maxV = g.attributes.position.count;
      const out = maxV > 65535 ? new Uint32Array(total) : new Uint16Array(total);
      const ng = g.clone(); ng.clearGroups();
      let at = 0;
      uniq.forEach((m, ui) => {
        const start = at;
        for (const gr of g.groups) {
          if (mats[gr.materialIndex ?? 0] !== m) continue;
          for (let k = gr.start; k < gr.start + gr.count && k < (src ? src.length : maxV); k++) out[at++] = src ? src[k] : k;
        }
        ng.addGroup(start, at - start, ui);
      });
      ng.setIndex(new THREE.BufferAttribute(out.subarray(0, at), 1));
      hit = { geo: ng, mats: uniq };
      cache.set(key, hit);
    }
    o.geometry = hit.geo;
    // materiais do PRÓPRIO mesh (a geometria é compartilhada; antes todas as placas com a mesma caixa
    // herdavam o material do primeiro mesh e mostravam o mesmo número)
    o.material = uniq.length === 1 ? uniq[0] : [...uniq];
  });
}

/**
 * Peças fixas filhas diretas de `root` com o mesmo material (linhas do grid, borracha das largadas,
 * colunas, torres...) viram uma malha só, já na posição. Cada uma era uma chamada de desenho.
 * Malhas com nome, instanciadas ou com vários materiais ficam como estão (podem ser usadas depois).
 */
export function mergeStaticByMaterial(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<string, THREE.Mesh[]>();
  for (const o of root.children) {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o.name || Array.isArray(o.material)) continue;
    const g = o.geometry as THREE.BufferGeometry;
    if (!g.index || g.morphAttributes.position || !g.attributes.normal || !g.attributes.uv) continue;
    const k = o.material.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '') + o.renderOrder;
    const list = groups.get(k) ?? []; list.push(o); groups.set(k, list);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const m = new THREE.Matrix4();
    const parts = list.map((o) => {
      const c = new THREE.BufferGeometry();
      for (const n of ['position', 'normal', 'uv']) c.setAttribute(n, o.geometry.attributes[n].clone()); // cópia: geometria pode ser compartilhada
      c.setIndex(o.geometry.index);
      return c.applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    });
    const merged = mergeGeometries(parts, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, list[0].material);
    mesh.castShadow = list[0].castShadow; mesh.receiveShadow = list[0].receiveShadow; mesh.renderOrder = list[0].renderOrder;
    for (const o of list) { root.remove(o); o.geometry.dispose(); }
    root.add(mesh);
  }
}
