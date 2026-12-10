/**
 * Interior do cockpit EVO-26 modelado no Blender (tools/blender/cockpit.py → public/models/cockpit.glb):
 * volante multifuncional (tela OLED, 15 LEDs de rpm, botões, seletores, paddles), cinto de 6 pontos
 * com fivela de titânio, painel lateral e apoios de cabeça. Carregado só para o carro do jogador.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

let cache: THREE.Object3D | null = null;
let pending: Promise<THREE.Object3D | null> | null = null;

export function loadCockpit(): Promise<THREE.Object3D | null> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = new GLTFLoader().loadAsync('./models/cockpit.glb')
      .then((gltf) => {
        gltf.scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.userData.shared = true; });
        return (cache = gltf.scene);
      })
      .catch((e) => { console.warn('cockpit.glb indisponível', e); return null; });
  }
  return pending;
}

let photoPending: Promise<THREE.Object3D | null> | null = null;

/**
 * Peças do cockpit reconstruídas da foto de referência (tools/blender/cockpit_photo.py →
 * public/models/cockpit_photo.glb): borda e paredes de carbono, apoios de cabeça, banco com cinto
 * de 6 pontos, painel de chaves e hastes dos retrovisores. Já no referencial do carro.
 */
export function loadPhotoCockpit(): Promise<THREE.Object3D | null> {
  if (!photoPending) {
    photoPending = new GLTFLoader().loadAsync('./models/cockpit_photo.glb')
      .then((gltf) => {
        gltf.scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.userData.shared = true; });
        return gltf.scene;
      })
      .catch((e) => { console.warn('cockpit_photo.glb indisponível', e); return null; });
  }
  return photoPending;
}
