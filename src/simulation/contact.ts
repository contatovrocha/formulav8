/**
 * Contato entre carros, com o muro e com o chão (prancha), como corpo rígido no plano.
 * Fórmulas e exemplos no documento "Física de batidas, toques, choques e raspadas".
 * Puro (sem Three.js): roda igual no navegador, nos testes e num servidor.
 *
 * Referencial: plano x–z do mundo. Frente do carro = (sin h, cos h); esquerda = (cos h, −sin h).
 * ω > 0 = o rumo h aumenta (gira para a esquerda). Um ponto a r do centro anda a v + ω·perp(r),
 * com perp(r) = (r.z, −r.x), e o torque de um impulso J é cross(r, J) = r.z·J.x − r.x·J.z.
 */
import { EVO26 } from './params';

const C = EVO26.collision;
const G = EVO26.vehicle.gravity;

export interface Vec2 { x: number; z: number }

export interface Body2D {
  x: number; z: number; heading: number;
  vx: number; vz: number;
  /** velocidade de guinada (rad/s) */
  w: number;
  m: number;
  I: number;
  /** contorno próprio [esquerda, frente] (asa quebrada encolhe a frente); padrão = params */
  outline?: readonly (readonly [number, number])[];
}

export interface Contact {
  /** normal unitária, de A para B (no muro: da pista para o muro) */
  n: Vec2;
  /** ponto de contato no mundo */
  p: Vec2;
  /** penetração (m) */
  depth: number;
}

export interface Material { e: number; mu: number }

export interface ImpulseResult {
  /** impulso normal e tangencial (N·s) */
  jn: number;
  jt: number;
  /** velocidade normal de aproximação antes do choque (m/s, positiva = aproximando) */
  closing: number;
  /** velocidade de deslizamento tangencial no ponto (m/s) */
  slide: number;
  /** energia cinética dissipada no total (J): esmagamento + atrito de deslizamento */
  energy: number;
  /** parte que esmaga a estrutura (J): ½·(1 − e²)·vn²/kn = ½·jn·vn·(1 − e); é a que causa dano */
  crush: number;
  dvA: Vec2; dwA: number;
  dvB: Vec2; dwB: number;
}

export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.z * b.z;
export const cross = (r: Vec2, j: Vec2) => r.z * j.x - r.x * j.z;
export const forwardOf = (h: number): Vec2 => ({ x: Math.sin(h), z: Math.cos(h) });
export const leftOf = (h: number): Vec2 => ({ x: Math.cos(h), z: -Math.sin(h) });

/** Ponto local do carro [esquerda, frente] → mundo. */
export function toWorld(b: { x: number; z: number; heading: number }, u: number, s: number): Vec2 {
  const f = forwardOf(b.heading); const l = leftOf(b.heading);
  return { x: b.x + l.x * u + f.x * s, z: b.z + l.z * u + f.z * s };
}

/** Mundo → local [u = esquerda, s = frente]. */
export function toLocal(b: { x: number; z: number; heading: number }, p: Vec2): { u: number; s: number } {
  const dx = p.x - b.x, dz = p.z - b.z;
  const f = forwardOf(b.heading); const l = leftOf(b.heading);
  return { u: dx * l.x + dz * l.z, s: dx * f.x + dz * f.z };
}

/** Velocidade de um ponto do corpo (translação + giro). */
export function pointVelocity(b: Body2D, p: Vec2): Vec2 {
  const rx = p.x - b.x, rz = p.z - b.z;
  return { x: b.vx + b.w * rz, z: b.vz - b.w * rx };
}

export function outlineWorld(b: { x: number; z: number; heading: number; outline?: Body2D['outline'] }): Vec2[] {
  return (b.outline ?? C.outline).map(([u, s]) => toWorld(b, u, s));
}

/**
 * Contorno com as asas dianteiras que sobraram: sem a metade da asa, a frente daquele lado
 * recua para a frente do pneu (2,06 m) e o bico fica estreito (convexo do mesmo jeito).
 */
