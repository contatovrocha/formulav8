/**
 * Texturas KTX2 (formato da placa de vídeo, UASTC): no celular ficam comprimidas na memória de
 * vídeo (~4× menos que JPG/WebP abertos), com a mesma imagem. Arquivos em public/ktx2/
 * (tools/ktx2 → scripts de conversão), lidos só no celular; no PC seguem os originais.
 */
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

let loader: KTX2Loader | null | undefined;

function getLoader(): KTX2Loader | null {
  if (loader !== undefined) return loader;
  try {
    // detecção dos formatos comprimidos do aparelho num contexto descartável (a cena ainda não existe)
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return (loader = null);
    const fake = { extensions: { has: (n: string) => !!gl.getExtension(n), get: (n: string) => gl.getExtension(n) } };
    loader = new KTX2Loader().setTranscoderPath('./basis/');
    loader.detectSupport(fake as unknown as THREE.WebGLRenderer);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { loader = null; }
  return loader;
}

/** Carrega `ktx2/<path>.ktx2`; rejeita se o arquivo ou o aparelho não servirem (quem chama usa o original). */
export function loadKtx2(path: string, srgb: boolean): Promise<THREE.Texture> {
  const l = getLoader();
  if (!l) return Promise.reject(new Error('KTX2 indisponível'));
  return l.loadAsync(`./ktx2/${path}.ktx2`).then((t) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  });
}
