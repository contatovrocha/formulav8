import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyReal } from './realAssets';
import { mergeStaticByMaterial } from './drawCalls';
import { applyPbr } from './visual';
import { BRANDS, boardTexture, brandTexture, getTrackSponsors, sponsorBanner, sponsorBoardTexture } from './brands';
import { THEMES, themeOf, type ThemeId } from './Scenery';
import { GENERATED_LAYOUTS } from './layouts.gen';
import { bedAt, buildBridges, findBridges, type Bridge, type BridgeStyle } from './bridges';
import { applyWidthAndWalls, layoutProfile, type ProfilePoint } from '../simulation/track/layoutProfile';
import { DEFAULT_LINE, racingLine } from '../simulation/ai/racingLine';
import { cornerSigns, type CornerSign } from '../simulation/track/cornerSigns';
import { DEFAULT_SETUP, setupCoefficients } from '../simulation/FormulaVehicle';
import { EVO26 } from '../simulation/params';
import { PIT, boxS, inLimiter, pitLaneLat, pitRel, pitWallRange } from '../simulation/pitLane';
import {
  armcoTexture, asphaltTexture, checkerTexture, gravelTexture, sandTexture, marblesTexture, normalFromNoise, rubberTexture, crowdTexture, fenceTexture, grassTexture, windowTexture,
} from './textures';

export const HALF_WIDTH = 7;
export const KERB_WIDTH = 1.6;
/** Caixa de brita (piçarra) nas curvas: de GRAVEL_FROM a GRAVEL_TO metros além da zebra. */
export const GRAVEL_FROM = 3.5;
export const GRAVEL_TO = 14;
export const WALL_OFFSET = 19;

export interface TrackSample {
  pos: THREE.Vector3;
  tan: THREE.Vector3;
  left: THREE.Vector3;
  dist: number;
  curv: number; // + vira à esquerda, - vira à direita (1/m)
  corner: boolean;
  wallL: number;
  wallR: number;
  /** meia-largura do asfalto aqui (m): cada circuito tem a sua (rua 4,75–5,5; autódromo 6–7) */
  hw: number;
  /** trecho dentro de túnel */
  tunnel: boolean;
  /** trecho sobre ponte (água ou desfiladeiro embaixo) */
  bridge?: boolean;
}

export interface TrackQuery {
  index: number;
  lateral: number; // + lado esquerdo
  sample: TrackSample;
}

// Circuitos originais (≈ 4,3–5,6 km), gerados por tools/circuits.mts a partir de retas e arcos:
// vale, costa e serra são rápidos (retas longas, curvas de alta); planicie, lago e porto são
// sinuosos, com esses e freadas fortes no fim das retas para ultrapassar.
export type LayoutId = keyof typeof GENERATED_LAYOUTS;
export const LAYOUT_IDS = Object.keys(GENERATED_LAYOUTS) as LayoutId[];
export const LAYOUTS = GENERATED_LAYOUTS as unknown as Record<LayoutId, [number, number][]>;

const SPACING = 2;
/** Garagens dos boxes: fundo e pé-direito (m). */
export const GARAGE_DEPTH = 10;
export const GARAGE_HEIGHT = 4.6;
/** Amplitude do relevo (m) por traçado; os demais são planos. */
const ELEVATION: Record<string, number> = { lago: 5 };
/** Estilo de cada ponte do circuito, na ordem da volta. */
const BRIDGE_STYLES: Record<string, BridgeStyle[]> = { baia: ['estaiada', 'arco'], jardim: ['arco'], selva: ['vale'], neon: ['pensil', 'arco'] };
/** Cor das luzes das pontes (LED dos cabos/arcos). */
const BRIDGE_ACCENT: Record<string, number> = { baia: 0x7fd8ff, jardim: 0xffd48a, selva: 0xffe2a8, neon: 0xff4fd8 }; // os circuitos desenhados (vale, costa, serra, planicie) têm relevo próprio

