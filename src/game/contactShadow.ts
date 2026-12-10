/**
 * Sombra de contato sob o carro (oclusão do assoalho e das rodas no asfalto).
 * O mapa de sombra do sol não pega o escurecimento suave sob o assoalho a poucos centímetros do
 * chão, e sem ele o carro parece flutuar. Um plano com gradiente pré-pintado (multiplica o chão)
 * custa uma chamada de desenho por carro e nenhum passe extra: serve no celular também.
 */
import * as THREE from 'three';

let tex: THREE.CanvasTexture | null = null;
let mat: THREE.MeshBasicMaterial | null = null;
let geo: THREE.PlaneGeometry | null = null;

function texture(): THREE.CanvasTexture {
  if (tex) return tex;
  const W = 128, H = 320; // 2,3 × 5,8 m → ~1,8 cm por pixel
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.filter = 'blur(9px)';
  // assoalho: retângulo central (1,4 m × 3,6 m) com borda suave
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(W * 0.2, H * 0.2, W * 0.6, H * 0.6);
  // bico e asa traseira: mais fracos
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(W * 0.4, H * 0.06, W * 0.2, H * 0.16);
  g.fillRect(W * 0.3, H * 0.8, W * 0.4, H * 0.1);
  // pneus: contato escuro e concentrado
  g.filter = 'blur(5px)';
  g.fillStyle = 'rgba(0,0,0,0.85)';
  for (const [x, y, w] of [[0.08, 0.2, 0.17], [0.75, 0.2, 0.17], [0.07, 0.78, 0.19], [0.74, 0.78, 0.19]] as const) g.fillRect(W * x, H * (y - 0.045), W * w, H * 0.09);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  return tex;
}

/** Plano da sombra no referencial do carro (+z = frente, chão em y = 0). */
export function contactShadow(): THREE.Mesh {
  mat ??= new THREE.MeshBasicMaterial({
    map: texture(), transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12, toneMapped: false, fog: false,
  });
  mat.userData.shared = true;
  geo ??= new THREE.PlaneGeometry(2.3, 5.8).rotateX(-Math.PI / 2);
  geo.userData.shared = true;
  const m = new THREE.Mesh(geo, mat);
  m.name = 'EVO26_ContactShadow';
  m.position.y = 0.012;
  m.renderOrder = 1;
  m.userData.shared = true;
  return m;
}
