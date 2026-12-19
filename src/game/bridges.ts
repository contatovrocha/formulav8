/**
 * Pontes dos circuitos novos: trechos do perfil marcados como ponte (tools/circuits.mts → bridge)
 * viram tabuleiro de concreto, pilares até o fundo, e uma estrutura que dá cara a cada uma:
 *
 *  estaiada  dois mastros altos (um de cada lado) com leque de estais até a borda do tabuleiro
 *  arco      dois arcos de aço por cima da pista com pendurais verticais
 *  pensil    dois pórticos e o cabo principal em catenária com pendurais (ponte suspensa)
 *  vale      arco de concreto por baixo do tabuleiro, apoiado nas paredes do desfiladeiro
 *
 * Embaixo de cada ponte o terreno afunda numa faixa (água ou desfiladeiro): ver `bedAt`.
 */
import * as THREE from 'three';
import type { TrackSample } from './Track';

export type BridgeStyle = 'estaiada' | 'arco' | 'pensil' | 'vale';

export interface Bridge {
  i0: number; i1: number;
  mid: THREE.Vector3; tan: THREE.Vector3; left: THREE.Vector3;
  /** meio comprimento do vão (m) */
  half: number;
  /** alcance da faixa de água/desfiladeiro para os lados (m): `reach` à direita, `reachUp` à esquerda (rio acima) */
  reach: number; reachUp: number;
  /** cota do fundo (m) e do espelho d'água (m, ou null no desfiladeiro seco) */
  bed: number; water: number | null;
  /** grota funda na selva (água verde lá embaixo) */
  canyon?: boolean;
  deckY: number;
  style: BridgeStyle;
}

/** Agrupa as amostras marcadas em pontes (trechos contínuos). */
/** fit: encurta a faixa de água de cada lado para não passar por baixo de outro trecho da pista. */
export function findBridges(samples: TrackSample[], styles: BridgeStyle[], canyon: boolean, fit = false): Bridge[] {
  const n = samples.length; const out: Bridge[] = [];
  const on = (i: number) => samples[(i + n) % n].bridge;
  let start = -1;
  for (let i = 0; i < n; i++) if (on(i) && !on(i - 1)) { start = i; let j = i; while (on(j + 1) && j - i < n) j++; out.push(make(samples, start, j % n, styles[out.length % Math.max(1, styles.length)] ?? 'estaiada', canyon)); }
  if (fit) for (const br of out) {
    for (const q of samples) {
      const dx = q.pos.x - br.mid.x, dz = q.pos.z - br.mid.z;
      const u = Math.abs(dx * br.tan.x + dz * br.tan.z), sv = dx * br.left.x + dz * br.left.z, v = Math.abs(sv);
      if (u > br.half + 60 || v < 40) continue;
      const lim = Math.max(200, v - 90);
      if (sv > 0) br.reachUp = Math.min(br.reachUp, lim); else br.reach = Math.min(br.reach, lim);
    }
  }
  return out;
}

function make(samples: TrackSample[], i0: number, i1: number, style: BridgeStyle, canyon: boolean): Bridge {
  const n = samples.length; const len = ((i1 - i0 + n) % n) + 1;
  const a = samples[i0].pos, b = samples[i1].pos;
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const tan = b.clone().sub(a).setY(0).normalize();
  const left = new THREE.Vector3(tan.z, 0, -tan.x);
  let deckY = 0; for (let k = 0; k < len; k++) deckY += samples[(i0 + k) % n].pos.y; deckY /= len;
  const half = a.distanceTo(b) / 2;
  return canyon
    ? { i0, i1, mid, tan, left, half, reach: 1500, reachUp: 330, bed: deckY - 32, water: deckY - 27, deckY, style, canyon: true } // selva: rio no fundo da grota, cachoeira rio acima
    : { i0, i1, mid, tan, left, half, reach: 1100, reachUp: 1100, bed: -9, water: -1.4, deckY, style };
}

/** 0..1: quanto o ponto (x, z) está dentro da faixa afundada da ponte (bordas suaves). */
export function insideBand(br: Bridge, x: number, z: number): number {
  const dx = x - br.mid.x, dz = z - br.mid.z;
  const u = Math.abs(dx * br.tan.x + dz * br.tan.z), sv = dx * br.left.x + dz * br.left.z, v = Math.abs(sv);
  const R = sv > 0 ? br.reachUp : br.reach;
  const edge = Math.max(30, br.half * 0.12);
  const a = 1 - THREE.MathUtils.smoothstep(u, br.half - edge * 1.6, br.half - edge * 0.2);
  const c = 1 - THREE.MathUtils.smoothstep(v, R - (R < 600 ? 50 : 90), R);
  return a * c;
}

