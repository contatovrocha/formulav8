/**
 * Carroceria do EVO-26 modelada no Blender (tools/blender/evo26.py → public/models/*.glb).
 * Carregada uma vez e reaproveitada: o CarModel clona as malhas e troca os materiais pelos
 * dele (pintura da equipe, carbono com trama, discos que brilham, luz de chuva).
 * Enquanto o arquivo não chega (ou se falhar), o CarModel usa a geometria procedural.
 */
import { gltfLoader } from './gltf';
import { loadTyres } from './tyreVisual';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

export interface EvoGlb {
  body: THREE.Object3D;
  /** Wheel_FL… (pneu/aro, giram) e Corner_FL… (disco/manga, esterçam) com origem no cubo. */
  wheels: Record<string, THREE.Object3D>;
  corners: Record<string, THREE.Object3D>;
  /** Flaps da aerodinâmica ativa (origem na articulação; giram no eixo x). */
  flaps: Record<string, THREE.Object3D>;
  /** Pontos medidos na carroceria pelo Blender (carros das equipes): adesivos, números, retrovisor. */
  anchors?: CarAnchors;
}

export interface CarAnchors {
  podDecal: [number, number, number];
  wingDecal: [number, number, number];
  noseNumber: [number, number, number];
  sideNumber: [number, number, number];
  mirror: [number, number, number];
}

const cache: Partial<Record<'full' | 'lod', EvoGlb>> = {};
const pending: Partial<Record<'full' | 'lod', Promise<EvoGlb | null>>> = {};

/**
 * Tira o Halo da pintura da carroceria (versão completa): o CarModel monta um Halo novo com seção
 * aerodinâmica, pilar em lâmina e pés de titânio (cockpitGeo.ts). Critério por triângulo, na região
 * do arco (pernas em |x| 0,26–0,37, topo acima de 0,8 m, pilar no eixo), testado no evo26.glb.
 */
function stripHalo(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.attributes.position; const idx = g.index;
  if (!idx) return g;
  const inHalo = (i: number) => {
    const x = Math.abs(pos.getX(i)), y = pos.getY(i), z = pos.getZ(i);
    const leg = y > 0.56 && z > -0.26 && z < 0.14 && x > 0.26 && x < 0.37;
    const top = y > 0.8 && z >= 0 && z < 0.56 && x < 0.37 && (x > 0.12 || z > 0.1);
    const pylon = y > 0.6 && z > 0.42 && z < 0.9 && x < 0.02;
    return leg || top || pylon;
  };
  const keep: number[] = [];
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    if (!(inHalo(a) && inHalo(b) && inHalo(c))) keep.push(a, b, c);
  }
  const out = g.clone(); out.setIndex(keep);
  return out;
}

function prep(root: THREE.Object3D, full = false, team = false): EvoGlb {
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
    if (full && !team && (o.material as THREE.Material).name === 'paint' && o.parent?.name === 'Body') o.geometry = stripHalo(g);
  });
  for (const child of [...root.children]) {
    const n = child.name;
    if (n === 'Body') {
      out.body = child;
      // carros das equipes: Halo em nó próprio; no modelo completo o CarModel monta o dele
      const halo = child.getObjectByName('Halo');
      if (halo && full) halo.removeFromParent();
      const u = child.userData as Partial<CarAnchors>;
      if (u.podDecal && u.wingDecal && u.noseNumber && u.sideNumber && u.mirror) out.anchors = { podDecal: u.podDecal, wingDecal: u.wingDecal, noseNumber: u.noseNumber, sideNumber: u.sideNumber, mirror: u.mirror };
    }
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
    // os pneus VR GRIP (tyres.glb) entram junto: o CarModel troca o pneu do carro por eles
    pending[kind] = Promise.all([gltfLoader().loadAsync(url), loadTyres()])
      .then(([gltf]) => (cache[kind] = prep(gltf.scene, kind === 'full')))
      .catch((e) => { console.warn('EVO-26 GLB indisponível, usando modelo procedural', e); return null; });
  }
  return pending[kind]!;
}

export function evoGlb(kind: 'full' | 'lod'): EvoGlb | null {
  return cache[kind] ?? null;
}

/** `full`: modelos que precisam da versão completa (no celular só o do jogador; rivais vão de LOD). */
export function preloadEvo(models: string[] = [], full: string[] = models): Promise<unknown> {
  return Promise.all([loadEvoGlb('full'), loadEvoGlb('lod'), ...models.flatMap((m) => full.includes(m) ? [loadTeamGlb(m, 'full'), loadTeamGlb(m, 'lod')] : [loadTeamGlb(m, 'lod')])]);
}

// ---------------------------------------------------------------------------------------------
// Carros das equipes (tools/blender/teamcar.py → public/models/teams/<id>.glb e <id>-lod.glb):
// desenho próprio de carroceria e flaps; rodas e cantos são os do EVO-26 (mesmas cotas).

/** Equipes com carro próprio modelado. As demais (e o EVO-26) usam o evo26.glb. */
export const TEAM_MODELS = new Set(['kestrel', 'vantor', 'ignis', 'aurum', 'nordlys', 'halcyon', 'solaris', 'atlas', 'cinder', 'korven', 'evo29']);

let draco: DRACOLoader | null = null;
const teamCache = new Map<string, EvoGlb>();
const teamPending = new Map<string, Promise<EvoGlb | null>>();

export function loadTeamGlb(model: string, kind: 'full' | 'lod' = 'full'): Promise<EvoGlb | null> {
  if (!TEAM_MODELS.has(model)) return loadEvoGlb(kind);
  const key = model + ':' + kind;
  const hit = teamCache.get(key);
  if (hit) return Promise.resolve(hit);
  let p = teamPending.get(key);
  if (!p) {
    if (!draco) { draco = new DRACOLoader(); draco.setDecoderPath('./draco/'); }
    const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
    p = Promise.all([loader.loadAsync(`./models/teams/${model}${kind === 'lod' ? '-lod' : ''}.glb`), loadEvoGlb(kind)])
      .then(([gltf, evo]) => {
        const g = prep(gltf.scene, kind === 'full', true);
        if (evo) { g.wheels = evo.wheels; g.corners = evo.corners; }
        teamCache.set(key, g);
        return g;
      })
      .catch((e) => { console.warn(`carro da equipe ${model} indisponível, usando o EVO-26`, e); return loadEvoGlb(kind); });
    teamPending.set(key, p);
  }
  return p;
}

/** Modelo pronto (ou null enquanto carrega): carro da equipe, com o EVO-26 como reserva. */
export function carGlb(kind: 'full' | 'lod', model?: string): EvoGlb | null {
  if (model && TEAM_MODELS.has(model)) return teamCache.get(model + ':' + kind) ?? null;
  return evoGlb(kind);
}
