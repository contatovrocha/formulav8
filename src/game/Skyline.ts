/**
 * Arquitetura dos circuitos novos: torres "mirabolantes" geradas no código (nada de caixote).
 * Cada desenho é feito uma vez em metros reais e instanciado (InstancedMesh por material), então
 * uma cidade inteira custa poucas dezenas de draw calls.
 *
 *  torcida    torre que gira 90° do chão ao topo (lajes giradas andar a andar)
 *  agulha     escalonada hexagonal com agulha no alto
 *  vela       planta em meia-lua (vela de barco) com espinha e coroa
 *  gota       perfil torneado (gota/ovo) com anéis de aço
 *  floresta   torre-jardim: varandas largas com árvores em todos os andares
 *  trio       três lâminas inclinadas unidas por um deck-jardim no alto
 *  portal     anel gigante sobre pódio (marco da cidade)
 *  empilhada  caixas de vidro empilhadas e giradas (balanços)
 *  lamina     edifício baixo de vidro com brises (preenche as quadras perto da pista)
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Design = 'torcida' | 'agulha' | 'vela' | 'gota' | 'floresta' | 'trio' | 'portal' | 'empilhada' | 'lamina';
export const TALL: Design[] = ['torcida', 'agulha', 'vela', 'gota', 'floresta', 'trio', 'empilhada'];

type Part = 'glass' | 'frame' | 'green' | 'led';
type Parts = Partial<Record<Part, THREE.BufferGeometry[]>>;

export interface Placement { x: number; z: number; y: number; ry: number; design: Design; s: number; sy: number; tint?: number }

const FLOOR = 4.2;

/** UV de fachada em metros: 1 placa = 32 m de largura × 8 andares. */
function facadeUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g; ng.computeVertexNormals();
  const p = ng.attributes.position, n = ng.attributes.normal; const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), az = Math.abs(n.getZ(i)), ay = Math.abs(n.getY(i));
    const u = ay > 0.9 ? p.getX(i) : ax > az ? p.getZ(i) : p.getX(i);
    uv[i * 2] = u / 32; uv[i * 2 + 1] = p.getY(i) / (FLOOR * 8);
  }
  ng.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return ng;
}

/** Garante os mesmos atributos (posição, normal, uv) para poder juntar as geometrias. */
function norm(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ng = facadeUv(g);
  for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv'].includes(k)) ng.deleteAttribute(k);
  return ng;
}
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) => {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  return g;
};
const push = (p: Parts, k: Part, g: THREE.BufferGeometry) => { (p[k] ??= []).push(norm(g)); };

function rng(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

// ------------------------------------------------------------------ desenhos
function torcida(): Parts {
  const p: Parts = {}; const floors = 46;
  for (let f = 0; f < floors; f++) {
    const a = (f / floors) * Math.PI / 2; const y = f * FLOOR;
    push(p, 'glass', at(new THREE.BoxGeometry(30, FLOOR - 0.5, 30), 0, y + FLOOR / 2, 0, a));
    push(p, 'frame', at(new THREE.BoxGeometry(33, 0.5, 33), 0, y + FLOOR - 0.25, 0, a));
  }
  push(p, 'led', at(new THREE.BoxGeometry(34, 1.2, 34), 0, floors * FLOOR + 0.6, 0, Math.PI / 2));
  return p;
}

function agulha(): Parts {
  const p: Parts = {}; let y = 0; const tiers = [[26, 70], [22, 55], [18, 45], [14, 35], [10, 25], [6, 18]];
  tiers.forEach(([r, h], i) => {
    push(p, 'glass', at(new THREE.CylinderGeometry(r, r, h, 6), 0, y + h / 2, 0, i * 0.18));
    push(p, 'frame', at(new THREE.CylinderGeometry(r + 1.2, r + 1.2, 1.2, 6), 0, y + h, 0, i * 0.18));
    y += h;
  });
  push(p, 'frame', at(new THREE.CylinderGeometry(0.4, 1.6, 70, 8), 0, y + 35, 0));
  push(p, 'led', at(new THREE.SphereGeometry(1.4, 8, 6), 0, y + 70, 0));
  return p;
}

function vela(): Parts {
  const p: Parts = {}; const H = 210;
  const sh = new THREE.Shape(); // meia-lua: arco externo r 42, interno deslocado
  sh.absarc(0, 0, 42, -Math.PI * 0.62, Math.PI * 0.62, false);
  sh.absarc(14, 0, 34, Math.PI * 0.58, -Math.PI * 0.58, true);
  const g = new THREE.ExtrudeGeometry(sh, { depth: H, bevelEnabled: false, curveSegments: 24 }); g.rotateX(-Math.PI / 2);
  // afina no alto (a vela "enche" embaixo)
  const pos = g.attributes.position; for (let i = 0; i < pos.count; i++) { const t = pos.getY(i) / H; const k = 1 - 0.35 * t * t; pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * (1 - 0.15 * t)); }
  g.computeVertexNormals(); push(p, 'glass', g);
  push(p, 'frame', at(new THREE.BoxGeometry(5, H + 30, 5), -40, (H + 30) / 2, 0));
  for (let y = 30; y < H; y += 30) push(p, 'frame', at(new THREE.BoxGeometry(5, 1.2, 80 * (1 - 0.15 * y / H)), -38 + 10 * (y / H) ** 2, y, 0));
  push(p, 'led', at(new THREE.BoxGeometry(1.2, H, 1.2), -42.5, H / 2, 0));
  return p;
}

