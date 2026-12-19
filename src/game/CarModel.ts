import * as THREE from 'three';
import { contactShadow } from './contactShadow';
import { applyPbr } from './visual';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { applyReal } from './realAssets';
import { carbonTextures, coverTexture, numberTexture, rimTexture } from './textures';
import { BRAND_ASPECT, brandTexture, type BrandId } from './brands';
import { carGlb, evoGlb, type EvoGlb } from './evoGlb';
import { liveryCarbon, liveryDecals, liveryPaint } from './livery';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildGlove, buildHalo } from './cockpitGeo';
import { BakedDamageLook, GroupDamageLook, partOf, splitDamageParts, type BakedRange, type VisualPart } from './damageVisual';
import type { CarDamage } from '../simulation/damage';
import { TyreSkin, patchRimSpin, tyreGeos } from './tyreVisual';
import type { Compound } from '../simulation/tyres';
import { loft, mirroredStations, naca, plate, tyre, wheelCover, wing, type Section } from './aero';

export interface CarLook {
  color: string;
  accent?: string;
  number: number;
  /** Logo do patrocinador (public/brands). */
  sponsor?: BrandId;
  /** Carro da equipe (id do time em career/teams.ts): carroceria própria em public/models/teams. */
  model?: string;
  /** Carroceria que substitui a da equipe (F1 e F2 correm com o EVO-29: bodyFor em evoGlb.ts). */
  body?: string;
}

export interface WheelDisplay {
  gear: string;
  speed: number;
  rpmFrac: number;
  lapTime: string;
  delta: string;
  rpm?: number;
  /** "01/52" */
  lap?: string;
  drs?: boolean;
  /** temperatura dos discos dianteiros e média dos pneus (°C) */
  brakeC?: number;
  tyreC?: number;
  /** vida do pneu (0..1), combustível (0..1) e integridade das peças (1 = inteira) */
  tyreLife?: number;
  fuel?: number;
  parts?: { wing: number; susp: number; floor: number; pu: number };
  /** texto de status no rodapé (READY, AUTO PIT PILOT, LIMP...) */
  status?: string;
}

// EVO-26 (cotas conceituais): comprimento 5.630, entre-eixos 3.400, largura 2.000,
// balanços 1.229 (diant.) / 1.005 (tras.), bitolas 1.600 / 1.550, rodas 18" com pneus de
// 720 mm de diâmetro (355 mm de largura na frente, 405 mm atrás). Metros; +z = frente.
// Fonte: prancha EVO-26 do usuário. Comprimento 5.630 e entre-eixos 3.400 mantidos; com balanço
// dianteiro 1.229 o traseiro resulta em 1.001 (a prancha cita 1.095, que somaria 5.724).
export const EVO = { length: 5630, width: 2009, height: 970, wheelbase: 3400, trackF: 1600, trackR: 1550, overF: 1229, overR: 1001, tyreD: 720, tyreWF: 365, tyreWR: 405,
  nose: [1320, 260], tub: [2180, 700], sidepod: [1590, 420], floor: [3650, 1650], frontWing: 2009, rearWing: [1050, 550], halo: [620, 580], brake: 270, wheel: [200, 180] };
const FRONT_Z = 1.7;
const REAR_Z = -1.7;
const TRACK_F = 0.8;
const TRACK_R = 0.775;
const R_FRONT = 0.36;
const R_REAR = 0.36;
const W_FRONT = 0.365;
const W_REAR = 0.405;
export const TYRE_RADIUS = 0.36;

/**
 * Junta as malhas de um grupo estático que usam o mesmo material numa só (o cockpit tem ~150
 * peças: eram ~150 chamadas de desenho por quadro, o que derrubava o fps e a resolução dinâmica).
 * Peças com material próprio (LEDs, tela) ou com filhos ficam como estão.
 */
