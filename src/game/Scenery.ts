/**
 * Paisagem de cada circuito. Os objetos (palmeira, pinheiro, prédio mediterrâneo, arranha-céu,
 * roda-gigante, cúpula, pirâmide) vêm do Blender (tools/blender/props.py → public/models/props.glb)
 * e são instanciados aqui; mar, dunas e montanhas são gerados no código.
 *
 *  vale    golden hour no interior (grama, morros, árvores)      — padrão
 *  costa   riviera: mar azul, prédios cor de areia, palmeiras, encostas
 *  serra   montanhas com neve, pinheiros
 *  dunas   deserto ao pôr do sol: areia, dunas, pirâmides ao fundo, oásis de palmeiras
 *  lago    lago e floresta, tempo fechado
 *  cidade  metrópole: arranha-céus, roda-gigante, cúpula, postes de luz (brilha à noite)
 */
import { gltfLoader } from './gltf';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import LOOK from './look.json';
import type { LayoutId, TrackSample } from './Track';
import { normalFromNoise, windowTexture } from './textures';
import type { Bridge } from './bridges';
import { Stadium } from './Stadium';
import { buildSkyline, GLASS_TINTS, TALL, type Design, type Placement } from './Skyline';

export type ThemeId = 'vale' | 'costa' | 'serra' | 'dunas' | 'lago' | 'cidade' | 'baia' | 'jardim' | 'selva' | 'neon';

export const THEME_OF: Record<string, ThemeId> = { vale: 'vale', costa: 'costa', serra: 'serra', planicie: 'dunas', lago: 'lago', porto: 'cidade', baia: 'baia', jardim: 'jardim', selva: 'selva', neon: 'neon' };
export function themeOf(layout: LayoutId | string): ThemeId { return THEME_OF[layout] ?? 'vale'; }

export interface ThemeLook {
  sunElevation: number; sunAzimuth: number; turbidity: number; rayleigh: number;
  fog: number; fogNear: number; fogFar: number;
  hemiSky: number; hemiGround: number; sunColor: number; sunIntensity: number; exposure: number;
  ground: 'grass' | 'sand' | 'urban'; trees: boolean; hills: number | null;
  /** tinta do chão fotografado (ex.: areia vermelha do cânion) */
  groundTint?: number;
}

export const THEMES: Record<ThemeId, ThemeLook> = {
  vale: { sunElevation: 6, sunAzimuth: 14, turbidity: 7, rayleigh: 2.2, fog: 0xd8a77c, fogNear: 260, fogFar: 1500, hemiSky: 0xffd9b5, hemiGround: 0x2f3b26, sunColor: 0xffc28a, sunIntensity: 3.4, exposure: 0.62, ground: 'grass', trees: true, hills: 0x2c4430 },
  costa: { sunElevation: 38, sunAzimuth: 160, turbidity: 3, rayleigh: 1.2, fog: 0xb9d4ea, fogNear: 400, fogFar: 2600, hemiSky: 0xcfe6ff, hemiGround: 0x5a5040, sunColor: 0xfff4e0, sunIntensity: 3.2, exposure: 0.5, ground: 'grass', trees: false, hills: 0x355a33 },
  serra: { sunElevation: 22, sunAzimuth: 60, turbidity: 2.5, rayleigh: 1.5, fog: 0xc4d3e2, fogNear: 300, fogFar: 2600, hemiSky: 0xdbe8ff, hemiGround: 0x2b3a2a, sunColor: 0xfff1dc, sunIntensity: 3.0, exposure: 0.55, ground: 'grass', trees: true, hills: null },
  dunas: { sunElevation: 3, sunAzimuth: 200, turbidity: 12, rayleigh: 3.2, fog: 0xe39256, fogNear: 220, fogFar: 1800, hemiSky: 0xffb070, hemiGround: 0x6a4424, sunColor: 0xff9a4a, sunIntensity: 3.6, exposure: 0.66, ground: 'sand', trees: false, hills: 0xc08a52 },
  lago: { sunElevation: 14, sunAzimuth: 120, turbidity: 6, rayleigh: 2, fog: 0xb8c4c8, fogNear: 200, fogFar: 1400, hemiSky: 0xd8e4ea, hemiGround: 0x2c3a2a, sunColor: 0xffe8cc, sunIntensity: 2.8, exposure: 0.6, ground: 'grass', trees: true, hills: 0x2c4430 },
  baia: { sunElevation: 30, sunAzimuth: 215, turbidity: 3, rayleigh: 1.3, fog: 0xbcd6ea, fogNear: 450, fogFar: 3000, hemiSky: 0xd6eaff, hemiGround: 0x505050, sunColor: 0xfff2dc, sunIntensity: 3.2, exposure: 0.52, ground: 'urban', trees: false, hills: null },
  jardim: { sunElevation: 8, sunAzimuth: 255, turbidity: 6, rayleigh: 2.2, fog: 0xe0b38a, fogNear: 320, fogFar: 2500, hemiSky: 0xffdcb8, hemiGround: 0x34402a, sunColor: 0xffc48a, sunIntensity: 3.3, exposure: 0.62, ground: 'grass', trees: true, hills: null },
  selva: { sunElevation: 26, sunAzimuth: 230, turbidity: 6, rayleigh: 1.8, fog: 0xb4c6b0, fogNear: 260, fogFar: 2200, hemiSky: 0xd8ecd8, hemiGround: 0x26361f, sunColor: 0xfff0d8, sunIntensity: 3.1, exposure: 0.56, ground: 'grass', trees: true, hills: 0x24402a, groundTint: 0x21401c },
  neon: { sunElevation: 9, sunAzimuth: 245, turbidity: 8, rayleigh: 2.5, fog: 0xb4a090, fogNear: 300, fogFar: 2400, hemiSky: 0xe0d0c0, hemiGround: 0x303030, sunColor: 0xffd2a0, sunIntensity: 3.0, exposure: 0.6, ground: 'urban', trees: false, hills: null },
  cidade: { sunElevation: 10, sunAzimuth: 250, turbidity: 8, rayleigh: 2.5, fog: 0xb4a090, fogNear: 300, fogFar: 2200, hemiSky: 0xe0d0c0, hemiGround: 0x303030, sunColor: 0xffd2a0, sunIntensity: 3.0, exposure: 0.6, ground: 'urban', trees: false, hills: null },
};

// golden hour do Vale (pista padrão) com o sol, a cor e a exposição de look.json — os mesmos
// valores da cena onboard do Blender (tools/blender/onboard_golden.py)
{
  const gh = LOOK.golden_hour; const [r, g, b] = gh.sun_color;
  Object.assign(THEMES.vale, {
    sunElevation: gh.sun_elevation_deg,
    sunColor: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace).getHex(),
    sunIntensity: gh.sun_energy * (3.4 / 3.1),
    exposure: THEMES.vale.exposure * 2 ** gh.exposure,
  });
}

// ------------------------------------------------------------------ objetos do Blender
type Props = Record<string, THREE.Object3D>;
let propsPromise: Promise<Props | null> | null = null;
let propsCache: Props | null = null;
export function loadProps(): Promise<Props | null> {
  propsPromise ??= gltfLoader().loadAsync('./models/props.glb').then((g) => {
    const out: Props = {};
    for (const c of g.scene.children) out[c.name] = c;
    return (propsCache = out);
  }).catch((e) => { console.warn('props.glb indisponível', e); return null; });
  return propsPromise;
}