/** Cota do terreno "de base" (longe da pista): 0, ou o fundo da água/desfiladeiro nas faixas. */
export function bedAt(bridges: Bridge[], x: number, z: number): number {
  let y = 0;
  for (const br of bridges) { const k = insideBand(br, x, z); if (k > 0) y = Math.min(y, br.bed * k); }
  return y;
}

// ------------------------------------------------------------------ malhas
const UP = new THREE.Vector3(0, 1, 0);

/** Cilindros instanciados entre pares de pontos (estais, pendurais, cabos). */
class Rods {
  private readonly list: [THREE.Vector3, THREE.Vector3, number][] = [];
  add(a: THREE.Vector3, b: THREE.Vector3, r: number): void { this.list.push([a.clone(), b.clone(), r]); }
  mesh(mat: THREE.Material, radial = 6): THREE.InstancedMesh | null {
    if (!this.list.length) return null;
    const g = new THREE.CylinderGeometry(1, 1, 1, radial, 1, true); g.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(g, mat, this.list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), d = new THREE.Vector3(), s = new THREE.Vector3();
    this.list.forEach(([a, b, r], i) => { d.subVectors(b, a); const L = d.length(); q.setFromUnitVectors(UP, d.normalize()); s.set(r, L, r); im.setMatrixAt(i, m.compose(a, q, s)); });
    im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = true;
    return im;
  }
}

/** Caixas instanciadas (pilares, mastros, vigas) por centro, tamanho e rumo. */
class Boxes {
  private readonly list: THREE.Matrix4[] = [];
  add(c: THREE.Vector3, sx: number, sy: number, sz: number, yaw: number, tilt = 0): void {
    this.list.push(new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ')), new THREE.Vector3(sx, sy, sz)));
  }
  mesh(mat: THREE.Material): THREE.InstancedMesh | null {
    if (!this.list.length) return null;
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, this.list.length);
    this.list.forEach((m, i) => im.setMatrixAt(i, m));
    im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = true;
    return im;
  }
}

/**
 * Constrói todas as pontes. `night` acende as fitas de LED dos cabos e arcos.
 * Retorna o grupo e os materiais que brilham (para a noite).
 */