function mergeByMaterial(group: THREE.Group, keep: (o: THREE.Object3D) => boolean = () => false): void {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const by = new Map<THREE.Material, THREE.Mesh[]>();
  group.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.children.length && !Array.isArray(o.material) && !keep(o)) {
      const l = by.get(o.material) ?? []; l.push(o); by.set(o.material, l);
    }
  });
  for (const [mat, list] of by) {
    if (list.length < 2) continue;
    const geos = list.map((m) => {
      let g = (m.geometry as THREE.BufferGeometry);
      g = g.index ? g.toNonIndexed() : g.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.morphAttributes = {};
      return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    });
    const merged = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    for (const m of list) m.removeFromParent();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

const DARK_LED = new THREE.Color(0x15181d);

/** Face interna do tambor do duto de freio (Ø 450 mm), com aro levantado: fecha o miolo da roda. */
let drumGeo: THREE.BufferGeometry | null = null;
function innerDrumGeo(): THREE.BufferGeometry {
  if (drumGeo) return drumGeo;
  const pts = [new THREE.Vector2(0.0, 0.0), new THREE.Vector2(0.17, 0.0), new THREE.Vector2(0.205, 0.012), new THREE.Vector2(0.226, 0.05), new THREE.Vector2(0.228, 0.09)];
  const g = new THREE.LatheGeometry(pts, 40);
  g.rotateX(Math.PI / 2); // eixo do torno (y) → z; a peça abre para dentro da roda
  return (drumGeo = g);
}

function roundRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape(); const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Retrovisor (coordenadas do carro): centro da carcaça, largura/altura da lâmina e face traseira. */
export const MIRROR = { cx: 0.5, cy: 0.756, w: 0.15, h: 0.058, zBack: 0.63 };

/** Ponto de fixação da haste no casco, achado por raio (calculado uma vez por modelo). */
const mirrorAnchors = new WeakMap<THREE.Object3D, THREE.Vector3[]>(); // fraco: não segura a cena antiga depois do dispose
function mirrorAnchor(body: THREE.Object3D, sx: number, M: typeof MIRROR = MIRROR): THREE.Vector3 {
  let list = mirrorAnchors.get(body);
  if (!list) {
    const zr = M.zBack + 0.1;
    body.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    list = [1, -1].map((s) => {
      const from = new THREE.Vector3(s * (M.cx - 0.04), M.cy - 0.028, zr);
      const dir = new THREE.Vector3(-s, -0.42, 0).normalize(); // quase na horizontal: prende no ombro do chassi
      ray.set(from, dir); ray.far = 0.6;
      const hit = ray.intersectObject(body, true).find((h) => h.distance > 0.02);
      return hit ? hit.point.clone().addScaledVector(dir, 0.022) : new THREE.Vector3(s * 0.3, 0.6, zr);
    });
    mirrorAnchors.set(body, list);
  }
  return list[sx > 0 ? 0 : 1];
}
const SCREEN_SCALE = 2; // tela do volante desenhada em 512×310 e gravada no dobro

export class CarModel {
  readonly group = new THREE.Group();
  /**
   * Olhos do piloto, calibrados pela foto de referência do cockpit (public/cockpit/frame.webp):
   * com olho em (0; 0,91; 0,08), olhar 19° para baixo e FOV horizontal de 94°, topo do halo, topo
   * dos pneus dianteiros e retrovisores caem nos mesmos pixels da foto. O cockpit 3D reconstruído
   * dela (tools/blender/cockpit_photo.py) foi medido com esta mesma câmera.
   */
  readonly cockpitEye = new THREE.Vector3(0, 0.91, 0.08);
  readonly cockpitTarget = new THREE.Vector3(0, 0.91 - 0.5405, 0.08 + 1.5696); // 19° para baixo
  /** Volante na visão do piloto: posição e inclinação do volante da foto de referência. */
  static readonly PHOTO_WHEEL = new THREE.Vector3(0, 0.701, 0.501);
  static readonly PHOTO_WHEEL_TILT = -24 * Math.PI / 180;
  static readonly COCKPIT_HFOV = 94; // câmera calibrada pela foto de referência do cockpit (halo, pneus e espelhos batem)
  private readonly frontPivots: THREE.Group[] = [];
  private readonly spinners: THREE.Group[] = [];
  /** rodas traseiras (giram pela tração: patinam na largada, travam na freada) */
  private readonly rearSpinners: THREE.Group[] = [];
  private readonly wheelPivots: THREE.Group[] = [];
  private visRollRear = 0; private lastRollRear = 0; private hop = 0;
  private readonly steeringSpin = new THREE.Group();
  /** Volante simples (antes do GLB do cockpit carregar, ou sem ele). */
  private readonly basicWheel = new THREE.Group();
  private cockpitLeds: { mat: THREE.MeshBasicMaterial; on: THREE.Color; off?: THREE.Color }[] = [];
  private cockpitParts: THREE.Group | null = null;
  /** Peças da foto (cockpit_photo.glb) e a banheira simples que elas substituem na visão do piloto. */
  private photoParts: THREE.Group | null = null;
  /** Peças da foto só da visão do piloto: tampa, apoios de cabeça e hastes (mudariam a silhueta vista de fora). */
  private photoInside: THREE.Group | null = null;
  private tub: THREE.Group | null = null;
  private paintMat: THREE.Material | null = null;
  private readonly helmet = new THREE.Group();
  private readonly screenCtx: CanvasRenderingContext2D;
  private readonly screenTex: THREE.CanvasTexture;
  private readonly rainLight: THREE.MeshStandardMaterial;
  /** Discos de freio de carbono: brilham laranja quando quentes. */
  private readonly discMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.3, roughness: 0.5, emissive: 0xff4a10, emissiveIntensity: 0 });
  readonly materials: THREE.Material[] = [];
  private rimMat: THREE.MeshStandardMaterial | null = null;
  private rimTex: (blur: boolean) => THREE.CanvasTexture = rimTexture;
  private drumMat: THREE.MeshStandardMaterial | null = null;
  /** Lâminas dos retrovisores (direita do piloto = x negativo). */
  readonly mirrorGlass: THREE.Mesh[] = [];
  private mirrorFallback: THREE.Material | null = null;
  private rearFlap: THREE.Object3D | null = null;
  /** Peças danificáveis (asas, retrovisores, rodas) e o aplicador do dano visível. */
  readonly dmgParts = new Map<VisualPart, THREE.Object3D>();
  private frontFlapHalves: THREE.Group[] = [];
  private dmgLook: GroupDamageLook | null = null;
  private frontFlap: THREE.Object3D | null = null;
  private lastRoll = 0;
  /** Retrovisor deste carro (no sidepod ou no Halo, conforme o desenho da equipe). */
  mirrorPos = { ...MIRROR };
  /** Qual carroceria foi usada (id da equipe ou 'evo'): chave da geometria mesclada dos rivais. */
  glbKey = 'evo';
  private visRoll = 0;

  /** Pneus VR GRIP deste carro (composto, giro pela física, achatamento e desgaste). */
  readonly tyreSkin: TyreSkin;
  private readonly perWheel: boolean;
  private readonly lod: boolean;

  /**
   * `perWheel`: cada roda com o próprio estado de pneu (carro do jogador). Os rivais mesclados
   * usam um jogo só, girado pela uv.
   */
  constructor(look: CarLook, opts: { lod?: boolean; tyre?: Compound; perWheel?: boolean } = {}) {
    this.perWheel = !!opts.perWheel; this.lod = !!opts.lod;
    this.tyreSkin = new TyreSkin(opts.tyre ?? 'mid', this.perWheel);
    // valores PBR de look.json (os mesmos do Blender); a cor é a da equipe
    const paint = this.mat(applyPbr(new THREE.MeshPhysicalMaterial({ color: look.color }), 'evo26_navy', { maps: false }));
    // pintura automotiva: base com reflexo nítido sob verniz espelhado (rugosidade alta espalhava o
    // céu numa névoa cinza e o carro parecia "projetado" na pista)
    // verniz suave: com verniz total e espelhado o carro parecia de brinquedo
    paint.roughness = 0.34; paint.metalness = 0.06; paint.clearcoat = 0.7; paint.clearcoatRoughness = 0.07;
    // reflexo do céu na medida: com 0,55 o azul-marinho virava prata contra o sol baixo
    paint.envMapIntensity = 0.3; // verniz vivo: o céu desenha a forma da carroceria (0,55 prateava)
    this.paintMat = paint;
    // cor viva de pintura de corrida: o AgX tira saturação, então a base ganha ~18%; cores vivas
    // recebem flocos metálicos leves que tingem o reflexo com a própria cor (tinta de equipe sob
    // verniz). Pretos e o azul-marinho do EVO-26 ficam sólidos, com verniz profundo
    const hsl = { h: 0, s: 0, l: 0 }; paint.color.getHSL(hsl);
    paint.color.setHSL(hsl.h, Math.min(1, hsl.s * 1.18), hsl.l);
    if (hsl.s > 0.5 && hsl.l > 0.2) { paint.metalness = 0.2; paint.roughness = 0.24; paint.clearcoat = 0.9; paint.clearcoatRoughness = 0.05; paint.envMapIntensity = 0.42; }
    else if (hsl.l < 0.22) paint.roughness = 0.28;
    const accent = this.mat(applyPbr(new THREE.MeshPhysicalMaterial({ color: look.accent ?? '#f4f4f2' }), 'evo26_yellow', { maps: false }));
    // fibra de carbono crua: trama em sarja sob verniz (clearcoat)
    const ct = carbonTextures();
    const carbon = this.mat(new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: ct.map, normalMap: ct.normal, normalScale: new THREE.Vector2(0.35, 0.35) }));
    applyPbr(carbon as THREE.MeshPhysicalMaterial, 'carbon_dark', { maps: false });
    (carbon as THREE.MeshPhysicalMaterial).color.multiplyScalar(0.6); // pretos mais pretos (sem véu cinza)
    { const cb = carbon as THREE.MeshPhysicalMaterial; cb.roughness = Math.max(cb.roughness, 0.42); cb.clearcoat = 0.3; cb.clearcoatRoughness = 0.22; cb.envMapIntensity = 0.35; } // carbono acetinado: a trama aparece no reflexo, sem virar espelho
    const dark = this.mat(new THREE.MeshStandardMaterial({ color: 0x020203, roughness: 0.55, envMapIntensity: 0.18 }));
    const rubber = this.mat(applyPbr(new THREE.MeshStandardMaterial(), 'tire_rubber', { color: true, maps: false })); rubber.envMapIntensity = 0.2; // borracha com o brilho fosco de pneu usado
    const rim = this.mat(new THREE.MeshStandardMaterial({ color: 0x2d3034, metalness: 0.85, roughness: 0.3 }));
    const titanium = this.mat(new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.7, roughness: 0.35 }));
    this.rainLight = this.mat(new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a10, emissiveIntensity: 3 })) as THREE.MeshStandardMaterial;

    const add = (geo: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number], r: [number, number, number] = [0, 0, 0], s: [number, number, number] = [1, 1, 1], parent: THREE.Object3D = this.group) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(...p); mesh.rotation.set(...r); mesh.scale.set(...s);
      mesh.castShadow = true; mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const rbox = (w: number, h: number, d: number, rad = 0.1) => new RoundedBoxGeometry(w, h, d, 4, Math.min(rad, w / 2 - 0.001, h / 2 - 0.001));

    const gold = accent; // bico e entrada do airbox em amarelo sólido (#FFD700 no EVO-26)
    gold.metalness = 0.05; gold.roughness = 0.3;
    const smooth = (g: THREE.BufferGeometry, m: THREE.Material) => add(g, m, [0, 0, 0]);
    const S = (z: number, w: number, yb: number, yt: number, o: Partial<Section> = {}): Section => ({ z, w, yb, yt, ...o });

    const kind = opts.lod ? 'lod' : 'full';
    // carro da equipe; enquanto ele não carrega (ou sem desenho próprio), o EVO-26
    const bodyId = look.body ?? look.model;
    const team = carGlb(kind, bodyId);
    const src = team ?? evoGlb(kind);
    this.glbKey = team && team.anchors ? bodyId! : 'evo';
    const an = src?.anchors;
    if (an) this.mirrorPos = { ...MIRROR, cx: an.mirror[0], cy: an.mirror[1], zBack: an.mirror[2] };
    if (!src) {
    // [02] bico 1.320 × 260 mm, de 2,929 m (ponta) até 1,609 m: largo e achatado (perfil "colher"),
    // descendo até o plano principal da asa; só a ponta (B-02) em amarelo sólido
    const noseKeys = (z0: number, z1: number) => [S(2.929, 0.07, 0.1, 0.17, { n: 3, nb: 4 }), S(2.88, 0.085, 0.1, 0.19, { n: 3, nb: 4 }), S(2.7, 0.098, 0.11, 0.235, { n: 3, nb: 4 }),
      S(2.45, 0.108, 0.13, 0.295, { n: 3, nb: 3.5 }), S(2.15, 0.118, 0.15, 0.37, { n: 2.8 }), S(1.85, 0.126, 0.17, 0.435), S(1.609, 0.13, 0.19, 0.48)].filter((k) => k.z <= z0 + 1e-6 && k.z >= z1 - 1e-6);
    smooth(loft([S(2.62, 0.1, 0.115, 0.252, { n: 3, nb: 4 }), ...noseKeys(2.45, 1.609)], 40), paint);
    smooth(loft([...noseKeys(2.929, 2.7), S(2.6, 0.1005, 0.1145, 0.2525, { n: 3, nb: 4 })], 40), gold);
    // [04] monocoque 2.180 × 700 mm (1,609 → −0,571) e tampa do motor afinando em "garrafa de coca" até o câmbio
    smooth(loft([S(1.66, 0.135, 0.19, 0.485), S(1.3, 0.24, 0.15, 0.56, { n: 2.6 }), S(0.9, 0.31, 0.1, 0.62, { n: 3 }), S(0.5, 0.35, 0.09, 0.655, { n: 3.2 }),
      S(0.1, 0.35, 0.09, 0.66, { n: 3.2 }), S(-0.3, 0.34, 0.09, 0.69, { n: 3 }), S(-0.571, 0.3, 0.1, 0.69), S(-1.0, 0.23, 0.12, 0.62),
      S(-1.5, 0.16, 0.16, 0.55), S(-1.95, 0.11, 0.2, 0.48), S(-2.3, 0.07, 0.26, 0.42), S(-2.45, 0.025, 0.31, 0.36)], 48), paint);
    // abertura do cockpit (borda escura) e encosto de cabeça
    smooth(loft([S(0.53, 0.05, 0.652, 0.66), S(0.45, 0.2, 0.652, 0.672, { n: 4 }), S(0.1, 0.235, 0.652, 0.674, { n: 4 }), S(-0.06, 0.2, 0.655, 0.676, { n: 4 }), S(-0.1, 0.05, 0.66, 0.67)], 32), dark);
    for (const sx of [1, -1]) smooth(loft([S(0.1, 0.03, 0.64, 0.7, { cx: sx * 0.2 }), S(-0.05, 0.05, 0.64, 0.72, { cx: sx * 0.2 }), S(-0.15, 0.02, 0.64, 0.7, { cx: sx * 0.2 })], 20), paint);
    // entrada de ar sobre o piloto (célula de capotamento) e barbatana
    smooth(loft([S(0.05, 0.095, 0.62, 0.95), S(-0.12, 0.122, 0.6, 0.97), S(-0.55, 0.108, 0.6, 0.91), S(-1.05, 0.06, 0.56, 0.76), S(-1.5, 0.02, 0.5, 0.6)], 36), paint);
    // entrada do airbox: moldura amarela, boca escura e câmera T no topo
    smooth(loft([S(0.075, 0.1, 0.63, 0.955, { n: 2.2 }), S(0.0, 0.118, 0.61, 0.97, { n: 2.2 }), S(-0.1, 0.122, 0.6, 0.972, { n: 2.2 })], 36), gold);
    smooth(loft([S(0.078, 0.072, 0.67, 0.93), S(0.07, 0.074, 0.67, 0.932), S(0.05, 0.05, 0.69, 0.9)], 28), dark);
    smooth(loft([S(-0.02, 0.09, 0.99, 1.0, { n: 4 }), S(-0.06, 0.1, 0.985, 1.005, { n: 4 }), S(-0.1, 0.09, 0.99, 1.0, { n: 4 })], 16), gold);
    add(new THREE.CylinderGeometry(0.008, 0.01, 0.03, 8), carbon, [0, 0.98, -0.06]);
    smooth(plate((u, v) => new THREE.Vector3(0, 0.62 + v * (0.24 - u * 0.2) + 0.02, -0.7 - u * 1.25), 0.012, 20, 6), paint);

    // [07] sidepods 1.590 × 420 mm (0,60 → −0,99) com rebaixo inferior e entrada de radiador
    for (const sx of [1, -1]) {
      smooth(loft([S(0.6, 0.13, 0.36, 0.6, { cx: sx * 0.5, n: 3, nb: 2.4 }), S(0.45, 0.18, 0.27, 0.62, { cx: sx * 0.52, n: 3 }), S(0.1, 0.19, 0.22, 0.6, { cx: sx * 0.52, n: 3 }),
        S(-0.4, 0.16, 0.2, 0.5, { cx: sx * 0.45 }), S(-0.85, 0.1, 0.2, 0.4, { cx: sx * 0.34 }), S(-0.99, 0.06, 0.21, 0.35, { cx: sx * 0.3 })], 40), paint);
      smooth(loft([S(0.612, 0.12, 0.5, 0.585, { cx: sx * 0.51, n: 5, nb: 5 }), S(0.603, 0.13, 0.495, 0.59, { cx: sx * 0.51, n: 5, nb: 5 })], 28), dark);
      // retrovisor aerodinâmico em haste
      smooth(loft([S(0.86, 0.01, 0.75, 0.76, { cx: sx * 0.5 }), S(0.8, 0.07, 0.73, 0.78, { cx: sx * 0.5 }), S(0.7, 0.055, 0.735, 0.775, { cx: sx * 0.5 }), S(0.64, 0.01, 0.75, 0.76, { cx: sx * 0.5 })], 20), paint);
      add(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 6), carbon, [sx * 0.42, 0.69, 0.76], [0, 0, sx * 1.0], [2, 1, 1]);
      add(new THREE.PlaneGeometry(0.11, 0.035), this.mat(new THREE.MeshStandardMaterial({ color: 0x9fb5c8, metalness: 1, roughness: 0.05 })), [sx * 0.5, 0.755, 0.639], [0, Math.PI, 0]);
    }

    // [08] assoalho Venturi 3.650 × 1.650 mm (1,30 → −2,35) com borda levantada e difusor
    const floorHw = (z: number) => z > 0.6 ? 0.35 + 0.475 * Math.min(1, (1.3 - z) / 0.7) ** 0.6 : z > -1.4 ? 0.825 : 0.825 - 0.27 * ((-1.4 - z) / 0.95);
    smooth(plate((u, v) => { const z = 1.3 - u * 3.65; const x = (v * 2 - 1) * floorHw(z); return new THREE.Vector3(x, 0.06 + 0.035 * Math.abs(v * 2 - 1) ** 10, z); }, 0.022, 48, 16), carbon);
    smooth(plate((u, v) => new THREE.Vector3((v * 2 - 1) * 0.5, 0.075 + 0.3 * u * u, -1.45 - u * 0.95), 0.014, 20, 10), carbon);
    for (const fx of [-0.5, -0.25, 0, 0.25, 0.5]) smooth(plate((u, v) => new THREE.Vector3(fx, 0.075 + 0.3 * u * u - 0.02 + v * (0.04 + 0.1 * u), -1.45 - u * 0.95), 0.01, 16, 3), carbon);

    // defletores (bargeboards) à frente dos sidepods: 3 placas curvas por lado, direcionando o ar para fora
    for (const sx of [1, -1]) {
      [0.6, 0.69, 0.78].forEach((x0, k) => smooth(plate((u, v) => {
        const z = 1.18 - u * 0.55; const x = sx * (x0 + 0.05 * u * u + 0.015 * k * u);
        return new THREE.Vector3(x, 0.07 + v * (0.2 - 0.05 * k) * Math.sin(Math.PI * (0.15 + 0.85 * u)), z);
      }, 0.008, 14, 6), carbon));
      // aletas de refrigeração (louvres) no topo do sidepod
      for (let k = 0; k < 6; k++) {
        const z = -0.06 - k * 0.075; const tt = (0.1 - z) / 0.5;
        const y = 0.6 + (0.5 - 0.6) * tt; const cx = 0.52 + (0.45 - 0.52) * tt;
        add(new THREE.BoxGeometry(0.2, 0.01, 0.028), dark, [sx * cx, y + 0.004, z], [0.35, 0, 0]);
      }
      // câmeras laterais do bico e winglets do duto de freio traseiro
      smooth(loft([S(2.36, 0.005, 0.24, 0.25, { cx: sx * 0.12 }), S(2.32, 0.018, 0.23, 0.265, { cx: sx * 0.125 }), S(2.22, 0.016, 0.235, 0.26, { cx: sx * 0.12 }), S(2.18, 0.004, 0.245, 0.25, { cx: sx * 0.115 })], 16), carbon);
      for (let k = 0; k < 3; k++) {
        smooth(wing([{ x: sx * 0.47, z: REAR_Z + 0.32, y: 0.5 + k * 0.06, chord: 0.16, angle: 0.25 + k * 0.12 }, { x: sx * 0.56, z: REAR_Z + 0.32, y: 0.5 + k * 0.06, chord: 0.16, angle: 0.25 + k * 0.12 }], naca(0.06, 0.4, 0.1, 12)), carbon);
      }
    }
    // T-tray (prancha sob o bico) com plano de madeira/skid
    smooth(plate((u, v) => new THREE.Vector3((v * 2 - 1) * (0.2 - 0.06 * u), 0.05, 1.65 - u * 0.45), 0.014, 10, 6), carbon);

    // [01] asa dianteira: 2.009 mm de envergadura, 4 elementos com perfil invertido que sobem nas pontas
    const fwSpan = EVO.frontWing / 2000;
    // elementos encadeados com fenda (slot gap) de ~12 mm: cada um começa logo acima do bordo de fuga do anterior
    const fw: { c: number; z: number; y: number; a: number }[] = [{ c: 0.3, z: 2.93, y: 0.075, a: 0.05 }];
    for (const [c, a] of [[0.2, 0.3], [0.15, 0.55], [0.12, 0.8]]) {
      const pr = fw[fw.length - 1];
      fw.push({ c, a, z: pr.z - pr.c * Math.cos(pr.a) + 0.045, y: pr.y + pr.c * Math.sin(pr.a) + 0.012 });
    }
    fw.forEach((e, k) => {
      const st = mirroredStations(fwSpan - 0.015, 40, (sv) => {
        const tip = THREE.MathUtils.smoothstep(sv, 0.62, 1);
        const mid = k > 0 ? THREE.MathUtils.smoothstep(sv, 0.08, 0.3) : 1; // elementos de cima não passam sob o bico
        return { z: e.z - 0.08 * tip * k + 0.03 * (1 - mid), y: e.y + 0.1 * tip * (k + 1) / 2, chord: e.c * (k > 0 ? 0.35 + 0.65 * mid : 1) * (1 - 0.25 * tip), angle: e.a + 0.25 * tip };
      });
      smooth(wing(st, naca(0.08, 0.4, k === 0 ? 0.12 : 0.09)), carbon);
    });
    for (const sx of [1, -1]) {
      // endplates curvos com bordo dourado
      smooth(plate((u, v) => new THREE.Vector3(sx * (fwSpan - 0.02) - sx * 0.035 * v * v, 0.04 + v * (0.32 - 0.12 * u), 2.92 - u * 0.6), 0.014, 18, 10), carbon);
      // pilones do bico
      smooth(plate((u, v) => new THREE.Vector3(sx * 0.06, 0.1 + v * 0.1, 2.68 - u * 0.25), 0.012, 8, 4), carbon);
    }

    // [13] asa traseira + DRS: 1.050 × 550 mm, pontas curvadas para baixo, beam wing e pilone pescoço de cisne
    const rwSpan = EVO.rearWing[0] / 2000;
    const tipDrop = (sv: number) => THREE.MathUtils.smoothstep(sv, 0.78, 1);
    smooth(wing(mirroredStations(rwSpan, 40, (sv) => ({ z: -2.2 + 0.02 * tipDrop(sv), y: 0.83 - 0.16 * tipDrop(sv) ** 1.5, chord: 0.33 - 0.08 * tipDrop(sv), angle: 0.16 + 0.5 * tipDrop(sv) })), naca(0.08, 0.4, 0.12)), carbon);
    smooth(wing(mirroredStations(rwSpan - 0.03, 40, (sv) => ({ z: -2.47, y: 0.845 - 0.1 * tipDrop(sv) ** 1.5, chord: 0.21 - 0.05 * tipDrop(sv), angle: 0.62 + 0.3 * tipDrop(sv) })), naca(0.06, 0.4, 0.09)), carbon);
    for (const sx of [1, -1]) {
      smooth(plate((u, v) => new THREE.Vector3(sx * rwSpan, 0.41 + v * 0.55 - 0.08 * u * v, -2.12 - u * 0.57), 0.016, 14, 14), carbon);
    }
    for (const [y, z, c] of [[0.43, -2.32, 0.16], [0.5, -2.45, 0.12]] as const) smooth(wing(mirroredStations(0.42, 24, (sv) => ({ z, y: y - 0.03 * sv * sv, chord: c, angle: 0.22 })), naca(0.06, 0.4, 0.1)), carbon);
    smooth(plate((u, v) => new THREE.Vector3(0, 0.36 + u * 0.52 + 0.04 * Math.sin(u * Math.PI), -2.1 - u * 0.2 - v * (0.16 - 0.06 * u)), 0.018, 14, 6), carbon);
    // [12] escape central e wastegates
    add(new THREE.CylinderGeometry(0.055, 0.06, 0.24, 20, 1, true), titanium, [0, 0.36, -2.46], [Math.PI / 2, 0, 0]);
    for (const sx of [1, -1]) add(new THREE.CylinderGeometry(0.02, 0.022, 0.16, 12, 1, true), titanium, [sx * 0.08, 0.41, -2.45], [Math.PI / 2, 0, 0]);
    add(new THREE.BoxGeometry(0.12, 0.05, 0.03), this.rainLight, [0, 0.28, -2.5]);

    // [06] halo 620 × 580 mm
    const ring = new THREE.CatmullRomCurve3([
      [-0.31, 0.6, -0.16], [-0.31, 0.83, 0.1], [-0.22, 0.92, 0.36], [0, 0.94, 0.46], [0.22, 0.92, 0.36], [0.31, 0.83, 0.1], [0.31, 0.6, -0.16],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    add(new THREE.TubeGeometry(ring, 64, 0.026, 12), paint, [0, 0, 0]);
    const pylon = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.94, 0.46), new THREE.Vector3(0, 0.82, 0.66), new THREE.Vector3(0, 0.64, 0.8)]);
    add(new THREE.TubeGeometry(pylon, 16, 0.024, 10), paint, [0, 0, 0], [0, 0, 0], [0.42, 1, 1]);
    }
    // número
    const num = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.21), this.mat(new THREE.MeshStandardMaterial({ map: numberTexture(look.number), transparent: true, roughness: 0.4 })));
    num.position.set(0, an ? an.noseNumber[1] + 0.006 : 0.47, 1.75); num.rotation.set(-Math.PI / 2 + 0.07, 0, 0); this.group.add(num); // lê de frente, como nos carros reais
    for (const sx of [1, -1]) {
      const side = num.clone();
      side.position.set(sx * (an ? an.sideNumber[0] + 0.005 : 0.265), 0.6, -0.75); side.rotation.set(0, sx * Math.PI / 2, 0); side.scale.setScalar(0.9);
      this.group.add(side);
    }
    // patrocinador: laterais dos sidepods e lados de fora das placas da asa traseira
    if (look.sponsor) {
      const tex = brandTexture(look.sponsor); const asp = BRAND_ASPECT[look.sponsor];
      const decal = this.mat(new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.05, roughness: 0.35, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      const size = (maxW: number, maxH: number) => { const w = Math.min(maxW, maxH * asp); return [w, w / asp] as const; };
      const [sw, sh] = size(0.62, 0.2);
      const [ew, eh] = size(0.42, 0.2);
      for (const sx of [1, -1]) {
        const pod = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), decal);
        pod.position.set(sx * (an ? an.podDecal[0] + 0.005 : 0.688), an ? an.podDecal[1] : 0.46, 0.08); pod.rotation.set(0, sx * Math.PI / 2, 0); this.group.add(pod);
        const ep = new THREE.Mesh(new THREE.PlaneGeometry(ew, eh), decal);
        ep.position.set(sx * (an ? an.wingDecal[0] + 0.005 : 0.545), 0.74, -2.45); ep.rotation.set(0, sx * Math.PI / 2, 0); this.group.add(ep);
      }
    }

    if (!src) {
    // rodas
    for (const [z, width, R, TRACK_X] of [[FRONT_Z, W_FRONT, R_FRONT, TRACK_F], [REAR_Z, W_REAR, R_REAR, TRACK_R]] as const) {
      for (const sx of [1, -1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * TRACK_X, R, z);
        const spin = new THREE.Group();
        pivot.add(spin);
        // [15] pneu 720 mm Ø de ombro arredondado, aro 18" com tampa e faixa lateral
        add(tyre(R, width, 0.235), rubber, [0, 0, 0], [0, 0, 0], [1, 1, 1], spin);
        add(wheelCover(0.236, width), rim, [0, 0, 0], [0, 0, 0], [1, 1, 1], spin);
        add(new THREE.TorusGeometry(0.29, 0.006, 6, 48), this.mat(new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.55 })), [sx * (width / 2 - 0.01), 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], spin);
        add(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 6), gold, [sx * (width / 2 + 0.012), 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], spin);
        // [14] disco de freio carbono-carbono 270 mm
        add(new THREE.CylinderGeometry(EVO.brake / 2000, EVO.brake / 2000, 0.032, 32), this.discMat, [-sx * 0.06, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], pivot);
        this.group.add(pivot);
        if (z === FRONT_Z) this.spinners.push(spin); else this.rearSpinners.push(spin);
        this.wheelPivots.push(pivot); pivot.userData.y0 = pivot.position.y;
        if (z === FRONT_Z) {
          this.frontPivots.push(pivot);
          // aleta sobre a roda dianteira
          add(plate((u, v) => { const a = 0.5 + u * 1.3; return new THREE.Vector3(sx * TRACK_X + (v - 0.5) * width * 0.85, R + Math.sin(a) * (R + 0.05), z + Math.cos(a) * (R + 0.05)); }, 0.012, 16, 6), carbon, [0, 0, 0]);
        }
        // [10]/[11] suspensão: duplo A (braços superior e inferior convergindo na manga), pushrod e barra de direção
        const inner = z > 0 ? 0.125 : 0.13;                  // largura do monocoque / câmbio nesse ponto
        const outX = sx * (TRACK_X - width / 2 - 0.07);
        const lowO = new THREE.Vector3(outX, R - 0.13, z), upO = new THREE.Vector3(outX, R + 0.14, z);
        for (const dz of [0.24, -0.2]) {
          this.arm(new THREE.Vector3(sx * inner, 0.2, z + dz), lowO, carbon);
          this.arm(new THREE.Vector3(sx * inner, 0.42, z + dz * 0.8), upO, carbon);
        }
        this.arm(lowO.clone().add(new THREE.Vector3(-sx * 0.03, 0.02, 0)), new THREE.Vector3(sx * inner, z > 0 ? 0.52 : 0.46, z - 0.05), carbon); // pushrod
        if (z === FRONT_Z) this.arm(new THREE.Vector3(sx * inner, 0.3, z + 0.1), new THREE.Vector3(outX, R - 0.02, z + 0.1), carbon); // direção
        // manga de eixo (upright) e tambor do duto de freio, girando com a direção
        add(new THREE.BoxGeometry(0.05, 0.3, 0.09), titanium, [-sx * (width / 2 + 0.07), 0, 0], [0, 0, 0], [1, 1, 1], pivot);
        add(new THREE.CylinderGeometry(0.2, 0.2, width * 0.4, 28, 1, true), carbon, [sx * 0.07, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], pivot);
      }
    }
    } else {
      this.fromGlb(src, { paint, accent: gold, carbon, dark, rubber, rim, titanium }, look);
      // Halo novo (o do GLB completo é retirado em evoGlb.stripHalo): carenagem de carbono
      // envernizado e pés de titânio usinado; o LOD dos rivais mantém o Halo do arquivo
      if (!opts.lod) {
        const haloCarbon = this.mat(carbon.clone()); haloCarbon.color.set(0x2a2e34); haloCarbon.roughness = 0.3; haloCarbon.envMapIntensity = 0.35;
        const ti = this.mat(applyPbr(new THREE.MeshStandardMaterial(), 'titanium', { color: true, repeat: 4 })); ti.envMapIntensity = 0.6;
        this.halo = buildHalo(haloCarbon, ti);
        this.group.add(this.halo);
      }
    }

    // capacete
    add(new THREE.SphereGeometry(0.15, 24, 16), this.mat(new THREE.MeshPhysicalMaterial({ color: 0xf4f4f2, clearcoat: 1, roughness: 0.25 })), [0, 0.0, 0], [0, 0, 0], [1, 1.05, 1.15], this.helmet);
    add(new THREE.BoxGeometry(0.22, 0.06, 0.08), dark, [0, 0.02, 0.12], [0, 0, 0], [1, 1, 1], this.helmet);
    add(new THREE.BoxGeometry(0.31, 0.03, 0.2), paint, [0, 0.06, -0.02], [0, 0, 0], [1, 1, 1], this.helmet);
    this.helmet.position.set(0, 0.74, 0.18);
    this.group.add(this.helmet);
    this.group.add(contactShadow()); // escurecimento sob o assoalho e pneus (sem passe extra)

    // volante
    const canvas = document.createElement('canvas');
    canvas.width = 512 * SCREEN_SCALE; canvas.height = 310 * SCREEN_SCALE; // tela nítida de perto
    this.screenCtx = canvas.getContext('2d')!;
    this.screenTex = new THREE.CanvasTexture(canvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenTex.anisotropy = 8;
    this.screenCtx.setTransform(SCREEN_SCALE, 0, 0, SCREEN_SCALE, 0, 0); // desenho continua em 512×310
    const wheel = this.wheelMount;
    // baixo, dentro do cockpit (borda em y ≈ 0,66, abertura até z 0,53): o topo do volante
    // fica na altura da borda e a pista à frente fica livre; na câmera aparece só a parte de cima
    wheel.position.set(0, 0.66, 0.45);
    // inclinação dos scripts do cockpit (sw_tilt_deg −16°: topo do volante para o piloto)
    wheel.rotation.x = -16 * Math.PI / 180;
    wheel.add(this.steeringSpin);
    this.group.add(wheel);
    if (!opts.lod) this.buildDriver();
    this.steeringSpin.add(this.basicWheel);
    const ws = this.basicWheel;
    add(rbox(0.27, 0.14, 0.04, 0.03), carbon, [0, 0, 0], [0, 0, 0], [1, 1, 1], ws);
    for (const sx of [1, -1]) {
      add(rbox(0.06, 0.17, 0.06, 0.025), this.mat(new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.95 })), [sx * 0.155, -0.01, 0], [0, 0, sx * -0.18], [1, 1, 1], ws);
      // luvas
      add(new THREE.SphereGeometry(0.036, 16, 12), this.mat(new THREE.MeshStandardMaterial({ color: 0xeeeeec, roughness: 0.85 })), [sx * 0.16, 0.0, -0.045], [0, 0, 0], [0.9, 1.4, 0.9], ws);
      add(new THREE.CylinderGeometry(0.018, 0.024, 0.12, 10), this.mat(new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.9 })), [sx * 0.18, -0.03, -0.09], [1.25, 0, sx * 0.35], [1, 1, 1], ws);
    }
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.115, 0.065), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
    screen.position.set(0, 0.008, -0.0215); screen.rotation.y = Math.PI; ws.add(screen);
    const btnColors = [0xf5c518, 0xe8352e, 0x2a7de1, 0x1fbf6b, 0xffffff, 0xff8a1f];
    for (let k = 0; k < 10; k++) {
      const sx = k < 5 ? 1 : -1; const row = k % 5;
      add(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 12), this.mat(new THREE.MeshStandardMaterial({ color: btnColors[(k * 7) % 6], emissive: btnColors[(k * 7) % 6], emissiveIntensity: 0.25 })),
        [sx * (0.08 + (row % 2) * 0.018), 0.045 - row * 0.022, -0.022], [Math.PI / 2, 0, 0], [1, 1, 1], ws);
    }
    // LEDs de rpm no topo
    for (let k = 0; k < 15; k++) {
      add(new THREE.BoxGeometry(0.006, 0.006, 0.004), this.mat(new THREE.MeshBasicMaterial({ color: 0x333333 })), [-0.056 + k * 0.008, 0.055, -0.022], [0, 0, 0], [1, 1, 1], ws);
    }
    this.updateDisplay({ gear: 'N', speed: 0, rpmFrac: 0, lapTime: '--:--.---', delta: '+0.000' });
  }

  /**
   * Com só scene.environment o three ignora o envMapIntensity de cada material (usa o da cena, 0,9)
   * e o cockpit refletia o céu inteiro, todo cinza. Ligando o mapa no próprio material, a
   * intensidade baixa do interior passa a valer.
   */
  private interiorMats: THREE.MeshStandardMaterial[] = [];
  private envTex: THREE.Texture | null = null;
  setEnvironment(tex: THREE.Texture | null): void {
    const prev = this.envTex;
    this.envTex = tex;
    for (const m of this.interiorMats) { m.envMap = tex; m.needsUpdate = true; }
    // carroceria também: cada peça com a sua intensidade de reflexo (pintura forte, pneu quase nada)
    for (const m of this.materials) {
      if (m instanceof THREE.MeshStandardMaterial && !this.interiorMats.includes(m) && (!m.envMap || m.envMap === prev)) { m.envMap = tex; m.needsUpdate = true; }
    }
  }

  /** Sombra de contato macia sob o carro: assenta o carro no asfalto (só no carro do jogador). */
  addContactShadow(): void {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(32, 64, 4, 32, 64, 62);
    grd.addColorStop(0, 'rgba(0,0,0,0.85)'); grd.addColorStop(0.55, 'rgba(0,0,0,0.5)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.save(); g.scale(1, 1); g.fillRect(0, 0, 64, 128); g.restore();
    const tex = new THREE.CanvasTexture(c);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 6.2), this.mat(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.75 })));
    m.rotation.x = -Math.PI / 2; m.position.set(0, 0.012, -0.05); m.renderOrder = -1;
    this.group.add(m);
  }
  private interior<T extends THREE.Material>(m: T): T {
    if (m instanceof THREE.MeshStandardMaterial) { this.interiorMats.push(m); m.envMap = this.envTex; }
    return m;
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  /**
   * Retrovisores: carcaça aberta atrás com lâmina (que vira espelho de verdade no carro do
   * jogador, via enableMirrors) e haste aerodinâmica que nasce no casco. A carcaça cobre a gota
   * antiga do GLB, que não tinha onde prender a lâmina e flutuava sobre o carro.
   */
  private buildMirrors(paint: THREE.Material, carbon: THREE.Material, dark: THREE.Material): void {
    const S = (z: number, w: number, yb: number, yt: number, o: Partial<Section> = {}): Section => ({ z, w, yb, yt, ...o });
    const body = this.group.children[this.group.children.length - 1];
    this.mirrorFallback = this.mat(new THREE.MeshStandardMaterial({ color: 0x8796a6, metalness: 1, roughness: 0.04, envMapIntensity: 1.2 }));
    const { cx, cy, w, h, zBack } = this.mirrorPos;
    for (const sx of [1, -1]) {
      const x = sx * cx;
      const shell = new THREE.Mesh(loft([
        S(zBack + 0.255, 0.012, cy - 0.004, cy + 0.006, { cx: x }), S(zBack + 0.215, 0.07, cy - 0.032, cy + 0.03, { cx: x, n: 3 }),
        S(zBack + 0.15, 0.086, cy - 0.038, cy + 0.037, { cx: x, n: 3.6 }), S(zBack + 0.07, 0.088, cy - 0.039, cy + 0.038, { cx: x, n: 4 }),
        S(zBack + 0.004, 0.088, cy - 0.039, cy + 0.038, { cx: x, n: 4.5 }),
      ], 32), paint);
      // grupo do retrovisor (peça danificável, pivô na base da haste): filhos em coordenadas do carro, deslocados no fim
      const mg = new THREE.Group(); mg.name = 'dmg:' + (sx > 0 ? 'mirrorL' : 'mirrorR'); mg.userData.dmgPart = sx > 0 ? 'mirrorL' : 'mirrorR';
      shell.castShadow = true; shell.receiveShadow = true; mg.add(shell);
      // moldura escura e lâmina, recuadas 3 mm dentro da carcaça
      const frame = new THREE.Mesh(new THREE.ShapeGeometry(roundRect(w + 0.012, h + 0.012, 0.014)), dark);
      frame.position.set(x, cy, zBack - 0.0005); frame.rotation.y = Math.PI; mg.add(frame);
      const g = new THREE.ShapeGeometry(roundRect(w, h, 0.01));
      // uv: u da esquerda para a direita como o piloto vê (o plano olha para trás: x local → −x do carro)
      const pa = g.attributes.position; const uv = new Float32Array(pa.count * 2);
      for (let i = 0; i < pa.count; i++) { uv[i * 2] = 1 - (pa.getX(i) / w + 0.5); uv[i * 2 + 1] = pa.getY(i) / h + 0.5; }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const glass = new THREE.Mesh(g, this.mirrorFallback);
      glass.position.set(x, cy, zBack - 0.0015); glass.rotation.y = Math.PI;
      glass.userData.side = sx;
      mg.add(glass); this.mirrorGlass.push(glass);
      // haste: do casco até a base da carcaça, perfil achatado (aerodinâmico)
      const a = mirrorAnchor(body, sx, this.mirrorPos);
      const b = new THREE.Vector3(x - sx * 0.01, cy - 0.025, zBack + 0.1);
      const mid = a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0.025, 0));
      const stalk = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 16, 0.012, 10), carbon);
      stalk.castShadow = true; mg.add(stalk);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), carbon);
      foot.position.copy(a); foot.scale.set(1.2, 0.5, 1.6); mg.add(foot);
      for (const c of mg.children) c.position.sub(a);
      mg.position.copy(a); this.group.add(mg); this.dmgParts.set(sx > 0 ? 'mirrorL' : 'mirrorR', mg);
    }
  }

  /** Liga/desliga o reflexo de verdade nas lâminas: `tex(lado)` é a imagem da câmera daquele espelho. */
  setMirrorTextures(tex: ((sx: number) => THREE.Texture) | null): void {
    for (const g of this.mirrorGlass) {
      if (!tex) { g.material = this.mirrorFallback!; continue; }
      g.material = this.mat(new THREE.MeshBasicMaterial({ map: tex(g.userData.side as number), color: 0xdfe3e8 }));
    }
  }

  /** Monta o carro a partir das malhas do Blender, com os materiais deste CarModel. */
  private fromGlb(src: EvoGlb, base: Record<string, THREE.Material>, look: CarLook): void {
    // carbono do GLB: trama fina e mais escura (como no render do Blender)
    const c0 = base.carbon as THREE.MeshPhysicalMaterial;
    // preto de verdade: o carbono cinza-claro (0x34383e, reflexo 0,55) deixava o carro acinzentado
    const carbon = this.mat(c0.clone()); carbon.color.set(0x15171a); carbon.roughness = 0.58; carbon.envMapIntensity = 0.22; carbon.normalScale.set(0.25, 0.25);
    const mats: Record<string, THREE.Material> = {
      ...base, carbon,
      sidewall: this.mat(new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.7, envMapIntensity: 0.12 })),
      glass: this.mat(new THREE.MeshStandardMaterial({ color: 0x9fb5c8, metalness: 1, roughness: 0.05 })),
      disc: this.discMat, rainlight: this.rainLight,
    };
    // faixa do composto com marcações (6 vãos): sem elas o anel é simétrico e o pneu parece parado
    const bc = document.createElement('canvas'); bc.width = bc.height = 256;
    const bg = bc.getContext('2d')!;
    bg.fillStyle = '#f2c200'; bg.fillRect(0, 0, 256, 256);
    bg.fillStyle = '#1a1a1a';
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      bg.beginPath(); bg.moveTo(128, 128); bg.arc(128, 128, 200, a, a + 0.22); bg.closePath(); bg.fill();
    }
    const bandTex = new THREE.CanvasTexture(bc); bandTex.colorSpace = THREE.SRGBColorSpace;
    const band = this.mat(new THREE.MeshStandardMaterial({ map: bandTex, roughness: 0.55, envMapIntensity: 0.2 }));
    // EVO-29: aro coberto da prancha 2029 (preto brilhante com anel amarelo); demais: aro de raios
    this.rimTex = this.glbKey === 'evo29' ? coverTexture : rimTexture;
    this.rimMat = this.mat(this.glbKey === 'evo29'
      ? new THREE.MeshPhysicalMaterial({ map: this.rimTex(false), metalness: 0.35, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.12 })
      : new THREE.MeshStandardMaterial({ map: this.rimTex(false), metalness: 0.6, roughness: 0.35 }));
    // rivais (malha estática mesclada): o aro gira pela uv, junto com o pneu
    if (!this.perWheel) patchRimSpin(this.rimMat, this.tyreSkin.wheels[0].u);
    const take = (root: THREE.Object3D, wheel = false) => {
      const c = root.clone(true);
      c.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const name = (o.material as THREE.Material).name;
        if (wheel && (name === 'rubber' || name === 'sidewall' || name === 'accent')) o.userData.tyrePart = true;
        o.material = wheel && name === 'accent' ? band : wheel && name === 'rim' ? this.rimMat! : mats[name] ?? base.dark;
        o.castShadow = true; o.receiveShadow = true;
        o.userData.shared = true; // geometria do cache do GLB: não descartar
      });
      return c;
    };
    // pintura (amarelo/acento, frisos e marcas): materiais próprios só na carroceria e nos flaps
    // (halo e retrovisores usam a pintura lisa)
    const pc = new THREE.Color(look.color); const ac = new THREE.Color(look.accent ?? '#f4f4f2');
    const evo = this.glbKey === 'evo';
    const numColor = ac.getHSL({ h: 0, s: 0, l: 0 }).l > 0.55 ? (pc.getHSL({ h: 0, s: 0, l: 0 }).l < 0.5 ? look.color : '#111318') : '#ffffff';
    const dec = liveryDecals(look.sponsor, evo, evo ? '#0e1846' : numColor);
    const stripe = evo ? new THREE.Color('#c8102e') : ac;
    const livPaint = (rest?: THREE.Matrix4) => {
      const m = this.mat((base.paint as THREE.MeshPhysicalMaterial).clone()); if (rest) m.userData.rest = rest;
      liveryPaint(m, { accent: ac, stripe, number: look.number, decals: dec.paint, key: this.glbKey }); return m;
    };
    const livCarbon = (rest?: THREE.Matrix4) => {
      const m = this.mat(carbon.clone()); if (rest) m.userData.rest = rest;
      // a trama 2x2 do Blender entra triplanar no shader: o mapa por UV sumiria nas peças sem UV
      // (no .glb só o bico tem UV) e virava um texel preto chapado
      m.map = null; m.normalMap = null; m.color.set(0x0e0f11);
      liveryCarbon(m, { number: look.number, decals: dec.carbon }); return m;
    };
    const bodyPaint = livPaint(); const bodyCarbon = livCarbon();
    // antes de dividir as peças de dano: com a raiz ainda solta, matrixWorld = referencial do carro
    const dress = (root: THREE.Object3D) => {
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const rel = o.matrixWorld.clone();
        const id = rel.equals(new THREE.Matrix4());
        if (o.material === base.paint) o.material = id ? bodyPaint : livPaint(rel);
        else if (o.material === carbon) o.material = id ? bodyCarbon : livCarbon(rel);
      });
    };
    const bodyNode = take(src.body); dress(bodyNode);
    splitDamageParts(bodyNode, this.group, this.dmgParts as Map<VisualPart, THREE.Group>);
    this.group.add(bodyNode);
    this.buildMirrors(base.paint, carbon, mats.dark ?? base.dark);
    // flaps: o traseiro vai junto com a asa traseira; o dianteiro se divide entre as duas metades da asa
    this.group.updateMatrixWorld(true);
    if (src.flaps.RearFlap) { this.rearFlap = take(src.flaps.RearFlap); dress(this.rearFlap); this.group.add(this.rearFlap); this.rearFlap.updateMatrixWorld(true); (this.dmgParts.get('wingR') ?? this.group).attach(this.rearFlap); }
    if (src.flaps.FrontFlap) {
      this.frontFlap = take(src.flaps.FrontFlap); dress(this.frontFlap);
      const halves = new Map<VisualPart, THREE.Group>();
      const hinge = this.frontFlap.position.toArray() as [number, number, number];
      splitDamageParts(this.frontFlap, this.group, halves, (x) => (x > 0 ? 'wingFL' : 'wingFR'), hinge);
      this.group.updateMatrixWorld(true);
      // cada metade gira na articulação do flap (aerodinâmica ativa) e vai junto com a sua metade da asa
      for (const [k, h] of halves) { this.frontFlapHalves.push(h); const w = this.dmgParts.get(k); if (w) w.attach(h); else this.dmgParts.set(k, h); }
      this.group.add(this.frontFlap);
    }
    for (const k of ['FL', 'FR', 'RL', 'RR']) {
      const w = src.wheels[k]; const cn = src.corners[k];
      if (!w) continue;
      const pivot = new THREE.Group(); pivot.position.copy(w.position);
      const spin = new THREE.Group(); pivot.add(spin);
      const wc = take(w, true); wc.position.set(0, 0, 0); spin.add(wc);
      // pneu VR GRIP do Blender (tools/blender/tyre.py) no lugar do pneu do carro: fica no cubo sem
      // girar como objeto (o shader gira a uv), para funcionar também nos rivais mesclados
      const tg = tyreGeos();
      if (tg) {
        const old: THREE.Object3D[] = [];
        wc.traverse((o) => { if (o.userData.tyrePart) old.push(o); });
        old.forEach((o) => o.removeFromParent());
        const geo = k[0] === 'F' ? (this.lod ? tg.F_lod : tg.F) : (this.lod ? tg.R_lod : tg.R);
        const idx = ['FL', 'FR', 'RL', 'RR'].indexOf(k);
        const ty = new THREE.Mesh(geo, this.tyreSkin.materials(idx));
        ty.castShadow = true; ty.receiveShadow = true; ty.userData.shared = true; ty.name = 'Tyre_' + k;
        pivot.add(ty);
      }
      // o aro e o pneu do GLB são cascas: com face única, vistos por dentro (do cockpit) sumiam e
      // dava para ver através da roda. Face dupla + tampa do tambor de freio do lado de dentro
      wc.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).side = THREE.DoubleSide; });
      const sx = Math.sign(w.position.x) || 1;
      const hw = (k[0] === 'F' ? W_FRONT : W_REAR) / 2;
      const drum = new THREE.Mesh(innerDrumGeo(), this.drumMat ??= this.mat(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide })));
      drum.position.x = -sx * (hw - 0.03); drum.rotation.y = -sx * Math.PI / 2;
      drum.receiveShadow = true; drum.userData.shared = true;
      pivot.add(drum);
      if (cn) { const cc = take(cn); cc.position.set(0, 0, 0); pivot.add(cc); }
      this.group.add(pivot);
      if (k[0] === 'F') this.spinners.push(spin); else this.rearSpinners.push(spin);
      this.wheelPivots.push(pivot); pivot.userData.y0 = pivot.position.y;
      pivot.userData.dmgPart = 'wheel' + k; this.dmgParts.set(('wheel' + k) as VisualPart, pivot);
      if (k[0] === 'F') this.frontPivots.push(pivot);
    }
  }

  private arm(a: THREE.Vector3, b: THREE.Vector3, material: THREE.Material) {
    const len = a.distanceTo(b);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 10), material);
    mesh.scale.set(2.4, 1, 0.6); // seção de perfil aerodinâmico
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  /**
   * Piloto: tronco com macacão, ombros e braços em duas partes (braço e antebraço) com cotovelo
   * resolvido a cada quadro (IK de 2 ossos), luvas presas às empunhaduras do volante: as mãos giram
   * com o volante e os braços acompanham. O capacete inclina com a carga lateral (pescoço).
   */
  /** Suporte do volante (posição e inclinação); no cockpit fotográfico vai para o lugar do volante da foto. */
  readonly wheelMount = new THREE.Group();
  private photoHidden: THREE.Object3D[] = [];
  private paddles: Partial<Record<'L' | 'R', { o: THREE.Object3D; x0: number; t: number }>> = {};
  private lastGear = '';
  /** Corpo do piloto (tronco e ombros) e o avanço sob frenagem (cinto segura: até ~3 cm). */
  private body: { o: THREE.Object3D; z0: number }[] = [];
  private bodyFwd = 0;
  private headNod = 0;
  private driverArms: { shoulder: THREE.Vector3; glove: THREE.Object3D; upper: THREE.Mesh; fore: THREE.Mesh; side: number }[] = [];
  private headLean = 0;
  /** Halo (micro-vibração na zebra) e vibração do volante/luvas (rad, m) */
  private halo: THREE.Object3D | null = null;
  private buzz = 0; private buzzPhase = 0; private buzzRot = 0;
  private buildDriver(): void {
    // macacão em tecido técnico (trama fina), luvas de couro com palma de camurça, tira #FFD700
    const suit = this.mat(applyPbr(new THREE.MeshStandardMaterial(), 'suit_fabric', { color: true, repeat: 6 })); suit.envMapIntensity = 0.12;
    const glove = this.mat(applyPbr(new THREE.MeshStandardMaterial(), 'glove_leather', { color: true, repeat: 10 })); glove.envMapIntensity = 0.25;
    const palm = this.mat(applyPbr(new THREE.MeshStandardMaterial(), 'alcantara', { color: true, repeat: 10 })); palm.color.multiplyScalar(1.8); palm.envMapIntensity = 0.08;
    const strap = this.mat(applyPbr(new THREE.MeshStandardMaterial(), 'evo26_yellow', { color: true, repeat: 6 })); strap.envMapIntensity = 0.2;
    // relevo fotografado (Poly Haven, CC0) por cima da cor calibrada: trama do tecido, poros do couro, felpa da camurça
    applyReal(suit, { name: 'fabric', repeat: [5, 5], color: false, normalScale: 0.7 });
    applyReal(glove, { name: 'leather', repeat: [3, 3], color: false, rough: true, normalScale: 0.9 });
    applyReal(palm, { name: 'suede', repeat: [3, 3], color: false, rough: true, normalScale: 0.8 });
    this.interior(suit); this.interior(glove); this.interior(palm); this.interior(strap);
    // tronco reclinado (posição de pilotagem de fórmula: quase deitado) e ombros
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.32, 6, 14), suit);
    torso.scale.set(1.15, 1, 0.75); torso.position.set(0, 0.44, 0.22); torso.rotation.x = -0.8; // ombros atrás e no alto, quadril à frente e embaixo
    this.group.add(torso);
    this.body.push({ o: torso, z0: torso.position.z });
    const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.3, 4, 12), suit);
    sh.rotation.z = Math.PI / 2; sh.position.set(0, 0.6, 0.06);
    this.group.add(sh);
    this.body.push({ o: sh, z0: sh.position.z });
    const unitCyl = new THREE.CylinderGeometry(1, 0.85, 1, 12, 1);
    unitCyl.translate(0, 0.5, 0); // base na origem, cresce em +y
    for (const sx of [1, -1]) {
      // luva: dedos fechados em volta da empunhadura (centro ±0,135 m do eixo do volante)
      const g = buildGlove(sx, glove, palm, strap, suit);
      g.position.set(sx * 0.137, -0.004, -0.012);
      this.steeringSpin.add(g);
      const upper = new THREE.Mesh(unitCyl, suit); upper.scale.set(0.042, 0.3, 0.042);
      const fore = new THREE.Mesh(unitCyl, suit); fore.scale.set(0.034, 0.28, 0.034);
      this.group.add(upper, fore);
      this.driverArms.push({ shoulder: new THREE.Vector3(sx * 0.2, 0.6, 0.06), glove: g, upper, fore, side: sx });
    }
  }

  /** Cotovelo por IK de 2 ossos (lei dos cossenos), dobrando para fora e para baixo. */
  private poseArms(): void {
    if (!this.driverArms.length) return;
    this.group.updateMatrixWorld(true);
    const inv = this.group.matrixWorld.clone().invert();
    const up = new THREE.Vector3(0, 1, 0);
    for (const a of this.driverArms) {
      const w = a.glove.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
      w.add(new THREE.Vector3(a.side * 0.01, -0.04, -0.045)); // punho: atrás e abaixo do centro da luva
      const L1 = 0.3, L2 = 0.28;
      const sh = a.shoulder.clone(); sh.z += this.bodyFwd;
      const d = w.clone().sub(sh); const dist = Math.min(d.length(), L1 + L2 - 1e-3);
      const dir = d.clone().normalize();
      const cosA = (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist);
      const ang = Math.acos(THREE.MathUtils.clamp(cosA, -1, 1));
      const hint = new THREE.Vector3(a.side * 1, -0.7, -0.2);
      const n = hint.sub(dir.clone().multiplyScalar(hint.dot(dir))).normalize(); // direção do cotovelo ⟂ ao braço
      const elbow = sh.clone().addScaledVector(dir, Math.cos(ang) * L1).addScaledVector(n, Math.sin(ang) * L1);
      const place = (m: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) => {
        const v = to.clone().sub(from);
        m.position.copy(from);
        m.quaternion.setFromUnitVectors(up, v.clone().normalize());
        m.scale.y = v.length();
      };
      place(a.upper, sh, elbow);
      place(a.fore, elbow, w);
    }
  }

  /**
   * Cargas no corpo (g): a lateral inclina o capacete para fora da curva (até ~9°); a longitudinal
   * joga tronco, ombros e cabeça à frente na frenagem (o cinto segura: até ~3 cm) e para trás,
   * contra o encosto, na aceleração (~1 cm). Os braços seguem pelo IK, com as mãos no volante.
   */
  setDriverLoad(latG: number, longG = 0): void {
    this.headLean += (THREE.MathUtils.clamp(latG * 0.035, -0.16, 0.16) - this.headLean) * 0.15;
    this.helmet.rotation.z = this.headLean;
    this.bodyFwd += (THREE.MathUtils.clamp(-longG * 0.007, -0.01, 0.03) - this.bodyFwd) * 0.12;
    for (const b of this.body) b.o.position.z = b.z0 + this.bodyFwd;
    this.headNod += (THREE.MathUtils.clamp(-longG * 0.025, -0.04, 0.1) - this.headNod) * 0.12;
    this.helmet.rotation.x = this.headNod;
    this.helmet.position.z = 0.18 + this.bodyFwd;
  }

  /**
   * Rodas "trabalhando" no chão: o pneu treme com a rugosidade do asfalto (cresce com a velocidade)
   * e pula forte na zebra, como nas câmeras de bordo. Sem isso o carro parece flutuar.
   */
  setRoadFeel(speed: number, kerb: boolean, kerbSide = 0, dt = 1 / 60): void {
    const v = Math.min(1, Math.abs(speed) / 70);
    const amp = 0.0035 * v * (speed > 1 ? 1 : 0);
    this.hop += 1;
    // zebra (doc EVO-26, Bloco 2): pulso vertical de 18–28 Hz SÓ na suspensão do lado que está em
    // cima da zebra (kerbSide: +1 esquerda, −1 direita); o outro lado segue só com a rugosidade
    const hz = THREE.MathUtils.clamp(18 + Math.abs(speed) * 0.2, 18, 28);
    this.buzzPhase += hz * dt * Math.PI * 2;
    const pulse = Math.sin(this.buzzPhase);
    this.wheelPivots.forEach((p, i) => {
      const n = Math.sin(this.hop * (1.7 + i * 0.37) + i * 2.1) * Math.sin(this.hop * (0.9 + i * 0.23));
      const onKerbSide = kerb && speed > 1 && (kerbSide === 0 || Math.sign(p.position.x) === Math.sign(kerbSide));
      p.position.y = (p.userData.y0 as number) + amp * n + (onKerbSide ? 0.011 * (0.55 + 0.45 * pulse) : 0);
    });
    // micro-vibração transmitida ao volante (EVO26_SteeringWheel_Root), luvas/braços (IK) e Halo
    const want = kerb && speed > 3 ? 0.4 + 0.6 * Math.min(1, Math.abs(speed) / 50) : 0;
    this.buzz += (want - this.buzz) * Math.min(1, dt * 30);
    const b = this.buzz * pulse;
    this.steeringSpin.position.y = 0.0009 * b;
    this.buzzRot = 0.0045 * b * (kerbSide || 1);
    if (this.halo) this.halo.position.y = 0.0006 * b;
    // capacete: a cabeça leva o "tum" de cada degrau (o pescoço filtra: metade da amplitude)
    this.helmet.userData.y0 ??= this.helmet.position.y;
    this.helmet.position.y = (this.helmet.userData.y0 as number) + 0.0016 * b;
  }

  update(steerAngle: number, rollDistance: number, steerInput = 0, rollRear = rollDistance, wheelOmega?: readonly number[], dt = 0): void {
    // esterço visível: as rodas acompanham o volante (até ~25°) mesmo em alta, quando o ângulo
    // físico é pequeno; em baixa usa o ângulo real ampliado, se for maior
    const phys = steerAngle * 2.4, cmd = steerInput * 0.44;
    const vis = Math.max(-0.55, Math.min(0.55, Math.abs(cmd) > Math.abs(phys) ? cmd : phys));
    for (const p of this.frontPivots) p.rotation.y = vis;
    // rodas: a 300 km/h o aro gira ~3,8 rad por quadro e os raios (a cada 0,63 rad) aparecem em
    // posição aleatória (efeito "roda de carroça": parece parado, como numa esteira). Como na
    // câmera real: acima de ~0,18 rad/quadro os raios viram borrão de movimento e a rotação
    // aparente segue sempre para frente, num passo que o olho lê como giro rápido
    const dRoll = (rollDistance - this.lastRoll) / TYRE_RADIUS; this.lastRoll = rollDistance;
    if (wheelOmega && this.perWheel && this.spinners.length === 4) {
      // giro físico de cada roda (tyres.ts): travada fica parada, patinando gira mais que o chão
      let maxD = 0;
      this.spinners.forEach((s, i) => {
        const d = wheelOmega[i] * dt; maxD = Math.max(maxD, Math.abs(d));
        s.rotation.x += this.tyreSkin.spin(i, d);
      });
      this.setRimBlur(maxD);
    } else {
      const apparent = (d: number) => (Math.abs(d) > 0.18 ? Math.sign(d) * (0.19 + 0.03 * Math.min(1, Math.abs(d) / 3)) : d);
      this.setRimBlur(Math.abs(dRoll));
      this.visRoll += apparent(dRoll);
      for (const s of this.spinners) s.rotation.x = this.visRoll;
      // traseiras pela própria distância rodada: na largada patinam (giram mais rápido que as da
      // frente) e numa travada param, o que se vê em baixa velocidade
      const dRear = (rollRear - this.lastRollRear) / TYRE_RADIUS; this.lastRollRear = rollRear;
      this.visRollRear += Math.abs(dRear) > 2 ? apparent(dRoll) : apparent(dRear);
      for (const s of this.rearSpinners) s.rotation.x = this.visRollRear;
      for (let i = 0; i < this.tyreSkin.wheels.length; i++) this.tyreSkin.spin(i, dRoll);
    }
    this.steeringSpin.rotation.z = -vis * 2.0 + this.buzzRot; // até ~63° no batente (+ vibração da zebra)
    this.poseArms();
  }

  private setRimBlur(d: number): void {
    if (!this.rimMat) return;
    const want = this.rimTex(d > 0.5);
    if (this.rimMat.map !== want) { this.rimMat.map = want; this.rimMat.needsUpdate = true; }
  }

  /** Aerodinâmica ativa: 0 = modo curva (flaps fechados, máxima pressão), 1 = modo reta (abertos). */
  setAero(open: number): void {
    if (this.rearFlap) this.rearFlap.rotation.x = -0.5 * open;
    if (this.frontFlap) this.frontFlap.rotation.x = -0.22 * open;
    for (const h of this.frontFlapHalves) h.rotation.x = -0.22 * open;
  }

  /** Dano visível (asas tortas ou soltas, retrovisor, rodas com cambagem, pneu murcho). */
  setDamage(d: CarDamage | null, onBreak?: (p: VisualPart, debris: THREE.Object3D) => void): void {
    if (!this.dmgParts.size) return;
    this.dmgLook ??= new GroupDamageLook(this.dmgParts);
    if (!d) { this.dmgLook.reset(); return; }
    this.dmgLook.apply(d, onBreak);
  }

  /**
   * Cockpit fotográfico (photoCockpit.ts): esconde a carroceria e o interior 3D, que a foto
   * substitui, e deixa só o volante, as luvas e os braços. Ligado só durante o render da visão
   * do piloto (os espelhos continuam vendo o carro inteiro).
   */
  setPhotoHidden(on: boolean): void {
    if (!on) { for (const o of this.photoHidden) o.visible = true; this.photoHidden = []; return; }
    const keep = new Set<THREE.Object3D>([this.wheelMount]);
    for (const a of this.driverArms) { keep.add(a.upper); keep.add(a.fore); }
    for (const c of this.group.children) if (c.visible && !keep.has(c)) { c.visible = false; this.photoHidden.push(c); }
  }

  /** Posição do volante: a do carro ou a que casa com o volante apagado da foto. */
  setPhotoWheel(on: boolean, pos?: THREE.Vector3, tilt?: number): void {
    if (on && pos) { this.wheelMount.position.copy(pos); this.wheelMount.rotation.x = tilt ?? -16 * Math.PI / 180; }
    else { this.wheelMount.position.set(0, 0.66, 0.45); this.wheelMount.rotation.x = -16 * Math.PI / 180; }
  }

  /** Piloto dentro do carro (capacete, tronco e braços): some enquanto o humano animado está fora. */
  setDriverVisible(on: boolean): void {
    this.driverHidden = !on;
    this.helmet.visible = on && !this.cockpitOn;
    for (const b of this.body) b.o.visible = on;
    for (const a of this.driverArms) { a.upper.visible = on; a.fore.visible = on; }
  }

  private driverHidden = false;
  private cockpitOn = false;

  setCockpit(on: boolean): void {
    this.cockpitOn = on;
    this.helmet.visible = !on && !this.driverHidden;
    // paredes laterais, banco, painel, cinto e footbox dos scripts: só na visão do piloto (as paredes
    // deles sobem acima da carroceria do jogo e mudariam o carro visto de fora)
    if (this.cockpitParts) this.cockpitParts.visible = on;
    if (this.photoParts) {
      // cockpit da foto: borda, paredes, banco, cinto e painel em todas as câmeras (a banheira simples
      // ficaria por dentro das paredes). Na do piloto entram também tampa, apoios e hastes, e o
      // banco fica vazio como na foto: sem tronco e ombros do piloto
      if (this.photoInside) this.photoInside.visible = on;
      for (const b of this.body) b.o.visible = !on;
    }
  }

  /**
   * Troca o volante simples pelo cockpit do Blender (cockpit.glb). Referencial do GLB: x para a
   * frente, y para cima, z para a direita; o do carro: x à esquerda, z para a frente (giro de −90°).
   * O volante fica dentro do grupo que gira com o esterço; cinto, painel e apoios ficam fixos.
   */
  attachCockpit(src: THREE.Object3D, photo: THREE.Object3D | null = null): void {
    if (this.cockpitParts) return;
    // interior: carbono acetinado (sem verniz espelhado) e alcantara preto. Vistos de lado, quase
    // rasantes, materiais brilhantes refletiam o céu e deixavam o cockpit todo cinza
    const ct = carbonTextures();
    // carbono com trama em relevo: as ~150 peças já estão juntadas por material (poucas chamadas
    // de desenho), então dá para voltar o mapa de normais e o verniz das peças de carbono brilhante
    const weave = { map: ct.map, normalMap: ct.normal, normalScale: new THREE.Vector2(0.42, 0.42) };
    const gloss = this.interior(this.mat(new THREE.MeshPhysicalMaterial({ color: 0x6a6f77, ...weave, roughness: 0.38, metalness: 0, clearcoat: 0.85, clearcoatRoughness: 0.14, envMapIntensity: 0.32 })));
    const matte = this.interior(this.mat(new THREE.MeshStandardMaterial({ color: 0x585c63, ...weave, roughness: 0.62, metalness: 0, envMapIntensity: 0.2 })));
    const alcantara = this.interior(this.mat(new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 1, envMapIntensity: 0.06 })));
    applyReal(alcantara, { name: 'suede', repeat: [6, 6], color: false, rough: true, normalScale: 0.9 });
    const screen = this.mat(new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false, side: THREE.DoubleSide }));
    this.screenTex.flipY = false; // UV do glTF
    this.screenTex.needsUpdate = true;
    const own = new Map<THREE.Material, THREE.Material>();
    const dress = (root: THREE.Object3D) => root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial;
      const n = m.name;
      const g = o.geometry as THREE.BufferGeometry;
      if (!g.attributes.uv && g.attributes.normal) {
        // uv por projeção em caixa (os scripts não desdobram UV): trama de ~8 mm em qualquer peça (mais fina cintilava)
        const p = g.attributes.position, nr = g.attributes.normal, uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
          const ax = Math.abs(nr.getX(i)), ay = Math.abs(nr.getY(i)), az = Math.abs(nr.getZ(i));
          const [a, b] = ax >= ay && ax >= az ? [p.getZ(i), p.getY(i)] : ay >= az ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
          uv[i * 2] = a * 1.3; uv[i * 2 + 1] = b * 1.3;
        }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
      // nomes dos materiais dos scripts (Man_* do manual, Mult_* do multiplicador, Cockpit_* do 1º)
      if (/Carbon_2x2(_Gloss)?$/.test(n)) o.material = gloss;
      else if (n.includes('Carbon_2x2_Matte')) o.material = matte;
      else if (n.includes('Alcantara')) o.material = alcantara;
      else if (n.includes('OLED')) o.material = screen;
      else if (/_LED_/.test(n)) {
        // LED atrás de lente fumê: aceso sem estourar no bloom; apagado, um resto da cor no vidro escuro
        const on = m.emissive.clone().multiplyScalar(1.05);
        const off = m.emissive.clone().multiplyScalar(0.035).add(DARK_LED);
        const led = this.mat(new THREE.MeshBasicMaterial({ color: off, toneMapped: false }));
        this.cockpitLeds.push({ mat: led, on, off });
        o.material = led;
      } else if (/_Btn_/.test(n)) {
        // botões de borracha emborrachada (não plástico de fliperama): cor fechada e fosca
        if (!own.has(m)) {
          const k = this.interior(this.mat(new THREE.MeshStandardMaterial({ color: m.color.clone(), roughness: 0.62, metalness: 0, envMapIntensity: 0.15 })));
          const hsl = { h: 0, s: 0, l: 0 }; k.color.getHSL(hsl); k.color.setHSL(hsl.h, hsl.s * 0.7, hsl.l * 0.55);
          own.set(m, k);
        }
        o.material = own.get(m)!;
      } else {
        if (!own.has(m)) { const k = this.interior(this.mat(m.clone())); k.envMapIntensity = 0.25; own.set(m, k); }
        o.material = own.get(m)!;
      }
      o.castShadow = false; o.receiveShadow = true;
      o.userData.shared = true;
    });
    const root = src.getObjectByName('EVO26_SteeringWheel_Root');
    if (root) {
      const face = new THREE.Group();
      face.rotation.y = -Math.PI / 2;
      // LEDs na ordem 01..15 (esquerda → direita do piloto)
      const kids = [...root.children].sort((a, b) => a.name.localeCompare(b.name));
      for (const c of kids) face.add(c.clone(true));
      dress(face);
      // número 26 amarelo (itálico) sobre o emblema de carbono, entre os seletores
      const badge = (face.getObjectByName('EVO26_SW_Badge_26') ?? face.getObjectByName('EVO26_SW_Badge26')) as THREE.Mesh | undefined;
      if (badge) {
        badge.material = gloss;
        const cv = document.createElement('canvas'); cv.width = 128; cv.height = 68;
        const g = cv.getContext('2d')!;
        g.fillStyle = '#ffd700'; g.font = 'italic 900 62px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('26', 64, 37);
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
        const num = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.019), this.mat(new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false })));
        num.position.set(-0.0017, 0, 0); num.rotation.y = -Math.PI / 2;
        badge.add(num);
      }
      // borboletas ficam fora da junção: recuam ao trocar marcha (direita sobe, esquerda reduz)
      mergeByMaterial(face, (o) => /Paddle/.test(o.name));
      for (const k of ['L', 'R'] as const) {
        const pd = face.getObjectByName(`EVO26_SW_Paddle_Shift_${k}`);
        if (pd) this.paddles[k] = { o: pd, x0: pd.position.x, t: 0 };
      }
      this.steeringSpin.add(face);
      this.basicWheel.visible = false;
    }
    // demais peças: origem do Blender posta de modo que o volante dele caia no volante do carro
    const parts = new THREE.Group();
    parts.rotation.y = -Math.PI / 2;
    parts.position.set(0, 0.16, 0.09);
    // apoios de cabeça: a carroceria já tem os seus (evita peça duplicada)
    // as paredes laterais do script (EVO26_Cockpit_SideWall_L/R) sobem acima da borda do cockpit e
    // tampavam a visão: num fórmula a borda fica na altura do ombro, então ficam só nas renders
    // com as peças da foto, banco, cinto e painel de chaves vêm de lá
    const fromPhoto = /^EVO26_(Buckle_Pin|Harness_|Left_SwitchConsole|SwitchPanel_|SeatTub|Footbox|Pedal)/;
    const skip = (n: string) => n.startsWith('EVO26_Headrest') || n.startsWith('EVO26_Cockpit_SideWall') || (!!photo && fromPhoto.test(n));
    for (const c of src.children) if (c !== root && c.name !== 'EVO26_SteeringWheel_Root' && !skip(c.name)) parts.add(c.clone(true));
    dress(parts);
    mergeByMaterial(parts);
    const on = !this.helmet.visible;
    parts.visible = on;
    this.group.add(parts);
    this.cockpitParts = parts;
    this.buildCockpitTub(gloss, alcantara);
    if (photo) {
      const pp = new THREE.Group();
      for (const c of photo.children) pp.add(c.clone(true));
      // materiais próprios, calibrados pela foto: carbono escuro com trama visível (o brilhante das
      // peças pequenas espelhava o céu na borda grande), alcantara cinza-grafite, banco e cinto azul-marinho
      const orig = new Map<THREE.Mesh, string>();
      pp.traverse((o) => { if (o instanceof THREE.Mesh) orig.set(o, (o.material as THREE.Material).name); });
      dress(pp);
      const pw = { map: ct.map, normalMap: ct.normal, normalScale: new THREE.Vector2(0.55, 0.55) };
      const rim = this.interior(this.mat(new THREE.MeshPhysicalMaterial({ color: 0x50555e, ...pw, roughness: 0.4, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.22, envMapIntensity: 0.2 })));
      const pad = this.interior(this.mat(new THREE.MeshStandardMaterial({ color: 0x4a4d54, roughness: 1, envMapIntensity: 0.35 })));
      applyReal(pad, { name: 'suede', repeat: [4, 4], color: false, rough: true, normalScale: 1 });
      const seat = this.interior(this.mat(new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.95, envMapIntensity: 0.18 })));
      applyReal(seat, { name: 'fabric', repeat: [6, 6], color: false, normalScale: 0.8 });
      const web = this.interior(this.mat(new THREE.MeshStandardMaterial({ color: 0x1c2640, roughness: 0.75, envMapIntensity: 0.2 })));
      applyReal(web, { name: 'fabric', repeat: [14, 14], color: false, normalScale: 0.6 });
      const pick: Record<string, THREE.Material | null> = {
        Photo_Carbon_2x2_Gloss: rim, Photo_Alcantara: pad, Photo_SeatFabric: seat, Photo_Webbing: web, Photo_BodyNavy: this.paintMat,
      };
      for (const [o, n] of orig) {
        const m = pick[n]; if (m) o.material = m;
        // o fundo do cockpit fica na sombra das próprias paredes e virava um poço preto; a foto é
        // de estúdio, com banco e cinto legíveis: só a tampa externa recebe sombra (do halo)
        o.receiveShadow = n === 'Photo_BodyNavy';
      }
      const inside = new THREE.Group();
      const outside = new THREE.Group();
      const onlyInside = /^Photo_(Deck|Headrest|MirrorStalk)/;
      for (const o of orig.keys()) (onlyInside.test(o.name) ? inside : outside).attach(o);
      mergeByMaterial(inside);
      mergeByMaterial(outside);
      pp.clear();
      pp.add(outside, inside);
      this.group.add(pp);
      this.photoParts = pp;
      this.photoInside = inside;
      if (this.tub) this.tub.visible = false;
      this.setCockpit(on);
    }
  }

  /**
   * Interior do cockpit no formato exato do recorte da carroceria (tools/blender/evo26.py,
   * "cockpit_cut"): sem isto a abertura é só um furo na casca e, de dentro, as faces internas
   * não aparecem (vê-se a suspensão através da lateral). Paredes em carbono do assoalho até a
   * borda, assoalho, coaming acolchoado em volta da abertura e coluna de direção.
   */
  private buildCockpitTub(carbon: THREE.Material, pad: THREE.Material): void {
    const CUT: [number, number][] = [[0.56, 0.05], [0.48, 0.2], [0.1, 0.232], [-0.06, 0.2], [-0.12, 0.06]];
    const halfW = (z: number) => {
      for (let i = 0; i < CUT.length - 1; i++) {
        const [z0, w0] = CUT[i], [z1, w1] = CUT[i + 1];
        if (z <= z0 && z >= z1) { const t = (z0 - z) / (z0 - z1); const e = t * t * (3 - 2 * t); return w0 + (w1 - w0) * e; }
      }
      return 0.05;
    };
    const N = 28, Z0 = 0.555, Z1 = -0.115, TOP = 0.668, BOT = 0.2;
    const ring: THREE.Vector2[] = []; // (x, z) no sentido horário visto de cima
    for (let i = 0; i <= N; i++) { const z = Z0 + (Z1 - Z0) * (i / N); ring.push(new THREE.Vector2(-halfW(z) * 0.985, z)); }
    for (let i = N; i >= 0; i--) { const z = Z0 + (Z1 - Z0) * (i / N); ring.push(new THREE.Vector2(halfW(z) * 0.985, z)); }
    const pos: number[] = []; const uvs: number[] = []; const cols: number[] = [];
    // oclusão: o fundo do cockpit recebe pouca luz (escuro); a borda de cima, mais
    const ao = (y: number) => { const t = (y - BOT) / (TOP - BOT); return 0.3 + 0.7 * t * t; };
    let run = 0;
    const quad = (a: THREE.Vector2, b: THREE.Vector2) => {
      const ua = run * 1.9, ub = (run + a.distanceTo(b)) * 1.9; run += a.distanceTo(b);
      const vt = TOP * 1.9, vb = BOT * 1.9;
      pos.push(a.x, TOP, a.y, b.x, TOP, b.y, b.x, BOT, b.y, a.x, TOP, a.y, b.x, BOT, b.y, a.x, BOT, a.y);
      uvs.push(ua, vt, ub, vt, ub, vb, ua, vt, ub, vb, ua, vb);
      for (const y of [TOP, TOP, BOT, TOP, BOT, BOT]) { const c = ao(y); cols.push(c, c, c); }
    };
    for (let i = 0; i < ring.length; i++) quad(ring[i], ring[(i + 1) % ring.length]);
    const walls = new THREE.BufferGeometry();
    walls.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    walls.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    walls.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    walls.computeVertexNormals();
    const ct = carbonTextures();
    const wallMat = this.interior(this.mat(new THREE.MeshStandardMaterial({
      color: 0x5e6268, map: ct.map, normalMap: ct.normal, normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.5, metalness: 0, envMapIntensity: 0.22, vertexColors: true, side: THREE.DoubleSide,
    })));
    void carbon;
    const tub = new THREE.Group();
    const shell = new THREE.Group(); // paredes, assoalho e coaming (o cockpit da foto tem os seus)
    tub.add(shell);
    const wm = new THREE.Mesh(walls, wallMat); wm.receiveShadow = true; shell.add(wm);
    // assoalho
    const floorShape = new THREE.Shape(ring.map((v) => new THREE.Vector2(v.x, -v.y)));
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(floorShape), this.interior(this.mat(new THREE.MeshStandardMaterial({ color: 0x040405, roughness: 0.9, envMapIntensity: 0 }))));
    floor.rotation.x = -Math.PI / 2; floor.position.y = BOT; shell.add(floor);
    // coaming: borda acolchoada em volta da abertura
    const lip = new THREE.CatmullRomCurve3(ring.map((v) => new THREE.Vector3(v.x * 1.02, TOP, v.y)), true);
    shell.add(new THREE.Mesh(new THREE.TubeGeometry(lip, 120, 0.016, 8, true), pad));
    // coluna de direção: do cubo do volante até a antepara dianteira
    const a = new THREE.Vector3(0, 0.64, 0.47), b = new THREE.Vector3(0, 0.55, 0.72);
    const metal = this.interior(this.mat(new THREE.MeshStandardMaterial({ color: 0x6d7178, metalness: 0.85, roughness: 0.32, envMapIntensity: 0.35 })));
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, a.distanceTo(b), 16), metal);
    col.position.copy(a).add(b).multiplyScalar(0.5);
    col.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    tub.add(col);
    // junta universal e mancal na antepara, cubo de engate rápido atrás do volante
    const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 16), metal);
    joint.position.copy(a).lerp(b, 0.55); joint.quaternion.copy(col.quaternion); tub.add(joint);
    const bearing = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 20), pad);
    bearing.position.copy(b); bearing.quaternion.copy(col.quaternion); tub.add(bearing);
    // cabo de dados espiralado do volante até o painel (o volante tem tela, LEDs e botões)
    const dir = b.clone().sub(a).normalize();
    const side = new THREE.Vector3(1, 0, 0), up2 = new THREE.Vector3().crossVectors(dir, side).normalize();
    const coil: THREE.Vector3[] = [];
    const c0 = a.clone().add(new THREE.Vector3(0.02, 0.025, 0.02)), c1 = b.clone().add(new THREE.Vector3(0.03, 0.035, -0.01));
    for (let i = 0; i <= 160; i++) {
      const t = i / 160, ang = t * Math.PI * 2 * 11;
      coil.push(c0.clone().lerp(c1, t).addScaledVector(side, Math.cos(ang) * 0.009).addScaledVector(up2, Math.sin(ang) * 0.009));
    }
    const cable = this.interior(this.mat(new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.45, envMapIntensity: 0.2 })));
    tub.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 480, 0.0028, 6), cable));
    this.group.add(tub);
    this.tub = shell;
  }

  /** 0..1: temperatura dos discos (brilho laranja sob frenagem forte). */
  setBrakeGlow(heat: number): void {
    this.discMat.emissiveIntensity = Math.max(0, Math.min(1, heat)) * 3.5;
  }

  setBraking(on: boolean): void {
    this.rainLight.emissiveIntensity = on ? 6 : 2.2;
  }

  updateDisplay(d: WheelDisplay): void {
    // troca de marcha: a borboleta do lado recua ~4 mm e volta em ~120 ms (mola)
    if (d.gear !== this.lastGear) {
      const a = parseInt(this.lastGear, 10), b = parseInt(d.gear, 10);
      if (this.lastGear && !Number.isNaN(a) && !Number.isNaN(b)) { const p = this.paddles[b > a ? 'R' : 'L']; if (p) p.t = performance.now(); }
      this.lastGear = d.gear;
    }
    for (const p of Object.values(this.paddles)) {
      const e = (performance.now() - p.t) / 120;
      p.o.position.x = p.x0 - (e < 1 ? 0.004 * Math.sin(Math.PI * Math.min(1, e * 1.6)) * (1 - e) : 0);
    }
    // LEDs físicos do volante do Blender: acendem com o rpm; no corte, todos piscam
    const n = this.cockpitLeds.length;
    const flash = d.rpmFrac > 0.97 && Math.floor(performance.now() / 90) % 2 === 0;
    for (let i = 0; i < n; i++) {
      const lit = d.rpmFrac > 0.97 ? flash : d.rpmFrac * n > i + 0.5;
      this.cockpitLeds[i].mat.color.copy(lit ? this.cockpitLeds[i].on : this.cockpitLeds[i].off ?? DARK_LED);
    }
    if (n) { this.drawOled(d); return; }
    const c = this.screenCtx; const w = 512; const h = 310;
    c.save(); c.scale(2, 310 / 144);
    c.fillStyle = '#05070a'; c.fillRect(0, 0, w, h);
    // barra de rpm
    const leds = 16;
    for (let i = 0; i < leds; i++) {
      const on = d.rpmFrac * leds > i;
      const col = i < 6 ? '#22d36b' : i < 11 ? '#ff2a2a' : '#5aa0ff';
      c.fillStyle = on ? col : '#1b1f25';
      c.fillRect(8 + i * 15, 6, 12, 10);
    }
    c.strokeStyle = '#2c333d'; c.lineWidth = 2;
    c.strokeRect(84, 24, 88, 84);
    c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 76px Arial';
    c.fillText(d.gear, 128, 70);
    c.textAlign = 'left'; c.font = 'bold 22px Arial'; c.fillStyle = '#e8eaed';
    c.fillText(String(Math.round(d.speed)), 10, 46);
    c.font = 'bold 11px Arial'; c.fillStyle = '#7d8794'; c.fillText('KM/H', 10, 64);
    c.fillText('TRQ', 10, 86); c.fillStyle = '#22d36b'; c.fillText('PSH', 10, 100);
    c.textAlign = 'right'; c.fillStyle = '#e8eaed'; c.font = 'bold 16px Arial';
    c.fillText(d.delta, 248, 46);
    c.font = 'bold 11px Arial'; c.fillStyle = '#7d8794'; c.fillText('DELTA', 248, 64);
    c.fillStyle = '#5aa0ff'; c.font = 'bold 13px Arial'; c.fillText('ERS 76%', 248, 92);
    c.textAlign = 'center'; c.fillStyle = '#e8eaed'; c.font = 'bold 18px Arial';
    c.fillText(d.lapTime, 128, 126);
    c.restore();
    this.screenTex.needsUpdate = true;
  }

  /** Tela OLED do volante do Blender (512×310): RPM, marcha, velocidade, volta, DRS, BIAS e status. */
  private oledKey = '';
  private drawOled(d: WheelDisplay): void {
    // só redesenha (e manda a textura de novo para a placa) quando algo visível mudou
    const key = [d.gear, Math.round(d.speed), Math.floor(d.rpmFrac * 32), Math.round(d.rpm ?? 0), d.lap, d.lapTime, d.delta, d.drs, Math.round(d.brakeC ?? 0), Math.round(d.tyreC ?? 0), Math.round((d.tyreLife ?? 1) * 50), Math.round((d.fuel ?? 1) * 50), d.parts ? Object.values(d.parts).map((v) => Math.round(v * 20)).join(',') : '', d.status ?? '', d.rpmFrac > 0.97 ? Math.floor(performance.now() / 90) % 2 : 2].join('|');
    if (key === this.oledKey) return;
    this.oledKey = key;
    const c = this.screenCtx; const w = 512; const h = 310;
    c.fillStyle = '#04060a'; c.fillRect(0, 0, w, h);
    // barra de rpm contínua no topo
    const segs = 32;
    for (let i = 0; i < segs; i++) {
      c.fillStyle = d.rpmFrac * segs > i ? (i < 14 ? '#1fd65f' : i < 24 ? '#f4b400' : '#ff3b30') : '#151a21';
      c.fillRect(14 + i * 15.3, 12, 12, 16);
    }
    c.strokeStyle = '#2a323d'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(170, 44); c.lineTo(170, 222); c.moveTo(342, 44); c.lineTo(342, 222); c.moveTo(10, 228); c.lineTo(502, 228); c.stroke();
    c.textBaseline = 'middle';
    // RPM
    c.textAlign = 'left'; c.fillStyle = '#7f8a98'; c.font = 'bold 20px Arial'; c.fillText('RPM', 18, 60);
    c.fillStyle = '#f2f4f7'; c.font = '900 44px Arial';
    c.fillText(Math.round(d.rpm ?? 4000 + d.rpmFrac * 8000).toLocaleString('en-US'), 16, 106);
    c.fillStyle = '#7f8a98'; c.font = 'bold 20px Arial'; c.fillText('DRS:', 18, 168);
    c.fillStyle = d.drs ? '#1fd65f' : '#e8eaed'; c.fillText(d.drs ? 'OPEN' : 'OFF', 72, 168);
    // marcha
    c.textAlign = 'center'; c.fillStyle = '#7f8a98'; c.font = 'bold 20px Arial'; c.fillText('GEAR', 256, 60);
    c.fillStyle = '#ffffff'; c.font = '900 150px Arial'; c.fillText(d.gear, 256, 150);
    // velocidade e volta
    c.textAlign = 'right'; c.fillStyle = '#7f8a98'; c.font = 'bold 20px Arial'; c.fillText('SPEED', 494, 60);
    c.fillStyle = '#f2f4f7'; c.font = '900 52px Arial'; c.fillText(String(Math.round(d.speed)), 494, 106);
    c.fillStyle = '#7f8a98'; c.font = 'bold 16px Arial'; c.fillText('KM/H', 494, 136);
    c.fillStyle = '#e8eaed'; c.font = 'bold 20px Arial'; c.fillText(`LAP: ${d.lap ?? '--'}`, 494, 168);
    c.fillStyle = d.delta.startsWith('-') ? '#1fd65f' : '#e8eaed'; c.fillText(d.delta, 494, 200);
    c.textAlign = 'left'; c.fillStyle = '#e8eaed'; c.fillText(d.lapTime, 18, 200);
    // rodapé: status (READY / AUTO PIT PILOT / LIMP), barras de pneu, combustível e integridade das peças
    const st = d.status ?? 'READY';
    c.font = 'bold 20px Arial'; c.fillStyle = '#e8eaed'; c.fillText('STATUS', 18, 248);
    c.fillStyle = st === 'READY' ? '#1fd65f' : st === 'LIMP' ? '#ff3b30' : '#ffd400'; c.fillText(st, 104, 248);
    const bar = (x: number, y: number, w: number, label: string, v: number) => {
      const col = v > 0.6 ? '#1fd65f' : v > 0.3 ? '#f4b400' : '#ff3b30';
      c.font = 'bold 14px Arial'; c.fillStyle = '#7f8a98'; c.textAlign = 'left'; c.fillText(label, x, y);
      c.fillStyle = '#151a21'; c.fillRect(x, y + 9, w, 9);
      c.fillStyle = col; c.fillRect(x, y + 9, w * Math.max(0, Math.min(1, v)), 9);
    };
    if (d.tyreLife !== undefined) bar(18, 276, 76, `TYRE ${Math.round(d.tyreLife * 100)}`, d.tyreLife);
    if (d.fuel !== undefined) bar(104, 276, 76, `FUEL ${Math.round(d.fuel * 100)}`, d.fuel);
    if (d.parts) { const p = d.parts; bar(196, 276, 42, 'WING', p.wing); bar(246, 276, 42, 'SUSP', p.susp); bar(296, 276, 42, 'FLR', p.floor); bar(346, 276, 34, 'PU', p.pu); }
    // temperaturas: pneu (azul frio, verde na janela, vermelho quente) e freio (laranja acima de 900 °C)
    c.textAlign = 'right';
    if (d.tyreC !== undefined && d.brakeC !== undefined) {
      const ty = Math.round(d.tyreC), br = Math.round(d.brakeC);
      c.font = 'bold 20px Arial';
      c.fillStyle = ty < 75 ? '#4aa3ff' : ty > 120 ? '#ff3b30' : '#1fd65f'; c.fillText(`TYR ${ty}°`, 494, 262);
      c.fillStyle = br > 950 ? '#ff3b30' : br > 800 ? '#ff9500' : br < 250 ? '#4aa3ff' : '#e8eaed'; c.fillText(`BRK ${br}°`, 494, 292);
    } else { c.fillStyle = '#e8eaed'; c.fillText('BIAS 54.2%', 494, 262); }
    this.screenTex.needsUpdate = true;
  }

  /** Só o que precisa ser liberado depois (materiais, tela, pneus), sem segurar a malha na memória. */
  disposer(): () => void {
    const mats = [...this.materials], screen = this.screenTex, skin = this.tyreSkin;
    return () => { for (const m of mats) { const mp = (m as THREE.MeshStandardMaterial).map; if (mp && !mp.userData.shared) mp.dispose(); m.dispose(); } screen.dispose(); skin.dispose(); };
  }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.shared) o.geometry.dispose(); });
    for (const m of this.materials) { const mp = (m as THREE.MeshStandardMaterial).map; if (mp && !mp.userData.shared) mp.dispose(); m.dispose(); }
    this.screenTex.dispose();
    this.tyreSkin.dispose();
  }
}