export function damagedOutline(wingL: boolean, wingR: boolean): readonly (readonly [number, number])[] {
  if (wingL && wingR) return C.outline;
  const o = C.outline;
  const L: [number, number][] = wingL ? [[o[0][0], o[0][1]], [o[1][0], o[1][1]]] : [[0.99, 2.06], [0.3, 2.94]];
  const R: [number, number][] = wingR ? [[o[2][0], o[2][1]], [o[3][0], o[3][1]]] : [[-0.3, 2.94], [-0.99, 2.06]];
  return [...L, ...R, ...o.slice(4).map(([u, s]) => [u, s] as [number, number])];
}

/** Escala um impulso (peça que quebra só transmite até a energia de ruptura dela). */
export function scaleImpulse(r: ImpulseResult, f: number): ImpulseResult {
  return { ...r, jn: r.jn * f, jt: r.jt * f, energy: r.energy * f * f, crush: r.crush * f * f,
    dvA: { x: r.dvA.x * f, z: r.dvA.z * f }, dwA: r.dwA * f, dvB: { x: r.dvB.x * f, z: r.dvB.z * f }, dwB: r.dwB * f };
}

/**
 * Teste de separação de eixos entre dois polígonos convexos. Devolve a normal de menor
 * penetração (de A para B), a penetração e o ponto de contato (vértice mais fundo; se dois
 * vértices estão na mesma profundidade, o meio deles).
 */
export function polygonContact(A: Vec2[], B: Vec2[]): Contact | null {
  let best = Infinity; let n: Vec2 = { x: 0, z: 0 }; let fromA = true;
  const axes = (P: Vec2[], own: boolean) => {
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const ex = b.x - a.x, ez = b.z - a.z; const len = Math.hypot(ex, ez) || 1;
      const ax = { x: ez / len, z: -ex / len };
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const p of A) { const d = dot(p, ax); minA = Math.min(minA, d); maxA = Math.max(maxA, d); }
      for (const p of B) { const d = dot(p, ax); minB = Math.min(minB, d); maxB = Math.max(maxB, d); }
      const o1 = maxA - minB, o2 = maxB - minA;
      if (o1 <= 0 || o2 <= 0) return false;
      const o = Math.min(o1, o2);
      if (o < best) { best = o; n = o1 < o2 ? ax : { x: -ax.x, z: -ax.z }; fromA = own; }
    }
    return true;
  };
  if (!axes(A, true) || !axes(B, false)) return null;
  // ponto: no eixo de uma aresta de A, o vértice de B mais fundo (menor projeção em n); e vice-versa
  const pts = fromA ? B : A; const sgn = fromA ? 1 : -1;
  let dmin = Infinity; for (const p of pts) dmin = Math.min(dmin, sgn * dot(p, n));
  const deep = pts.filter((p) => sgn * dot(p, n) < dmin + 0.02);
  const p = { x: deep.reduce((a, q) => a + q.x, 0) / deep.length, z: deep.reduce((a, q) => a + q.z, 0) / deep.length };
  return { n, p, depth: best };
}

export function carContact(a: Body2D, b: Body2D): Contact | null {
  const dx = a.x - b.x, dz = a.z - b.z;
  if (dx * dx + dz * dz > 6.2 * 6.2) return null; // contornos de ~5,6 m: longe demais
  return polygonContact(outlineWorld(a), outlineWorld(b));
}

/**
 * Impulso no ponto de contato com restituição e atrito de Coulomb (corpo B pode ter massa
 * infinita: m = I = Infinity, o muro). Não mexe nos corpos: devolve as variações.
 */
