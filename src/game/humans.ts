/**
 * Pilotos e mecânicos humanos com esqueleto e animações (tools/blender/humans → public/models/humans).
 *
 * Um único humans.glb traz o esqueleto (53 ossos + 3 ossos de objetos), o corpo com macacão e rosto
 * (morphs: piscar, sorrir, gritar, sobrancelhas e traços de rosto), olhos, dois cortes de cabelo,
 * capacete, boné, troféu, garrafa e os clipes. As cores da equipe entram no shader por máscara
 * (body_mask: R = cor principal, G = destaque, B = painel escuro, A = tecido), então todos os
 * personagens dividem a mesma geometria e as mesmas texturas.
 *
 * Vida: além dos clipes, cada personagem pisca sozinho, mexe a boca quando conversa, sorri e grita
 * nas comemorações, e o cabelo só aparece quando o capacete sai da cabeça.
 */
import * as THREE from 'three';
import { fitForDevice, IS_MOBILE } from './realAssets';
import { loadKtx2 } from './ktx2';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export type HumanClip =
  | 'idle' | 'idle_helmet' | 'talk' | 'helmet_on' | 'helmet_off' | 'climb_in' | 'climb_out' | 'seated'
  | 'celebrate' | 'wave' | 'anthem' | 'trophy' | 'spray' | 'mech_idle' | 'mech_kneel' | 'mech_clap'
  | 'mech_gun' | 'mech_tyre_off' | 'mech_tyre_on' | 'mech_jack' | 'mech_stab' | 'mech_signal';

export interface HumanLook {
  suit: string;
  accent: string;
  /** Painel escuro do macacão (padrão quase preto). */
  dark?: string;
  helmet?: string;
  helmetAccent?: string;
  kind?: 'driver' | 'mech';
  /** Semente do rosto (traços, tom de pele, cabelo); o mesmo número dá sempre a mesma pessoa. */
  seed?: number;
}

interface Bank {
  gltf: GLTF;
  clips: Map<string, THREE.AnimationClip>;
  tex: Record<string, THREE.Texture>;
  /** Posição de repouso do capacete no referencial do osso da cabeça (para saber se está na cabeça). */
  helmetOnHead: THREE.Vector3;
  bottleTip: THREE.Vector3;
}

let bank: Bank | null = null;
let pending: Promise<Bank | null> | null = null;
let draco: DRACOLoader | null = null;

const BASE = './models/humans/';

const KTX2_HUMANS = new Set(['body_albedo', 'body_albedo_mech', 'body_normal', 'body_mask', 'body_mask_mech']);
function loadTex(loader: THREE.TextureLoader, name: string, srgb: boolean): Promise<THREE.Texture> {
  const base = name.replace(/\.[a-z]+$/, '');
  // celular: versão KTX2 (comprimida na placa de vídeo); se faltar, a WebP original
  const load = (): Promise<THREE.Texture> => loader.loadAsync(BASE + name);
  return (IS_MOBILE && KTX2_HUMANS.has(base) ? loadKtx2(`models/humans/${base}`, srgb).catch(load) : load()).then((t) => {
    t.flipY = false; // UV do glTF
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    return fitForDevice(t);
  });
}

export function loadHumans(): Promise<Bank | null> {
  if (bank) return Promise.resolve(bank);
  if (!pending) {
    if (!draco) { draco = new DRACOLoader(); draco.setDecoderPath('./draco/'); }
    const gl = new GLTFLoader(); gl.setDRACOLoader(draco);
    const tl = new THREE.TextureLoader();
    const names: [string, string, boolean][] = [
      ['albedo', 'body_albedo.webp', true], ['albedoMech', 'body_albedo_mech.webp', true], ['mask', 'body_mask.webp', false],
      ['maskMech', 'body_mask_mech.webp', false], ['normal', 'body_normal.webp', false], ['iris', 'iris.webp', true], ['hair', 'hair.webp', true],
    ];
    pending = Promise.all([gl.loadAsync(BASE + 'humans.glb'), ...names.map(([, f, s]) => loadTex(tl, f, s))])
      .then(([gltf, ...texs]) => {
        const tex: Record<string, THREE.Texture> = {};
        names.forEach(([k], i) => { tex[k] = texs[i] as THREE.Texture; });
        const clips = new Map<string, THREE.AnimationClip>();
        for (const c of (gltf as GLTF).animations) clips.set(c.name, c);
        const g = gltf as GLTF;
        g.scene.updateMatrixWorld(true);
        // capacete na cabeça em repouso: posição do osso do capacete no referencial da cabeça
        const head = g.scene.getObjectByName('head')!;
        const helm = g.scene.getObjectByName('helmet')!;
        const helmetOnHead = head.worldToLocal(helm.getWorldPosition(new THREE.Vector3()));
        const bottle = g.scene.getObjectByName('bottle')!;
        const bottleTip = bottle.worldToLocal(new THREE.Vector3(0, 0.35, 0));
        return (bank = { gltf: g, clips, tex, helmetOnHead, bottleTip });
      })
      .catch((e) => { console.warn('humans.glb indisponível', e); return null; });
  }
  return pending;
}

