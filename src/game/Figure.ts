import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface FigureLook {
  suit: string;
  accent: string;
  helmet?: string;   // piloto: capacete; mecânico: boné
  mechanic?: boolean;
  sponsor?: import('./brands').BrandId;
}

/**
 * Figura humana low-poly (piloto de macacão ou mecânico), mesclada em poucas malhas.
 * Altura ≈ 1,8 m, pés em y = 0, olhando para +z.
 */
export function makeFigure(look: FigureLook, pose: 'stand' | 'hero' = 'stand'): { group: THREE.Group; dispose: () => void } {
  const suit = new THREE.MeshStandardMaterial({ color: look.suit, roughness: 0.55, metalness: 0.05 });
  const accent = new THREE.MeshStandardMaterial({ color: look.accent, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc89474, roughness: 0.8 });
  const helmetMat = new THREE.MeshPhysicalMaterial({ color: look.helmet ?? look.accent, clearcoat: 1, roughness: 0.2 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x0a0d12, metalness: 0.9, roughness: 0.08 });
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (g: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number], r: [number, number, number] = [0, 0, 0], s: [number, number, number] = [1, 1, 1]) => {
    const o = new THREE.Object3D(); o.position.set(...p); o.rotation.set(...r); o.scale.set(...s); o.updateMatrix();
    const geo = (g.index ? g.toNonIndexed() : g).applyMatrix4(o.matrix);
    if (geo !== g) g.dispose();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal'].includes(k)) geo.deleteAttribute(k);
    if (!parts.has(m)) parts.set(m, []);
    parts.get(m)!.push(geo);
  };
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
  const armOut = pose === 'hero' ? 0.32 : 0.12;

  // pernas e botas
  for (const sx of [1, -1]) {
    put(cap(0.085, 0.72), suit, [sx * 0.11, 0.5, 0], [0, 0, sx * 0.03]);
    put(new THREE.BoxGeometry(0.12, 0.09, 0.26), dark, [sx * 0.115, 0.045, 0.04]);
  }
  // tronco, cinto, faixas
  put(cap(0.19, 0.42), suit, [0, 1.18, 0], [0, 0, 0], [1, 1, 0.68]);
  put(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 16), dark, [0, 0.93, 0], [0, 0, 0], [1, 1, 0.7]);
  put(new THREE.BoxGeometry(0.4, 0.06, 0.27), accent, [0, 1.3, 0]);
  if (!look.mechanic) put(new THREE.BoxGeometry(0.05, 0.42, 0.272), accent, [0.08, 1.18, 0]);
  // braços e luvas
  for (const sx of [1, -1]) {
    put(cap(0.065, 0.5), suit, [sx * (0.27 + armOut * 0.3), 1.12, 0], [0, 0, sx * armOut]);
    put(new THREE.SphereGeometry(0.06, 10, 8), look.mechanic ? dark : accent, [sx * (0.29 + armOut * 0.62), 0.8 + armOut * 0.05, 0]);
  }
  // pescoço e cabeça
  put(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), dark, [0, 1.52, 0]);
  if (look.mechanic) {
    put(new THREE.SphereGeometry(0.11, 16, 12), skin, [0, 1.66, 0], [0, 0, 0], [1, 1.12, 1.05]);
    put(new THREE.SphereGeometry(0.118, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), helmetMat, [0, 1.7, 0]);
    put(new THREE.BoxGeometry(0.2, 0.02, 0.12), helmetMat, [0, 1.71, 0.12]);
    put(new THREE.BoxGeometry(0.03, 0.3, 0.3), accent, [0.2, 1.18, 0]);
  } else {
    put(new THREE.SphereGeometry(0.155, 20, 16), helmetMat, [0, 1.68, 0], [0, 0, 0], [1, 1.05, 1.1]);
    put(new THREE.BoxGeometry(0.22, 0.075, 0.1), visor, [0, 1.7, 0.12]);
    put(new THREE.BoxGeometry(0.32, 0.03, 0.2), accent, [0, 1.76, -0.03]);
  }

  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  for (const [m, list] of parts) {
    const g = mergeGeometries(list, false)!; list.forEach((x) => x.dispose());
    geos.push(g);
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  }
  const mats = [suit, accent, dark, skin, helmetMat, visor];
  return { group, dispose: () => { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); } };
}