function gota(): Parts {
  const p: Parts = {}; const H = 180; const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) { const t = i / 24; const r = 4 + 24 * Math.sin(Math.PI * Math.min(1, t * 1.25)) ** 0.8 * (1 - 0.75 * t) + (t < 0.05 ? 18 * (1 - t / 0.05) : 0); prof.push(new THREE.Vector2(Math.max(1, r), t * H)); }
  push(p, 'glass', new THREE.LatheGeometry(prof, 32));
  for (let i = 1; i < 14; i++) { const t = i / 14; const r = prof[Math.round(t * 24)].x; push(p, 'frame', at(new THREE.TorusGeometry(r + 0.3, 0.45, 4, 32), 0, t * H, 0, 0, Math.PI / 2)); }
  push(p, 'led', at(new THREE.CylinderGeometry(0.5, 0.5, 30, 6), 0, H + 15, 0));
  return p;
}

function floresta(): Parts {
  const p: Parts = {}; const floors = 38; const r = rng(11);
  for (let f = 0; f < floors; f++) {
    const y = f * FLOOR; const off = (f % 2) * 1.2;
    push(p, 'glass', at(new THREE.BoxGeometry(26, FLOOR - 0.5, 26), 0, y + FLOOR / 2, 0));
    push(p, 'frame', at(new THREE.BoxGeometry(34 + off, 0.6, 34 - off), 0, y + FLOOR - 0.3, 0));
    // árvores nas varandas: copas (icosaedros) + jardineiras
    for (let k = 0; k < 6; k++) {
      const side = k % 4; const t = (r() - 0.5) * 26; const d = 15.5;
      const [x, z] = side === 0 ? [t, d] : side === 1 ? [d, t] : side === 2 ? [t, -d] : [-d, t];
      const s = 1.2 + r() * 1.3;
      push(p, 'green', at(new THREE.IcosahedronGeometry(s, 0), x, y + FLOOR + s * 0.7, z, r() * 3));
    }
  }
  push(p, 'green', at(new THREE.BoxGeometry(30, 3, 30), 0, floors * FLOOR + 1.5, 0));
  return p;
}

function trio(): Parts {
  const p: Parts = {}; const H = 175;
  for (const x of [-46, 0, 46]) {
    const g = new THREE.BoxGeometry(24, H, 30); const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) { const t = pos.getY(i) / H + 0.5; pos.setX(i, pos.getX(i) + (x === 0 ? 0 : -Math.sign(x) * 6 * (1 - t))); pos.setZ(i, pos.getZ(i) * (1.25 - 0.25 * t)); }
    g.computeVertexNormals(); push(p, 'glass', at(g, x, H / 2, 0));
  }
  push(p, 'frame', at(new THREE.BoxGeometry(190, 8, 40), 14, H + 4, 0)); // deck em balanço
  push(p, 'green', at(new THREE.BoxGeometry(170, 1.6, 34), 14, H + 8.8, 0));
  push(p, 'led', at(new THREE.BoxGeometry(192, 0.8, 0.8), 14, H + 0.4, 20.4));
  push(p, 'led', at(new THREE.BoxGeometry(192, 0.8, 0.8), 14, H + 0.4, -20.4));
  return p;
}

function portal(): Parts {
  const p: Parts = {};
  push(p, 'frame', at(new THREE.BoxGeometry(150, 14, 50), 0, 7, 0));
  push(p, 'glass', at(new THREE.TorusGeometry(72, 9, 12, 64), 0, 14 + 72, 0));
  push(p, 'led', at(new THREE.TorusGeometry(72, 1.2, 6, 96), 0, 14 + 72, 9.2));
  push(p, 'led', at(new THREE.TorusGeometry(72, 1.2, 6, 96), 0, 14 + 72, -9.2));
  return p;
}

function empilhada(): Parts {
  const p: Parts = {}; const r = rng(29); let y = 0;
  for (let k = 0; k < 9; k++) {
    const w = 46 + r() * 16, d = 20 + r() * 6, h = 14 + r() * 8;
    const a = (r() - 0.5) * 0.9; const ox = (r() - 0.5) * 14, oz = (r() - 0.5) * 8;
    push(p, 'glass', at(new THREE.BoxGeometry(w, h, d), ox, y + h / 2, oz, a));
    push(p, 'frame', at(new THREE.BoxGeometry(w + 1, 1, d + 1), ox, y + h, oz, a));
    y += h + 1;
  }
  return p;
}

