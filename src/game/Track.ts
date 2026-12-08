import * as THREE from 'three';
import { GENERATED_LAYOUTS } from './layouts.gen';
import { DEFAULT_LINE, racingLine } from '../simulation/ai/racingLine';
import {
  asphaltTexture, checkerTexture, normalFromNoise, rubberTexture, crowdTexture, fenceTexture, garageTexture, grassTexture, wallTexture, windowTexture,
} from './textures';

export const HALF_WIDTH = 7;
export const KERB_WIDTH = 1.6;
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

export class Track {
  readonly samples: TrackSample[] = [];
  readonly length: number;
  readonly group = new THREE.Group();
  readonly startIndex: number;
  readonly startLights: THREE.MeshStandardMaterial[] = [];

  constructor(private readonly lite = false, layout: LayoutId = 'vale') {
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
        curv: 0, corner: false, wallL: WALL_OFFSET, wallR: WALL_OFFSET,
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
      this.samples[i].wallL = Math.max(HALF_WIDTH + KERB_WIDTH + 2, wl);
      this.samples[i].wallR = Math.max(HALF_WIDTH + KERB_WIDTH + 2, wr);
    }

    this.startIndex = Math.round(60 / step);
    this.build();
  }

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
      pos.push(a.x, y, a.z, b.x, y, b.z);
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

  private wall(offset: (s: TrackSample) => number, y0: number, y1: number, uScale: number, material: THREE.Material): THREE.Mesh {
    const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
    const n = this.samples.length;
    for (let i = 0; i <= n; i++) {
      const s = this.samples[i % n];
      const p = s.pos.clone().addScaledVector(s.left, offset(s));
      pos.push(p.x, y0, p.z, p.x, y1, p.z);
      const u = (i === n ? this.length : s.dist) * uScale;
      uv.push(u, 0, u, 1);
      if (i > 0) { const b = i * 2; idx.push(b - 2, b, b - 1, b - 1, b, b + 1); }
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
      const ring = (q: TrackSample) => prof.map(([o, hgt]) => { const p = q.pos.clone().addScaledVector(q.left, side * (HALF_WIDTH + o)); p.y = hgt; return p; });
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
    const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.5, side: THREE.DoubleSide }));
    m.receiveShadow = true; m.castShadow = false;
    return m;
  }

  private build(): void {
    const off = (u: number) => ({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -u, polygonOffsetUnits: -u * 4 });

    const grassTex = grassTexture(); grassTex.repeat.set(260, 260);
    const grassN = normalFromNoise(256, 21, 5); grassN.repeat.set(900, 900);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ map: grassTex, normalMap: grassN, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; { const bb = this.bounds(); ground.position.set((bb.minX + bb.maxX) / 2, -0.03, (bb.minZ + bb.maxZ) / 2); } ground.receiveShadow = true;
    this.group.add(ground);

    const asphalt = asphaltTexture(); asphalt.repeat.set(2, 1);
    const asphaltN = normalFromNoise(512, 9, 7, 120); asphaltN.repeat.set(8, 1);
    const asphaltMat = new THREE.MeshStandardMaterial({ map: asphalt, normalMap: asphaltN, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.82, metalness: 0.03, ...off(1) });
    this.group.add(this.ribbon(() => -HALF_WIDTH - 0.2, () => HALF_WIDTH + 0.2, 0.02, 1 / 6, asphaltMat));
    // borracha na trajetória ideal (mais escura e lisa, como numa pista em uso)
    const line = racingLine(this.samples.map((q) => q.curv), { ...DEFAULT_LINE, halfWidth: HALF_WIDTH - 1.6 });
    const rubber = new THREE.MeshStandardMaterial({ map: rubberTexture(), transparent: true, depthWrite: false, roughness: 0.55, ...off(1.5) });
    const lineAt = new Map(this.samples.map((q, i) => [q, line[i]] as const));
    this.group.add(this.ribbon((q) => lineAt.get(q)! - 1.3, (q) => lineAt.get(q)! + 1.3, 0.025, 1 / 20, rubber));

    const runoffMat = new THREE.MeshStandardMaterial({ map: asphalt, color: 0xa8aeb3, roughness: 0.95, ...off(1) });
    const runEdge = HALF_WIDTH + KERB_WIDTH;
    this.group.add(this.ribbon(() => runEdge, (s) => Math.min(s.wallL - 1, runEdge + 9), 0.015, 1 / 14, runoffMat, (s) => s.corner));
    this.group.add(this.ribbon((s) => -Math.min(s.wallR - 1, runEdge + 9), () => -runEdge, 0.015, 1 / 14, runoffMat, (s) => s.corner));

    const lineMat = new THREE.MeshStandardMaterial({ color: 0xf0f0ee, roughness: 0.6, ...off(2) });
    this.group.add(this.ribbon(() => HALF_WIDTH - 0.5, () => HALF_WIDTH - 0.2, 0.03, 1, lineMat));
    this.group.add(this.ribbon(() => -HALF_WIDTH + 0.2, () => -HALF_WIDTH + 0.5, 0.03, 1, lineMat));
    this.group.add(this.kerbs(1), this.kerbs(-1));

    const wallTex = wallTexture();
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.7, side: THREE.DoubleSide });
    this.group.add(this.wall((s) => s.wallL, 0, 1.1, 1 / 24, wallMat));
    this.group.add(this.wall((s) => -s.wallR, 0, 1.1, -1 / 24, wallMat));
    const fenceTex = fenceTexture(); fenceTex.repeat.set(1, 2);
    const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 });
    if (!this.lite) {
      this.group.add(this.wall((s) => s.wallL + 0.1, 1.1, 4.2, 1 / 3, fenceMat));
      this.group.add(this.wall((s) => -s.wallR - 0.1, 1.1, 4.2, 1 / 3, fenceMat));
    }

    this.buildStartArea();
    this.buildTrees();
    this.buildHills();
  }

  private buildStartArea(): void {
    const s = this.samples[this.startIndex];
    const heading = Math.atan2(s.tan.x, s.tan.z);
    const area = new THREE.Group();
    area.position.copy(s.pos);
    area.rotation.y = heading;
    this.group.add(area);
    // local: +z = frente, +x = esquerda

    const checker = new THREE.Mesh(new THREE.PlaneGeometry(HALF_WIDTH * 2, 1.6),
      new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }));
    checker.rotation.x = -Math.PI / 2; checker.position.y = 0.04;
    area.add(checker);

    // grid de largada
    const gridMat = new THREE.MeshStandardMaterial({ color: 0xf0f0ee, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 });
    for (let k = 0; k < 12; k++) {
      const slot = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.25), gridMat);
      slot.rotation.x = -Math.PI / 2;
      slot.position.set(k % 2 === 0 ? 2.8 : -2.8, 0.04, -14 - k * 8);
      area.add(slot);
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
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.1), new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.6 }));
    sign.position.set(0, 8.9, -0.31); sign.rotation.y = Math.PI; (sign.material as THREE.MeshStandardMaterial).map!.repeat.set(0.25, 1); area.add(sign);

    // arquibancada (lado direito = -x local)
    const concrete = new THREE.MeshStandardMaterial({ color: 0xbfc2c4, roughness: 0.9 });
    const crowd = crowdTexture(); crowd.repeat.set(14, 1);
    const crowdMat = new THREE.MeshStandardMaterial({ map: crowd, roughness: 1 });
    const standLen = 170; const baseX = -(s.wallR + 4);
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
    for (let k = 0; k < 9; k++) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.5, 14, 0.5), steel);
      col.position.set(baseX - 22, 7, 40 - standLen / 2 + k * (standLen / 8)); area.add(col);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(1, 14, standLen), concrete);
    back.position.set(baseX - 22.5, 7, 40); area.add(back);

    // boxes (lado esquerdo = +x local)
    const pitX = s.wallL + 9;
    const garage = garageTexture(); garage.repeat.set(5, 1);
    const glass = windowTexture(); glass.repeat.set(20, 1);
    const white = new THREE.MeshStandardMaterial({ color: 0xeceeef, roughness: 0.6 });
    const pits = new THREE.Mesh(new THREE.BoxGeometry(14, 6, 200),
      [white, new THREE.MeshStandardMaterial({ map: garage, roughness: 0.7 }), white, white, white, white]);
    pits.position.set(pitX, 3, 30); pits.castShadow = true; pits.receiveShadow = true; area.add(pits);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(11, 4, 200),
      [white, new THREE.MeshStandardMaterial({ map: glass, roughness: 0.15, metalness: 0.5 }), white, white, white, white]);
    upper.position.set(pitX + 1.5, 8, 30); upper.castShadow = true; area.add(upper);
    const pitLane = new THREE.Mesh(new THREE.PlaneGeometry(10, 200), new THREE.MeshStandardMaterial({ map: asphaltTexture(), color: 0x8c9196, roughness: 0.9 }));
    pitLane.rotation.x = -Math.PI / 2; pitLane.position.set(pitX - 11, 0.01, 30); area.add(pitLane);

    // torres de iluminação
    for (let k = 0; k < 4; k++) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 24, 8), steel);
      tower.position.set(baseX - 26, 12, -30 + k * 50); area.add(tower);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(3, 1.6, 0.6), new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0xfff2d8, emissiveIntensity: 0.6 }));
      lamp.position.set(baseX - 25.5, 24, -30 + k * 50); lamp.rotation.y = Math.PI / 2; area.add(lamp);
    }
  }

  private buildTrees(): void {
    const r = (() => { let s = 99; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
    const spots: THREE.Vector3[] = [];
    const probe = this.samples.filter((_, i) => i % 3 === 0);
    const start = this.samples[this.startIndex];
    const bb = this.bounds();
    const spanX = bb.maxX - bb.minX + 500; const spanZ = bb.maxZ - bb.minZ + 500;
    for (let tries = 0; tries < 9000 && spots.length < (this.lite ? 450 : 1400); tries++) {
      const x = bb.minX - 250 + r() * spanX; const z = bb.minZ - 250 + r() * spanZ;
      let near = Infinity;
      for (const s of probe) { const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2; if (d < near) near = d; }
      if (near < 32 * 32) continue;
      if (Math.abs(x - start.pos.x) < 75 && z > start.pos.z - 80 && z < start.pos.z + 160) continue; // área da arquibancada/boxes
      spots.push(new THREE.Vector3(x, 0, z));
    }
    const trunkGeo = new THREE.CylinderGeometry(0.25, 0.4, 3, 6);
    const crownGeo = new THREE.ConeGeometry(2.6, 8, 8);
    const roundGeo = new THREE.IcosahedronGeometry(3.2, 1);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x4a3526, roughness: 1 }), spots.length);
    const half = Math.ceil(spots.length / 2);
    const cones = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), half);
    const rounds = new THREE.InstancedMesh(roundGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), spots.length - half);
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const sc = new THREE.Vector3(); const c = new THREE.Color();
    spots.forEach((p, i) => {
      const scale = 0.8 + r() * 0.9;
      m.compose(new THREE.Vector3(p.x, 1.5 * scale, p.z), q, sc.set(scale, scale, scale));
      trunks.setMatrixAt(i, m);
      c.setHSL(0.25 + r() * 0.08, 0.45 + r() * 0.2, 0.18 + r() * 0.1);
      if (i < half) {
        m.compose(new THREE.Vector3(p.x, (3 + 4) * scale, p.z), q, sc.set(scale, scale, scale));
        cones.setMatrixAt(i, m); cones.setColorAt(i, c);
      } else {
        m.compose(new THREE.Vector3(p.x, 5.5 * scale, p.z), q, sc.set(scale, scale * 1.1, scale));
        rounds.setMatrixAt(i - half, m); rounds.setColorAt(i - half, c);
      }
    });
    for (const mesh of [trunks, cones, rounds]) { mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh); }
  }

  private buildHills(): void {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2c4430, roughness: 1, flatShading: true });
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