export function collisionImpulse(A: Body2D, B: Body2D, c: Contact, mat: Material): ImpulseResult | null {
  const n = c.n; const t = { x: -n.z, z: n.x };
  const rA = { x: c.p.x - A.x, z: c.p.z - A.z }; const rB = { x: c.p.x - B.x, z: c.p.z - B.z };
  const vA = pointVelocity(A, c.p); const vB = pointVelocity(B, c.p);
  const vrel = { x: vA.x - vB.x, z: vA.z - vB.z };
  const vn = dot(vrel, n);
  if (vn <= 0) return null; // n vai de A para B: vn > 0 = aproximando
  const vt = dot(vrel, t);
  const iA = 1 / A.m, iB = 1 / B.m, jA = 1 / A.I, jB = 1 / B.I;
  const kn = iA + iB + cross(rA, n) ** 2 * jA + cross(rB, n) ** 2 * jB;
  const kt = iA + iB + cross(rA, t) ** 2 * jA + cross(rB, t) ** 2 * jB;
  // normal e tangente se acoplam pelo giro (termo cruzado knt): resolve o par 2×2. Primeiro tenta
  // "grudar" (vt' = 0); se o atrito necessário passa de μ·jn, desliza com jt = μ·jn (Coulomb)
  const knt = cross(rA, n) * cross(rA, t) * jA + cross(rB, n) * cross(rB, t) * jB;
  const bn = (1 + mat.e) * vn; const det = kn * kt - knt * knt;
  let jn = (bn * kt - knt * vt) / det; let jt = (kn * vt - knt * bn) / det;
  if (!(jn > 0) || Math.abs(jt) > mat.mu * jn) {
    const sg = Math.sign(vt) || 1;
    jn = bn / (kn + knt * mat.mu * sg); jt = mat.mu * jn * sg;
    if (!(jn > 0)) { jn = bn / kn; jt = 0; }
  }
  // impulso sobre A = −(jn·n + jt·t); sobre B, o oposto
  const J = { x: -(jn * n.x + jt * t.x), z: -(jn * n.z + jt * t.z) };
  const res: ImpulseResult = {
    jn, jt, closing: vn, slide: vt, energy: 0, crush: 0.5 * jn * vn * (1 - mat.e),
    dvA: { x: J.x * iA, z: J.z * iA }, dwA: cross(rA, J) * jA,
    dvB: { x: -J.x * iB, z: -J.z * iB }, dwB: -cross(rB, J) * jB,
  };
  res.energy = kineticEnergy(A) + kineticEnergy(B) - kineticEnergy(applyImpulse(A, res, 'A')) - kineticEnergy(applyImpulse(B, res, 'B'));
  res.crush = Math.min(res.crush, Math.max(0, res.energy));
  if (res.energy < 0 && jt !== 0) return collisionImpulse(A, B, c, { e: mat.e, mu: 0 }); // segurança: atrito nunca cria energia
  return res;
}

export function kineticEnergy(b: Body2D): number {
  const lin = Number.isFinite(b.m) ? 0.5 * b.m * (b.vx * b.vx + b.vz * b.vz) : 0;
  const rot = Number.isFinite(b.I) ? 0.5 * b.I * b.w * b.w : 0;
  return lin + rot;
}

export function applyImpulse(b: Body2D, r: ImpulseResult, side: 'A' | 'B'): Body2D {
  const dv = side === 'A' ? r.dvA : r.dvB; const dw = side === 'A' ? r.dwA : r.dwB;
  return { ...b, vx: b.vx + dv.x, vz: b.vz + dv.z, w: b.w + dw };
}

/** Separação dos corpos pela penetração, dividida pelo inverso das massas. */
export function separation(A: Body2D, B: Body2D, c: Contact): { a: Vec2; b: Vec2 } {
  const iA = 1 / A.m, iB = 1 / B.m; const k = c.depth / (iA + iB);
  return { a: { x: -c.n.x * k * iA, z: -c.n.z * k * iA }, b: { x: c.n.x * k * iB, z: c.n.z * k * iB } };
}

// ------------------------------------------------------------------------------- zonas do carro

export type Zone = 'nose' | 'frontWingL' | 'frontWingR' | 'frontWheelL' | 'frontWheelR' | 'sideL' | 'sideR' | 'rearWheelL' | 'rearWheelR' | 'rearWing' | 'floor';

/** Zona do carro onde caiu um ponto local [u = esquerda, s = frente]. */
export function zoneAt(u: number, s: number): Zone {
  const L = u >= 0;
  if (s > 2.15) return Math.abs(u) < 0.3 ? 'nose' : L ? 'frontWingL' : 'frontWingR';
  if (s > 1.25 && Math.abs(u) > 0.55) return L ? 'frontWheelL' : 'frontWheelR';
  if (s < -2.1) return 'rearWing';
  if (s < -1.25 && Math.abs(u) > 0.55) return L ? 'rearWheelL' : 'rearWheelR';
  if (Math.abs(u) > 0.5) return L ? 'sideL' : 'sideR';
  return s > 1.2 ? 'nose' : 'floor';
}

const isTyre = (z: Zone) => z.includes('Wheel');

