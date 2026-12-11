import * as THREE from 'three';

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
    o.material = hit.mats.length === 1 ? hit.mats[0] : [...hit.mats];
  });
}