export function buildBridges(samples: TrackSample[], bridges: Bridge[], night: boolean, accent: number): { group: THREE.Group; glow: { m: THREE.MeshStandardMaterial; night: number }[] } {
  const group = new THREE.Group(); group.name = 'EVO26_Bridges';
  const n = samples.length;
  const concrete = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.85 });
  const darkConcrete = new THREE.MeshStandardMaterial({ color: 0xb8b3aa, roughness: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xf2f3f5, metalness: 0.55, roughness: 0.32 });
  const cable = new THREE.MeshStandardMaterial({ color: 0xe8e9ec, metalness: 0.7, roughness: 0.3, emissive: accent, emissiveIntensity: night ? 2.4 : 0 });
  const led = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: accent, emissiveIntensity: night ? 6 : 0.25 });
  const glow = [{ m: cable, night: 1.6 }, { m: led, night: 6 }];
  const rods = new Rods(); const ledRods = new Rods(); const boxes = new Boxes(); const piers = new Boxes();

  for (const br of bridges) {
    const len = ((br.i1 - br.i0 + n) % n) + 1;
    const at = (k: number) => samples[(br.i0 + Math.max(0, Math.min(len - 1, k))) % n];
    // tabuleiro: laje com 1,8 m de espessura e bordas, 1,5 m além do guard-rail
    const pos: number[] = []; const idx: number[] = [];
    const ring = (q: TrackSample) => {
      const L = q.wallL + 1.6, R = -(q.wallR + 1.6), y = q.pos.y;
      return [[R, y + 0.02], [R, y - 1.9], [L, y - 1.9], [L, y + 0.02]].map(([o, h]) => new THREE.Vector3(q.pos.x + q.left.x * o, h, q.pos.z + q.left.z * o));
    };
    const ext = 6; // passa um pouco das cabeceiras
    for (let k = -ext; k < len + ext; k++) {
      const q = samples[(br.i0 + k + n) % n]; const r = ring(q); const base = pos.length / 3;
      for (const p of r) pos.push(p.x, p.y, p.z);
      if (k > -ext) for (let e = 0; e < 3; e++) { const a = base - 4 + e, b = base - 4 + e + 1, c = base + e, d = base + e + 1; idx.push(a, c, b, b, c, d); }
    }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); dg.setIndex(idx); dg.computeVertexNormals();
    const deck = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ color: 0xcfcac1, roughness: 0.85, side: THREE.DoubleSide }));
    deck.castShadow = true; deck.receiveShadow = true; group.add(deck);
    // faixa de LED na borda do tabuleiro (linha de luz da ponte vista de longe)
    for (const side of [1, -1]) {
      const lp: number[] = []; const li: number[] = [];
      for (let k = 0; k < len; k++) {
        const q = at(k); const o = side > 0 ? q.wallL + 1.62 : -(q.wallR + 1.62); const base = lp.length / 3;
        lp.push(q.pos.x + q.left.x * o, q.pos.y - 0.7, q.pos.z + q.left.z * o, q.pos.x + q.left.x * o, q.pos.y - 0.45, q.pos.z + q.left.z * o);
        if (k) li.push(base - 2, base, base - 1, base - 1, base, base + 1);
      }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setIndex(li);
      const strip = new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ color: 0x111111, emissive: accent, emissiveIntensity: night ? 5 : 0.15, side: THREE.DoubleSide }));
      glow.push({ m: strip.material as THREE.MeshStandardMaterial, night: 5 }); group.add(strip);
    }
    const yaw = Math.atan2(br.tan.x, br.tan.z);
    const wallOf = (q: TrackSample, side: number) => (side > 0 ? q.wallL : q.wallR) + 1.6;
    // pilares a cada ~70 m até o fundo (o vale tem só os apoios do arco)
    const pierEvery = br.style === 'pensil' ? 1e9 : br.style === 'vale' ? 1e9 : 70;
    const step = br.half * 2 / Math.max(1, len - 1);
    for (let d = pierEvery / 2; d < br.half * 2; d += pierEvery) {
      const q = at(Math.round(d / step)); const top = q.pos.y - 1.9, bot = br.bed - 2; const h = top - bot;
      piers.add(new THREE.Vector3(q.pos.x, bot + h / 2, q.pos.z), 4.5, h, 3.2, yaw);
    }
    const sp = (q: TrackSample, side: number, extra = 0, y = 0) => new THREE.Vector3(q.pos.x + q.left.x * side * (wallOf(q, side) + extra), q.pos.y + y, q.pos.z + q.left.z * side * (wallOf(q, side) + extra));

    if (br.style === 'estaiada') {
      // mastros: 1 a cada ~420 m de vão, inclinados para dentro, unidos no alto por uma viga
      const count = Math.max(1, Math.round(br.half * 2 / 420));
      for (let c = 0; c < count; c++) {
        const k = Math.round(((c + 0.5) / count) * (len - 1)); const q = at(k);
        const H = 78 + Math.min(40, br.half * 0.06);
        for (const side of [1, -1]) {
          const foot = sp(q, side, 3.5, 0); foot.y = br.bed; const top = sp(q, side, 3.5, H);
          const h = top.y - foot.y; boxes.add(new THREE.Vector3(foot.x, foot.y + h / 2, foot.z), 3.4, h, 5, yaw);
          // leque de estais: 14 de cada lado do mastro, ancorados na borda do tabuleiro
          const reach = Math.min(br.half / count, H * 2.4);
          for (let f = 1; f <= 14; f++) for (const dir of [1, -1]) {
            const kk = Math.round(k + (dir * f / 14) * (reach / step)); if (kk < 0 || kk > len - 1) continue;
            const anchor = sp(at(kk), side, -0.3, 0.6); const hi = sp(q, side, 2, H - 3 - f * 1.6);
            rods.add(anchor, hi, 0.13);
          }
          ledRods.add(sp(q, side, 1.7, 0), sp(q, side, 1.7, H), 0.22);
        }
        const beamC = q.pos.clone(); beamC.y = q.pos.y + H + 2;
        boxes.add(beamC, (q.wallL + q.wallR) + 10, 3.2, 4.6, yaw + Math.PI / 2);
        const crown = q.pos.clone(); crown.y = q.pos.y + H + 9; boxes.add(crown, 2.4, 12, 2.4, yaw);
      }
    } else if (br.style === 'arco' || br.style === 'pensil') {
      const H = br.style === 'arco' ? Math.min(60, 18 + br.half * 0.12) : Math.min(70, 30 + br.half * 0.08);
      for (const side of [1, -1]) {
        const pts: THREE.Vector3[] = [];
        for (let t = 0; t <= 24; t++) {
          const u = t / 24; const q = at(Math.round(u * (len - 1)));
          const y = br.style === 'arco' ? 4 * u * (1 - u) * H : (H + 6) - 4 * u * (1 - u) * (H - 2) ; // arco: parábola para cima; pênsil: catenária com o mínimo no meio
          pts.push(sp(q, side, br.style === 'arco' ? 1.2 : 2.2, br.style === 'arco' ? y : Math.min(y, H + 6)));
        }
        if (br.style === 'pensil') { // cabos passam por cima dos pórticos e descem até as ancoragens além das cabeceiras
          const a0 = sp(at(0), side, 2.2, 0), a1 = sp(at(len - 1), side, 2.2, 0);
          a0.addScaledVector(br.tan, -90); a1.addScaledVector(br.tan, 90);
          pts.unshift(a0); pts.push(a1);
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 96, br.style === 'arco' ? 1.3 : 0.55, 8, false), br.style === 'arco' ? steel : cable);
        tube.castShadow = true; group.add(tube);
        if (br.style === 'arco') { const ledT = new THREE.Mesh(new THREE.TubeGeometry(curve, 96, 0.35, 6, false), led); ledT.position.y = 1.4; group.add(ledT); }
        // pendurais a cada 10 m
        for (let k = 4; k < len - 4; k += Math.max(1, Math.round(10 / step))) {
          const u = k / (len - 1); const q = at(k);
          const y = br.style === 'arco' ? 4 * u * (1 - u) * H : Math.min(H + 6, (H + 6) - 4 * u * (1 - u) * (H - 2));
          if (y < 2.5) continue;
          rods.add(sp(q, side, br.style === 'arco' ? 1.2 : 2.2, 0.5), sp(q, side, br.style === 'arco' ? 1.2 : 2.2, y), 0.09);
        }
        if (br.style === 'pensil') for (const kk of [0, len - 1]) { // pórticos
          const q = at(kk); const foot = sp(q, side, 2.2, 0); foot.y = br.bed; const h = q.pos.y + H + 10 - br.bed;
          boxes.add(new THREE.Vector3(foot.x, br.bed + h / 2, foot.z), 3.6, h, 3.6, yaw);
          ledRods.add(sp(q, side, 4.2, 0), sp(q, side, 4.2, H + 10), 0.3);
        }
      }
      if (br.style === 'pensil') for (const kk of [0, len - 1]) { const q = at(kk); const c = q.pos.clone(); c.y += H + 9; boxes.add(c, q.wallL + q.wallR + 8, 2.6, 3.6, yaw + Math.PI / 2); }
      if (br.style === 'arco') for (let k = Math.round(len * 0.18); k < len * 0.82; k += Math.max(1, Math.round(40 / step))) { // travessas entre os arcos
        const u = k / (len - 1); const q = at(k); const c = q.pos.clone(); c.y += 4 * u * (1 - u) * H; boxes.add(c, q.wallL + q.wallR + 5.6, 0.9, 0.9, yaw + Math.PI / 2);
      }
    } else { // vale: arco de concreto por baixo, das paredes do desfiladeiro até o tabuleiro
      const span = br.half * 2 * 0.86; const rise = Math.min(br.deckY - br.bed - 6, span * 0.32);
      for (const side of [1, -1]) {
        const pts: THREE.Vector3[] = [];
        for (let t = 0; t <= 24; t++) {
          const u = t / 24; const d = (u - 0.5) * span; const q = at(Math.round((d + br.half) / step));
          const y = br.deckY - 2.4 - rise + 4 * u * (1 - u) * rise;
          pts.push(sp(q, side, -2.5, 0).setY(y));
        }
        const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 1.8, 8, false), darkConcrete); tube.castShadow = true; group.add(tube);
        // montantes do arco até o tabuleiro
        for (let t = 1; t < 12; t++) {
          const u = t / 12; const d = (u - 0.5) * span; const q = at(Math.round((d + br.half) / step));
          const y0 = br.deckY - 2.4 - rise + 4 * u * (1 - u) * rise; const h = q.pos.y - 1.9 - y0;
          if (h > 1) boxes.add(sp(q, side, -2.5, 0).setY(y0 + h / 2), 1.4, h, 1.4, yaw);
        }
      }
    }
  }
  for (const im of [rods.mesh(cable), ledRods.mesh(led, 8), boxes.mesh(concrete), piers.mesh(darkConcrete)]) if (im) group.add(im);
  void UP;
  return { group, glow };
}