/** Material do par conforme as zonas que se tocaram (tabela do documento). */
export function pairMaterial(za: Zone, zb: Zone): Material & { crush: number } {
  const P = C.pairs;
  if (isTyre(za) && isTyre(zb)) return P.tyreToTyre;
  if (isTyre(za) || isTyre(zb)) return P.tyreToBody;
  const front = (z: Zone) => z === 'nose' || z.startsWith('frontWing');
  if ((front(za) && zb === 'rearWing') || (front(zb) && za === 'rearWing') || (front(za) && front(zb))) return P.noseToRear;
  return P.sideToSide;
}

/**
 * Toque lateral leve (doc EVO-26, Bloco 3: "zero efeito pinball"): dois carros lado a lado que se
 * encostam com velocidade lateral relativa abaixo de 2,5 m/s quase não quicam (e = 0,08) e o atrito
 * do contato é suave (μ 0,12): raspam pneu/carenagem, soltam faísca e borracha e seguem disputando,
 * sem girar nem ser arremessados. Batida de frente/traseira e roda encaixada seguem o material normal.
 */
export const LIGHT_TOUCH = { vLat: 2.5, e: 0.08, mu: 0.12 } as const;
export function lightTouch(A: Body2D, B: Body2D, c: Contact, mat: Material & { crush: number }): Material & { crush: number; light: boolean } {
  const vA = pointVelocity(A, c.p); const vB = pointVelocity(B, c.p);
  const vn = dot({ x: vA.x - vB.x, z: vA.z - vB.z }, c.n);
  // contato de lado: a normal aponta para o lado dos dois carros (não para a frente/trás)
  const lA = leftOf(A.heading), lB = leftOf(B.heading);
  const lateral = Math.abs(dot(c.n, lA)) > 0.7 && Math.abs(dot(c.n, lB)) > 0.7;
  if (lateral && vn < LIGHT_TOUCH.vLat) return { e: LIGHT_TOUCH.e, mu: LIGHT_TOUCH.mu, crush: mat.crush, light: true };
  return { ...mat, light: false };
}

// --------------------------------------------------------------------------------- roda com roda

/**
 * Roda dianteira de A encaixada por trás numa roda traseira de B (em planta, com sobreposição
 * lateral). Devolve a velocidade de aproximação das rodas (m/s, na direção de B) ou null.
 */
export function wheelInterlock(A: Body2D, B: Body2D): { closing: number; side: 1 | -1; sideB: 1 | -1; p: Vec2; depth: number } | null {
  const fw = forwardOf(B.heading);
  const wSum = (EVO26.geometry.tyreWidthFront + EVO26.geometry.tyreWidthRear) / 2;
  for (const su of [1, -1] as const) {
    const wa = toWorld(A, su * C.wheelTrack, C.axleFront);
    const la = toLocal(B, wa);
    for (const sb of [1, -1] as const) {
      const du = la.u - sb * C.wheelTrack;
      const ds = la.s - C.axleRear;
      if (Math.abs(du) < wSum * 0.85 && ds < 0 && ds > -EVO26.geometry.tyreDiameter * 1.05) {
        const closing = (A.vx - B.vx) * fw.x + (A.vz - B.vz) * fw.z;
        if (closing > 0) {
          // ponto entre as duas bandas de rodagem (meio do caminho entre os cubos)
          const wb = toWorld(B, sb * C.wheelTrack, C.axleRear);
          return { closing, side: su, sideB: sb, p: { x: (wa.x + wb.x) / 2, z: (wa.z + wb.z) / 2 }, depth: Math.max(0, EVO26.geometry.tyreDiameter + ds) };
        }
      }
    }
  }
  return null;
}

/**
 * Lançamento vertical do carro de trás pela roda do da frente: o atrito pneu com pneu converte o
 * impulso de choque em impulso vertical, contra peso + downforce durante o contato.
 */
export function tyreLaunch(closing: number, speed: number, mass: number = EVO26.vehicle.mass): { jn: number; jz: number; dvz: number; height: number; airTime: number; flight: boolean } {
  const T = C.tyreLift; const e = C.pairs.tyreToTyre.e;
  const jn = (1 + e) * closing * (mass / 2); // massa reduzida de dois carros iguais
  const jz = T.mu * jn;
  const load = G + EVO26.vehicle.downforceK * speed * speed;
  const dvz = Math.max(0, jz / mass - load * T.contactTime);
  return { jn, jz, dvz, height: dvz * dvz / (2 * G), airTime: 2 * dvz / G, flight: dvz > T.flight };
}

