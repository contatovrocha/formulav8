/**
 * Carroceria do EVO-26 modelada no Blender (tools/blender/evo26.py → public/models/*.glb).
 * Carregada uma vez e reaproveitada: o CarModel clona as malhas e troca os materiais pelos
 * dele (pintura da equipe, carbono com trama, discos que brilham, luz de chuva).
 * Enquanto o arquivo não chega (ou se falhar), o CarModel usa a geometria procedural.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface EvoGlb {
  body: THREE.Object3D;
  /** Wheel_FL… (pneu/aro, giram) e Corner_FL… (disco/manga, esterçam) com origem no cubo. */
  wheels: Record<string, THREE.Object3D>;
  corners: Record<string, THREE.Object3D>;
  /** Flaps da aerodinâmica ativa (origem na articulação; giram no eixo x). */
  flaps: Record<string, THREE.Object3D>;
}

const cache: Partial<Record<'full' | 'lod', EvoGlb>> = {};
const pending: Partial<Record<'full' | 'lod', Promise<EvoGlb | null>>> = {};

function prep(root: THREE.Object3D): EvoGlb {
  const out: EvoGlb = { body: new THREE.Group(), wheels: {}, corners: {}, flaps: {} };
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry as THREE.BufferGeometry;
    // uv por projeção em caixa (trama do carbono com ~2 cm de célula em qualquer peça);
    // todas as malhas ficam com uv, que a mesclagem dos rivais exige
    o.updateWorldMatrix(true, false);
    let wheel = false; for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name.startsWith('Wheel_')) wheel = true;
    const pos = g.attributes.position; const nor = g.attributes.normal;
    const uv = new Float32Array(pos.count * 2); const k = 1.0;
    const v = new THREE.Vector3(); const nn = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      nn.fromBufferAttribute(nor, i);
      const ax = Math.abs(nn.x), ay = Math.abs(nn.y), az = Math.abs(nn.z);
      if (wheel) { v.fromBufferAttribute(pos, i); uv[i * 2] = 0.5 + v.z / 0.74; uv[i * 2 + 1] = 0.5 + v.y / 0.74; } // aro: textura centrada no cubo
      else if (ax >= ay && ax >= az) { uv[i * 2] = v.z * k; uv[i * 2 + 1] = v.y * k; }
      else if (ay >= az) { uv[i * 2] = v.x * k; uv[i * 2 + 1] = v.z * k; }
      else { uv[i * 2] = v.x * k; uv[i * 2 + 1] = v.y * k; }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  });
  for (const child of [...root.children]) {
    const n = child.name;
    if (n === 'Body') out.body = child;
    else if (n.startsWith('Wheel_')) out.wheels[n.slice(6)] = child;
    else if (n.startsWith('Corner_')) out.corners[n.slice(7)] = child;
    else if (n.endsWith('Flap')) out.flaps[n] = child;
  }
  return out;
}

export function loadEvoGlb(kind: 'full' | 'lod' = 'full'): Promise<EvoGlb | null> {
  if (cache[kind]) return Promise.resolve(cache[kind]!);
  if (!pending[kind]) {
    const url = `./models/${kind === 'full' ? 'evo26' : 'evo26-lod'}.glb`;
    pending[kind] = new GLTFLoader().loadAsync(url)
      .then((gltf) => (cache[kind] = prep(gltf.scene)))
      .catch((e) => { console.warn('EVO-26 GLB indisponível, usando modelo procedural', e); return null; });
  }
  return pending[kind]!;
}

export function evoGlb(kind: 'full' | 'lod'): EvoGlb | null {
  return cache[kind] ?? null;
}

export function preloadEvo(): Promise<unknown> {
  return Promise.all([loadEvoGlb('full'), loadEvoGlb('lod')]);
}
