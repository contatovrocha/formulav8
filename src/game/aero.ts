/**
 * Geometria de superfícies lisas para o carro: seções transversais "loftadas" (superelipses
 * interpoladas suavemente ao longo do comprimento), asas com perfil aerodinâmico de verdade
 * (NACA 4 dígitos, invertido para gerar downforce) e superfícies paramétricas.
 * Convenção: +z = frente do carro, +y = cima, x = lateral. Unidades em metros.
 */
import * as THREE from 'three';

export interface Section {
  z: number;
  w: number;      // meia-largura
  yb: number;     // base
  yt: number;     // topo
  cx?: number;    // centro lateral
  n?: number;     // expoente da superelipse em cima (2 = elipse, maior = mais quadrado)
  nb?: number;    // expoente embaixo (fundo mais chato)
}

const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/** Interpola as seções-chave com Catmull-Rom para uma transição sem quinas. */
function resample(keys: Section[], sub: number): Required<Section>[] {
  const full = keys.map((k) => ({ cx: 0, n: 2.4, nb: 3, ...k }));
  const out: Required<Section>[] = [];
  const at = (i: number) => full[Math.max(0, Math.min(full.length - 1, i))];
  for (let i = 0; i < full.length - 1; i++) {
    for (let s = 0; s < sub; s++) {
      const t = s / sub; const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      const f = (k: keyof Required<Section>) => cr(a[k], b[k], c[k], d[k], t);
      out.push({ z: f('z'), w: Math.max(0.002, f('w')), yb: f('yb'), yt: f('yt'), cx: f('cx'), n: Math.max(1.6, f('n')), nb: Math.max(1.6, f('nb')) });
    }
  }
  out.push(full[full.length - 1]);
  return out;
}

function ringPoint(s: Required<Section>, t: number): THREE.Vector3 {
  const c = Math.cos(t), sn = Math.sin(t);
  const h = (s.yt - s.yb) / 2, yc = (s.yt + s.yb) / 2;
  const e = sn >= 0 ? s.n : s.nb;
  const x = s.cx + s.w * Math.sign(c) * Math.pow(Math.abs(c), 2 / e);
  const y = yc + h * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / e);
  return new THREE.Vector3(x, y, s.z);
}

/** Corpo fechado a partir de seções transversais ao longo de z. */
export function loft(keys: Section[], seg = 40, sub = 5): THREE.BufferGeometry {
  const secs = resample(keys, sub);
  const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
  secs.forEach((s, i) => {
    for (let j = 0; j < seg; j++) {
      const p = ringPoint(s, (j / seg) * Math.PI * 2);
      pos.push(p.x, p.y, p.z); uv.push(j / seg, i / (secs.length - 1));
    }
  });
  for (let i = 0; i < secs.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = (i + 1) * seg + j, d = (i + 1) * seg + ((j + 1) % seg);
      idx.push(a, c, b, b, c, d);
    }
  }
  // tampas
  for (const [i, flip] of [[0, true], [secs.length - 1, false]] as const) {
    const s = secs[i]; const center = pos.length / 3;
    pos.push(s.cx, (s.yt + s.yb) / 2, s.z); uv.push(0.5, 0.5);
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg);
      if (flip) idx.push(center, b, a); else idx.push(center, a, b);
    }
  }
  return finish(pos, uv, idx);
}

function finish(pos: number[], uv: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Perfil NACA 4 dígitos (m = arqueamento, p = posição, t = espessura), laço fechado (u ao longo da corda). */
export function naca(m: number, p: number, t: number, n = 22): [number, number][] {
  const pts: [number, number][] = []; const lower: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const x = (1 - Math.cos((i / n) * Math.PI)) / 2;
    const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    const yc = x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) ** 2)) * (1 - 2 * p + 2 * p * x - x * x);
    pts.push([x, yc + yt]); lower.push([x, yc - yt]);
  }
  return [...pts.reverse(), ...lower.slice(1, -1)];
}

export interface WingStation { x: number; z: number; y: number; chord: number; angle: number }

/**
 * Asa por estações ao longo da envergadura. Em cada estação o perfil é posicionado com o bordo
 * de ataque em (x, y, z), corda para trás (−z) e ângulo `angle` (positivo = bordo de fuga para
 * cima, como nas asas que geram downforce). O perfil é invertido (arqueamento para baixo).
 */
