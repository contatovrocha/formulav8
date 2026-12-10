/** Um só carregador de glTF com Draco (malhas comprimidas: ~10 MB a menos para baixar no celular). */
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

let draco: DRACOLoader | null = null;

export function gltfLoader(): GLTFLoader {
  if (!draco) { draco = new DRACOLoader(); draco.setDecoderPath('./draco/'); }
  return new GLTFLoader().setDRACOLoader(draco);
}
