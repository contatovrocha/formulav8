import type * as THREE from 'three';

/**
 * No site, o three não confere o log de cada shader: essa conferência obriga a página a esperar a
 * placa de vídeo terminar de compilar (travadas de segundos ao abrir telas 3D e ao entrar na pista).
 * No desenvolvimento continua ligada, para ver erro de shader.
 */
export function quietRenderer<T extends THREE.WebGLRenderer>(r: T): T {
  r.debug.checkShaderErrors = !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
  return r;
}
