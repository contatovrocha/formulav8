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
import * as THREE from 'three';
import LOOK from './look.json';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LayoutId, TrackSample } from './Track';
import { normalFromNoise, windowTexture } from './textures';

export type ThemeId = 'vale' | 'costa' | 'serra' | 'dunas' | 'lago' | 'cidade';

export const THEME_OF: Record<string, ThemeId> = { vale: 'vale', costa: 'costa', serra: 'serra', planicie: 'dunas', lago: 'lago', porto: 'cidade' };
export function themeOf(layout: LayoutId | string): ThemeId { return THEME_OF[layout] ?? 'vale'; }

export interface ThemeLook {
  sunElevation: number; sunAzimuth: number; turbidity: number; rayleigh: number;
  fog: number; fogNear: number; fogFar: number;
  hemiSky: number; hemiGround: number; sunColor: number; sunIntensity: number; exposure: number;
  ground: 'grass' | 'sand' | 'urban'; trees: boolean; hills: number | null;
}

export const THEMES: Record<ThemeId, ThemeLook> = {
  vale: { sunElevation: 6, sunAzimuth: 14, turbidity: 7, rayleigh: 2.2, fog: 0xd8a77c, fogNear: 260, fogFar: 1500, hemiSky: 0xffd9b5, hemiGround: 0x2f3b26, sunColor: 0xffc28a, sunIntensity: 3.4, exposure: 0.62, ground: 'grass', trees: true, hills: 0x2c4430 },
  costa: { sunElevation: 38, sunAzimuth: 160, turbidity: 3, rayleigh: 1.2, fog: 0xb9d4ea, fogNear: 400, fogFar: 2600, hemiSky: 0xcfe6ff, hemiGround: 0x5a5040, sunColor: 0xfff4e0, sunIntensity: 3.2, exposure: 0.5, ground: 'grass', trees: false, hills: 0x355a33 },
  serra: { sunElevation: 22, sunAzimuth: 60, turbidity: 2.5, rayleigh: 1.5, fog: 0xc4d3e2, fogNear: 300, fogFar: 2600, hemiSky: 0xdbe8ff, hemiGround: 0x2b3a2a, sunColor: 0xfff1dc, sunIntensity: 3.0, exposure: 0.55, ground: 'grass', trees: true, hills: null },
  dunas: { sunElevation: 3, sunAzimuth: 200, turbidity: 12, rayleigh: 3.2, fog: 0xe39256, fogNear: 220, fogFar: 1800, hemiSky: 0xffb070, hemiGround: 0x6a4424, sunColor: 0xff9a4a, sunIntensity: 3.6, exposure: 0.66, ground: 'sand', trees: false, hills: 0xc08a52 },
  lago: { sunElevation: 14, sunAzimuth: 120, turbidity: 6, rayleigh: 2, fog: 0xb8c4c8, fogNear: 200, fogFar: 1400, hemiSky: 0xd8e4ea, hemiGround: 0x2c3a2a, sunColor: 0xffe8cc, sunIntensity: 2.8, exposure: 0.6, ground: 'grass', trees: true, hills: 0x2c4430 },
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
  propsPromise ??= new GLTFLoader().loadAsync('./models/props.glb').then((g) => {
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

  constructor(theme: ThemeId, private readonly samples: TrackSample[], private readonly night: boolean, private readonly lite: boolean, private readonly startIndex: number, private readonly heightAt: (x: number, z: number) => number = () => 0) {
    this.probe = samples.filter((_, i) => i % 3 === 0);
    const props = propsCache;
    const bb = this.bounds();
    switch (theme) {
      case 'costa': this.costa(props, bb); break;
      case 'serra': this.mountains(bb, 0x5d6670, true); this.forest(props, bb, 'Pine', this.lite ? 250 : 700); break;
      case 'dunas': this.dunas(props, bb); break;
      case 'cidade': this.cidade(props, bb); break;
      case 'lago': this.lake(bb); break;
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

  update(time: number): void {
    if (this.water) { this.water.offset.x = time * 0.004; this.water.offset.y = time * 0.006; }
    if (this.foam) this.foam.opacity = 0.35 + 0.3 * Math.sin(time * 0.9) ** 2; // ondas quebrando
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