export function wing(stations: WingStation[], profile = naca(0.07, 0.4, 0.11)): THREE.BufferGeometry {
  const seg = profile.length;
  const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
  stations.forEach((st, i) => {
    const ca = Math.cos(st.angle), sa = Math.sin(st.angle);
    profile.forEach(([u, v], j) => {
      const lu = u * st.chord, lv = -v * st.chord; // invertido
      pos.push(st.x, st.y + lu * sa + lv * ca, st.z - lu * ca + lv * sa);
      uv.push(j / seg, i / (stations.length - 1));
    });
  });
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = (i + 1) * seg + j, d = (i + 1) * seg + ((j + 1) % seg);
      idx.push(a, b, c, b, d, c);
    }
  }
  for (const [i, flip] of [[0, false], [stations.length - 1, true]] as const) {
    const center = pos.length / 3; const base = i * seg;
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < seg; j++) { cx += pos[(base + j) * 3]; cy += pos[(base + j) * 3 + 1]; cz += pos[(base + j) * 3 + 2]; }
    pos.push(cx / seg, cy / seg, cz / seg); uv.push(0.5, 0.5);
    for (let j = 0; j < seg; j++) { const a = base + j, b = base + ((j + 1) % seg); if (flip) idx.push(center, b, a); else idx.push(center, a, b); }
  }
  return finish(pos, uv, idx);
}

/** Estações espelhadas de −span a +span com forma definida por f(s), s = |x|/span ∈ [0,1]. */
export function mirroredStations(span: number, n: number, f: (s: number) => Omit<WingStation, 'x'>): WingStation[] {
  const out: WingStation[] = [];
  for (let i = 0; i <= n; i++) {
    const x = -span + (2 * span * i) / n; const s = Math.abs(x) / span;
    out.push({ x, ...f(s) });
  }
  return out;
}

/** Superfície paramétrica u,v ∈ [0,1] com espessura (placa fechada com bordas arredondadas). */
export function plate(fn: (u: number, v: number) => THREE.Vector3, thickness: number, nu = 24, nv = 12): THREE.BufferGeometry {
  const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
  const grid = (off: number) => {
    const base = pos.length / 3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv;
      const p = fn(u, v);
      const du = fn(Math.min(1, u + 0.01), v).sub(fn(Math.max(0, u - 0.01), v));
      const dv = fn(u, Math.min(1, v + 0.01)).sub(fn(u, Math.max(0, v - 0.01)));
      const nrm = du.cross(dv).normalize();
      // borda afina até zero: placa com bordo arredondado
      const edge = Math.min(1, Math.sin(Math.PI * u) * 3, Math.sin(Math.PI * v) * 3);
      p.addScaledVector(nrm, off * Math.sqrt(Math.max(0, edge)));
      pos.push(p.x, p.y, p.z); uv.push(u, v);
    }
    return base;
  };
  const a0 = grid(thickness / 2), b0 = grid(-thickness / 2);
  const id = (base: number, i: number, j: number) => base + i * (nv + 1) + j;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    idx.push(id(a0, i, j), id(a0, i + 1, j), id(a0, i, j + 1), id(a0, i + 1, j), id(a0, i + 1, j + 1), id(a0, i, j + 1));
    idx.push(id(b0, i, j), id(b0, i, j + 1), id(b0, i + 1, j), id(b0, i + 1, j), id(b0, i, j + 1), id(b0, i + 1, j + 1));
  }
  return finish(pos, uv, idx);
}

/** Pneu de ombros arredondados (eixo de rotação = x). */
export function tyre(r: number, width: number, rim: number): THREE.BufferGeometry {
  const hw = width / 2; const pts: THREE.Vector2[] = [];
  const arc = (cxr: number, cy: number, rad: number, a0: number, a1: number) => {
    for (let k = 0; k <= 8; k++) { const a = a0 + ((a1 - a0) * k) / 8; pts.push(new THREE.Vector2(cxr + Math.cos(a) * rad, cy + Math.sin(a) * rad)); }
  };
  pts.push(new THREE.Vector2(rim, -hw + 0.01));
  arc(r - 0.05, -hw + 0.05, 0.05, -Math.PI / 2, 0);
  arc(r - 0.05, hw - 0.05, 0.05, 0, Math.PI / 2);
  pts.push(new THREE.Vector2(rim, hw - 0.01));
  const g = new THREE.LatheGeometry(pts, 48);
  g.rotateZ(Math.PI / 2);
  return g;
}

/** Aro + tampa de roda levemente côncava (eixo = x). */
export function wheelCover(rim: number, width: number): THREE.BufferGeometry {
  const hw = width / 2 + 0.004;
  const pts = [
    new THREE.Vector2(0.001, hw - 0.02), new THREE.Vector2(rim * 0.5, hw - 0.012), new THREE.Vector2(rim * 0.92, hw),
    new THREE.Vector2(rim, hw - 0.006), new THREE.Vector2(rim, -hw + 0.006), new THREE.Vector2(rim * 0.92, -hw),
    new THREE.Vector2(rim * 0.5, -hw + 0.012), new THREE.Vector2(0.001, -hw + 0.02),
  ];
  const g = new THREE.LatheGeometry(pts, 40);
  g.rotateZ(Math.PI / 2);
  return g;
}
