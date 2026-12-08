/**
 * Pilotos de macacão, troféu, garrafa e pódio modelados no Blender
 * (tools/blender/people.py → public/models/people.glb). O macacão, as faixas e o capacete/boné
 * recebem as cores da equipe de cada piloto; a geometria é compartilhada entre as instâncias.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BRAND_ASPECT, brandTexture, type BrandId } from './brands';

export type DriverPose = 'Stand' | 'Trophy' | 'Spray' | 'Wave' | 'Car' | 'Arms' | 'Fist';
export interface DriverLook { suit: string; accent: string; helmet?: string; sponsor?: BrandId }

interface PeopleGlb { nodes: Record<string, THREE.Object3D> }
let cache: PeopleGlb | null = null;
let pending: Promise<PeopleGlb | null> | null = null;

export function loadPeople(): Promise<PeopleGlb | null> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = new GLTFLoader().loadAsync('./models/people.glb')
      .then((gltf) => {
        const nodes: Record<string, THREE.Object3D> = {};
        for (const c of [...gltf.scene.children]) {
          c.position.set(0, 0, 0);
          c.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.userData.shared = true; o.castShadow = true; o.receiveShadow = true; } });
          nodes[c.name] = c;
        }
        return (cache = { nodes });
      })
      .catch((e) => { console.warn('people.glb indisponível', e); return null; });
  }
  return pending;
}

export function peopleReady(): boolean { return cache !== null; }

export interface DriverFigure {
  group: THREE.Group;
  /** Pontos de pega das mãos (no referencial do grupo), para troféu e garrafa. */
  hands: THREE.Vector3[];
  dispose: () => void;
}

/** Clona uma peça (troféu, garrafa, pódio) com os materiais do arquivo. */
export function propClone(name: 'Trophy' | 'Bottle' | 'Podium'): THREE.Object3D | null {
  const src = cache?.nodes[name];
  if (!src) return null;
  const o = src.clone(true);
  o.traverse((m) => { if (m instanceof THREE.Mesh) { m.castShadow = true; m.receiveShadow = true; } });
  return o;
}

export function makeDriver(look: DriverLook, pose: DriverPose): DriverFigure | null {
  const src = cache?.nodes[`Driver_${pose}`];
  if (!src) return null;
  const suit = new THREE.MeshStandardMaterial({ color: look.suit, roughness: 0.62, metalness: 0.02 });
  const trim = new THREE.MeshStandardMaterial({ color: look.accent, roughness: 0.55 });
  const helmet = new THREE.MeshPhysicalMaterial({ color: look.helmet ?? look.accent, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 });
  const cap = new THREE.MeshStandardMaterial({ color: look.suit, roughness: 0.7 });
  const visor = new THREE.MeshPhysicalMaterial({ color: 0x1a2a3a, metalness: 0.9, roughness: 0.06, iridescence: 0.6, clearcoat: 1 });
  const own = [suit, trim, helmet, cap, visor];
  const group = new THREE.Group();
  const o = src.clone(true);
  const hands: THREE.Vector3[] = [];
  o.traverse((m) => {
    if (m.name.endsWith('_HandL') || m.name.endsWith('_HandR')) hands[m.name.endsWith('L') ? 0 : 1] = m.position.clone();
    if (!(m instanceof THREE.Mesh)) return;
    const pick = (mat: THREE.Material) => {
      const n = mat.name;
      if (n === 'suit') return suit;
      if (n === 'suit_trim') return trim;
      if (n === 'cap') return pose === 'Car' || pose === 'Arms' || pose === 'Fist' ? helmet : cap;
      if (n === 'helmet_visor') return visor;
      return mat;
    };
    m.material = Array.isArray(m.material) ? m.material.map(pick) : pick(m.material);
  });
  group.add(o);
  // logo do patrocinador no peito do macacão
  if (look.sponsor) {
    const asp = BRAND_ASPECT[look.sponsor]; const w = Math.min(0.2, 0.09 * asp);
    const dm = new THREE.MeshStandardMaterial({ map: brandTexture(look.sponsor), transparent: true, alphaTest: 0.05, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
    own.push(dm);
    const chest = new THREE.Mesh(new THREE.PlaneGeometry(w, w / asp), dm);
    chest.position.set(0, 1.27, 0.128); chest.rotation.x = -0.12; group.add(chest);
    const geo = chest.geometry;
    return { group, hands, dispose: () => { own.forEach((m) => m.dispose()); geo.dispose(); } };
  }
  return { group, hands, dispose: () => own.forEach((m) => m.dispose()) };
}
