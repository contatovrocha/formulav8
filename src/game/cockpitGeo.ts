/**
 * Etapa 2 do plano: geometria do cockpit vista do capacete.
 * - Halo: tubo de seção aerodinâmica (elipse achatada, 62 × 38 mm) varrido pelo arco de 620 × 580 mm,
 *   pilar central em lâmina (52 × 22 mm) e pés de titânio usinado nas fixações.
 * - Luvas: costas da mão, quatro dedos em duas falanges fechados em volta da empunhadura, polegar
 *   apoiado na face do volante, punho com tira amarela #FFD700.
 * Tudo em metros, +z = frente do carro, -z = piloto.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Varre uma seção elíptica (semi-eixos a ao longo de `side`, b ao longo de `up`) por uma curva.
 * `up` fixo (o plano do arco) evita a torção dos quadros de Frenet num arco quase plano.
 */
export function sweepEllipse(curve: THREE.Curve<THREE.Vector3>, segs: number, radial: number, a: (t: number) => number, b: (t: number) => number, up: THREE.Vector3, capEnds = true): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), P = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P); curve.getTangentAt(t, T);
    S.crossVectors(up, T).normalize(); U.crossVectors(T, S).normalize();
    const A = a(t), B = b(t);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * Math.PI * 2;
      pos.push(P.x + S.x * A * Math.cos(th) + U.x * B * Math.sin(th), P.y + S.y * A * Math.cos(th) + U.y * B * Math.sin(th), P.z + S.z * A * Math.cos(th) + U.z * B * Math.sin(th));
      uv.push(t * curve.getLength() * 6, j / radial);
    }
  }
  const row = radial + 1;
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const k = i * row + j;
    idx.push(k, k + row, k + 1, k + 1, k + row, k + row + 1);
  }
  if (capEnds) for (const [ring, flip] of [[0, true], [segs, false]] as const) {
    const c = pos.length / 3; curve.getPointAt(ring / segs, P); pos.push(P.x, P.y, P.z); uv.push(0.5, 0.5);
    for (let j = 0; j < radial; j++) {
      const k = ring * row + j;
      if (flip) idx.push(c, k + 1, k); else idx.push(c, k, k + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Halo completo: arco, pilar e pés. Retorna as malhas em dois materiais (carenagem e titânio). */
export function buildHalo(fairing: THREE.Material, metal: THREE.Material): THREE.Group {
  const halo = new THREE.Group();
  halo.name = 'EVO26_Halo';
  const ring = new THREE.CatmullRomCurve3([
    [-0.31, 0.6, -0.16], [-0.31, 0.83, 0.1], [-0.22, 0.92, 0.36], [0, 0.94, 0.46], [0.22, 0.92, 0.36], [0.31, 0.83, 0.1], [0.31, 0.6, -0.16],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
  // normal do plano do arco: contém o eixo x e a direção pés → topo
  const up = new THREE.Vector3(0, -0.62, 0.34).normalize().negate();
  // no topo a carenagem alarga (perfil de asa); nos pés volta ao tubo redondo de 46 mm
  const wide = (t: number) => 0.023 + 0.008 * Math.sin(t * Math.PI) ** 2;
  const thin = (t: number) => 0.023 - 0.004 * Math.sin(t * Math.PI) ** 2;
  const arc = new THREE.Mesh(sweepEllipse(ring, 96, 20, wide, thin, up), fairing);
  arc.name = 'EVO26_Halo_Arc';
  halo.add(arc);
  // pilar central: lâmina fina em x, larga na direção do ar
  const pylon = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.945, 0.455), new THREE.Vector3(0, 0.86, 0.6), new THREE.Vector3(0, 0.7, 0.76), new THREE.Vector3(0, 0.62, 0.82)]);
  const blade = sweepEllipse(pylon, 24, 16, (t) => 0.026 + 0.006 * t, (t) => 0.011 - 0.002 * t, new THREE.Vector3(1, 0, 0));
  const p = new THREE.Mesh(blade, fairing); p.name = 'EVO26_Halo_Pylon';
  halo.add(p);
  // pés de titânio (fixação no chassi) e parafusos aparentes
  const foot = new RoundedBoxGeometry(0.07, 0.03, 0.09, 3, 0.008);
  const bolt = new THREE.CylinderGeometry(0.0055, 0.0055, 0.006, 10);
  const parts: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) => parts.push(g.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(rx).setPosition(x, y, z)));
  for (const sx of [1, -1]) {
    put(foot, sx * 0.31, 0.6, -0.17);
    for (const dz of [-0.025, 0.025]) put(bolt, sx * 0.31, 0.617, -0.17 + dz);
  }
  put(new RoundedBoxGeometry(0.04, 0.026, 0.08, 3, 0.007), 0, 0.615, 0.83, -0.35);
  const feet = new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!, metal);
  feet.name = 'EVO26_Halo_Mounts';
  halo.add(feet);
  halo.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
  return halo;
}