// -------------------------------------------------------------------------------------- muro

export type BarrierKind = keyof typeof C.barriers;

/**
 * Choque com o muro (massa infinita). `n` aponta da pista para o muro; `p` é o ponto do carro
 * que tocou. Devolve o impulso e o pico de G pela distância de esmagamento (carro + barreira).
 */
export function wallImpulse(A: Body2D, p: Vec2, n: Vec2, kind: BarrierKind = 'concrete'): (ImpulseResult & { peakG: number; avgG: number }) | null {
  const B = C.barriers[kind];
  const wall: Body2D = { x: p.x + n.x, z: p.z + n.z, heading: 0, vx: 0, vz: 0, w: 0, m: Infinity, I: Infinity };
  // encostado (aproximando a menos de 2 m/s: o carro empurrado pelo motor contra o muro): contato
  // de repouso, sem quique e com atrito baixo, para o carro deslizar e girar ao longo do muro em vez
  // de "grudar" (a força de raspada continua só no som e na faísca)
  const vp = pointVelocity(A, p); const vn0 = vp.x * n.x + vp.z * n.z;
  const mat = vn0 < C.restingSpeed ? { e: 0, mu: 0.05 } : B;
  const r = collisionImpulse(A, wall, { n, p, depth: 0 }, mat);
  if (!r) return null;
  const loc = toLocal(A, p);
  const crush = (loc.s > 1.8 ? C.crushDepth.nose : loc.s < -1.8 ? C.crushDepth.rear : C.crushDepth.side) + B.give;
  const avg = r.closing * r.closing / (2 * crush);
  return { ...r, avgG: avg / G, peakG: 1.5 * avg / G };
}

/** O vértice do contorno do carro que mais entra além da linha do muro (ou null se nenhum). */
export function wallContact(A: Body2D, n: Vec2, wallPoint: Vec2): Contact | null {
  let best: Vec2 | null = null; let depth = 0;
  for (const p of outlineWorld(A)) {
    const d = (p.x - wallPoint.x) * n.x + (p.z - wallPoint.z) * n.z;
    if (d > depth) { depth = d; best = p; }
  }
  return best ? { n, p: best, depth } : null;
}

// ------------------------------------------------------------------------------ prancha / raspadas

/**
 * Prancha raspando no asfalto: altura do assoalho pela compressão das molas com o downforce e
 * pelas ondulações; abaixo de zero os patins carregam parte do peso e raspam (Coulomb).
 */
export function plankScrape(speed: number, bump = 0, downK: number = EVO26.vehicle.downforceK, mass: number = EVO26.vehicle.mass): { gap: number; N: number; force: number; power: number; sparksPerSec: number } {
  const P = C.plank;
  const v = Math.abs(speed);
  const load = mass * (G + downK * v * v);
  const gap = P.rideHeight - (downK * v * v * mass) / P.spring - bump;
  const N = gap < 0 ? Math.min(0.25 * load, -gap * P.skidStiffness) : 0;
  const force = P.mu * N; const power = force * v;
  return { gap, N, force, power, sparksPerSec: power * P.sparksPerJ };
}

/** Raspada contínua (muro, outro carro, aro no chão): força, desaceleração e potência de atrito. */
export function slideFriction(mu: number, N: number, v: number, mass: number = EVO26.vehicle.mass): { force: number; decel: number; power: number } {
  const force = mu * Math.max(0, N);
  return { force, decel: force / mass, power: force * Math.abs(v) };
}

/** Pico de G de um Δv com o tempo de esmagamento τ (pulso meio-seno ≈ 1,5 × a média). */
/** Pico de G de um carro batendo de lado no guard-rail a vn (m/s): v²/(2·(lateral + recuo)) em pulso meio-seno. */
export function wallG(vn: number, kind: BarrierKind = 'armco'): number {
  const d = EVO26.collision.crushDepth.side + EVO26.collision.barriers[kind].give;
  return (1.5 * vn * vn) / (2 * d) / G;
}

export function peakG(dv: number, crush: number): number {
  return 1.5 * Math.abs(dv) / crush / G;
}