function lamina(): Parts {
  const p: Parts = {}; const H = 36;
  push(p, 'glass', at(new THREE.BoxGeometry(60, H, 26), 0, H / 2, 0));
  for (let x = -29; x <= 29; x += 2.6) push(p, 'frame', at(new THREE.BoxGeometry(0.4, H, 1.6), x, H / 2, 13.8)); // brises verticais
  push(p, 'frame', at(new THREE.BoxGeometry(64, 1.2, 30), 0, H + 0.6, 0));
  push(p, 'green', at(new THREE.BoxGeometry(54, 1.4, 22), 0, H + 1.6, 0));
  return p;
}

const BUILDERS: Record<Design, () => Parts> = { torcida, agulha, vela, gota, floresta, trio, portal, empilhada, lamina };
const cache = new Map<Design, Partial<Record<Part, THREE.BufferGeometry>>>();
function design(d: Design): Partial<Record<Part, THREE.BufferGeometry>> {
  let c = cache.get(d);
  if (!c) {
    const parts = BUILDERS[d](); c = {};
    for (const k of Object.keys(parts) as Part[]) { const m = mergeGeometries(parts[k]!, false); m.computeBoundingSphere(); c[k] = m; parts[k]!.forEach((g) => g.dispose()); }
    cache.set(d, c);
  }
  return c;
}

// ------------------------------------------------------------------ fachada
function facadeMaps(night: boolean): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const mk = (lit: boolean) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d')!;
    const r = rng(lit ? 91 : 37);
    g.fillStyle = lit ? '#000' : '#9fb0bd'; g.fillRect(0, 0, 256, 256);
    for (let fy = 0; fy < 8; fy++) for (let cx = 0; cx < 8; cx++) {
      const x = cx * 32, y = fy * 32;
      if (lit) { if (r() < (night ? 0.55 : 0)) { const w = 0.55 + r() * 0.45; g.fillStyle = `rgba(255,${200 + r() * 40 | 0},${140 + r() * 60 | 0},${w})`; g.fillRect(x + 2, y + 4, 28, 24); } continue; }
      const v = 150 + r() * 50 | 0; g.fillStyle = `rgb(${v - 25},${v - 5},${v + 15})`; g.fillRect(x + 2, y + 3, 28, 25);
      const gr = g.createLinearGradient(0, y, 0, y + 28); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0.12)'); g.fillStyle = gr; g.fillRect(x + 2, y + 3, 28, 25);
    }
    if (!lit) { g.fillStyle = '#e8ecef'; for (let y = 0; y < 256; y += 32) g.fillRect(0, y, 256, 3); for (let x = 0; x < 256; x += 32) g.fillRect(x, 0, 2, 256); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  return { map: mk(false), emissive: mk(true) };
}

/**
 * Monta a cidade. `accent` = cor das fitas de LED; à noite as janelas acendem.
 */
export function buildSkyline(list: Placement[], night: boolean, accent: number, shadows: boolean): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group(); group.name = 'EVO26_Skyline';
  const { map, emissive } = facadeMaps(night);
  const glass = new THREE.MeshStandardMaterial({ map, color: 0xffffff, metalness: 0.85, roughness: 0.1, envMapIntensity: 1.7, emissiveMap: emissive, emissive: night ? 0xffffff : 0x000000, emissiveIntensity: night ? 1.25 : 0 });
  const frame = new THREE.MeshStandardMaterial({ color: 0xf3f2ee, roughness: 0.38, metalness: 0.15 });
  const green = new THREE.MeshStandardMaterial({ color: 0x4f8a3c, roughness: 1, flatShading: true });
  const led = new THREE.MeshStandardMaterial({ color: 0x151515, emissive: accent, emissiveIntensity: night ? 6 : 0.6 });
  const mats: Record<Part, THREE.MeshStandardMaterial> = { glass, frame, green, led };
  const byDesign = new Map<Design, Placement[]>();
  for (const p of list) { const a = byDesign.get(p.design) ?? []; a.push(p); byDesign.set(p.design, a); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  for (const [d, ps] of byDesign) {
    const geos = design(d);
    for (const k of Object.keys(geos) as Part[]) {
      const im = new THREE.InstancedMesh(geos[k]!, mats[k], ps.length);
      ps.forEach((p, i) => { im.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), q.setFromEuler(e.set(0, p.ry, 0)), s.set(p.s, p.sy, p.s))); if (k === 'glass') im.setColorAt(i, c.setHex(p.tint ?? 0xffffff)); });
      im.castShadow = shadows && k !== 'led'; im.receiveShadow = k !== 'led'; im.computeBoundingSphere();
      group.add(im);
    }
  }
  return { group, dispose: () => { for (const mm of Object.values(mats)) mm.dispose(); map.dispose(); emissive.dispose(); group.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); }); } };
}

/** Tons de vidro (por instância): azul-aço, dourado, esmeralda, prata, cobre-rosé. */
export const GLASS_TINTS = [0x9cc4e4, 0xe8cf9a, 0x9fd8c4, 0xe6eef4, 0xe9b9a4, 0xb4c8ff];