/** Cápsula entre dois pontos (dedos, polegar). */
function capsuleBetween(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const v = b.clone().sub(a); const len = v.length();
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 4, 10);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
  return g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
}

/**
 * Luva do piloto fechada na empunhadura. `sx` = +1 (esquerda do piloto vista de trás: x > 0) ou −1.
 * Origem no centro da empunhadura; as costas da mão ficam viradas para o piloto (−z) e um pouco
 * para fora, os dedos dão a volta por fora da empunhadura e fecham atrás (+z).
 */
export function buildGlove(sx: number, leather: THREE.Material, palm: THREE.Material, strap: THREE.Material, suit: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.name = sx > 0 ? 'EVO26_Driver_Glove_L' : 'EVO26_Driver_Glove_R';
  const V = (x: number, y: number, z: number) => new THREE.Vector3(sx * x, y, z);
  // costas da mão (dorso), levemente arqueada e inclinada para fora
  const back = new RoundedBoxGeometry(0.05, 0.082, 0.026, 4, 0.011);
  back.applyMatrix4(new THREE.Matrix4().makeRotationY(sx * 0.45).setPosition(sx * 0.008, -0.004, -0.024));
  const leatherGeos: THREE.BufferGeometry[] = [back];
  const palmGeos: THREE.BufferGeometry[] = [];
  // quatro dedos: falange proximal sai dos nós (por fora) e a distal fecha atrás da empunhadura
  const ys = [0.027, 0.009, -0.009, -0.026];
  const lens = [0.95, 1, 0.97, 0.82];
  ys.forEach((y, i) => {
    const k = lens[i];
    const knuckle = V(0.03, y, -0.02);
    const mid = V(0.034 + 0.008 * k, y * 1.02, 0.004 + 0.004 * k);
    const tip = V(0.018 + 0.004 * k, y * 1.04, 0.026 * k);
    leatherGeos.push(capsuleBetween(knuckle, mid, 0.0088));
    palmGeos.push(capsuleBetween(mid, tip, 0.0082));
    // nó do dedo (pequeno relevo)
    leatherGeos.push(new THREE.SphereGeometry(0.0095, 10, 8).translate(knuckle.x, knuckle.y, knuckle.z));
  });
  // polegar: por dentro, apoiado na face do volante, perto dos botões
  const tb = V(-0.012, 0.03, -0.03), tm = V(-0.03, 0.04, -0.028), tt = V(-0.046, 0.045, -0.02);
  leatherGeos.push(capsuleBetween(tb, tm, 0.0105));
  palmGeos.push(capsuleBetween(tm, tt, 0.0095));
  // punho (manga do macacão sob a luva) com tira de velcro amarela
  const cuff = new THREE.CylinderGeometry(0.03, 0.033, 0.05, 16).applyMatrix4(new THREE.Matrix4().makeRotationX(0.9).setPosition(sx * 0.008, -0.05, -0.034));
  const band = new THREE.CylinderGeometry(0.0318, 0.0322, 0.012, 16, 1, true).applyMatrix4(new THREE.Matrix4().makeRotationX(0.9).setPosition(sx * 0.008, -0.043, -0.03));
  const nonIdx = (a: THREE.BufferGeometry[]) => a.map((x) => {
    const y = x.index ? x.toNonIndexed() : x;
    if (!y.attributes.uv) y.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(y.attributes.position.count * 2), 2));
    return y;
  });
  const mk = (geos: THREE.BufferGeometry[], m: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(mergeGeometries(nonIdx(geos))!, m); mesh.name = name; g.add(mesh); return mesh;
  };
  mk(leatherGeos, leather, `${g.name}_Leather`);
  mk(palmGeos, palm, `${g.name}_Grip`);
  mk([band], strap, `${g.name}_Strap`);
  mk([cuff], suit, `${g.name}_Cuff`);
  return g;
}