export function humansReady(): boolean { return bank !== null; }

// ------------------------------------------------------------------ materiais
const SKIN_TONES = [new THREE.Color(1.06, 1.02, 0.98), new THREE.Color(1, 1, 1), new THREE.Color(0.86, 0.76, 0.66), new THREE.Color(0.66, 0.52, 0.42), new THREE.Color(0.44, 0.33, 0.26)];
const HAIR_COLORS = ['#1a120c', '#2b1d12', '#3d2a18', '#0d0b0a', '#5a3d22', '#6b5135'];

function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function bodyMaterial(b: Bank, look: HumanLook, skin: THREE.Color): THREE.MeshStandardMaterial {
  const mech = look.kind === 'mech';
  const m = new THREE.MeshStandardMaterial({ map: mech ? b.tex.albedoMech : b.tex.albedo, normalMap: b.tex.normal, roughness: 0.8 });
  m.normalScale.set(1, -1); // normal map do Blender (OpenGL) com UV do glTF
  const u = {
    uMask: { value: mech ? b.tex.maskMech : b.tex.mask },
    uPrim: { value: new THREE.Color(look.suit) },
    uAcc: { value: new THREE.Color(look.accent) },
    uDark: { value: new THREE.Color(look.dark ?? '#16171b') },
    uSkin: { value: skin },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uMask; uniform vec3 uPrim; uniform vec3 uAcc; uniform vec3 uDark; uniform vec3 uSkin; vec4 gMask;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
gMask = texture2D(uMask, vMapUv);
{
  float rest = max(0.0, 1.0 - gMask.r - gMask.g - gMask.b);
  vec3 cloth = diffuseColor.rgb * (gMask.r * uPrim + gMask.g * uAcc + gMask.b * uDark + rest * vec3(0.8));
  diffuseColor.rgb = mix(diffuseColor.rgb * uSkin, cloth, gMask.a);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(0.48, 0.86, gMask.a);`);
  };
  m.customProgramCacheKey = () => 'human-body';
  return m;
}

/** Capacete e boné: cor por máscara de vértice (R = cor, G = destaque, B = preto). */
function maskedMaterial(base: string, accent: string, physical: boolean): THREE.MeshStandardMaterial {
  const m = physical
    ? new THREE.MeshPhysicalMaterial({ roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05, vertexColors: true })
    : new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true });
  const u = { uA: { value: new THREE.Color(base) }, uB: { value: new THREE.Color(accent) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uA; uniform vec3 uB;')
      .replace('#include <color_fragment>', `diffuseColor.rgb = vColor.r * uA + vColor.g * uB + vColor.b * vec3(0.012);`);
  };
  m.customProgramCacheKey = () => (physical ? 'human-helmet' : 'human-cap');
  return m;
}

// ------------------------------------------------------------------ personagem
const FACE_CLIPS: Partial<Record<HumanClip, { smile?: number; shout?: number; brows?: number; talk?: boolean }>> = {
  talk: { talk: true, smile: 0.15 },
  celebrate: { shout: 0.85, brows: 0.6 },
  wave: { smile: 0.65, brows: 0.2 },
  trophy: { smile: 0.5, shout: 0.35, brows: 0.4 },
  spray: { smile: 0.7, shout: 0.25 },
  anthem: { smile: 0.1 },
  mech_clap: { smile: 0.4, shout: 0.2 },
  helmet_off: { smile: 0.3 },
};

export class Human {
  readonly group = new THREE.Group();
  readonly mixer: THREE.AnimationMixer;
  readonly kind: 'driver' | 'mech';
  private readonly root: THREE.Object3D;
  private readonly body: THREE.SkinnedMesh;
  private readonly hair: THREE.Object3D[] = [];
  private readonly bodyParts = new Set<THREE.Object3D>();
  private readonly lodParts = new Set<THREE.Object3D>();
  private readonly helmetParts: THREE.Object3D[] = [];
  private readonly cap: THREE.Object3D | null;
  private readonly trophy: THREE.Object3D[] = [];
  private readonly bottle: THREE.Object3D[] = [];
  private readonly headBone: THREE.Bone;
  private readonly helmetBone: THREE.Bone;
  readonly bottleBone: THREE.Bone;
  private readonly own: { dispose: () => void }[] = [];
  private readonly morph: Record<string, number>;
  private current: THREE.AnimationAction | null = null;
  private clipName: HumanClip | null = null;
  private blinkT = 1 + Math.random() * 3;
  private blinkPhase = -1;
  private t = 0;
  private faceNow = { smile: 0, shout: 0, brows: 0 };
  private onFinish: (() => void) | null = null;
  private readonly tmp = new THREE.Vector3();
  helmetVisible = true;
  private near = true;
  private readonly small: THREE.Object3D[] = [];

  constructor(private readonly b: Bank, look: HumanLook) {
    this.kind = look.kind ?? 'driver';
    const r = rng(look.seed ?? 1);
    this.root = cloneSkinned(b.gltf.scene);
    this.group.add(this.root);
    const tone = SKIN_TONES[Math.min(SKIN_TONES.length - 1, Math.floor(r() * r() * SKIN_TONES.length * 1.6))].clone();
    const bodyMat = bodyMaterial(b, look, tone);
    const hairStyle = r() < 0.55 ? 0 : 1;
    const hairCol = new THREE.Color(HAIR_COLORS[Math.floor(r() * HAIR_COLORS.length)]);
    const hairMat = new THREE.MeshStandardMaterial({ map: b.tex.hair, color: hairCol.multiplyScalar(1.9), alphaTest: 0.4, roughness: 0.55, side: THREE.DoubleSide });
    const eyeMat = new THREE.MeshPhysicalMaterial({ map: b.tex.iris, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02 });
    const teeth = new THREE.MeshStandardMaterial({ color: 0xd8d0c0, roughness: 0.4 });
    const helmetMat = maskedMaterial(look.helmet ?? look.accent, look.helmetAccent ?? look.suit, true);
    const capMat = maskedMaterial(look.suit, look.accent, false);
    const visor = new THREE.MeshPhysicalMaterial({ color: 0x07090c, metalness: 0.6, roughness: 0.04, clearcoat: 1, iridescence: 0.7, iridescenceIOR: 1.6 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.35, metalness: 0.3 });
    this.own.push(bodyMat, hairMat, eyeMat, teeth, helmetMat, capMat, visor, carbon);

    let body: THREE.SkinnedMesh | null = null;
    const found: { cap: THREE.Object3D | null } = { cap: null };
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // a animação leva o corpo para longe da caixa de repouso (subir no carro)
      mesh.castShadow = true; mesh.receiveShadow = true;
      const re = /^(BodyLOD|Body|Hair\d|Helmet|Cap|Trophy|Bottle|Eyes)/;
      const top = re.test(o.name) ? o : (o.parent ?? o);
      const name = top.name;
      const swap = (mat: THREE.Material | THREE.Material[]) => {
        const one = (m: THREE.Material) => {
          switch (m.name) {
            case 'body': return bodyMat;
            case 'teeth': return teeth;
            case 'eye': return eyeMat;
            case 'hair': return hairMat;
            case 'helmet': return helmetMat;
            case 'visor': return visor;
            case 'carbon': return carbon;
            case 'cap': return capMat;
            default: return m;
          }
        };
        return Array.isArray(mat) ? mat.map(one) : one(mat);
      };
      mesh.material = swap(mesh.material);
      if (name.startsWith('BodyLOD')) this.lodParts.add(top);
      else if (name.startsWith('Body')) { this.bodyParts.add(top); if (mesh.material === bodyMat) body = mesh as THREE.SkinnedMesh; }
      else if (name.startsWith('Eyes')) this.small.push(top);
      else if (name.startsWith('Hair')) { this.hair.push(top); top.visible = name === `Hair${hairStyle}`; top.userData.mine = top.visible; }
      else if (name.startsWith('Helmet')) this.helmetParts.push(top);
      else if (name.startsWith('Cap')) found.cap = top;
      else if (name.startsWith('Trophy')) this.trophy.push(o);
      else if (name.startsWith('Bottle')) this.bottle.push(o);
    });
    this.body = body!; this.cap = found.cap;
    for (const o of this.lodParts) o.visible = false;
    for (const o of [...this.trophy, ...this.bottle]) o.visible = false;
    if (this.kind === 'mech') { for (const h of this.helmetParts) h.visible = false; this.helmetVisible = false; }
    else if (this.cap) this.cap.visible = false;
    this.hair = this.hair.filter((h) => h.userData.mine);
    this.headBone = this.root.getObjectByName('head') as THREE.Bone;
    this.helmetBone = this.root.getObjectByName('helmet') as THREE.Bone;
    this.bottleBone = this.root.getObjectByName('bottle') as THREE.Bone;
    this.morph = this.body.morphTargetDictionary ? { ...this.body.morphTargetDictionary } : {};
    // traços do rosto: mistura de origens (sempre a mesma pessoa para a mesma semente)
    const inf = this.body.morphTargetInfluences;
    if (inf) {
      const a = r(); const k = r();
      if (this.morph.african !== undefined) inf[this.morph.african] = a < 0.22 ? 0.4 + k * 0.6 : a < 0.35 ? k * 0.3 : 0;
      if (this.morph.asian !== undefined) inf[this.morph.asian] = a > 0.82 ? 0.45 + k * 0.55 : a > 0.7 ? k * 0.3 : 0;
      if (this.morph.african !== undefined && inf[this.morph.african] > 0.3) hairMat.color.set('#0d0b0a').multiplyScalar(1.9);
      // olhos e cabelo seguem o formato da cabeça
      for (const top of [...this.small, ...this.hair, ...this.helmetParts, ...(this.cap ? [this.cap] : [])]) top.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.morphTargetDictionary || !m.morphTargetInfluences) return;
        for (const key of ['african', 'asian']) {
          const i = m.morphTargetDictionary[key]; const j = this.morph[key];
          if (i !== undefined && j !== undefined) m.morphTargetInfluences[i] = inf[j];
        }
      });
    }
    this.mixer = new THREE.AnimationMixer(this.root);
    this.mixer.addEventListener('finished', () => { const f = this.onFinish; this.onFinish = null; f?.(); });
  }

  /** Toca um clipe com transição suave. once = para no último quadro e chama then(). */
  play(name: HumanClip, opts: { fade?: number; once?: boolean; then?: () => void; speed?: number; reverse?: boolean; at?: number } = {}): void {
    const clip = this.b.clips.get(name);
    if (!clip) return;
    const a = this.mixer.clipAction(clip);
    const once = opts.once ?? !(['idle', 'idle_helmet', 'talk', 'seated', 'celebrate', 'wave', 'anthem', 'trophy', 'mech_idle', 'mech_kneel', 'mech_clap', 'mech_stab'] as string[]).includes(name);
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.timeScale = (opts.speed ?? 1) * (opts.reverse ? -1 : 1);
    a.time = opts.reverse ? clip.duration : (opts.at ?? (once ? 0 : Math.random() * clip.duration));
    const fade = opts.fade ?? 0.35;
    if (this.current && this.current !== a) { a.enabled = true; a.crossFadeFrom(this.current, fade, false); }
    a.play();
    this.current = a; this.clipName = name; this.onFinish = opts.then ?? null;
    for (const o of this.trophy) o.visible = name === 'trophy';
    for (const o of this.bottle) o.visible = name === 'spray';
  }

  get clip(): HumanClip | null { return this.clipName; }

  /** Tem o clipe no arquivo (modelos antigos não têm os do pit stop)? */
  has(name: HumanClip): boolean { return this.b.clips.has(name); }

  /**
   * Clipe "de trilho": parado (timeScale 0), no tempo `time` (s do clipe). Quem chama posiciona o
   * tempo a cada quadro pelo cronômetro (pit stop), então o movimento acompanha o relógio do jogo.
   */
  scrub(name: HumanClip, time: number, fade = 0.12): void {
    const clip = this.b.clips.get(name);
    if (!clip) return;
    const a = this.mixer.clipAction(clip);
    if (this.current !== a) {
      a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = 0;
      if (this.current) { a.enabled = true; a.crossFadeFrom(this.current, fade, false); }
      a.play();
      this.current = a; this.clipName = name; this.onFinish = null;
      for (const o of [...this.trophy, ...this.bottle]) o.visible = false;
    }
    a.time = Math.max(0, Math.min(clip.duration - 1e-3, time));
  }

  /** Osso pelo nome (mão, para segurar a pistola ou o pneu). */
  bone(name: string): THREE.Object3D | undefined { return this.root.getObjectByName(name) ?? undefined; }

  /** Mostra/esconde o capacete (no pódio o piloto já está sem ele). */
  setHelmet(visible: boolean): void {
    this.helmetVisible = visible && this.kind === 'driver';
    for (const h of this.helmetParts) h.visible = this.helmetVisible;
  }

  /** Ponta da garrafa (mundo), para as partículas do espumante. */
  bottleTip(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.b.bottleTip).applyMatrix4(this.bottleBone.matrixWorld);
  }

  /** LOD: corpo leve de longe (sem rosto animado). */
  setDetail(near: boolean): void {
    if (!this.lodParts.size) return;
    if (near === this.near) return;
    this.near = near;
    for (const o of this.bodyParts) o.visible = near;
    for (const o of this.lodParts) o.visible = !near;
    for (const o of this.small) o.visible = near; // olhos: de longe não aparecem
  }

  update(dt: number): void {
    this.t += dt;
    this.mixer.update(dt);
    // cabelo só fora do capacete: compara o osso do capacete com a posição dele na cabeça
    this.root.updateMatrixWorld(true);
    if (this.kind === 'driver') {
      const onHead = this.tmp.copy(this.b.helmetOnHead).applyMatrix4(this.headBone.matrixWorld)
        .distanceTo(this.helmetBone.getWorldPosition(new THREE.Vector3())) < 0.06;
      const showHair = !(onHead && this.helmetVisible);
      for (const h of this.hair) h.visible = showHair && this.near;
    } else {
      const capOn = !!this.cap?.visible;
      for (const h of this.hair) h.visible = !capOn && this.near; // boné cobre o cabelo (senão fura a copa)
    }
    // rosto
    const inf = this.body.morphTargetInfluences;
    if (!inf || !this.body.visible) return;
    const f = (this.clipName && FACE_CLIPS[this.clipName]) || {};
    const k = 1 - Math.exp(-dt * 6);
    let shout = f.shout ?? 0;
    if (f.talk) shout = Math.max(0, Math.sin(this.t * 11) * Math.sin(this.t * 3.1 + 1)) * 0.35;
    if (f.shout) shout *= 0.75 + 0.25 * Math.sin(this.t * 7);
    this.faceNow.smile += ((f.smile ?? 0) - this.faceNow.smile) * k;
    this.faceNow.shout += (shout - this.faceNow.shout) * (f.talk ? 1 - Math.exp(-dt * 20) : k);
    this.faceNow.brows += ((f.brows ?? 0) - this.faceNow.brows) * k;
    if (this.morph.smile !== undefined) inf[this.morph.smile] = this.faceNow.smile;
    if (this.morph.shout !== undefined) inf[this.morph.shout] = this.faceNow.shout;
    if (this.morph.brows !== undefined) inf[this.morph.brows] = this.faceNow.brows;
    // piscar: fecha em ~70 ms, abre em ~110 ms, a cada 2–6 s (às vezes duas seguidas)
    this.blinkT -= dt;
    if (this.blinkT <= 0 && this.blinkPhase < 0) { this.blinkPhase = 0; this.blinkT = 2 + Math.random() * 4; if (Math.random() < 0.15) this.blinkT = 0.35; }
    let bl = 0;
    if (this.blinkPhase >= 0) {
      this.blinkPhase += dt;
      bl = this.blinkPhase < 0.07 ? this.blinkPhase / 0.07 : Math.max(0, 1 - (this.blinkPhase - 0.07) / 0.11);
      if (this.blinkPhase > 0.18) this.blinkPhase = -1;
    }
    if (this.morph.blink !== undefined) inf[this.morph.blink] = bl;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.own.forEach((m) => m.dispose());
    this.group.removeFromParent();
  }
}

export function makeHuman(look: HumanLook): Human | null {
  return bank ? new Human(bank, look) : null;
}

/** Semente estável a partir de um texto (nome/código do piloto). */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 100000 + 1;
}