/**
 * Versão leve para os bots: mesma carroceria, mas mesclada em ~1 malha por material
 * (sem volante/cockpit animado). Reduz ~100 draw calls por carro para ~10.
 */
/** Geometria mesclada por material, igual para todos os rivais (só a pintura muda): montada uma vez por nível. */
const bakedGeo = new Map<string, THREE.BufferGeometry[]>();
const bakedRanges = new Map<string, BakedRange[]>();
const bakedShadow = new Map<string, THREE.BufferGeometry>();
/** Camada só da câmera da sombra do sol: silhuetas que fazem sombra sem aparecer na tela. */
export const SHADOW_PROXY_LAYER = 5;
const shadowProxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/**
 * Versão leve para os bots: mesma carroceria, mesclada em ~1 malha por material (sem volante
 * animado). `lod` usa o modelo simplificado (longe da câmera). A geometria é compartilhada
 * entre todos os carros; cada um só cria seus materiais.
 */
export function bakedCar(look: CarLook, shadows: boolean, lod = true, tyre: Compound = 'mid', noDriver = false): { group: THREE.Group; tyres: TyreSkin; dispose: () => void; damage: BakedDamageLook } {
  const full = new CarModel(look, { lod, tyre });
  if (noDriver) full.setDriverVisible(false); // carro vazio: o vencedor sobe nele
  full.group.updateMatrixWorld(true);
  const hidden = (o: THREE.Object3D): boolean => { for (let p: THREE.Object3D | null = o; p && p !== full.group; p = p.parent) if (!p.visible) return true; return false; };
  const skip = new Set<THREE.Object3D>();
  full.group.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) skip.add(o); });
  const meshes: THREE.Mesh[] = [];
  full.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || skip.has(o) || o.userData.dmgEmpty) return;
    if (noDriver && hidden(o)) return;
    let p: THREE.Object3D | null = o; let inWheel = false;
    while (p) { if (p.position.z === 0.6 && p.position.y === 0.67) inWheel = true; p = p.parent; } // volante
    if (!inWheel) meshes.push(o);
  });
  // pedaços (geometria, material): malhas com vários materiais (pneu: banda + flanco) viram uma por grupo
  type Piece = { geo: THREE.BufferGeometry; mat: THREE.Material; m: THREE.Matrix4; src: THREE.Object3D };
  const pieces: Piece[] = [];
  for (const o of meshes) {
    if (Array.isArray(o.material)) {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
      for (const gr of g.groups) {
        const sub = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'uv']) {
          const a = g.attributes[name]; if (!a) continue;
          sub.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize), a.itemSize));
        }
        pieces.push({ geo: sub, mat: o.material[gr.materialIndex ?? 0], m: o.matrixWorld, src: o });
      }
    } else pieces.push({ geo: o.geometry, mat: o.material as THREE.Material, m: o.matrixWorld, src: o });
  }
  // materiais iguais (cópias com a mesma cor/mapas/shader) viram um só: cada material é uma chamada
  // de desenho por carro; eram ~34 por rival
  const tex = (t: THREE.Texture | null | undefined) => t?.source.uuid ?? '';
  const sig = (m: THREE.Material): string => {
    const s = m as THREE.MeshStandardMaterial;
    return [m.type, s.color?.getHexString(), tex(s.map), tex(s.normalMap), tex(s.roughnessMap), s.roughness, s.metalness, s.emissive?.getHexString(), s.emissiveIntensity,
      s.envMapIntensity, m.transparent, m.opacity, m.side, m.customProgramCacheKey(), String(m.onBeforeCompile), m.name,
      (m as THREE.MeshPhysicalMaterial).clearcoat ?? ''].join('|');
  };
  const canon = new Map<string, THREE.Material>();
  for (const p of pieces) { const k = sig(p.mat); const c = canon.get(k); if (c) p.mat = c; else canon.set(k, p.mat); }
  if (lod) {
    // longe da câmera: botões e peças minúsculas do cockpit (< 120 vértices por material) não aparecem
    const verts = new Map<THREE.Material, number>();
    for (const p of pieces) verts.set(p.mat, (verts.get(p.mat) ?? 0) + p.geo.attributes.position.count);
    for (let i = pieces.length - 1; i >= 0; i--) if ((verts.get(pieces[i].mat) ?? 0) < 120 && !partOf(pieces[i].src, full.group)) pieces.splice(i, 1);
  }
  // materiais na ordem em que aparecem (a mesma em todo carro)
  const order: THREE.Material[] = [];
  for (const p of pieces) if (!order.includes(p.mat)) order.push(p.mat);
  // agrupamento das peças por material entra na chave (equipes com cores diferentes podem juntar diferente)
  let fp = 0; for (const p of pieces) fp = (Math.imul(fp, 31) + order.indexOf(p.mat) + 1) | 0;
  const key = (lod ? 'lod' : 'full') + (noDriver ? ':nd' : '') + ':' + full.glbKey + ':' + order.length + ':' + pieces.length + ':' + fp + ':' + (look.sponsor ?? '');
  let geos = bakedGeo.get(key);
  if (!geos) {
    const ranges: BakedRange[] = [];
    geos = order.map((m, mi) => {
      let at = 0;
      const mine = pieces.filter((p) => p.mat === m);
      const withUv = mine.some((p) => !!p.geo.attributes.uv);
      const list = mine.map((p) => {
        const o = p.src;
        // malha indexada (antes ia para "sopa de triângulos": 3× a memória, ~270 MB nos 22 carros)
        const g = p.geo.clone().applyMatrix4(p.m);
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        g.morphAttributes = {};
        if (withUv && !g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        if (!g.index) { const c = g.attributes.position.count; const ix = c > 65535 ? new Uint32Array(c) : new Uint16Array(c); for (let k = 0; k < c; k++) ix[k] = k; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
        // faixa de vértices de cada peça danificável dentro da malha mesclada
        const part = partOf(o, full.group); const n = g.attributes.position.count;
        if (part) ranges.push({ mesh: mi, part, start: at, count: n });
        at += n;
        return g;
      });
      const merged = mergeGeometries(list, false) ?? new THREE.BufferGeometry();
      list.forEach((g) => g.dispose());
      merged.computeBoundingSphere();
      return merged;
    });
    bakedGeo.set(key, geos);
    bakedRanges.set(key, ranges);
  }
  const group = new THREE.Group();
  const cheap: THREE.Material[] = [];
  const lite = (m: THREE.Material): THREE.Material => {
    // rivais: PBR padrão (sem verniz/sheen), bem mais barato por pixel
    if (!(m instanceof THREE.MeshPhysicalMaterial)) return m;
    const c = new THREE.MeshStandardMaterial({ color: m.color, map: m.map, normalMap: m.normalMap, normalScale: m.normalScale, metalness: m.metalness, roughness: m.map ? m.roughness : Math.max(0.2, m.roughness - 0.08), envMapIntensity: m.envMapIntensity, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity });
    // pintura e marcas da equipe seguem no rival (geometria já assada no referencial do carro: uRest = identidade)
    if (m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) { c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; }
    cheap.push(c); return c;
  };
  const merged: THREE.Mesh[] = [];
  order.forEach((m0, i) => {
    const mesh = new THREE.Mesh(geos![i], lite(m0));
    mesh.castShadow = false; mesh.receiveShadow = false;
    group.add(mesh); merged.push(mesh);
  });
  // sombra: uma silhueta só (todas as peças numa malha, só posição), na camada que apenas a câmera
  // da sombra enxerga. Antes cada material do rival era uma chamada a mais no passe de sombra
  // (~34 por carro, ~500 por quadro na largada)
  let sil = bakedShadow.get(key);
  if (!sil) {
    sil = mergeGeometries(geos.map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', g.attributes.position); c.setIndex(g.index); return c; }), false) ?? new THREE.BufferGeometry();
    sil.computeBoundingSphere(); bakedShadow.set(key, sil);
  }
  const proxy = new THREE.Mesh(sil, shadowProxyMat);
  proxy.castShadow = shadows; proxy.receiveShadow = false; proxy.userData.shadowProxy = true; proxy.userData.shared = true;
  proxy.layers.set(SHADOW_PROXY_LAYER);
  group.add(proxy);
  const damage = new BakedDamageLook(merged, bakedRanges.get(key) ?? []);
  full.group.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.shared) o.geometry.dispose(); });
  const freeFull = full.disposer(); // o carro completo usado para montar não fica preso na memória
  return { group, damage, tyres: full.tyreSkin, dispose: () => { damage.dispose(); cheap.forEach((c) => c.dispose()); freeFull(); } };
}