/** Instancia um objeto (todas as suas malhas) nas matrizes dadas; cores opcionais por instância no material `tint`. */
function instance(root: THREE.Object3D, mats: THREE.Matrix4[], swap: (m: THREE.Material) => THREE.Material, colors?: { name: string; list: THREE.Color[] }, shadow = false): THREE.Group {
  const g = new THREE.Group();
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  for (const mesh of meshes) {
    const local = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    const src = mesh.material as THREE.Material;
    const im = new THREE.InstancedMesh(mesh.geometry, swap(src), mats.length);
    const m = new THREE.Matrix4();
    mats.forEach((w, i) => { im.setMatrixAt(i, m.multiplyMatrices(w, local)); });
    if (colors && src.name === colors.name) colors.list.forEach((c, i) => im.setColorAt(i, c));
    im.castShadow = shadow; im.receiveShadow = true;
    im.frustumCulled = true; im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

function rng(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

export class Scenery {
  readonly group = new THREE.Group();
  private readonly disposables: { dispose(): void }[] = [];
  private water: THREE.Texture | null = null;
  private foam: THREE.MeshBasicMaterial | null = null;
  private readonly probe: TrackSample[];
  private readonly mats = new Map<string, THREE.Material>();

  constructor(theme: ThemeId, private readonly samples: TrackSample[], private readonly night: boolean, private readonly lite: boolean, private readonly startIndex: number, private readonly heightAt: (x: number, z: number) => number = () => 0, private readonly bridges: Bridge[] = []) {
    this.probe = samples.filter((_, i) => i % 3 === 0);
    const props = propsCache;
    const bb = this.bounds();
    switch (theme) {
      case 'costa': this.costa(props, bb); break;
      case 'serra': this.mountains(bb, 0x5d6670, true); this.forest(props, bb, 'Pine', this.lite ? 250 : 700); break;
      case 'dunas': this.dunas(props, bb); break;
      case 'cidade': this.cidade(props, bb); break;
      case 'lago': this.lake(bb); break;
      case 'baia': this.waters(); this.metropolis(bb, { seed: 41, count: this.lite ? 70 : 150, near: 0.22, accent: 0x7fd8ff, designs: ['vela', 'torcida', 'gota', 'agulha', 'empilhada', 'trio'] }); this.promenade(props); break;
      case 'jardim': this.waters(); this.metropolis(bb, { seed: 53, count: this.lite ? 60 : 130, near: 0.3, accent: 0xffd48a, designs: ['floresta', 'floresta', 'trio', 'gota', 'vela', 'torcida'] }); this.forest(props, bb, 'Pine', this.lite ? 120 : 320); break;
      case 'selva': this.waters(); this.selva(props, bb); break;
      case 'neon': this.waters(); this.arena(); this.metropolis(bb, { seed: 67, count: this.lite ? 80 : 180, near: 0.25, accent: 0xff4fd8, designs: ['torcida', 'agulha', 'gota', 'vela', 'empilhada', 'trio'], landmark: 'portal' }); break;
      default: break;
    }
  }

  private bounds() {
    const xs = this.samples.map((p) => p.pos.x); const zs = this.samples.map((p) => p.pos.z);
    const b = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), cx: 0, cz: 0, half: 0 };
    b.cx = (b.minX + b.maxX) / 2; b.cz = (b.minZ + b.maxZ) / 2; b.half = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2;
    return b;
  }

  /** Distância ao traçado (aprox.). */
  private clearance(x: number, z: number): number {
    let best = Infinity;
    for (const s of this.probe) { const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2; if (d < best) best = d; }
    return Math.sqrt(best);
  }
  private nearStart(x: number, z: number): boolean {
    const s = this.samples[this.startIndex].pos;
    return Math.abs(x - s.x) < 90 && z > s.z - 100 && z < s.z + 180;
  }

  private swapper(): (m: THREE.Material) => THREE.Material {
    return (m) => {
      const key = m.name;
      if (this.mats.has(key)) return this.mats.get(key)!;
      const src = m as THREE.MeshStandardMaterial;
      const n = new THREE.MeshStandardMaterial({ color: src.color, roughness: src.roughness, metalness: src.metalness });
      if (key === 'palm_leaf' || key === 'pine_leaf') n.side = THREE.DoubleSide;
      if (key === 'light') { n.emissive.set(0xfff0c8); n.emissiveIntensity = this.night ? 4 : 0.6; }
      if (key === 'tower_glass') {
        n.color.set(0x1f2a36); n.metalness = 0.7; n.roughness = 0.12; n.envMapIntensity = 1.3;
        const w = windowTexture(); w.repeat.set(1, 1); n.emissiveMap = w; n.map = w;
        n.emissive.set(this.night ? 0xffd9a0 : 0x000000); n.emissiveIntensity = this.night ? 1.4 : 0;
      }
      if (key === 'window' && this.night) { n.emissive.set(0xffc880); n.emissiveIntensity = 0.7; }
      if (key === 'wall') n.color.set(0xffffff); // cor vem por instância
      this.mats.set(key, n); this.disposables.push(n);
      return n;
    };
  }

  private add(root: THREE.Object3D | undefined, mats: THREE.Matrix4[], colors?: { name: string; list: THREE.Color[] }, shadow = false): void {
    if (!root || mats.length === 0) return;
    // uv em caixa para os vidros dos prédios (janelas em grade)
    root.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'tower_glass' && !o.userData.uv) { boxUv(o.geometry, 1 / 14); o.userData.uv = true; } });
    this.group.add(instance(root, mats, this.swapper(), colors, shadow));
  }

  private mat(x: number, z: number, rotY: number, s: number, sy = s, y = 0): THREE.Matrix4 {
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y + this.heightAt(x, z), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)), new THREE.Vector3(s, sy, s));
  }

  /** Pontos ao longo do traçado, a `off` metros para fora do muro, a cada `every` metros. */
  private alongside(off: number, every: number, side: 1 | -1 | 0, jitter = 0, minClear = 12): { x: number; z: number; ry: number }[] {
    const out: { x: number; z: number; ry: number }[] = [];
    const r = rng(5 + off * 7);
    const step = Math.max(1, Math.round(every / Math.max(1, this.samples[1].pos.distanceTo(this.samples[0].pos))));
    for (let i = 0; i < this.samples.length; i += step) {
      const s = this.samples[i];
      for (const sd of side === 0 ? [1, -1] : [side]) {
        const wall = sd > 0 ? s.wallL : s.wallR;
        const d = wall + off + (r() - 0.5) * jitter;
        const x = s.pos.x + s.left.x * sd * d, z = s.pos.z + s.left.z * sd * d;
        if (this.clearance(x, z) < minClear || this.nearStart(x, z)) continue;
        // de frente para a pista
        out.push({ x, z, ry: Math.atan2(-s.left.x * sd, -s.left.z * sd) });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- temas
  private costa(props: Props | null, bb: ReturnType<Scenery['bounds']>): void {
    // mar ao sul do traçado até o horizonte
    const waterN = normalFromNoise(256, 77, 6); waterN.repeat.set(220, 110); this.water = waterN;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 4000, 1, 1), new THREE.MeshStandardMaterial({ color: 0x1b6e9a, roughness: 0.12, metalness: 0.15, normalMap: waterN, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.2 }));
    sea.rotation.x = -Math.PI / 2; sea.position.set(bb.cx, -0.05, bb.minZ - 95 - 2000);
    this.group.add(sea); this.disposables.push(sea.geometry, sea.material as THREE.Material, waterN);
    // praia: areia clara descendo até a água, espuma das ondas, guarda-sóis, espreguiçadeiras e iates
    const beachZ0 = bb.minZ - 28, beachZ1 = bb.minZ - 110;
    const bg = new THREE.PlaneGeometry(9000, beachZ0 - beachZ1, 1, 8); bg.rotateX(-Math.PI / 2);
    const bp = bg.attributes.position;
    for (let i = 0; i < bp.count; i++) { const t = (bp.getZ(i) + (beachZ0 - beachZ1) / 2) / (beachZ0 - beachZ1); bp.setY(i, -0.02 - (1 - t) * 1.6); } // t=1 no topo
    bg.computeVertexNormals();
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xead2a4, roughness: 1, normalMap: normalFromNoise(256, 61, 3), normalScale: new THREE.Vector2(0.4, 0.4) });
    (sandMat.normalMap as THREE.Texture).repeat.set(600, 6);
    const beach = new THREE.Mesh(bg, sandMat); beach.position.set(bb.cx, 0, (beachZ0 + beachZ1) / 2); beach.receiveShadow = true;
    this.group.add(beach); this.disposables.push(bg, sandMat, sandMat.normalMap as THREE.Texture);
    // linha d'água: a areia cruza o nível do mar em ~t=0,0125/1,6 do fundo
    const waterLine = beachZ1 + (beachZ0 - beachZ1) * (1 - 1.55 / 1.6) + 2;
    this.foam = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false });
    for (const [dz, w] of [[0, 5], [-7, 2.5]] as const) {
      const fg = new THREE.PlaneGeometry(9000, w); fg.rotateX(-Math.PI / 2);
      const f = new THREE.Mesh(fg, this.foam); f.position.set(bb.cx, -0.02, waterLine + dz); this.group.add(f); this.disposables.push(fg);
    }
    this.disposables.push(this.foam);
    {
      const r = rng(71);
      const n = this.lite ? 60 : 160;
      const poleG = new THREE.CylinderGeometry(0.04, 0.04, 2.4, 5); const topG = new THREE.ConeGeometry(1.4, 0.6, 10, 1, true);
      const chairG = new THREE.BoxGeometry(0.7, 0.25, 1.9);
      const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 }); const cloth = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
      const poles = new THREE.InstancedMesh(poleG, white, n), tops = new THREE.InstancedMesh(topG, cloth, n), chairs = new THREE.InstancedMesh(chairG, white, n * 2);
      const cols = [0xe63b2e, 0xf5c518, 0x2a7de1, 0xffffff, 0x1fbf6b, 0xff7aa8, 0xf08a24];
      const m = new THREE.Matrix4(); const qq = new THREE.Quaternion();
      for (let i = 0; i < n; i++) {
        const x = bb.minX - 400 + r() * (bb.maxX - bb.minX + 800), z = beachZ0 - 6 - r() * (beachZ0 - waterLine - 14);
        const t = (z - beachZ1) / (beachZ0 - beachZ1); const y = -0.02 - (1 - t) * 1.6;
        poles.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 1.2, z), qq, new THREE.Vector3(1, 1, 1)));
        tops.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 2.5, z), qq, new THREE.Vector3(1, 1, 1))); tops.setColorAt(i, new THREE.Color(cols[Math.floor(r() * cols.length)]));
        for (const sx of [-1, 1]) chairs.setMatrixAt(i * 2 + (sx > 0 ? 1 : 0), m.compose(new THREE.Vector3(x + sx * 0.6, y + 0.2, z - 0.8), qq, new THREE.Vector3(1, 1, 1)));
      }
      this.group.add(poles, tops, chairs); this.disposables.push(poleG, topG, chairG, white, cloth);
      // iates ancorados
      const hullG = new THREE.CapsuleGeometry(1.6, 9, 4, 10); hullG.rotateX(Math.PI / 2); hullG.scale(1, 0.55, 1);
      const cabG = new THREE.BoxGeometry(2, 1.4, 4.5);
      const hulls = new THREE.InstancedMesh(hullG, white, 26), cabs = new THREE.InstancedMesh(cabG, new THREE.MeshStandardMaterial({ color: 0x1e2a36, metalness: 0.5, roughness: 0.2 }), 26);
      for (let i = 0; i < 26; i++) {
        const x = bb.minX - 600 + r() * (bb.maxX - bb.minX + 1200), z = waterLine - 120 - r() * 900; const ry = r() * Math.PI;
        const q2 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)); const sc = 0.8 + r() * 1.4;
        hulls.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.2, z), q2, new THREE.Vector3(sc, sc, sc)));
        cabs.setMatrixAt(i, m.compose(new THREE.Vector3(x, 1.4 * sc, z), q2, new THREE.Vector3(sc, sc, sc)));
      }
      this.group.add(hulls, cabs); this.disposables.push(hullG, cabG, cabs.material as THREE.Material);
    }
    // calçadão com muro baixo entre a pista e a praia
    const prom = new THREE.Mesh(new THREE.BoxGeometry(9000, 0.6, 3), new THREE.MeshStandardMaterial({ color: 0xd8cbb4, roughness: 0.9 }));
    prom.position.set(bb.cx, 0.2, beachZ0 + 1.5); this.group.add(prom); this.disposables.push(prom.geometry, prom.material as THREE.Material);
    if (!props) return;
    const r = rng(3);
    const facades = [0xe8c48c, 0xf0d9b0, 0xe3a970, 0xf4e6cc, 0xd99b6a, 0xeccf9e, 0xf2c6a8];
    const bld = this.alongside(14, 22, 0, 4, 13).filter((p) => p.z > bb.minZ - 40);
    const back = this.alongside(40, 26, 0, 10, 30).filter((p) => p.z > bb.minZ - 20);
    const all = [...bld, ...back];
    this.add(props.BuildingMed, all.map((p) => this.mat(p.x, p.z, p.ry, 1, 0.8 + r() * 0.9)),
      { name: 'wall', list: all.map(() => new THREE.Color(facades[Math.floor(r() * facades.length)])) }, !this.lite);
    // encosta verde ao norte com o casario subindo (cidade em anfiteatro sobre o mar)
    const slopeGeo = new THREE.BufferGeometry();
    const x0 = bb.minX - 700, x1 = bb.maxX + 700, z0 = bb.maxZ + 150, z1 = bb.maxZ + 760, top = (z1 - z0) * 0.16;
    slopeGeo.setAttribute('position', new THREE.Float32BufferAttribute([x0, -0.2, z0, x1, -0.2, z0, x1, top, z1, x0, top, z1, x0, top, z1 + 900, x1, top, z1 + 900], 3));
    slopeGeo.setIndex([0, 2, 1, 0, 3, 2, 3, 5, 2, 3, 4, 5]); slopeGeo.computeVertexNormals();
    const slope = new THREE.Mesh(slopeGeo, new THREE.MeshStandardMaterial({ color: 0x4d6a3a, roughness: 1 }));
    this.group.add(slope); this.disposables.push(slopeGeo, slope.material as THREE.Material);
    const hill: THREE.Matrix4[] = []; const hc: THREE.Color[] = [];
    for (let k = 0; k < (this.lite ? 60 : 160); k++) {
      const x = bb.minX - 300 + r() * (bb.maxX - bb.minX + 600), z = bb.maxZ + 150 + r() * 520;
      if (this.clearance(x, z) < 40) continue;
      hill.push(this.mat(x, z, r() * 0.4 - 0.2 + Math.PI, 1, 0.7 + r() * 0.8, (z - bb.maxZ - 150) * 0.16)); hc.push(new THREE.Color(facades[Math.floor(r() * facades.length)]));
    }
    this.add(props.BuildingMed, hill, { name: 'wall', list: hc });
    const palms = this.alongside(4.5, 15, 0, 1.5, 8);
    this.add(props.Palm, palms.map((p) => this.mat(p.x, p.z, r() * 6.3, 0.9 + r() * 0.35)), undefined, !this.lite);
  }

  private dunas(props: Props | null, bb: ReturnType<Scenery['bounds']>): void {
    // dunas: ondas de areia suaves em anel (fora da pista)
    const sand = new THREE.MeshStandardMaterial({ color: 0xcf9a5e, roughness: 1 });
    this.disposables.push(sand);
    const r = rng(9);
    for (let k = 0; k < 26; k++) {
      const a = (k / 26) * Math.PI * 2 + r() * 0.2;
      const rad = bb.half + 260 + r() * 500;
      const geo = new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setY(i, y * (1 + 0.25 * Math.sin(pos.getX(i) * 5))); pos.setX(i, pos.getX(i) + y * y * 0.35); } // crista assimétrica do vento
      geo.computeVertexNormals();
      const d = new THREE.Mesh(geo, sand);
      d.position.set(bb.cx + Math.cos(a) * rad, -0.5, bb.cz + Math.sin(a) * rad);
      d.scale.set(120 + r() * 160, 18 + r() * 26, 70 + r() * 90); d.rotation.y = a + 1.2;
      this.group.add(d); this.disposables.push(geo);
    }
    if (!props) return;
    // três pirâmides ao longe, na direção do sol poente (silhueta contra o céu laranja)
    const az = THREE.MathUtils.degToRad(THEMES.dunas.sunAzimuth);
    const dir = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2, az);
    const base = new THREE.Vector3(bb.cx, 0, bb.cz).addScaledVector(dir, bb.half + 900);
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const pyr = [[0, 1.25], [-330, 1.0], [300, 0.7], [560, 0.45]].map(([o, s]) => { const p = base.clone().addScaledVector(side, o).addScaledVector(dir, s === 1.25 ? 0 : 140); return this.mat(p.x, p.z, 0.3 + o * 0.001, s); });
    this.add(props.Pyramid, pyr);
    // oásis: palmeiras junto à reta e em bosques
    const palms = this.alongside(5, 26, 0, 3, 8);
    for (let k = 0; k < 90; k++) { const a = r() * Math.PI * 2, d = bb.half * (0.5 + r()); const x = bb.cx + Math.cos(a) * d, z = bb.cz + Math.sin(a) * d; if (this.clearance(x, z) > 25 && !this.nearStart(x, z)) palms.push({ x, z, ry: 0 }); }
    this.add(props.Palm, palms.map((p) => this.mat(p.x, p.z, r() * 6.3, 0.85 + r() * 0.4)), undefined, !this.lite);
  }

  private cidade(props: Props | null, bb: ReturnType<Scenery['bounds']>): void {
    if (!props) return;
    const r = rng(17);
    const towers: THREE.Matrix4[] = [];
    for (let k = 0; k < (this.lite ? 70 : 170); k++) {
      const a = r() * Math.PI * 2; const d = bb.half + 120 + r() * 650;
      const x = bb.cx + Math.cos(a) * d, z = bb.cz + Math.sin(a) * d;
      if (this.clearance(x, z) < 70) continue;
      const near = d < bb.half + 300;
      towers.push(this.mat(x, z, r() * Math.PI, 0.7 + r() * 0.8, (near ? 0.5 : 0.9) + r() * (near ? 0.7 : 1.6)));
    }
    // prédios baixos colados na pista (circuito de rua)
    const street = this.alongside(20, 34, 0, 6, 22);
    for (const p of street) towers.push(this.mat(p.x, p.z, p.ry, 0.45, 0.18 + r() * 0.3));
    this.add(props.Tower, towers);
    // roda-gigante e cúpula perto da reta principal
    const s = this.samples[this.startIndex];
    const fw = new THREE.Vector3(s.pos.x, 0, s.pos.z).addScaledVector(s.left, -(s.wallR + 160)).addScaledVector(s.tan, 260);
    this.add(props.FerrisWheel, [this.mat(fw.x, fw.z, Math.atan2(s.tan.x, s.tan.z), 1)]);
    const dm = new THREE.Vector3(s.pos.x, 0, s.pos.z).addScaledVector(s.left, s.wallL + 180).addScaledVector(s.tan, -120);
    if (this.clearance(dm.x, dm.z) > 60) this.add(props.Dome, [this.mat(dm.x, dm.z, 0.4, 1)]);
    // postes de luz ao longo da pista
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.18, 14, 6); const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.6, roughness: 0.4 });
    const headGeo = new THREE.BoxGeometry(1.6, 0.3, 0.6); const headMat = new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0xfff4dc, emissiveIntensity: this.night ? 5 : 0.3 });
    const pts = this.alongside(2.2, 40, 0, 0, 3);
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, pts.length); const heads = new THREE.InstancedMesh(headGeo, headMat, pts.length);
    pts.forEach((p, i) => { poles.setMatrixAt(i, this.mat(p.x, p.z, p.ry, 1, 1, 7)); heads.setMatrixAt(i, this.mat(p.x, p.z, p.ry, 1, 1, 14)); });
    this.group.add(poles, heads); this.disposables.push(poleGeo, poleMat, headGeo, headMat);
  }

  private mountains(bb: ReturnType<Scenery['bounds']>, rock: number, snow: boolean): void {
    const r = rng(23);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
    this.disposables.push(mat);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + r() * 0.3;
      const rad = bb.half + 1200 + r() * 900;
      const h = 380 + r() * 520, w = 520 + r() * 520;
      const geo = new THREE.ConeGeometry(1, 1, 18, 8);
      const pos = geo.attributes.position; const col = new Float32Array(pos.count * 3); const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) + 0.5; // 0 base, 1 topo
        const n = 1 + (r() - 0.5) * 0.35 * (1 - y * 0.5);
        pos.setX(i, pos.getX(i) * n); pos.setZ(i, pos.getZ(i) * n); pos.setY(i, pos.getY(i) + (r() - 0.5) * 0.04);
        if (snow && y > 0.62 + r() * 0.08) c.set(0xf2f5f8); else c.set(rock).offsetHSL(0, 0, (r() - 0.5) * 0.06 - (1 - y) * 0.08);
        col.set([c.r, c.g, c.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.position.set(bb.cx + Math.cos(a) * rad, h / 2 - 20, bb.cz + Math.sin(a) * rad); m.scale.set(w, h, w * 0.8); m.rotation.y = r() * 3;
      this.group.add(m); this.disposables.push(geo);
    }
  }

  private forest(props: Props | null, bb: ReturnType<Scenery['bounds']>, name: string, count: number): void {
    if (!props?.[name]) return;
    const r = rng(31); const list: THREE.Matrix4[] = []; const cols: THREE.Color[] = [];
    for (let k = 0; k < count * 4 && list.length < count; k++) {
      const x = bb.minX - 300 + r() * (bb.maxX - bb.minX + 600), z = bb.minZ - 300 + r() * (bb.maxZ - bb.minZ + 600);
      if (this.clearance(x, z) < 30 || this.nearStart(x, z)) continue;
      list.push(this.mat(x, z, r() * 6.3, 0.8 + r() * 0.8)); cols.push(new THREE.Color().setHSL(0.33, 0.4, 0.14 + r() * 0.08));
    }
    this.add(props[name], list, { name: 'pine_leaf', list: cols });
  }

  private lake(bb: ReturnType<Scenery['bounds']>): void {
    const waterN = normalFromNoise(256, 55, 5); waterN.repeat.set(60, 60); this.water = waterN;
    const lake = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: 0x2b4a55, roughness: 0.08, metalness: 0.2, normalMap: waterN, normalScale: new THREE.Vector2(0.25, 0.25) }));
    lake.rotation.x = -Math.PI / 2; lake.scale.set(700, 380, 1);
    lake.position.set(bb.maxX + 820, -0.05, bb.cz); this.group.add(lake);
    this.disposables.push(lake.geometry, lake.material as THREE.Material, waterN);
  }

  // ---------------------------------------------------------------- circuitos novos (etapas 7–10)
  /** Espelho d'água embaixo das pontes (baía, canal, rio do cânion). */
  private waters(): void {
    const list = this.bridges.filter((b) => b.water !== null);
    if (!list.length) return;
    const waterN = normalFromNoise(256, 77, 6); waterN.repeat.set(90, 90); this.water = waterN;
    const canyon = list.some((b) => b.reachUp < b.reach);
    const mat = new THREE.MeshStandardMaterial({ color: canyon ? 0x4d5a3a : 0x1d5f86, roughness: 0.1, metalness: 0.2, normalMap: waterN, normalScale: new THREE.Vector2(0.3, 0.3), envMapIntensity: 1.3 });
    this.disposables.push(mat, waterN);
    list.forEach((b, i) => {
      const g = new THREE.PlaneGeometry(b.half * 2 + 60, b.reach + b.reachUp); g.rotateX(-Math.PI / 2);
      const c = b.mid.clone().addScaledVector(b.left, (b.reachUp - b.reach) / 2);
      const m = new THREE.Mesh(g, mat); m.position.set(c.x, b.water! + i * 0.02, c.z); m.rotation.y = Math.atan2(b.tan.x, b.tan.z) + Math.PI / 2;
      m.receiveShadow = true; this.group.add(m); this.disposables.push(g);
    });
  }

  private readonly reserved: { x: number; z: number; rad: number }[] = [];
  private stadium: Stadium | null = null;

  /**
   * Arena com jogo ao vivo na margem do rio, ao lado da ponte pênsil (a 1ª ponte): ponta aberta virada
   * para o meio da ponte, para quem passa lá no alto ver o gramado.
   */
  private arena(): void {
    const br = this.bridges[0]; if (!br) return;
    let best: { x: number; z: number; score: number } | null = null;
    for (const su of [1, -1]) for (const sv of [1, -1]) for (const du of [140, 190, 250, 320]) for (const dv of [0, 100, 180, 260, 340]) {
      const c = br.mid.clone().addScaledVector(br.tan, su * (br.half + du)).addScaledVector(br.left, sv * dv);
      const pts: number[][] = []; for (let a = -130; a <= 130; a += 32.5) for (let b = -130; b <= 130; b += 32.5) if (a * a + b * b < 135 * 135) pts.push([a, b]);
      const ok = pts.every(([a, b]) => !this.wet(c.x + a, c.z + b) && this.clearance(c.x + a, c.z + b) > 22);
      if (!ok) continue;
      const score = -c.distanceTo(br.mid) + Math.min(this.clearance(c.x, c.z), 200);
      if (!best || score > best.score) best = { x: c.x, z: c.z, score };
    }
    if (!best) return;
    this.stadium = new Stadium(this.night);
    let top = -Infinity; for (let a = -130; a <= 130; a += 20) for (let b = -110; b <= 110; b += 20) top = Math.max(top, this.heightAt(best.x + a, best.z + b));
    const g = this.stadium.group; g.position.set(best.x, top + 0.8, best.z); // acima do chão em todo o terreno do estádio
    g.rotation.y = Math.atan2(br.mid.z - best.z, br.mid.x - best.x) * -1; // +x local (ponta aberta) aponta para o meio da ponte
    this.group.add(g); this.reserved.push({ x: best.x, z: best.z, rad: 150 });
    this.disposables.push({ dispose: () => this.stadium?.dispose() });
  }

  private wet(x: number, z: number): boolean { return this.heightAt(x, z) < -0.8; }

  /**
   * Cidade de torres mirabolantes: quadras baixas de vidro coladas na pista e, mais longe, as torres
   * (torcida, agulha, vela, gota, floresta, trio...) com um centro denso para dar silhueta.
   */
  private metropolis(bb: ReturnType<Scenery['bounds']>, o: { seed: number; count: number; near: number; accent: number; designs: Design[]; landmark?: Design }): void {
    const r = rng(o.seed); const list: Placement[] = []; const taken: { x: number; z: number; rad: number }[] = [...this.reserved];
    const free = (x: number, z: number, rad: number) => taken.every((t) => (t.x - x) ** 2 + (t.z - z) ** 2 > (t.rad + rad) ** 2);
    const put = (x: number, z: number, d: Design, sc: number, sy: number, ry: number, rad: number) => {
      if (!free(x, z, rad) || this.wet(x, z) || this.wet(x + rad * 0.7, z) || this.wet(x - rad * 0.7, z) || this.wet(x, z + rad * 0.7) || this.wet(x, z - rad * 0.7) || this.nearStart(x, z)) return false;
      taken.push({ x, z, rad }); list.push({ x, z, y: this.heightAt(x, z) - 0.5, ry, design: d, s: sc, sy, tint: GLASS_TINTS[Math.floor(r() * GLASS_TINTS.length)] }); return true;
    };
    // quadras baixas na beira da pista (de frente para ela)
    for (const p of this.alongside(46, 70, 0, 10, 40)) put(p.x, p.z, 'lamina', 0.9 + r() * 0.3, 0.7 + r() * 0.9, p.ry, 36);
    // centro: o ponto (fora da pista e em terra) com mais espaço livre, perto do traçado
    let cx = bb.cx, cz = bb.cz, bestC = -1;
    for (let k = 0; k < 200; k++) {
      const a = r() * Math.PI * 2, d = r() * bb.half * 1.1; const x = bb.cx + Math.cos(a) * d, z = bb.cz + Math.sin(a) * d;
      const c = this.clearance(x, z); if (c > 140 && c < 420 && !this.wet(x, z) && c > bestC) { bestC = c; cx = x; cz = z; }
    }
    if (o.landmark) put(cx, cz, o.landmark, 1, 1, r() * Math.PI, 90);
    const tall = o.designs.length ? o.designs : TALL;
    for (let k = 0; k < o.count * 8 && list.length < o.count; k++) {
      const downtown = k % 3 === 0;
      const a = r() * Math.PI * 2; const d = downtown ? 40 + r() * 380 : bb.half * (0.2 + r() * 1.3);
      const x = (downtown ? cx : bb.cx) + Math.cos(a) * d, z = (downtown ? cz : bb.cz) + Math.sin(a) * d;
      const c = this.clearance(x, z); if (c < 75) continue;
      const des = tall[Math.floor(r() * tall.length)];
      const big = downtown ? 0.85 + r() * 0.5 : c < 200 ? 0.45 + r() * 0.35 : 0.6 + r() * 0.6;
      put(x, z, des, big * (0.9 + r() * 0.2), big, r() * Math.PI * 2, des === 'trio' ? 95 * big : 42 * big);
    }
    const sk = buildSkyline(list, this.night, o.accent, !this.lite);
    this.group.add(sk.group); this.disposables.push({ dispose: sk.dispose });
  }

  /** Calçadão da baía: palmeiras ao longo da pista. */
  private promenade(props: Props | null): void {
    if (!props) return;
    const r = rng(43);
    const palms = this.alongside(5, 18, 0, 1.5, 8).filter((p) => !this.wet(p.x, p.z));
    this.add(props.Palm, palms.map((p) => this.mat(p.x, p.z, r() * 6.3, 0.9 + r() * 0.35)), undefined, !this.lite);
  }

  /**
   * Selva (floresta amazônica): mata densa com árvores gigantes (samaúmas) acima do dossel, açaizeiros
   * na beira do rio, a cachoeira de ~60 m caindo na lagoa logo rio acima da ponte (com névoa e espuma),
   * jacarés tomando sol nas margens e nadando, e peixes saltando da água.
   */
  private selva(props: Props | null, bb: ReturnType<Scenery['bounds']>): void {
    const r = rng(83);
    const br = this.bridges[0];
    const wl = br?.water ?? -1e9;
    const dryLand = (x: number, z: number) => this.heightAt(x, z) > wl + 1.2;
    const fallAt = br ? br.mid.clone().addScaledVector(br.left, br.reachUp - 38) : null;
    const nearFall = (x: number, z: number) => !!fallAt && (x - fallAt.x) ** 2 + (z - fallAt.z) ** 2 < 130 * 130;
    // dossel: copas arredondadas em camadas, tons de verde variados (o "tapete" da floresta)
    const crownG = new THREE.IcosahedronGeometry(1, 1); crownG.scale(1, 0.62, 1);
    const trunkG = new THREE.CylinderGeometry(0.55, 1.1, 1, 6); trunkG.translate(0, 0.5, 0);
    const leaf = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    const bark = new THREE.MeshStandardMaterial({ color: 0x6b5a48, roughness: 1 });
    this.disposables.push(crownG, trunkG, leaf, bark);
    const crowns: THREE.Matrix4[] = []; const ccol: THREE.Color[] = []; const trunks: THREE.Matrix4[] = [];
    const m4 = (x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));
    // cinturão colado na pista (paredão verde dos dois lados) + mata cobrindo tudo até o horizonte
    const step = Math.max(1, Math.round(9 / Math.max(1, this.samples[1].pos.distanceTo(this.samples[0].pos))));
    const beltPer = this.lite ? 0 : 1;
    for (let i = 0; i < this.samples.length; i += step) {
      const sm = this.samples[i];
      for (const side of [1, -1]) for (let k = 0; k < beltPer; k++) {
        const wall = side > 0 ? sm.wallL : sm.wallR; const off = wall + 60 + r() * 90;
        const x = sm.pos.x + sm.left.x * side * off + (r() - 0.5) * 8, z = sm.pos.z + sm.left.z * side * off + (r() - 0.5) * 8;
        if (this.clearance(x, z) < wall + 40 || this.nearStart(x, z) || !dryLand(x, z) || nearFall(x, z)) continue;
        const y = this.heightAt(x, z); const h = 10 + r() * 16; const w = 7 + r() * 7;
        trunks.push(m4(x, y - 0.5, z, 1, h, 1)); crowns.push(m4(x, y + h, z, w, w * (0.8 + r() * 0.5), w, r() * 6));
        ccol.push(new THREE.Color().setHSL(0.23 + r() * 0.11, 0.45 + r() * 0.3, 0.1 + r() * 0.1));
      }
    }
    const N = crowns.length + (this.lite ? 900 : 2600);
    for (let k = 0; k < N * 5 && crowns.length < N; k++) {
      const x = bb.minX - 700 + r() * (bb.maxX - bb.minX + 1400), z = bb.minZ - 700 + r() * (bb.maxZ - bb.minZ + 1400);
      if (this.clearance(x, z) < 110 || this.nearStart(x, z) || !dryLand(x, z) || nearFall(x, z)) continue;
      const y = this.heightAt(x, z); const h = 16 + r() * 14; const w = 13 + r() * 12;
      trunks.push(m4(x, y - 0.5, z, 1.4, h, 1.4)); crowns.push(m4(x, y + h, z, w, w * 0.8, w, r() * 6));
      ccol.push(new THREE.Color().setHSL(0.24 + r() * 0.1, 0.45 + r() * 0.25, 0.1 + r() * 0.1));
    }
    // samaúmas: troncos brancos de 50 m com a copa em guarda-chuva acima de todas
    const giants: THREE.Matrix4[] = []; const gTop: THREE.Matrix4[] = [];
    for (let k = 0; k < 800 && giants.length < (this.lite ? 25 : 70); k++) {
      const x = bb.minX - 300 + r() * (bb.maxX - bb.minX + 600), z = bb.minZ - 300 + r() * (bb.maxZ - bb.minZ + 600);
      if (this.clearance(x, z) < 60 || this.nearStart(x, z) || !dryLand(x, z) || nearFall(x, z)) continue;
      const y = this.heightAt(x, z); const h = 42 + r() * 16;
      giants.push(m4(x, y - 1, z, 2.2, h, 2.2)); gTop.push(m4(x, y + h, z, 26 + r() * 12, 9 + r() * 4, 26 + r() * 12, r() * 6));
      ccol.push(new THREE.Color().setHSL(0.22 + r() * 0.06, 0.4, 0.2 + r() * 0.06));
    }
    const all = [...crowns, ...gTop];
    const im = new THREE.InstancedMesh(crownG, leaf, all.length); all.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, ccol[i]); });
    const it = new THREE.InstancedMesh(trunkG, bark, trunks.length + giants.length); [...trunks, ...giants].forEach((m, i) => it.setMatrixAt(i, m));
    giants.forEach((_, i) => it.setColorAt(trunks.length + i, new THREE.Color(0xd8d2c4))); trunks.forEach((_, i) => it.setColorAt(i, new THREE.Color(0x7a6650)));
    for (const x of [im, it]) { x.castShadow = !this.lite; x.receiveShadow = true; x.computeBoundingSphere(); this.group.add(x); }
    // açaizeiros (palmeiras finas) na beira da pista e do rio
    if (props) {
      const palms = this.alongside(6, 16, 0, 2, 9).filter((p) => dryLand(p.x, p.z));
      this.add(props.Palm, palms.map((p) => this.mat(p.x, p.z, r() * 6.3, 0.9 + r() * 0.5, 1.2 + r() * 0.5)), undefined, !this.lite);
    }
    if (!br) return;
    // ---- cachoeira: lâmina d'água animada caindo do paredão rio acima até a lagoa
    const fallW = Math.min(150, br.half * 1.1); const top = 1.5; const H = top - wl;
    const v0 = br.reachUp - 38; const base = br.mid.clone().addScaledVector(br.left, v0); const yaw = Math.atan2(br.tan.x, br.tan.z);
    const fc = document.createElement('canvas'); fc.width = 128; fc.height = 256; const g = fc.getContext('2d')!;
    for (let x = 0; x < 128; x++) { const a = 0.12 + 0.88 * Math.random() ** 1.6; g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(x, 0, 1, 256); }
    for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(200,225,235,${0.3 + Math.random() * 0.4})`; g.fillRect(Math.random() * 128, Math.random() * 256, 1 + Math.random() * 2, 8 + Math.random() * 40); }
    const ft = new THREE.CanvasTexture(fc); ft.wrapS = ft.wrapT = THREE.RepeatWrapping; ft.repeat.set(fallW / 18, H / 30); this.fall = ft;
    const fallMat = new THREE.MeshStandardMaterial({ map: ft, alphaMap: ft, color: 0xd6e8ee, transparent: true, opacity: 0.92, roughness: 0.25, emissive: 0x30383a, side: THREE.DoubleSide, depthWrite: false });
    // a queda em vários véus de larguras diferentes saindo da borda do paredão (com falhas entre eles)
    const veils: [number, number, number][] = []; // centro u, largura, opacidade
    for (let u = -fallW / 2; u < fallW / 2;) { const w = 9 + r() * 26; if (r() < 0.82) veils.push([u + w / 2, w, 0.7 + r() * 0.25]); u += w + 2 + r() * 10; }
    veils.push([0, fallW * 0.35, 0.95]);
    for (const [u, w, op] of veils) {
      const fg = new THREE.PlaneGeometry(w, H, 4, 12);
      const pos = fg.attributes.position; for (let i = 0; i < pos.count; i++) { const t = 0.5 - pos.getY(i) / H; pos.setZ(i, 10 * t * t + Math.sin(pos.getX(i) * 0.4 + u) * 0.8); pos.setX(i, pos.getX(i) * (1 + 0.35 * t)); } // sai em arco e abre embaixo
      fg.computeVertexNormals();
      const mt = fallMat.clone(); mt.opacity = op; this.disposables.push(mt, fg);
      const f = new THREE.Mesh(fg, mt); const c = base.clone().addScaledVector(br.tan, u);
      f.position.set(c.x, wl + H / 2, c.z); f.lookAt(br.mid.x, wl + H / 2, br.mid.z); this.group.add(f);
    }
    // paredão de rocha atrás da queda (cobre a encosta), relevo irregular
    const wallG = new THREE.PlaneGeometry(fallW + 260, H + 14, 40, 16);
    { const pos = wallG.attributes.position; for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); pos.setZ(i, -6 - 5 * Math.sin(x * 0.07) * Math.cos(y * 0.11) - 3 * Math.sin(x * 0.23 + y * 0.17) - (Math.abs(x) > fallW / 2 ? (Math.abs(x) - fallW / 2) * 0.35 : 0)); } wallG.computeVertexNormals(); }
    const wallM = new THREE.MeshStandardMaterial({ color: 0x3f3a33, roughness: 0.95, flatShading: true }); this.disposables.push(wallG, wallM);
    const wallMesh = new THREE.Mesh(wallG, wallM); wallMesh.position.set(base.x, wl + (H + 14) / 2 - 4, base.z); wallMesh.lookAt(br.mid.x, wl + (H + 14) / 2 - 4, br.mid.z); wallMesh.receiveShadow = true; this.group.add(wallMesh);
    // musgo e samambaias pendendo nas laterais da queda (manchas verdes no paredão)
    this.disposables.push(fallMat, ft);
    // paredão de pedra escura atrás e dos lados da queda
    const rockM = new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 1, flatShading: true }); this.disposables.push(rockM);
    const rockG = new THREE.DodecahedronGeometry(1, 0); this.disposables.push(rockG);
    const rocks: THREE.Matrix4[] = [];
    for (let k = 0; k < 60; k++) {
      const u = (r() - 0.5) * (fallW + 120); const v = v0 + 10 + r() * 30; const y = wl + r() * H;
      if (Math.abs(u) < fallW / 2 - 6 && v < v0 + 18) continue;
      const p = br.mid.clone().addScaledVector(br.tan, u).addScaledVector(br.left, v);
      const s = 8 + r() * 14; rocks.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, y, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 3, r() * 3, r() * 3)), new THREE.Vector3(s, s * (0.6 + r() * 0.6), s)));
    }
    for (let k = 0; k < 26; k++) { const u = (r() - 0.5) * fallW * 1.2; const p = br.mid.clone().addScaledVector(br.tan, u).addScaledVector(br.left, v0 - 10 - r() * 30); const s = 2 + r() * 4; rocks.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, wl - s * 0.4, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 3, r() * 3, r() * 3)), new THREE.Vector3(s * 1.4, s, s))); }
    const rk = new THREE.InstancedMesh(rockG, rockM, rocks.length); rocks.forEach((m, i) => rk.setMatrixAt(i, m)); rk.castShadow = !this.lite; rk.receiveShadow = true; rk.computeBoundingSphere(); this.group.add(rk);
    // espuma na lagoa e névoa subindo do pé da cachoeira
    const foamG = new THREE.CircleGeometry(1, 32); foamG.rotateX(-Math.PI / 2);
    this.foam = new THREE.MeshBasicMaterial({ color: 0xe8f2f4, transparent: true, opacity: 0.3, depthWrite: false });
    const foam = new THREE.Mesh(foamG, this.foam); foam.scale.set(fallW * 0.55, 1, 22); foam.position.set(base.x, wl + 0.05, base.z); foam.rotation.y = yaw; foam.translateZ(-16); this.group.add(foam);
    this.disposables.push(foamG, this.foam);
    const mc = document.createElement('canvas'); mc.width = mc.height = 64; const mg = mc.getContext('2d')!; const gr = mg.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); mg.fillStyle = gr; mg.fillRect(0, 0, 64, 64);
    const mt = new THREE.CanvasTexture(mc);
    const mist = new THREE.PointsMaterial({ map: mt, size: 34, transparent: true, opacity: 0.5, depthWrite: false, color: 0xeef6f8 });
    const mp: number[] = []; for (let k = 0; k < 160; k++) { const p = br.mid.clone().addScaledVector(br.tan, (r() - 0.5) * fallW).addScaledVector(br.left, v0 - 4 - r() * 34); mp.push(p.x, wl + 1 + r() * r() * 30, p.z); }
    const mgeo = new THREE.BufferGeometry(); mgeo.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3));
    this.mist = new THREE.Points(mgeo, mist); this.group.add(this.mist); this.disposables.push(mgeo, mist, mt);
    // ---- jacarés: corpo achatado, cabeça com focinho comprido, cauda e patas (alguns nadando)
    const parts: THREE.BufferGeometry[] = [];
    const body = new THREE.CapsuleGeometry(0.42, 1.8, 4, 8); body.rotateX(Math.PI / 2); body.scale(1, 0.55, 1); parts.push(body);
    const head = new THREE.BoxGeometry(0.5, 0.32, 0.9); head.translate(0, 0.02, 1.45); parts.push(head);
    const snout = new THREE.BoxGeometry(0.32, 0.2, 0.7); snout.translate(0, -0.02, 2.2); parts.push(snout);
    const tail = new THREE.ConeGeometry(0.34, 2.4, 6); tail.rotateX(-Math.PI / 2); tail.scale(1, 0.55, 1); tail.translate(0, 0, -2.2); parts.push(tail);
    for (const [x, z] of [[0.5, 0.7], [-0.5, 0.7], [0.5, -0.7], [-0.5, -0.7]]) { const leg = new THREE.BoxGeometry(0.42, 0.16, 0.2); leg.translate(x, -0.18, z); parts.push(leg); }
    for (const x of [0.16, -0.16]) { const eye = new THREE.SphereGeometry(0.07, 6, 4); eye.translate(x, 0.2, 1.25); parts.push(eye); }
    const crocG = mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p).map((p) => { for (const k of Object.keys(p.attributes)) if (k !== 'position') p.deleteAttribute(k); return p; }), false); crocG.computeVertexNormals();
    const crocM = new THREE.MeshStandardMaterial({ color: 0x3e4a2c, roughness: 0.75, flatShading: true }); this.disposables.push(crocG, crocM);
    const crocs: THREE.Matrix4[] = [];
    for (let k = 0; k < 3000 && crocs.length < 14; k++) {
      const u = (r() - 0.5) * br.half * 2.4; const v = -br.reach * 0.5 + r() * (br.reach * 0.5 + br.reachUp - 60);
      const p = br.mid.clone().addScaledVector(br.tan, u).addScaledVector(br.left, v); const h = this.heightAt(p.x, p.z);
      const swim = crocs.length % 3 === 2;
      if (swim ? h > wl - 1.5 : h < wl + 0.1 || h > wl + 2.2) continue;
      const s = 1.1 + r() * 0.5; crocs.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, swim ? wl - 0.22 * s : h + 0.22 * s, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r() * 6.3, 0)), new THREE.Vector3(s, s, s)));
    }
    if (crocs.length) { const cm = new THREE.InstancedMesh(crocG, crocM, crocs.length); crocs.forEach((m, i) => cm.setMatrixAt(i, m)); cm.castShadow = true; cm.computeBoundingSphere(); this.group.add(cm); }
    // ---- peixes saltando (tucunarés e um pirarucu): arco para fora d'água de tempos em tempos
    const fishG = new THREE.SphereGeometry(1, 10, 6); fishG.scale(0.22, 0.3, 0.8);
    const finG = new THREE.ConeGeometry(0.3, 0.45, 4); finG.rotateX(-Math.PI / 2); finG.translate(0, 0, -0.95);
    const fg2 = mergeGeometries([fishG.toNonIndexed(), finG.toNonIndexed()].map((p) => { for (const k of Object.keys(p.attributes)) if (k !== 'position') p.deleteAttribute(k); return p; }), false); fg2.computeVertexNormals();
    const fishM = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.5, roughness: 0.3 }); this.disposables.push(fishG, finG, fg2, fishM);
    this.fish = new THREE.InstancedMesh(fg2, fishM, 12); this.fishSpots = [];
    for (let k = 0; k < 12; k++) {
      const p = br.mid.clone().addScaledVector(br.tan, (r() - 0.5) * br.half * 1.4).addScaledVector(br.left, v0 - 20 - r() * 260);
      const big = k === 0; this.fishSpots.push({ p, yaw: r() * 6.3, period: 3 + r() * 5, phase: r() * 10, s: big ? 3.2 : 1 + r() * 0.6, wl });
      this.fish.setColorAt(k, new THREE.Color(big ? 0xc0442a : [0xe8b030, 0x9aa890, 0xd8d0b0][k % 3]));
    }
    this.fish.frustumCulled = false; this.group.add(this.fish);
    // ---- barcos de rio indo e vindo sob a ponte: dois recreios (barco regional de dois andares) e uma voadeira
    const mk = (kind: 'recreio' | 'voadeira', hullCol: number, trim: number) => {
      const g = new THREE.Group();
      const M = (c: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o }); this.disposables.push(m); return m; };
      const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => { const geo = new THREE.BoxGeometry(w, h, d); this.disposables.push(geo); const b = new THREE.Mesh(geo, m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
      if (kind === 'recreio') {
        const hull = new THREE.Shape([new THREE.Vector2(-2.3, 0), new THREE.Vector2(2.3, 0), new THREE.Vector2(2.6, 1.6), new THREE.Vector2(-2.6, 1.6)]);
        const hg = new THREE.ExtrudeGeometry(hull, { depth: 17, bevelEnabled: false }); hg.translate(0, -0.9, -8.5);
        const hp = hg.attributes.position; for (let i = 0; i < hp.count; i++) { const z = hp.getZ(i); if (z > 6) { const t = (z - 6) / 2.5; hp.setX(i, hp.getX(i) * (1 - 0.85 * t)); hp.setY(i, hp.getY(i) + t * 0.6); } } // proa afinando
        hg.computeVertexNormals(); this.disposables.push(hg);
        const h = new THREE.Mesh(hg, M(hullCol)); h.castShadow = true; g.add(h);
        const white = M(0xf2f2ee), blue = M(trim), glass = M(0x1c2630, { metalness: 0.4, roughness: 0.2 });
        box(4.6, 2.2, 12, 0, 1.8, -1.5, white); box(4.7, 0.25, 12.2, 0, 2.95, -1.5, blue); // 1º andar
        box(4.2, 2, 9, 0, 4.1, -2.5, white); box(4.4, 0.25, 9.6, 0, 5.2, -2.5, blue); // 2º andar com toldo
        box(4.62, 0.9, 11, 0, 2.2, -1.5, glass); box(4.22, 0.8, 8, 0, 4.4, -2.5, glass); // janelas corridas
        box(2.2, 1.6, 2, 0, 6, 0.8, white); box(2.4, 0.2, 2.2, 0, 6.9, 0.8, blue); // cabine do comandante
        for (let k = 0; k < 6; k++) box(1.6, 0.05, 0.05, (k % 2 ? 1 : -1) * 1.2, 3.8, -6 + k * 1.6, M([0xd03030, 0x2a7de1, 0xf5c518][k % 3])); // redes coloridas
      } else {
        const hull = new THREE.Shape([new THREE.Vector2(-0.8, 0), new THREE.Vector2(0.8, 0), new THREE.Vector2(1, 0.7), new THREE.Vector2(-1, 0.7)]);
        const hg = new THREE.ExtrudeGeometry(hull, { depth: 6.5, bevelEnabled: false }); hg.translate(0, -0.35, -3.2); this.disposables.push(hg);
        const hp = hg.attributes.position; for (let i = 0; i < hp.count; i++) { const z = hp.getZ(i); if (z > 2) { const t = (z - 2) / 1.3; hp.setX(i, hp.getX(i) * (1 - 0.9 * t)); hp.setY(i, hp.getY(i) + t * 0.35); } } hg.computeVertexNormals();
        const h = new THREE.Mesh(hg, M(hullCol, { metalness: 0.7, roughness: 0.35 })); h.castShadow = true; g.add(h);
        box(0.5, 0.8, 0.6, 0, 0.5, -3.3, M(0x222222)); box(0.4, 0.9, 0.4, 0, 0.9, -2.4, M(trim)); box(0.4, 0.9, 0.4, 0.3, 0.9, 0.5, M(0xf5c518)); // motor de popa e dois ribeirinhos
      }
      this.group.add(g); return g;
    };
    const lanes = [{ kind: 'recreio' as const, hull: 0xf2f2ee, trim: 0x1f5fb8, u: -0.18, speed: 4.2, ph: 0 }, { kind: 'recreio' as const, hull: 0xe9e4d8, trim: 0xc8322a, u: 0.2, speed: 3.6, ph: 0.55 }, { kind: 'voadeira' as const, hull: 0xb8bec4, trim: 0x2a8a3a, u: 0.05, speed: 9, ph: 0.3 }];
    const v1 = br.reachUp - 140, v2 = -Math.min(br.reach * 0.7, 900);
    this.boats = lanes.map((l) => ({ g: mk(l.kind, l.hull, l.trim), u: l.u * br.half * 2, speed: l.speed, ph: l.ph, v1, v2, mid: br.mid.clone(), tan: br.tan.clone(), left: br.left.clone(), wl, bob: l.kind === 'voadeira' ? 0.15 : 0.05 }));
  }

  private boats: { g: THREE.Group; u: number; speed: number; ph: number; v1: number; v2: number; mid: THREE.Vector3; tan: THREE.Vector3; left: THREE.Vector3; wl: number; bob: number }[] = [];

  private fall: THREE.Texture | null = null;
  private mist: THREE.Points | null = null;
  private fish: THREE.InstancedMesh | null = null;
  private fishSpots: { p: THREE.Vector3; yaw: number; period: number; phase: number; s: number; wl: number }[] = [];

  update(time: number): void {
    if (this.water) { this.water.offset.x = time * 0.004; this.water.offset.y = time * 0.006; }
    if (this.foam) this.foam.opacity = (this.fall ? 0.18 : 0.35) + (this.fall ? 0.14 : 0.3) * Math.sin(time * 0.9) ** 2; // ondas quebrando
    if (this.fall) this.fall.offset.y = time * 1.6; // água despencando
    if (this.mist) { this.mist.position.y = Math.sin(time * 0.4) * 1.5; (this.mist.material as THREE.PointsMaterial).opacity = 0.38 + 0.12 * Math.sin(time * 0.7); }
    this.stadium?.update(time);
    for (const b of this.boats) { // vai e volta pelo rio (vira no fim de cada trecho)
      const L = b.v1 - b.v2; const T = (L * 2) / b.speed; const t = ((time / T + b.ph) % 1 + 1) % 1; const up = t < 0.5; const f = up ? t * 2 : 2 - t * 2;
      const v = b.v2 + L * f; const u = b.u * (up ? 1 : -1);
      b.g.position.set(b.mid.x + b.tan.x * u + b.left.x * v, b.wl + Math.sin(time * 1.3 + b.ph * 9) * b.bob, b.mid.z + b.tan.z * u + b.left.z * v);
      b.g.rotation.set(Math.sin(time * 0.9 + b.ph * 5) * 0.015, Math.atan2(b.left.x, b.left.z) + (up ? 0 : Math.PI), 0);
    }
    if (this.fish) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
      this.fishSpots.forEach((f, i) => {
        const t = ((time + f.phase) % f.period) / 1.1; // salto de 1,1 s a cada `period` s
        const up = t < 1 ? Math.sin(Math.PI * t) : -1;
        const fwd = Math.min(t, 1) * 3 * f.s;
        v.set(f.p.x + Math.sin(f.yaw) * fwd, f.wl + (up > 0 ? up * 2.2 * Math.sqrt(f.s) : -3), f.p.z + Math.cos(f.yaw) * fwd);
        q.setFromEuler(e.set(-Math.cos(Math.PI * Math.min(t, 1)) * 0.9, f.yaw, 0, 'YXZ'));
        this.fish!.setMatrixAt(i, m.compose(v, q, s.setScalar(f.s)));
      });
      this.fish.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.group.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
  }
}

/** UV planar em caixa (para grades de janelas nos prédios). */
function boxUv(g: THREE.BufferGeometry | null, k = 1 / 14): void {
  if (!g) return;
  const pos = g.attributes.position; const nor = g.attributes.normal; const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), az = Math.abs(nor.getZ(i));
    uv[i * 2] = (ax > az ? pos.getZ(i) : pos.getX(i)) * k; uv[i * 2 + 1] = pos.getY(i) * k * 2;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