export class Track {
  readonly samples: TrackSample[] = [];
  readonly length: number;
  readonly group = new THREE.Group();
  readonly startIndex: number;
  readonly startLights: THREE.MeshStandardMaterial[] = [];
  /** Pontos das arquibancadas (para o som da torcida) e texturas de público (animadas). */
  readonly standPoints: THREE.Vector3[] = [];
  private readonly crowdMaps: THREE.Texture[] = [];
  /** Ola: onda que percorre as arquibancadas (o público "levanta" e clareia quando ela passa). */
  private readonly waveU = { uTime: { value: 0 }, uWave: { value: 0.5 } };
  private ola<T extends THREE.MeshStandardMaterial>(mat: T): T {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.waveU.uTime; sh.uniforms.uWave = this.waveU.uWave;
      sh.vertexShader = 'varying vec3 vOlaW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vOlaW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = 'uniform float uTime; uniform float uWave; varying vec3 vOlaW;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
        float olaA = (vOlaW.x * 0.71 + vOlaW.z * 0.71) * 0.045 - uTime * 1.6;
        float ola = smoothstep(0.55, 1.0, sin(olaA)) * uWave;
        vec4 sampledDiffuseColor = texture2D(map, vMapUv + vec2(0.0, -ola * 0.07));
        diffuseColor *= sampledDiffuseColor;
        diffuseColor.rgb *= 1.0 + ola * 0.55;`);
    };
    return mat;
  }

  readonly theme: ThemeId;
  /** pontes (com a faixa de água/desfiladeiro embaixo) */
  bridges: Bridge[] = [];
  /** estádio no miolo da curva em meia-lua depois da ponte (Metrópole Aurora): centro, eixo longo (x local) e cota do platô */
  arena: { x: number; z: number; ax: number; az: number; y: number; r: number } | null = null;
  private bridgeAccent = 0x9fd8ff;
  private readonly bridgeGlow: { m: THREE.MeshStandardMaterial; night: number }[] = [];
  private readonly profile: ((frac: number) => ProfilePoint) | null;
  private grade = new Float32Array(0);
  private vcurv = new Float32Array(0);

  constructor(private readonly lite = false, layout: LayoutId = 'vale', private readonly wet = false) {
    this.theme = themeOf(layout);
    const curve = new THREE.CatmullRomCurve3(LAYOUTS[layout].map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
    this.length = curve.getLength();
    const n = Math.round(this.length / SPACING);
    const pts = curve.getSpacedPoints(n).slice(0, n);
    const step = this.length / n;

    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];
      const tan = next.clone().sub(prev).normalize();
      this.samples.push({
        pos: pts[i], tan, left: new THREE.Vector3(tan.z, 0, -tan.x), dist: i * step,
        curv: 0, corner: false, wallL: WALL_OFFSET, wallR: WALL_OFFSET, hw: HALF_WIDTH, tunnel: false,
      });
    }
    // curvatura assinada, suavizada
    const raw = this.samples.map((_, i) => {
      const a = this.samples[(i - 2 + n) % n].tan;
      const b = this.samples[(i + 2) % n].tan;
      const cross = a.z * b.x - a.x * b.z; // >0 = gira para a esquerda (+x quando indo em +z)
      return -Math.asin(THREE.MathUtils.clamp(cross, -1, 1)) / (4 * step) * -1;
    });
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -4; k <= 4; k++) sum += raw[(i + k + n) % n];
      this.samples[i].curv = sum / 9;
    }
    // zebras/escapes onde a curva é fechada (com dilatação)
    for (let i = 0; i < n; i++) {
      let corner = false;
      for (let k = -8; k <= 8 && !corner; k++) if (Math.abs(this.samples[(i + k + n) % n].curv) > 1 / 160) corner = true;
      this.samples[i].corner = corner;
    }
    // muros não podem cruzar o centro da curva
    for (let i = 0; i < n; i++) {
      let wl = WALL_OFFSET; let wr = WALL_OFFSET;
      for (let k = -10; k <= 10; k++) {
        const c = this.samples[(i + k + n) % n].curv;
        if (c > 0) wl = Math.min(wl, 0.85 / c);
        if (c < 0) wr = Math.min(wr, 0.85 / -c);
      }
      this.samples[i].wallL = wl;
      this.samples[i].wallR = wr;
    }
    // largura própria do circuito, guard-rail colado nas ruas e túnel (perfil desenhado)
    this.profile = layoutProfile(layout);
    const prof = this.profile;
    const at = (i: number): ProfilePoint => (prof ? prof(i / n) : { y: 0, width: HALF_WIDTH * 2, wall: 0, tunnel: false });
    const hw: number[] = new Array(n);
    applyWidthAndWalls(n, at, KERB_WIDTH, HALF_WIDTH, this.samples, hw);
    for (let i = 0; i < n; i++) { this.samples[i].hw = hw[i]; this.samples[i].tunnel = at(i).tunnel; this.samples[i].bridge = !!at(i).bridge; }

    this.startIndex = Math.round(60 / step);
    this.buildElevation(layout, step);
    this.bridges = findBridges(this.samples, BRIDGE_STYLES[layout] ?? ['estaiada'], this.theme === 'selva', layout === 'neon');
    if (layout === 'neon') this.arena = this.findArena();
    this.bridgeAccent = BRIDGE_ACCENT[layout] ?? 0x9fd8ff;
    this.build();
  }

  /**
   * Relevo suave (só em alguns circuitos): soma de duas ondulações ao longo da volta, plano na
   * reta dos boxes. Rampas de 2–3%; grava altura, inclinação e curvatura vertical por amostra.
   */
  private buildElevation(layout: string, step: number): void {
    const amp = ELEVATION[layout] ?? 0;
    const n = this.samples.length; const L = this.length;
    this.grade = new Float32Array(n); this.vcurv = new Float32Array(n);
    const prof = this.profile;
    if (!amp && !prof) return;
    const sd = this.samples[this.startIndex].dist;
    const ph = layout.length * 1.7;
    const h = this.samples.map((q) => {
      let rel = q.dist - sd; rel -= Math.round(rel / L) * L; // -L/2..L/2 em relação à largada
            const win = rel > -260 && rel < 140 ? 0 : rel >= 140 ? THREE.MathUtils.smoothstep(rel, 140, 380) : 1 - THREE.MathUtils.smoothstep(rel, -480, -260);
      const u = (q.dist / L) * Math.PI * 2;
      if (prof) return prof(q.dist / L).y; // relevo desenhado (Interlagos/Mônaco/Spa/Monza): reta dos boxes plana
      return amp * (0.62 * Math.sin(u + ph) + 0.38 * Math.sin(2 * u + ph * 1.3) + 0.18 * Math.sin(3 * u + ph * 0.7)) * win;
    });
    // suaviza e grava
    for (let i = 0; i < n; i++) {
      let sum = 0; for (let k = -10; k <= 10; k++) sum += h[(i + k + n) % n];
      this.samples[i].pos.y = sum / 21;
    }
    for (let i = 0; i < n; i++) {
      const a = this.samples[(i - 1 + n) % n].pos.y, b = this.samples[i].pos.y, c = this.samples[(i + 1) % n].pos.y;
      this.grade[i] = (c - a) / (2 * step);
      this.vcurv[i] = (c - 2 * b + a) / (step * step);
    }
  }

  /** Altura, inclinação (+ = subindo no sentido da volta) e curvatura vertical na distância absoluta d. */
  elevAt(d: number): { y: number; grade: number; vc: number } {
    const n = this.samples.length; const f = (((d % this.length) + this.length) % this.length) / (this.length / n);
    const i0 = Math.floor(f) % n, i1 = (i0 + 1) % n, t = f - Math.floor(f);
    return { y: this.samples[i0].pos.y * (1 - t) + this.samples[i1].pos.y * t, grade: this.grade[i0] * (1 - t) + this.grade[i1] * t, vc: this.vcurv[i0] };
  }

  /** Altura do terreno em (x, z): acompanha a pista perto dela e volta ao nível 0 longe. */
  /** Centro da curva de 180° que vem logo depois da 1ª ponte: o estádio fica dentro dela. */
  private findArena(): Track['arena'] {
    const br = this.bridges[0]; if (!br) return null;
    const n = this.samples.length; let turned = 0; let i = br.i1; const at: number[] = [];
    const marks = [Math.PI / 18, Math.PI / 2, Math.PI * 17 / 18];
    for (let k = 0; k < n / 3 && at.length < 3; k++, i = (i + 1) % n) {
      const a = this.samples[i].tan, b = this.samples[(i + 1) % n].tan;
      turned += Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);
      if (Math.abs(turned) >= marks[at.length]) at.push(i);
    }
    if (at.length < 3) return null;
    // centro do círculo que passa pelo começo, meio e fim da meia-lua
    const [p, q, r] = at.map((j) => this.samples[j].pos);
    const d = 2 * (p.x * (q.z - r.z) + q.x * (r.z - p.z) + r.x * (p.z - q.z));
    const s2 = (v: THREE.Vector3) => v.x * v.x + v.z * v.z;
    const cx = (s2(p) * (q.z - r.z) + s2(q) * (r.z - p.z) + s2(r) * (p.z - q.z)) / d;
    const cz = (s2(p) * (r.x - q.x) + s2(q) * (p.x - r.x) + s2(r) * (q.x - p.x)) / d;
    let rad = 0; for (let j = at[0]; j !== at[2]; j = (j + 1) % n) rad += Math.hypot(this.samples[j].pos.x - cx, this.samples[j].pos.z - cz);
    rad /= ((at[2] - at[0] + n) % n) || 1;
    return { x: cx, z: cz, ax: br.left.x, az: br.left.z, y: 8, r: rad }; // platô um pouco abaixo da pista: de cima da curva se vê o gramado
  }

  heightAt(x: number, z: number): number {
    const h = this.heightRaw(x, z); const A = this.arena;
    if (!A) return h;
    // platô do estádio: chão plano na cota do estádio, rampa até o terreno normal em 33 m
    const dx = x - A.x, dz = z - A.z; const lx = Math.abs(dx * A.ax + dz * A.az), lz = Math.abs(-dx * A.az + dz * A.ax);
    const ox = Math.max(0, lx - 124), oz = Math.max(0, lz - 104); const d = Math.hypot(ox, oz);
    const W = Math.max(30, A.r - 12 - 124); // talude até a beira da pista: de cima da curva se enxerga o gramado
    if (d >= W) return h;
    const k = 1 - THREE.MathUtils.smoothstep(d, 0, W);
    return h + (A.y - 0.3 - h) * k;
  }

  private heightRaw(x: number, z: number): number {
    if (!this.hasElevation) return 0;
    let best = Infinity; let y = 0; let bi = 0;
    const n = this.samples.length;
    for (let i = 0; i < n; i += 4) {
      const q = this.samples[i].pos; const d = (q.x - x) ** 2 + (q.z - z) ** 2;
      if (d < best) { best = d; y = q.y; bi = i; }
    }
    // refina na vizinhança (rampas de até ~20%: o terreno não pode furar o asfalto entre amostras)
    for (let k = -4; k <= 4; k++) {
      const q = this.samples[(bi + k + n) % n].pos; const d = (q.x - x) ** 2 + (q.z - z) ** 2;
      if (d < best) { best = d; y = q.y; }
    }
    const dist = Math.sqrt(best);
    if (this.bridges.length) {
      // pontes: embaixo do tabuleiro o chão é o fundo da água/desfiladeiro; longe da pista também
      const base = bedAt(this.bridges, x, z);
      const k = THREE.MathUtils.smoothstep(dist, 40, 320);
      const onBridge = this.samples[bi].bridge || this.samples[(bi + 6) % n].bridge && this.samples[(bi - 6 + n) % n].bridge;
      if (onBridge && dist > 6) return base;
      return y * (1 - k) + base * k - 0.35 * (1 - THREE.MathUtils.smoothstep(dist, 12, 30));
    }
    return y * (1 - THREE.MathUtils.smoothstep(dist, 40, 320)) - 0.35 * (1 - THREE.MathUtils.smoothstep(dist, 12, 30));
  }

  get hasElevation(): boolean { return this.samples.some((q) => q.pos.y !== 0); }

  query(x: number, z: number, hint = -1): TrackQuery {
    const n = this.samples.length;
    let best = 0; let bestD = Infinity;
    const scan = (i: number) => {
      const s = this.samples[(i + n) % n];
      const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2;
      if (d < bestD) { bestD = d; best = (i + n) % n; }
    };
    if (hint >= 0) for (let k = -30; k <= 30; k++) scan(hint + k);
    if (hint < 0 || bestD > 40 * 40) for (let i = 0; i < n; i++) scan(i);
    const s = this.samples[best];
    const lateral = (x - s.pos.x) * s.left.x + (z - s.pos.z) * s.left.z;
    return { index: best, lateral, sample: s };
  }

  bounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const xs = this.samples.map((p) => p.pos.x); const zs = this.samples.map((p) => p.pos.z);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  }

  minimap(): [number, number][] {
    return this.samples.filter((_, i) => i % 4 === 0).map((s) => [s.pos.x, s.pos.z]);
  }

  // ---------------------------------------------------------------- geometria
  private ribbon(from: (s: TrackSample) => number, to: (s: TrackSample) => number, y: number, vScale: number,
    material: THREE.Material, filter?: (s: TrackSample) => boolean): THREE.Mesh {
    const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
    const n = this.samples.length;
    let run = -1;
    for (let i = 0; i <= n; i++) {
      const s = this.samples[i % n];
      const ok = !filter || filter(s);
      if (!ok) { run = -1; continue; }
      const a = s.pos.clone().addScaledVector(s.left, from(s));
      const b = s.pos.clone().addScaledVector(s.left, to(s));
      const base = pos.length / 3;
      pos.push(a.x, a.y + y, a.z, b.x, b.y + y, b.z);
      const v = (i === n ? this.length : s.dist) * vScale;
      uv.push(0, v, 1, v);
      if (run >= 0) idx.push(run, run + 1, base, run + 1, base + 1, base);
      run = base;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // garante normal para cima
    const nrm = g.getAttribute('normal');
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    return m;
  }

  private wall(offset: (s: TrackSample) => number, y0: number, y1: number, uScale: number, material: THREE.Material, filter?: (s: TrackSample) => boolean): THREE.Mesh {
    const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
    const n = this.samples.length;
    let prev = false;
    for (let i = 0; i <= n; i++) {
      const s = this.samples[i % n];
      const ok = !filter || filter(s);
      const p = s.pos.clone().addScaledVector(s.left, offset(s));
      pos.push(p.x, p.y + y0, p.z, p.x, p.y + y1, p.z);
      const u = (i === n ? this.length : s.dist) * uScale;
      uv.push(u, 0, u, 1);
      if (i > 0 && ok && prev) { const b = i * 2; idx.push(b - 2, b, b - 1, b - 1, b, b + 1); }
      prev = ok;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    return m;
  }

  /** Zebra elevada em perfil (rampa, topo arredondado, degrau externo), listras de 2,5 m. */
  private kerbs(side: 1 | -1): THREE.Mesh {
    const pos: number[] = []; const col: number[] = [];
    const n = this.samples.length;
    const red = new THREE.Color(0xc81e26); const white = new THREE.Color(0xf4f4f2);
    // perfil transversal: [distância a partir da borda da pista, altura]
    const prof: [number, number][] = [[0, 0.02], [0.25, 0.07], [0.5, 0.105], [KERB_WIDTH - 0.45, 0.115], [KERB_WIDTH - 0.15, 0.09], [KERB_WIDTH, 0.03]];
    for (let i = 0; i < n; i++) {
      const s = this.samples[i]; const t = this.samples[(i + 1) % n];
      if (!s.corner || !t.corner) continue;
      const stripe = Math.floor(s.dist / 2.5) % 2 === 0 ? red : white;
      const ring = (q: TrackSample) => prof.map(([o, hgt]) => { const p = q.pos.clone().addScaledVector(q.left, side * (q.hw + o)); p.y = q.pos.y + hgt; return p; });
      const A = ring(s), B = ring(t);
      for (let k = 0; k < prof.length - 1; k++) {
        const quad = [A[k], A[k + 1], B[k], A[k + 1], B[k + 1], B[k]];
        const ordered = side > 0 ? [quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]] : quad;
        const shade = k === 0 ? 0.92 : 1; // rampa um pouco mais escura (sujeira de pneu)
        for (const p of ordered) { pos.push(p.x, p.y, p.z); col.push(stripe.r * shade, stripe.g * shade, stripe.b * shade); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, applyPbr(new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'kerb_red', { maps: false }));
    m.receiveShadow = true; m.castShadow = false;
    return m;
  }

  private build(): void {
    const off = (u: number) => ({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -u, polygonOffsetUnits: -u * 4 });

    const look = THEMES[this.theme];
    const grassTex = look.ground === 'sand' ? sandTexture() : look.ground === 'urban' ? asphaltTexture() : grassTexture();
    grassTex.repeat.set(260, 260);
    const grassN = normalFromNoise(256, 21, 5); grassN.repeat.set(900, 900);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000, 120, 120), new THREE.MeshStandardMaterial({ map: grassTex, normalMap: grassN, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 1, color: look.ground === 'urban' ? 0x9a9c9e : 0xffffff }));
    if (look.ground === 'grass') applyPbr(ground.material, 'grass_field', { repeat: 260, bump: false });
    // chão fotografado: grama aparada (tingida de verde de gramado) ou areia; placa de 4 m com antirrepetição
    if (look.ground !== 'urban') applyReal(ground.material, { name: look.ground === 'sand' ? 'sand' : 'grass', repeat: [1500, 1500], normalScale: 0.8, macro: true, tint: look.groundTint ?? (look.ground === 'sand' ? 0xffffff : new THREE.Color(0.4, 0.76, 0.38)) }); // verde de gramado aparado ao sol, sem puxar para o limão (referência onboard)
    ground.rotation.x = -Math.PI / 2; { const bb = this.bounds(); ground.position.set((bb.minX + bb.maxX) / 2, -0.12, (bb.minZ + bb.maxZ) / 2); } ground.receiveShadow = true;
    if (this.hasElevation) { // terreno acompanha o relevo da pista
      ground.geometry.dispose(); ground.geometry = new THREE.PlaneGeometry(6000, 6000, 300, 300);
      const gp = ground.geometry.attributes.position; const cx = ground.position.x, cz = ground.position.z;
      const bb2 = this.bounds();
      for (let i = 0; i < gp.count; i++) {
        const wz = cz - gp.getY(i);
        gp.setZ(i, this.theme === 'costa' && wz < bb2.minZ - 26 ? -3 : this.heightAt(cx + gp.getX(i), wz)); // praia e mar ficam por cima
      }
      ground.geometry.computeVertexNormals();
    }
    this.group.add(ground);

    const asphalt = asphaltTexture(); asphalt.repeat.set(2, 1);
    const asphaltN = normalFromNoise(512, 9, 7, 120); asphaltN.repeat.set(8, 1);
    const asphaltMat = new THREE.MeshStandardMaterial({ map: asphalt, normalMap: asphaltN, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.82, metalness: 0.03, ...off(1) });
    applyPbr(asphaltMat, 'asphalt_track', { repeat: 3, bump: false });
    // asfalto fotografado (Poly Haven): 14,4 m de largura em ~6 placas de 2,4 m; rugosidade da foto
    applyReal(asphaltMat, { name: 'asphalt', repeat: [6, 2.5], rough: !this.wet, normalScale: this.wet ? 0.35 : 1.1, macro: true, detail: true, tint: this.wet ? 0x5a6068 : new THREE.Color(5.5, 6.0, 5.95) }); // a foto do Poly Haven é marrom (66/59/53): tinta que neutraliza para o cinza claro de pista em uso (referência onboard de Monza)
    if (!this.wet) asphaltMat.roughness = 0.96; // asfalto seco: brilho rasante do céu contido (lavava a pista de leite)
    if (this.wet) { asphaltMat.color.setHex(0x2a2e33); asphaltMat.roughness = 0.24; asphaltMat.envMapIntensity = 0.5; asphaltMat.normalScale.set(0.35, 0.35); }
    this.group.add(this.ribbon((q) => -q.hw - 0.2, (q) => q.hw + 0.2, 0.02, 1 / 6, asphaltMat));
    // borracha na trajetória ideal (mais escura e lisa, como numa pista em uso)
    const line = racingLine(this.samples.map((q) => q.curv), { ...DEFAULT_LINE, halfWidth: HALF_WIDTH - 1.6 });
    const rubber = new THREE.MeshStandardMaterial({ map: rubberTexture(), transparent: true, opacity: this.wet ? 1 : 0.55, depthWrite: false, roughness: this.wet ? 0.1 : 0.55, ...off(1.5) });
    const lineAt = new Map(this.samples.map((q, i) => [q, line[i]] as const));
    this.group.add(this.ribbon((q) => Math.max(-q.hw, Math.min(q.hw - 2.6, lineAt.get(q)! * (q.hw - 1.6) / (HALF_WIDTH - 1.6) - 1.3)), (q) => Math.max(-q.hw + 2.6, Math.min(q.hw, lineAt.get(q)! * (q.hw - 1.6) / (HALF_WIDTH - 1.6) + 1.3)), 0.025, 1 / 20, rubber));

    const runoffMat = applyPbr(new THREE.MeshStandardMaterial({ map: asphalt, color: 0xa8aeb3, ...off(1) }), 'asphalt_track', { repeat: 3 });
    applyReal(runoffMat, { name: 'asphalt', repeat: [3, 5], rough: true, macro: true, tint: 0xe2e4e6 });
    const runEdge = (q: TrackSample) => q.hw + KERB_WIDTH;
    // escape: faixa de asfalto colada na zebra e depois caixa de brita de piçarra até o muro
    const gEdge = (q: TrackSample) => runEdge(q) + GRAVEL_FROM;
    this.group.add(this.ribbon(runEdge, (s) => Math.max(runEdge(s), Math.min(s.wallL - 1, gEdge(s))), 0.015, 1 / 14, runoffMat, (s) => s.corner && s.wallL - 1 > runEdge(s)));
    this.group.add(this.ribbon((s) => -Math.max(runEdge(s), Math.min(s.wallR - 1, gEdge(s))), (q) => -runEdge(q), 0.015, 1 / 14, runoffMat, (s) => s.corner && s.wallR - 1 > runEdge(s)));
    const gravel = gravelTexture(); gravel.repeat.set(1.2, 1); gravel.anisotropy = 8;
    const gravelN = normalFromNoise(512, 41, 9, 0); gravelN.repeat.set(4, 4);
    const gravelMat = new THREE.MeshStandardMaterial({ map: gravel, normalMap: gravelN, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 1, color: this.wet ? 0x8a6a55 : 0xffffff, ...off(1) });
    applyReal(gravelMat, { name: 'gravel', repeat: [6, 4], normalScale: 1.4, macro: true, tint: this.wet ? 0x8a7a6a : 0xf2ece4 });
    this.group.add(this.ribbon(gEdge, (s) => Math.max(gEdge(s) + 0.5, Math.min(s.wallL - 0.6, runEdge(s) + GRAVEL_TO)), 0.012, 1 / 8, gravelMat, (s) => s.corner && s.wallL - 1 > gEdge(s) + 1));
    this.group.add(this.ribbon((s) => -Math.max(gEdge(s) + 0.5, Math.min(s.wallR - 0.6, runEdge(s) + GRAVEL_TO)), (s) => -gEdge(s), 0.012, 1 / 8, gravelMat, (s) => s.corner && s.wallR - 1 > gEdge(s) + 1));

    const lineMat = new THREE.MeshStandardMaterial({ color: 0xf0f0ee, roughness: 0.6, ...off(2) });
    this.group.add(this.ribbon((q) => q.hw - 0.5, (q) => q.hw - 0.2, 0.03, 1, lineMat));
    this.group.add(this.ribbon((q) => -q.hw + 0.2, (q) => -q.hw + 0.5, 0.03, 1, lineMat));
    this.group.add(this.kerbs(1), this.kerbs(-1));

    // guard-rail Armco (aço galvanizado) sobre postes
    const armco = applyPbr(new THREE.MeshStandardMaterial({ map: armcoTexture(), side: THREE.DoubleSide }), 'barrier_steel', { repeat: 2 });
    // na reta dos boxes o guard-rail esquerdo abre para a entrada/saída do pit lane e vira muro dos boxes
    const notPit = (q: TrackSample) => !this.inPitGap(q);
    this.group.add(this.wall((s) => s.wallL, 0.25, 1.0, 1 / 4, armco, notPit));
    this.group.add(this.wall((s) => -s.wallR, 0.25, 1.0, -1 / 4, armco));
    const postMat = applyPbr(new THREE.MeshStandardMaterial(), 'barrier_steel', { color: true, bump: false });
    this.group.add(this.wall((s) => s.wallL + 0.08, 0, 0.25, 1, postMat, notPit), this.wall((s) => -s.wallR - 0.08, 0, 0.25, 1, postMat));
    // marbles: borracha solta do lado de fora das curvas
    const marbles = new THREE.MeshStandardMaterial({ map: marblesTexture(), transparent: true, depthWrite: false, roughness: 0.9, ...off(1.6) });
    this.group.add(this.ribbon((q) => (q.curv < 0 ? q.hw - 3 : -q.hw + 0.3), (q) => (q.curv < 0 ? q.hw - 0.3 : -q.hw + 3), 0.027, 1 / 9, marbles, (q) => q.corner));
    const fenceTex = fenceTexture(); fenceTex.repeat.set(1, 2);
    const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 });
    if (!this.lite) {
      this.group.add(this.wall((s) => s.wallL + 0.1, 1.1, 4.2, 1 / 3, fenceMat, (s) => notPit(s) && !s.tunnel && !s.bridge));
      this.group.add(this.wall((s) => -s.wallR - 0.1, 1.1, 4.2, 1 / 3, fenceMat, (s) => !s.tunnel && !s.bridge));
    }

    if (this.samples.some((q) => q.tunnel)) this.buildTunnel();
    if (this.bridges.length) {
      const b = buildBridges(this.samples, this.bridges, false, this.bridgeAccent);
      this.group.add(b.group);
      this.bridgeGlow.push(...b.glow);
    }

    this.buildStartArea();
    this.buildPitLane();
    this.buildGrandstands();
    this.buildGantries();
    this.buildAdBoards();
    this.buildBrakeZones();
    this.buildCornerSigns();
    if (look.trees) this.buildTrees();
    if (look.hills !== null) this.buildHills(look.hills);
  }

  /**
   * Túnel do circuito de rua: paredes de concreto coladas ao guard-rail, teto a 6,5 m (faz sombra) e
   * duas fileiras de luminárias no teto. A transição de luz (dia → túnel → dia) fica na RaceScene.
   */
  private buildTunnel(): void {
    const inT = (q: TrackSample) => q.tunnel;
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8d8f91, roughness: 0.92, side: THREE.DoubleSide });
    applyPbr(concrete, 'barrier_steel', { color: false, bump: false });
    concrete.color.setHex(0x8d8f91); concrete.metalness = 0;
    const H = 6.5;
    const wl = this.wall((q) => q.wallL + 0.3, 0, H, 1 / 6, concrete, inT);
    const wr = this.wall((q) => -q.wallR - 0.3, 0, H, 1 / 6, concrete, inT);
    const roof = this.ribbon((q) => -q.wallR - 0.4, (q) => q.wallL + 0.4, H, 1 / 6, concrete, inT);
    for (const m of [wl, wr, roof]) { m.castShadow = true; m.receiveShadow = true; m.name = 'EVO26_Tunnel'; }
    const lamp = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff1d6, emissiveIntensity: 2.2, side: THREE.DoubleSide });
    const lampOn = (q: TrackSample) => q.tunnel && Math.floor(q.dist / 6) % 2 === 0;
    const l1 = this.ribbon(() => -2.4, () => -2.1, H - 0.05, 1, lamp, lampOn);
    const l2 = this.ribbon(() => 2.1, () => 2.4, H - 0.05, 1, lamp, lampOn);
    for (const l of [l1, l2]) { l.receiveShadow = false; l.name = 'EVO26_TunnelLights'; }
    this.group.add(wl, wr, roof, l1, l2);
  }

  /** Distância (m) da amostra até a linha de largada, em [-L/2, L/2). */
  pitS(q: TrackSample): number { return pitRel(q.dist - this.samples[this.startIndex].dist, this.length); }

  /** Trecho em que o guard-rail esquerdo some (abertura do pit lane e muro dos boxes). */
  private inPitGap(q: TrackSample): boolean { const s = this.pitS(q); return s > PIT.inStart + 30 && s < PIT.outEnd - 20; }

  /** Amostra mais perto de `s` metros da linha de largada. */
  private sampleAtS(s: number): TrackSample {
    const n = this.samples.length; const step = this.length / n;
    return this.samples[(((this.startIndex + Math.round(s / step)) % n) + n) % n];
  }

  /** Ponto dentro da área da reta dos boxes (pit lane, garagens, arquibancada): sem árvores. */
  private inStartArea(x: number, z: number): boolean {
    const q = this.samples[this.startIndex]; const dx = x - q.pos.x, dz = z - q.pos.z;
    const a = dx * q.tan.x + dz * q.tan.z, l = dx * q.left.x + dz * q.left.z;
    return a > PIT.inStart - 60 && a < PIT.outEnd + 60 && l > -75 && l < 60;
  }

  /** Painel de luz da saída dos boxes (verde = pit aberto). */
  readonly pitExitLight = new THREE.MeshStandardMaterial({ color: 0x062b10, emissive: 0x18ff5a, emissiveIntensity: 1.6 });

  /**
   * Pit lane (planta em simulation/pitLane.ts): faixa de entrada, fast lane, área de trabalho com
   * uma baia por equipe, muro dos boxes, linhas do limitador, blend line de saída, pórtico azul-marinho
   * e dourado sobre as baias com semáforo, e torre da direção de prova na saída.
   */
  private buildPitLane(): void {
    const g = new THREE.Group(); g.name = 'EVO26_PitLane';
    const step = this.length / this.samples.length;
    const off = (k: number) => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k * 4 });
    // faixa por trecho de s: [s0, s1] com bordas from(s)/to(s)
    const strip = (s0: number, s1: number, from: (s: number) => number, to: (s: number) => number, y: number, mat: THREE.Material, vScale = 1 / 8) => {
      const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
      let k = 0;
      for (let s = s0; s <= s1 + 1e-6; s += step, k++) {
        const q = this.sampleAtS(s);
        const a = q.pos.clone().addScaledVector(q.left, from(s)); const b = q.pos.clone().addScaledVector(q.left, to(s));
        pos.push(a.x, a.y + y, a.z, b.x, b.y + y, b.z); uv.push(0, s * vScale, 1, s * vScale);
        if (k > 0) { const i = k * 2; idx.push(i - 2, i, i - 1, i - 1, i, i + 1); } // face para cima
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx); geo.computeVertexNormals();
      const nrm = geo.getAttribute('normal'); for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m); return m;
    };
    const asphalt = new THREE.MeshStandardMaterial({ map: asphaltTexture(), color: 0x8c9196, roughness: 0.9, ...off(1) });
    const concrete = new THREE.MeshStandardMaterial({ color: 0xa9adb0, roughness: 0.85, ...off(1) });
    const white = new THREE.MeshStandardMaterial({ color: 0xf0f0ee, roughness: 0.6, ...off(3) });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xffd700, roughness: 0.6, ...off(3) });
    const halfLane = 3.2;
    const [w0, w1] = pitWallRange();
    // fast lane (entrada → saída) e área de trabalho de concreto entre a fast lane e as garagens
    strip(PIT.inStart, PIT.outEnd, (s) => (s > w0 && s < w1 ? Math.min(PIT.wall + 0.3, pitLaneLat(s) - halfLane) : pitLaneLat(s) - halfLane), (s) => pitLaneLat(s) + halfLane, 0.012, asphalt);
    strip(PIT.firstBox - 30, boxS(PIT.teams - 1) + 30, () => PIT.lane + halfLane, () => PIT.garage, 0.012, concrete);
    // faixa colorida separando a fast lane da área de trabalho e marcas de borracha na saída de cada baia
    const band = new THREE.MeshStandardMaterial({ color: 0x1f4fa8, roughness: 0.7, ...off(2) });
    strip(PIT.firstBox - 30, boxS(PIT.teams - 1) + 30, () => PIT.lane + halfLane, () => PIT.lane + halfLane + 0.45, 0.016, band);
    const rubber = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.95, transparent: true, opacity: 0.38, depthWrite: false, ...off(2) });
    for (let t = 0; t < PIT.teams; t++) {
      const sb = boxS(t);
      // arrancada: duas faixas escuras saindo das rodas traseiras e abrindo para a fast lane
      for (const side of [-0.8, 0.8]) strip(sb - 1.7, sb + 16, (q) => PIT.box + side - 0.18 - 3.2 * Math.max(0, (q - sb - 2) / 14) ** 2, (q) => PIT.box + side + 0.18 - 3.2 * Math.max(0, (q - sb - 2) / 14) ** 2, 0.018, rubber, 1 / 3);
    }
    // linhas: borda da fast lane, dupla branca na entrada (não cruzar) e blend line na saída
    strip(PIT.inStart, PIT.outEnd, (s) => pitLaneLat(s) + halfLane - 0.25, (s) => pitLaneLat(s) + halfLane, 0.02, white);
    strip(PIT.inStart, PIT.inEnd + 20, (s) => pitLaneLat(s) - halfLane, (s) => pitLaneLat(s) - halfLane + 0.2, 0.02, white);
    strip(PIT.inStart, PIT.inEnd + 20, (s) => pitLaneLat(s) - halfLane + 0.45, (s) => pitLaneLat(s) - halfLane + 0.65, 0.02, white);
    strip(PIT.outStart - 20, PIT.blendEnd, (s) => Math.min(pitLaneLat(s), PIT.lane) - halfLane, (s) => Math.min(pitLaneLat(s), PIT.lane) - halfLane + 0.25, 0.02, white);
    // linhas do limitador (80 km/h) atravessando a fast lane
    for (const s0 of [PIT.limitIn, PIT.limitOut]) strip(s0, s0 + 0.6, (s) => pitLaneLat(s) - halfLane, (s) => pitLaneLat(s) + halfLane, 0.022, white, 1);
    // baias: retângulo amarelo, marca do pneu dianteiro e "T" de parada
    for (let t = 0; t < PIT.teams; t++) {
      const sb = boxS(t);
      strip(sb - 6, sb - 5.85, () => PIT.box - 1.4, () => PIT.box + 1.4, 0.024, yellow, 1);
      strip(sb + 3.85, sb + 4, () => PIT.box - 1.4, () => PIT.box + 1.4, 0.024, yellow, 1);
      strip(sb - 6, sb + 4, () => PIT.box + 1.4, () => PIT.box + 1.55, 0.024, yellow, 1);
      strip(sb + 1.6, sb + 1.75, () => PIT.box - 0.9, () => PIT.box + 0.9, 0.026, white, 1);
    }
    // muro dos boxes (concreto com alambrado em cima) só onde a fast lane já está atrás dele
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe9ebec, roughness: 0.7 });
    const wallGeo = new THREE.BoxGeometry(0.6, 1.1, w1 - w0);
    const q0 = this.sampleAtS(0);
    const at = (s: number, d: number, y: number) => q0.pos.clone().addScaledVector(q0.tan, s).addScaledVector(q0.left, d).setY(q0.pos.y + y);
    const yaw = Math.atan2(q0.tan.x, q0.tan.z);
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, s: number, d: number, y: number, shadow = true) => {
      const m = new THREE.Mesh(geo, mat); m.position.copy(at(s, d, y)); m.rotation.y = yaw; m.castShadow = shadow; m.receiveShadow = true; g.add(m); return m;
    };
    put(wallGeo, wallMat, (w0 + w1) / 2, PIT.wall, 0.55);
    if (!this.lite) {
      const fenceTex = fenceTexture(); fenceTex.repeat.set((w1 - w0) / 3, 1);
      const fence = new THREE.Mesh(new THREE.PlaneGeometry(w1 - w0, 3), new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.5 }));
      fence.position.copy(at((w0 + w1) / 2, PIT.wall, 2.6)); fence.rotation.y = yaw + Math.PI / 2; g.add(fence);
    }
    // pórtico tubular sobre as baias: azul-marinho com faixa dourada, colunas a cada baia, semáforo
    const navy = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.5, roughness: 0.45 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 0.6, roughness: 0.35 });
    const span = boxS(PIT.teams - 1) - boxS(0) + 24;
    const mid = (boxS(0) + boxS(PIT.teams - 1)) / 2;
    const beamGeo = new THREE.CylinderGeometry(0.22, 0.22, span, 10); beamGeo.rotateX(Math.PI / 2);
    put(beamGeo, navy, mid, PIT.box - 1.2, 5.2); put(beamGeo, navy, mid, PIT.box + 1.6, 5.2);
    const stripe = new THREE.BoxGeometry(0.1, 0.22, span); put(stripe, gold, mid, PIT.box - 1.2 - 0.2, 5.2, false);
    const colGeo = new THREE.CylinderGeometry(0.16, 0.18, 5.2, 8);
    const armGeo = new THREE.BoxGeometry(3.2, 0.18, 0.18);
    const hoseGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6);
    const hose = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.7 });
    const lightBox = new THREE.BoxGeometry(0.35, 0.8, 0.3);
    const lampGeo = new THREE.SphereGeometry(0.1, 8, 6);
    this.boxLights = [];
    for (let t = 0; t <= PIT.teams; t++) {
      const sc = boxS(0) - 8 + t * PIT.boxGap;
      put(colGeo, navy, sc, PIT.garage - 0.4, 2.6);
      put(armGeo, navy, sc, PIT.box + 0.2, 5.2, false);
    }
    for (let t = 0; t < PIT.teams; t++) {
      const sb = boxS(t);
      for (const ds of [-1.2, 1.2]) { const h = put(hoseGeo, hose, sb + ds, PIT.box, 3.9, false); h.rotation.z = 0.12; }
      put(lightBox, navy, sb + 3, PIT.box - 1.2, 4.5, false);
      const red = new THREE.MeshStandardMaterial({ color: 0x220303, emissive: 0xff2a1a, emissiveIntensity: 0 });
      const green = new THREE.MeshStandardMaterial({ color: 0x03220a, emissive: 0x22ff55, emissiveIntensity: 0 });
      put(lampGeo, red, sb + 3 - 0.16, PIT.box - 1.2, 4.7, false); put(lampGeo, green, sb + 3 - 0.16, PIT.box - 1.2, 4.3, false);
      this.boxLights.push({ red, green });
    }
    // torre da direção de prova na saída, com o painel PIT EXIT
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x1d2530, metalness: 0.4, roughness: 0.5 });
    put(new THREE.BoxGeometry(2.2, 6, 2.2), towerMat, PIT.limitOut - 6, PIT.wall - 1.6, 3);
    const panel = put(new THREE.BoxGeometry(0.15, 1.2, 1.8), this.pitExitLight, PIT.limitOut - 6, PIT.wall - 0.45, 5.2, false);
    panel.name = 'EVO26_PitExit_Light';
    // painel de texto da direção de prova na torre: PIT OPEN (verde)
    const pc = document.createElement('canvas'); pc.width = 256; pc.height = 96;
    const pcx = pc.getContext('2d')!;
    pcx.fillStyle = '#050607'; pcx.fillRect(0, 0, 256, 96);
    pcx.fillStyle = '#22ff66'; pcx.font = '900 46px Arial'; pcx.textAlign = 'center'; pcx.textBaseline = 'middle'; pcx.fillText('PIT OPEN', 128, 50);
    const pTex = new THREE.CanvasTexture(pc); pTex.colorSpace = THREE.SRGBColorSpace;
    const openMat = new THREE.MeshStandardMaterial({ map: pTex, emissive: 0xffffff, emissiveMap: pTex, emissiveIntensity: 1.4, roughness: 0.4 });
    for (const sOpen of [PIT.limitOut - 6, PIT.inEnd + 4]) {
      const open = put(new THREE.BoxGeometry(2.1, 0.75, 0.12), openMat, sOpen, PIT.wall - 1.6, sOpen === PIT.limitOut - 6 ? 6.45 : 3.2, false);
      open.name = 'EVO26_PitOpen';
      if (sOpen !== PIT.limitOut - 6) put(new THREE.BoxGeometry(0.14, 3.2, 0.14), towerMat, sOpen, PIT.wall - 1.6, 1.6, false);
    }
    // placa de 80 km/h na entrada do limitador
    const sc = document.createElement('canvas'); sc.width = sc.height = 128;
    const cx = sc.getContext('2d')!;
    cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(64, 64, 62, 0, Math.PI * 2); cx.fill();
    cx.strokeStyle = '#d71920'; cx.lineWidth = 14; cx.beginPath(); cx.arc(64, 64, 54, 0, Math.PI * 2); cx.stroke();
    cx.fillStyle = '#111'; cx.font = 'bold 52px Arial'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText('80', 64, 68);
    const signTex = new THREE.CanvasTexture(sc); signTex.colorSpace = THREE.SRGBColorSpace;
    const sign = put(new THREE.BoxGeometry(0.12, 1.4, 1.4), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5 }), PIT.limitIn - 4, PIT.lane + halfLane + 1.2, 1.6, false);
    sign.rotation.y = yaw + Math.PI / 2;
    put(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), navy, PIT.limitIn - 4, PIT.lane + halfLane + 1.2, 0.5, false);
    void inLimiter;
    mergeStaticByMaterial(g);
    this.group.add(g);
  }

  /** Semáforo de cada baia (vermelho = segurando o carro, verde = liberado). */
  boxLights: { red: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial }[] = [];

  private buildStartArea(): void {
    const s = this.samples[this.startIndex];
    const heading = Math.atan2(s.tan.x, s.tan.z);
    const area = new THREE.Group();
    area.position.copy(s.pos);
    area.rotation.y = heading;
    this.group.add(area);
    area.updateMatrixWorld(true);
    // local: +z = frente, +x = esquerda

    const checker = new THREE.Mesh(new THREE.PlaneGeometry(this.samples[this.startIndex].hw * 2, 1.6),
      new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }));
    checker.rotation.x = -Math.PI / 2; checker.position.y = 0.04;
    area.add(checker);

    // grid de largada
    const gridMat = new THREE.MeshStandardMaterial({ color: 0xf0f0ee, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 });
    const launchMat = new THREE.MeshStandardMaterial({ map: rubberTexture(), transparent: true, opacity: 0.9, depthWrite: false, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    for (let k = 0; k < 12; k++) {
      const slot = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.25), gridMat);
      slot.rotation.x = -Math.PI / 2;
      slot.position.set(k % 2 === 0 ? 2.8 : -2.8, 0.04, -14 - k * 8);
      area.add(slot);
      // caixa do grid (linhas laterais) e borracha das largadas atrás de cada posição
      for (const sx of [1.3, -1.3]) {
        const side = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 1.6), gridMat);
        side.rotation.x = -Math.PI / 2; side.position.set(slot.position.x + sx, 0.04, slot.position.z - 0.7); area.add(side);
      }
      for (const wx of [0.78, -0.78]) {
        const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 6), launchMat);
        patch.rotation.x = -Math.PI / 2; patch.position.set(slot.position.x + wx, 0.035, slot.position.z - 4.5); area.add(patch);
      }
    }

    // pórtico com 5 luzes
    const steel = new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.6, roughness: 0.4 });
    for (const x of [HALF_WIDTH + 2, -HALF_WIDTH - 2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8, 0.5), steel);
      post.position.set(x, 4, 0); post.castShadow = true; area.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(HALF_WIDTH * 2 + 4.5, 1.3, 0.6), steel);
    beam.position.set(0, 7.6, 0); beam.castShadow = true; area.add(beam);
    for (let k = 0; k < 5; k++) {
      const lightMat = new THREE.MeshStandardMaterial({ color: 0x1a0505, emissive: 0xff2a1a, emissiveIntensity: 0 });
      this.startLights.push(lightMat);
      const l = new THREE.Mesh(new THREE.CircleGeometry(0.28, 20), lightMat);
      l.position.set(-2.4 + k * 1.2, 7.6, -0.31); l.rotation.y = Math.PI; area.add(l);
    }
    // Falume na largada: placa grande em cima do pórtico, painéis dos dois lados das luzes
    // (frente e verso) e a logo pintada no asfalto entre a linha de chegada e o grid.
    const falTex = boardTexture('falume');
    const falMat = new THREE.MeshStandardMaterial({ map: falTex, roughness: 0.5, emissive: 0xffffff, emissiveMap: falTex, emissiveIntensity: 0.35 });
    this.glow.push(falMat);
    const topBoard = new THREE.Mesh(new THREE.BoxGeometry(13, 2.4, 0.3), [steel, steel, steel, steel, falMat, falMat]);
    topBoard.position.set(0, 9.6, 0); topBoard.castShadow = true; area.add(topBoard);
    const sideW = HALF_WIDTH + 2 - 3.3;
    for (const sx of [1, -1]) for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(sideW, 1.1), falMat);
      p.position.set(sx * (3.2 + sideW / 2), 7.6, sz * 0.31); p.rotation.y = sz < 0 ? Math.PI : 0; area.add(p);
    }
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF_WIDTH * 1.6, HALF_WIDTH * 1.6 / 3.75),
      new THREE.MeshStandardMaterial({ map: brandTexture('falume'), transparent: true, depthWrite: false, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }));
    ground.rotation.set(-Math.PI / 2, 0, Math.PI); ground.position.set(0, 0.04, -7.5); ground.name = 'EVO26_Falume_Asfalto'; area.add(ground);

    // arquibancada (lado direito = -x local)
    const concrete = new THREE.MeshStandardMaterial({ color: 0xbfc2c4, roughness: 0.9 });
    const crowd = crowdTexture(); crowd.repeat.set(14, 1); this.crowdMaps.push(crowd);
    const crowdMat = this.ola(new THREE.MeshStandardMaterial({ map: crowd, roughness: 1 }));
    const standLen = 170; const baseX = -(s.wallR + 4);
    for (let k = -2; k <= 2; k++) this.standPoints.push(area.localToWorld(new THREE.Vector3(baseX - 8, 4, 40 + k * 40)));
    // alambrado (catch fencing) na frente da arquibancada principal
    const fenceTex = fenceTexture(); fenceTex.repeat.set(standLen / 4, 1);
    const fence = new THREE.Mesh(new THREE.PlaneGeometry(standLen, 4.5), new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.5 }));
    fence.position.set(baseX + 1.6, 3.2, 40); fence.rotation.y = Math.PI / 2; area.add(fence);
    // camarotes de imprensa/VIP no alto da arquibancada
    const vip = new THREE.Mesh(new THREE.BoxGeometry(3, 2.6, standLen * 0.6), [new THREE.MeshStandardMaterial({ map: windowTexture(), roughness: 0.15, metalness: 0.5 }), concrete, concrete, concrete, concrete, concrete]);
    vip.position.set(baseX - 22.5, 11.5, 40); area.add(vip);
    for (let r = 0; r < 9; r++) {
      const h = 1.2 + r * 1.05;
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.4, h, standLen), [crowdMat, concrete, concrete, concrete, concrete, concrete]);
      box.position.set(baseX - r * 2.4, h / 2, 40);
      box.castShadow = true; box.receiveShadow = true;
      area.add(box);
    }
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e6, roughness: 0.5, metalness: 0.3 });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(26, 0.5, standLen + 6), roofMat);
    roof.position.set(baseX - 10, 14.5, 40); roof.rotation.z = -0.08; roof.castShadow = true; area.add(roof);
    // fileiras de luzes sob a cobertura (acendem no pôr do sol, como na foto de referência)
    {
      const rows = [[baseX + 2.2, 13.05], [baseX - 5, 13.6], [baseX - 12, 14.15]];
      const per = Math.floor(standLen / 2.2);
      const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6), this.standLights, rows.length * per);
      const m = new THREE.Matrix4(); let n = 0;
      for (const [x, y] of rows) for (let k = 0; k < per; k++) { m.makeTranslation(x, y, 40 - standLen / 2 + 1.1 + k * 2.2); lamps.setMatrixAt(n++, m); }
      lamps.name = 'EVO26_Grandstand_Lights';
      area.add(lamps);
    }
    for (let k = 0; k < 9; k++) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.5, 14, 0.5), steel);
      col.position.set(baseX - 22, 7, 40 - standLen / 2 + k * (standLen / 8)); area.add(col);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(1, 14, standLen), concrete);
    back.position.set(baseX - 22.5, 7, 40); area.add(back);

    // boxes (lado esquerdo = +x local)
    // prédio dos boxes: garagens abertas para o pit lane (o interior de cada equipe é montado em
    // pitBoxes.ts), laje por cima, bloco de escritórios atrás e o andar envidraçado no alto
    const white = new THREE.MeshStandardMaterial({ color: 0xeceeef, roughness: 0.6 });
    const glass = windowTexture(); glass.repeat.set(20, 1);
    const G0 = PIT.garage, G1 = PIT.garage + GARAGE_DEPTH, gz0 = boxS(0) - PIT.boxGap / 2, gz1 = boxS(PIT.teams - 1) + PIT.boxGap / 2;
    const bz0 = gz0 - 12, bz1 = gz1 + 12, blen = bz1 - bz0, bmid = (bz0 + bz1) / 2;
    const block = (w: number, h: number, l: number, x: number, y: number, z: number, mat: THREE.Material | THREE.Material[] = white) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; area.add(m); return m;
    };
    block(6, 6, blen, G1 + 3, 3, bmid);                                   // escritórios atrás das garagens
    block(G1 - G0, 1.4, blen, (G0 + G1) / 2, GARAGE_HEIGHT + 0.7, bmid);  // laje sobre as garagens
    block(G1 - G0, GARAGE_HEIGHT, bz1 - gz1, (G0 + G1) / 2, GARAGE_HEIGHT / 2, (gz1 + bz1) / 2); // pontas fechadas
    block(G1 - G0, GARAGE_HEIGHT, gz0 - bz0, (G0 + G1) / 2, GARAGE_HEIGHT / 2, (bz0 + gz0) / 2);
    const glassMat = new THREE.MeshStandardMaterial({ map: glass, roughness: 0.15, metalness: 0.5, emissive: 0xffe2b8, emissiveMap: glass, emissiveIntensity: 0 });
    block(11, 4, blen, G0 + 8.5, 8, bmid, [white, glassMat, white, white, white, white]);
    // luminárias no teto das garagens (fraquinhas de dia, acesas à noite)
    const ceil = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, emissive: 0xfff6ea, emissiveIntensity: 0.25 });
    const strip = block(G1 - G0 - 1, 0.06, gz1 - gz0, (G0 + G1) / 2, GARAGE_HEIGHT - 0.04, (gz0 + gz1) / 2, ceil);
    strip.castShadow = false;
    this.garageGlow.push({ m: glassMat, night: 0.9 }, { m: ceil, night: 3.2 });

    // torres de iluminação
    const towerLamp = new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0xfff2d8, emissiveIntensity: 0.6 });
    this.glow.push(towerLamp);
    for (let k = 0; k < 4; k++) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 24, 8), steel);
      tower.position.set(baseX - 26, 12, -30 + k * 50); area.add(tower);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(3, 1.6, 0.6), towerLamp);
      lamp.position.set(baseX - 25.5, 24, -30 + k * 50); lamp.rotation.y = Math.PI / 2; area.add(lamp);
    }
    mergeStaticByMaterial(area); // ~130 peças soltas → algumas malhas por material
  }

  private buildTrees(): void {
    const r = (() => { let s = 99; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
    const spots: THREE.Vector3[] = [];
    const probe = this.samples.filter((_, i) => i % 3 === 0);
    const start = this.samples[this.startIndex];
    const bb = this.bounds();
    const spanX = bb.maxX - bb.minX + 500; const spanZ = bb.maxZ - bb.minZ + 500;
    const dense = this.theme === 'selva' ? 4 : 1; // selva: mata fechada
    for (let tries = 0; tries < 9000 * dense && spots.length < (this.lite ? 450 : 1400) * dense; tries++) {
      const x = bb.minX - 250 + r() * spanX; const z = bb.minZ - 250 + r() * spanZ;
      let near = Infinity;
      for (const s of probe) { const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2; if (d < near) near = d; }
      if (near < 32 * 32) continue;
      if (this.bridges.length && this.heightAt(x, z) < Math.min(...this.bridges.map((b) => b.water ?? -1e9)) + 1) continue; // nada de árvore dentro d'água
      if ((Math.abs(x - start.pos.x) < 75 && z > start.pos.z - 80 && z < start.pos.z + 160) || this.inStartArea(x, z)) continue; // área da arquibancada/boxes/pit lane
      spots.push(new THREE.Vector3(x, this.heightAt(x, z), z));
    }
    // cinturão de árvores atrás do alambrado (como em circuito de parque): fileiras densas dos dois
    // lados a 34–80 m da pista, em grupos de 1–3; dá a parede verde do horizonte que faltava.
    // Instanciado: não muda o número de chamadas de desenho, só ~4 triângulos por árvore
    const step = Math.max(1, Math.round(14 / (this.length / this.samples.length)));
    const beltMax = (this.lite ? 380 : 1300) * dense;
    let belt = 0;
    for (let i = 0; i < this.samples.length && belt < beltMax; i += step) {
      const sm = this.samples[i];
      if ((Math.abs(sm.pos.x - start.pos.x) < 75 && sm.pos.z > start.pos.z - 80 && sm.pos.z < start.pos.z + 160) || this.inStartArea(sm.pos.x, sm.pos.z)) continue;
      for (const side of [1, -1]) {
        if (r() < 0.18 / dense) continue; // clareiras
        const wall = side > 0 ? sm.wallL : sm.wallR;
        const n = (1 + Math.floor(r() * 3)) * dense;
        for (let k = 0; k < n; k++) {
          const off = Math.max(wall + 14, dense > 1 ? 26 : 34) + r() * 46 * dense;
          const x = sm.pos.x + sm.left.x * off * side + (r() - 0.5) * 10;
          const z = sm.pos.z + sm.left.z * off * side + (r() - 0.5) * 10;
          let near = Infinity;
          for (const q of probe) { const d = (q.pos.x - x) ** 2 + (q.pos.z - z) ** 2; if (d < near) near = d; }
          if (near < 30 * 30) continue; // outra perna da pista passa perto
          if (this.bridges.length && this.heightAt(x, z) < Math.min(...this.bridges.map((b) => b.water ?? -1e9)) + 1) continue;
          spots.push(new THREE.Vector3(x, this.heightAt(x, z), z)); belt++;
        }
      }
    }
    // árvores de verdade: impostores (dois planos cruzados) renderizados dos modelos 3D do Poly Haven
    // (island_tree_02 e tree_small_02, ~300 mil polígonos cada) → public/models/trees.webp
    const atlas = new THREE.TextureLoader().load('./models/trees.webp');
    atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.28, side: THREE.FrontSide, roughness: 0.92, metalness: 0 });
    mat.color.setScalar(1.7); // atlas foi assado com luz baixa: devolve o brilho da folhagem ao sol
    this.sway(mat);
    // tamanho do quadro de cada modelo (m) e altura real alvo
    const kinds = [{ col: 0, half: 2.146 }, { col: 1, half: 2.324 }];
    const lists: number[][] = [[], []];
    spots.forEach((_, i) => lists[r() < 0.5 ? 0 : 1].push(i));
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const sc = new THREE.Vector3(); const c = new THREE.Color(); const up = new THREE.Vector3(0, 1, 0);
    kinds.forEach((k, ki) => {
      const geo = this.impostorGeo(k.col, k.half);
      const mesh = new THREE.InstancedMesh(geo, mat, lists[ki].length);
      lists[ki].forEach((si, j) => {
        const p = spots[si];
        const scale = (2.4 + r() * 1.6) * (this.theme === 'selva' ? 1.7 : 1); // 9–15 m de altura (selva: até 25 m)
        q.setFromAxisAngle(up, r() * Math.PI * 2);
        m.compose(new THREE.Vector3(p.x, p.y - 0.1, p.z), q, sc.set(scale, scale * (0.9 + r() * 0.2), scale));
        mesh.setMatrixAt(j, m);
        c.setHSL(0.2 + r() * 0.08, 0.18 + r() * 0.18, 0.62 + r() * 0.16); // variação de verde e luz entre árvores
        mesh.setColorAt(j, c);
      });
      mesh.castShadow = false; mesh.receiveShadow = false; mesh.name = 'EVO26_Trees_' + ki;
      this.group.add(mesh);
    });
  }

  /** Dois planos cruzados com as vistas de frente e de lado do atlas (coluna col). */
  private impostorGeo(col: number, half: number): THREE.BufferGeometry {
    const s = half * 2, u0 = col * 0.5, u1 = u0 + 0.5;
    const pos: number[] = [], uv: number[] = [], nrm: number[] = [], idx: number[] = [];
    const quad = (ax: number, az: number, v0: number) => {
      const b = pos.length / 3;
      for (const [x, y, uu, vv] of [[-half, 0, u0, v0], [half, 0, u1, v0], [half, s, u1, v0 + 0.5], [-half, s, u0, v0 + 0.5]]) {
        pos.push(x * ax, y, x * az); uv.push(uu, vv); nrm.push(0, 1, 0); // normal para cima: luz igual dos dois lados
      }
      // frente e verso como faces próprias: com DoubleSide o three inverte a normal no verso e a
      // árvore vista de trás ficava preta
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2);
    };
    quad(1, 0, 0.5); // vista 0 (linha de cima do atlas)
    quad(0, 1, 0); // vista 90° (linha de baixo)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setIndex(idx);
    return g;
  }

  /** Arquibancadas lotadas do lado de fora das curvas mais fechadas (como nos circuitos de serra). */
  private buildGrandstands(): void {
    const crowd = crowdTexture(); crowd.repeat.set(10, 1); this.crowdMaps.push(crowd);
    const grassMat = new THREE.MeshStandardMaterial({ map: grassTexture(), color: 0x9fb48a, roughness: 1 });
    const crowdMat = this.ola(new THREE.MeshStandardMaterial({ map: crowd, roughness: 1 }));
    const concrete = new THREE.MeshStandardMaterial({ color: 0xb9bcbe, roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xe6e6e4, roughness: 0.5, metalness: 0.3 });
    const n = this.samples.length;
    // ápices das curvas: máximos locais de |curvatura|
    const apices: number[] = [];
    for (let i = 0; i < n; i++) {
      const c = Math.abs(this.samples[i].curv);
      if (c < 1 / 120) continue;
      let peak = true;
      for (let k = -40; k <= 40 && peak; k++) if (Math.abs(this.samples[(i + k + n) % n].curv) > c) peak = false;
      if (peak && apices.every((a) => Math.min(Math.abs(a - i), n - Math.abs(a - i)) > 150)) apices.push(i);
    }
    // última curva antes da reta principal sempre tem arquibancada (vista da bandeirada)
    const chosen = apices.slice(0, this.lite ? 4 : 9);
    const before = (a: number) => (this.startIndex - a + n) % n;
    const last = apices.reduce((b, a) => (before(a) < before(b) ? a : b), apices[0]);
    if (last !== undefined && !chosen.includes(last)) chosen.push(last);
    chosen.forEach((i, idx) => {
      const s = this.samples[i];
      const out = s.curv > 0 ? -1 : 1; // lado de fora da curva
      const off = (out > 0 ? s.wallL : s.wallR) + 14;
      const g = new THREE.Group();
      g.position.copy(s.pos).addScaledVector(s.left, out * off);
      g.rotation.y = Math.atan2(s.tan.x, s.tan.z) + (out > 0 ? 0 : Math.PI); // +x local = para fora da pista
      const len = 70 + (i % 3) * 25;
      if (idx % 3 === 2 && i !== last) {
        // barranco gramado com público sentado
        const shape = new THREE.Shape([new THREE.Vector2(-2, 0), new THREE.Vector2(16, 0), new THREE.Vector2(16, 6.5)]);
        const berm = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false }), grassMat);
        berm.position.z = -len / 2; berm.receiveShadow = true; g.add(berm);
        const people = new THREE.Mesh(new THREE.PlaneGeometry(len, 3.2), this.ola(new THREE.MeshStandardMaterial({ map: crowd, transparent: true, roughness: 1 })));
        const ang = Math.atan2(6.5, 18);
        people.position.set(7, 3.4, 0); people.rotation.set(0, -Math.PI / 2, 0); people.rotateX(-(Math.PI / 2 - ang)); g.add(people);
      } else {
        for (let r = 0; r < 8; r++) {
          const h = 1 + r * 1.1;
          const box = new THREE.Mesh(new THREE.BoxGeometry(2.4, h, len), [concrete, crowdMat, concrete, concrete, concrete, concrete]);
          box.position.set(r * 2.4, h / 2, 0); box.castShadow = true; box.receiveShadow = true; g.add(box);
        }
        if (i % 2 === 0 || i === last) { const roof = new THREE.Mesh(new THREE.BoxGeometry(22, 0.4, len + 4), roofMat); roof.position.set(9, 13.5, 0); roof.rotation.z = 0.08; g.add(roof); }
      }
      this.group.add(g);
      this.standPoints.push(g.position.clone().setY(4));
    });
  }

  /** Placas de LED dos patrocinadores atrás do muro nas retas, alternando as marcas. */
  private buildAdBoards(): void {
    const n = this.samples.length;
    const frame = new THREE.MeshStandardMaterial({ color: 0x1b1f26, metalness: 0.5, roughness: 0.5 });
    // marcas do dono intercaladas com as patrocinadoras da categoria do jogador (carreira)
    const texs: THREE.Texture[] = BRANDS.map((b) => boardTexture(b));
    getTrackSponsors().forEach((sp, i) => texs.splice(Math.min(texs.length, 1 + i * 2), 0, sponsorBoardTexture(sp)));
    const mats = texs.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.3 }));
    this.glow.push(...mats); // painéis de LED: acendem forte à noite
    const geo = new THREE.BoxGeometry(7, 1.5, 0.12);
    // cada face da caixa como geometria própria (para juntar as placas por material)
    const faces = geo.groups.map((gr) => {
      const f = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv']) f.setAttribute(name, geo.attributes[name]);
      f.setIndex(Array.from(geo.index!.array.slice(gr.start, gr.start + gr.count)));
      return f.toNonIndexed();
    });
    const boxFace = (i: number) => faces[i];
    const frameParts: THREE.BufferGeometry[] = []; const artParts: THREE.BufferGeometry[][] = mats.map(() => []);
    const mtx = new THREE.Matrix4(), tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    let k = 0; let placed = 0;
    const every = Math.max(1, Math.round(20 / (this.length / n)));
    for (let i = 0; i < n && placed < (this.lite ? 40 : 140); i += every) {
      const s = this.samples[i];
      if (Math.abs(s.curv) > 1 / 300) continue;
      for (const side of [1, -1]) {
        if (side > 0 && this.inPitGap(s)) continue; // muro dos boxes: sem placa
        const off = side > 0 ? s.wallL + 0.45 : -(s.wallR + 0.45);
        const mi = k++ % mats.length;
        mtx.compose(tmpP.set(s.pos.x + s.left.x * off, s.pos.y + 1.75, s.pos.z + s.left.z * off), tmpQ.setFromAxisAngle(up, Math.atan2(s.left.x, s.left.z)), one);
        const art = side > 0 ? 5 : 4; // face +z / -z da caixa
        for (let f = 0; f < 6; f++) (f === art ? artParts[mi] : frameParts).push(boxFace(f).clone().applyMatrix4(mtx));
        placed++;
      }
    }
    // tudo numa malha por material: eram 2 chamadas de desenho por placa (~280 por quadro)
    const add = (parts: THREE.BufferGeometry[], m: THREE.Material) => {
      if (!parts.length) return;
      const g = mergeGeometries(parts, false); parts.forEach((p) => p.dispose()); if (!g) return;
      g.computeBoundingSphere(); const mesh = new THREE.Mesh(g, m); mesh.name = 'EVO26_AdBoards'; this.group.add(mesh);
    };
    add(frameParts, frame);
    artParts.forEach((p, i) => add(p, mats[i]));
    faces.forEach((f) => f.dispose()); geo.dispose();
  }

  /**
   * Antes de cada freada forte (fim de reta longa): placas de 300/200/100/50 m do lado de fora da
   * curva e marcas de borracha das travadas no último trecho, mais escuras perto do ponto de
   * freada. Dão a referência de distância e a noção de velocidade que a reta pede.
   */
  /** Placas de velocidade de cada curva (km/h), também usadas pelo HUD. */
  cornerSignList: CornerSign[] = [];

  /**
   * Em cada curva, uma placa amarela com a velocidade em que ela sai limpa pelo meio da pista com
   * tanque cheio (simulation/track/cornerSigns.ts): fica do lado de fora, onde a curva começa, e
   * repete 120 m antes para dar tempo de frear. A seta mostra o lado da curva.
   */
  private buildCornerSigns(): void {
    const n = this.samples.length;
    const step = this.length / n;
    const coef = setupCoefficients(DEFAULT_SETUP);
    const lp = { ...DEFAULT_LINE, mu: coef.mu * (this.wet ? EVO26.surfaces.wetFactor : 1), downforceK: coef.downforceK };
    const signs = cornerSigns(this.samples.map((q) => q.curv), step, lp);
    this.cornerSignList = signs;
    const mats = new Map<string, THREE.MeshStandardMaterial>();
    const signMat = (kmh: number, dir: number) => {
      const key = `${kmh}:${dir}`;
      let m = mats.get(key);
      if (!m) {
        const c = document.createElement('canvas'); c.width = 320; c.height = 240;
        const g = c.getContext('2d')!;
        g.fillStyle = '#ffcc00'; g.fillRect(0, 0, 320, 240);
        g.strokeStyle = '#111'; g.lineWidth = 12; g.strokeRect(6, 6, 308, 228);
        g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = 'bold 128px Arial, sans-serif'; g.fillText(String(kmh), 160, 98);
        g.font = 'bold 40px Arial, sans-serif'; g.fillText('km/h', 160, 200);
        // seta da curva (esquerda/direita), pequena no canto
        g.beginPath();
        const x = dir > 0 ? 40 : 280, sx = dir > 0 ? 1 : -1;
        g.moveTo(x, 200); g.lineTo(x + sx * 34, 178); g.lineTo(x + sx * 34, 222); g.closePath(); g.fill();
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
        m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.18 });
        mats.set(key, m);
      }
      return m;
    };
    const back = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.6, metalness: 0.3 });
    const post = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.7 });
    const geo = new THREE.BoxGeometry(2.0, 1.5, 0.08);
    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.6, 8);
    for (const sg of signs) {
      const outside = sg.dir > 0 ? -1 : 1; // curva para a esquerda → placa à direita
      for (const before of [0, 120]) {
        const j = (sg.entry - Math.round(before / step) + n) % n;
        const q = this.samples[j];
        const wallSide = outside > 0 ? q.wallL : q.wallR;
        const lat = Math.min(wallSide - 1.3, q.hw + KERB_WIDTH + 3.2) * outside;
        const grp = new THREE.Group(); grp.position.copy(q.pos).addScaledVector(q.left, lat);
        grp.rotation.y = Math.atan2(q.tan.x, q.tan.z) + Math.PI; // de frente para quem vem
        const b = new THREE.Mesh(geo, [back, back, back, back, signMat(sg.kmh, sg.dir), back]);
        b.position.y = 1.95; b.castShadow = true; grp.add(b);
        for (const x of [-0.7, 0.7]) { const p = new THREE.Mesh(postGeo, post); p.position.set(x, 0.8, -0.07); grp.add(p); }
        grp.name = `EVO26_CornerSpeed_${sg.kmh}`;
        this.group.add(grp);
      }
    }
  }

  private buildBrakeZones(): void {
    const n = this.samples.length;
    const step = this.length / n;
    const boards = new Map<number, THREE.MeshStandardMaterial>();
    const boardMat = (d: number) => {
      let m = boards.get(d);
      if (!m) {
        const c = document.createElement('canvas'); c.width = 256; c.height = 192;
        const g = c.getContext('2d')!;
        g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 256, 192);
        g.strokeStyle = '#111'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 182);
        g.fillStyle = '#111'; g.font = 'bold 120px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(d), 128, 100);
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
        m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 });
        boards.set(d, m);
      }
      return m;
    };
    const back = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.6, metalness: 0.3 });
    const post = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.7 });
    const boardGeo = new THREE.BoxGeometry(1.6, 1.2, 0.08);
    const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.3, 8);
    // marcas de pneu: textura com faixas escuras irregulares que somem nas pontas
    const skidTex = (() => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 512;
      const g = c.getContext('2d')!;
      const r = (() => { let q = 7; return () => { q = (q * 16807) % 2147483647; return q / 2147483647; }; })();
      for (let k = 0; k < 14; k++) {
        const x = 4 + r() * 56, w = 2 + r() * 6, y0 = r() * 200, y1 = 300 + r() * 212;
        const grd = g.createLinearGradient(0, y0, 0, y1);
        grd.addColorStop(0, 'rgba(8,8,8,0)'); grd.addColorStop(0.3, `rgba(8,8,8,${0.35 + r() * 0.4})`); grd.addColorStop(1, 'rgba(8,8,8,0)');
        g.fillStyle = grd; g.fillRect(x, y0, w, y1 - y0);
      }
      const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const skidMat = new THREE.MeshStandardMaterial({ map: skidTex, transparent: true, depthWrite: false, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10, side: THREE.DoubleSide });
    let zones = 0;
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const prev = this.samples[(i - 1 + n) % n];
      if (!s.corner || prev.corner) continue;
      // curva forte logo adiante (a entrada ainda tem curvatura pequena)
      let peak = 0;
      for (let a = 0; a < 40; a++) { const c = this.samples[(i + a) % n].curv; if (Math.abs(c) > Math.abs(peak)) peak = c; }
      if (Math.abs(peak) < 1 / 160) continue;
      // reta antes da curva
      let k = 1; while (k < n && !this.samples[(i - k + n) % n].corner) k++;
      if (k * step < 330) continue;
      zones++;
      const outside = peak > 0 ? -1 : 1; // curva para a esquerda → placas à direita
      for (const d of [300, 200, 100, 50]) {
        const j = (i - Math.round(d / step) + n) % n;
        const q = this.samples[j];
        const wallSide = outside > 0 ? q.wallL : q.wallR;
        const lat = Math.min(wallSide - 1.2, q.hw + KERB_WIDTH + 2.4) * outside;
        const g = new THREE.Group(); g.position.copy(q.pos).addScaledVector(q.left, lat);
        g.rotation.y = Math.atan2(q.tan.x, q.tan.z) + Math.PI; // de frente para quem vem
        const b = new THREE.Mesh(boardGeo, [back, back, back, back, boardMat(d), back]);
        b.position.y = 1.55; b.castShadow = true; g.add(b);
        for (const x of [-0.55, 0.55]) { const p = new THREE.Mesh(postGeo, post); p.position.set(x, 0.65, -0.06); g.add(p); }
        g.name = `EVO26_BrakeBoard_${d}m`;
        this.group.add(g);
      }
      // marcas de freada: últimos 150 m antes da curva, no meio da pista (traçado de freada)
      const from = (i - Math.round(150 / step) + n) % n;
      const inZone = new Set<TrackSample>();
      for (let t = from; t !== i; t = (t + 1) % n) inZone.add(this.samples[t]);
      const center = -outside * 1.2; // freia do lado de fora e mira a tangência
      for (const off of [-0.95, 0.95]) {
        this.group.add(this.ribbon(() => center + off - 0.35, () => center + off + 0.35, 0.027, 1 / 75, skidMat, (q) => inZone.has(q)));
      }
    }
    if (zones === 0) skidTex.dispose();
  }

  /** Pórticos de faixa sobre as retas (como na foto de referência), só com a marca do jogo. */
  private buildGantries(): void {
    const n = this.samples.length;
    const steel = new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.6, roughness: 0.4 });
    const tex = sponsorBanner();
    const banner = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
    this.glow.push(banner);
    let placed = 0;
    for (const f of [0.18, 0.42, 0.66, 0.85]) {
      if (placed >= (this.lite ? 1 : 3)) break;
      const i = (this.startIndex + Math.round(n * f)) % n;
      let straight = true;
      for (let k = -40; k <= 40; k += 5) if (Math.abs(this.samples[(i + k + n) % n].curv) > 1 / 400) straight = false;
      if (!straight) continue;
      const s = this.samples[i];
      const g = new THREE.Group(); g.position.copy(s.pos); g.rotation.y = Math.atan2(s.tan.x, s.tan.z);
      const wl = s.wallL - 0.5, wr = s.wallR - 0.5;
      for (const x of [wl, -wr]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 9, 0.4), steel); post.position.set(x, 4.5, 0); post.castShadow = true; g.add(post); }
      const width = wl + wr;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 2.2, 0.5), [steel, steel, steel, steel, banner, banner]);
      beam.position.set((wl - wr) / 2, 8.2, 0); beam.castShadow = true; g.add(beam);
      this.group.add(g); placed++;
    }
  }

  /** Lâmpadas da arquibancada coberta: apagadas de dia, acesas no fim de tarde. */
  readonly standLights = new THREE.MeshStandardMaterial({ color: 0x2a2620, emissive: 0xffc27a, emissiveIntensity: 0, roughness: 0.4 });
  /** 0 = dia, 1 = pôr do sol: acende as luzes da arquibancada. */
  setDusk(k: number): void { this.standLights.emissiveIntensity = k * 6; }

  /** Materiais que brilham (LED, faixas, refletores): à noite acendem forte. */
  private readonly glow: THREE.MeshStandardMaterial[] = [];
  private readonly garageGlow: { m: THREE.MeshStandardMaterial; night: number }[] = [];

  /**
   * Corrida noturna: painéis de LED, faixas, refletores e boxes acesos, e postes de iluminação ao
   * longo da pista com a mancha de luz no asfalto embaixo de cada um (luz "pintada", sem o custo
   * de uma luz de verdade por poste).
   */
  setNight(): void {
    for (const m of this.glow) m.emissiveIntensity = Math.max(m.emissiveIntensity * 3.2, 1.1);
    for (const g of this.garageGlow) g.m.emissiveIntensity = g.night;
    this.standLights.emissiveIntensity = 6;
    for (const g of this.bridgeGlow) g.m.emissiveIntensity = g.night;
    const n = this.samples.length;
    const every = Math.max(1, Math.round(38 / (this.length / n)));
    const spots: { p: THREE.Vector3; side: number; s: TrackSample }[] = [];
    for (let i = 0, k = 0; i < n; i += every, k++) {
      const s = this.samples[i];
      const side = k % 2 ? 1 : -1;
      const off = side > 0 ? s.wallL + 1.6 : -(s.wallR + 1.6);
      spots.push({ p: new THREE.Vector3(s.pos.x + s.left.x * off, s.pos.y, s.pos.z + s.left.z * off), side, s });
    }
    const H = 15;
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.6, roughness: 0.45 });
    const head = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, emissive: 0xfff3e2, emissiveIntensity: 9 });
    const poleG = new THREE.CylinderGeometry(0.16, 0.24, H, 8); poleG.translate(0, H / 2, 0);
    const armG = new THREE.BoxGeometry(0.15, 0.15, 2.6); armG.translate(0, H - 0.2, 1.2);
    const headG = new THREE.BoxGeometry(0.9, 0.22, 0.55); headG.translate(0, H - 0.4, 2.4);
    const poles = new THREE.InstancedMesh(poleG, steel, spots.length);
    const arms = new THREE.InstancedMesh(armG, steel, spots.length);
    const heads = new THREE.InstancedMesh(headG, head, spots.length);
    // mancha de luz no chão: círculo com degradê, somado à cor do asfalto
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!; const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,244,226,1)'); gr.addColorStop(0.45, 'rgba(255,240,215,0.45)'); gr.addColorStop(1, 'rgba(255,236,205,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const poolTex = new THREE.CanvasTexture(c); poolTex.colorSpace = THREE.SRGBColorSpace;
    const poolG = new THREE.PlaneGeometry(1, 1); poolG.rotateX(-Math.PI / 2);
    const pools = new THREE.InstancedMesh(poolG, new THREE.MeshBasicMaterial({ map: poolTex, color: 0x6a6762, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), big = new THREE.Vector3(28, 1, 28);
    spots.forEach(({ p, side, s }, i) => {
      // braço (+z local) aponta para dentro da pista
      q.setFromAxisAngle(up, Math.atan2(-side * s.left.x, -side * s.left.z)); m.compose(p, q, one);
      poles.setMatrixAt(i, m); arms.setMatrixAt(i, m); heads.setMatrixAt(i, m);
      const wall = side > 0 ? s.wallL : s.wallR;
      const c2 = s.pos.clone().addScaledVector(s.left, side * Math.max(0, wall - 5)); c2.y = s.pos.y + 0.03;
      m.compose(c2, q.identity(), big); pools.setMatrixAt(i, m);
    });
    for (const im of [poles, arms, heads, pools]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); this.group.add(im); }
    poles.castShadow = true;
    poles.name = 'EVO26_Night_Poles'; heads.name = 'EVO26_Night_Heads'; pools.name = 'EVO26_Night_Pools';
  }

  /** Copas balançando ao vento (deslocamento no shader proporcional à altura). */
  readonly windUniform = { value: 0 };
  private sway(mat: THREE.MeshStandardMaterial): void {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = this.windUniform;
      sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05;
        float k = max(0.0, position.y + 0.5);
        transformed.x += sin(uWind * 1.3 + ph) * 0.08 * k;
        transformed.z += cos(uWind * 1.1 + ph) * 0.06 * k;`);
    };
  }

  /** time = relógio da cena; excite 0..1 = torcida de pé (largada, ultrapassagem, bandeirada). */
  update(time: number, excite = 0): void {
    this.windUniform.value = time;
    this.waveU.uTime.value = time;
    this.waveU.uWave.value = 0.45 + 0.55 * excite;
    const j = excite * 0.012;
    for (const m of this.crowdMaps) m.offset.y = Math.abs(Math.sin(time * 11)) * j;
  }

  private buildHills(color: number): void {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: this.theme !== 'dunas' });
    // morros sempre FORA da pista: centro e raio calculados pelo traçado
    const bb = this.bounds();
    const cx = (bb.minX + bb.maxX) / 2; const cz = (bb.minZ + bb.maxZ) / 2;
    const half = Math.hypot(bb.maxX - bb.minX, bb.maxZ - bb.minZ) / 2;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      const hill = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), mat);
      const sx = 420 + (k % 4) * 80;
      const rad = half + 450 + sx + (k % 3) * 180;
      hill.position.set(cx + Math.cos(a) * rad, -10, cz + Math.sin(a) * rad);
      hill.scale.set(sx, 45 + (k % 5) * 18, 380);
      hill.rotation.y = a;
      this.group.add(hill);
    }
  }
}
