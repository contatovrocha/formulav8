/**
 * Visual dos pneus VR GRIP (tools/blender/tyre.py + tyre_textures.py → public/models/tyres.glb e
 * public/textures/tyres): o mesmo pneu em todos os carros, com a textura do composto.
 *
 * O pneu é de revolução, então ele não precisa girar como objeto: fica parado no cubo e o shader
 * gira a uv pela rotação física da roda (tyres.ts). Isso funciona também nos rivais, cuja carroceria
 * é mesclada numa malha só. No mesmo shader:
 *  - achatamento embaixo pela carga (Fz/rigidez) com o flanco estufando para fora;
 *  - banda gasta (mais clara e fosca, sulcos e furinhos sumindo), graining (estrias de borracha
 *    enrolada) e bolhas (crateras escuras) conforme o estado do pneu.
 * Acima de ~0,5 rad por quadro o flanco troca pela versão borrada (as letras viram um anel de cor,
 * como na câmera real) e o passo aparente fica limitado (sem efeito roda de carroça).
 *
 * Faixas da uv (do Blender; o glTF guarda v' = 1 − v): flanco de fora em [0,1], flanco de dentro com
 * u + 2, banda com v + 2.
 */
import { gltfLoader } from './gltf';
import * as THREE from 'three';
import type { Compound } from '../simulation/tyres';

export interface TyreGeos { F: THREE.BufferGeometry; R: THREE.BufferGeometry; F_lod: THREE.BufferGeometry; R_lod: THREE.BufferGeometry }

let geos: TyreGeos | null = null;
let pending: Promise<TyreGeos | null> | null = null;

export function loadTyres(): Promise<TyreGeos | null> {
  if (geos) return Promise.resolve(geos);
  pending ??= gltfLoader().loadAsync('./models/tyres.glb').then((gltf) => {
    const out: Partial<Record<keyof TyreGeos, THREE.BufferGeometry>> = {};
    gltf.scene.traverse((o) => {
      if (!o.name.startsWith('Tyre_')) return;
      // cada pneu tem 2 primitivas (banda, flanco): junta numa geometria com 2 grupos
      const parts: THREE.Mesh[] = [];
      o.traverse((c) => { if (c instanceof THREE.Mesh) parts.push(c); });
      if (!parts.length) return;
      const sorted = parts.sort((a, b) => ((a.material as THREE.Material).name === 'tread' ? -1 : 1) - ((b.material as THREE.Material).name === 'tread' ? -1 : 1));
      const gs = sorted.map((m) => m.geometry as THREE.BufferGeometry);
      const merged = mergeGroups(gs);
      out[o.name.slice(5) as keyof TyreGeos] = merged;
    });
    if (!out.F || !out.R) return null;
    geos = { F: out.F, R: out.R, F_lod: out.F_lod ?? out.F, R_lod: out.R_lod ?? out.R };
    return geos;
  }).catch((e) => { console.warn('pneus VR GRIP indisponíveis, usando os do carro', e); return null; });
  return pending;
}

export function tyreGeos(): TyreGeos | null { return geos; }

function mergeGroups(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const attrs = ['position', 'normal', 'uv'];
  const nonIdx = list.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const a of attrs) {
    const size = nonIdx[0].attributes[a].itemSize;
    const total = nonIdx.reduce((s, g) => s + g.attributes[a].count, 0);
    const arr = new Float32Array(total * size); let off = 0;
    for (const g of nonIdx) { const src = g.attributes[a].array as Float32Array; arr.set(src, off); off += src.length; }
    out.setAttribute(a, new THREE.BufferAttribute(arr, size));
  }
  let start = 0;
  nonIdx.forEach((g, i) => { const n = g.attributes.position.count; out.addGroup(start, n, i); start += n; });
  out.computeBoundingSphere();
  return out;
}

// ------------------------------------------------------------------ texturas (cache global)
const texCache = new Map<string, THREE.Texture>();
function tex(name: string, srgb: boolean, ext = 'png'): THREE.Texture {
  let t = texCache.get(name);
  if (!t) {
    t = new THREE.TextureLoader().load(`./textures/tyres/${name}.${ext}`);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    texCache.set(name, t);
  }
  return t;
}
const treadKind = (c: Compound) => (c === 'inter' ? 'inter' : c === 'wet' ? 'wet' : 'slick');

// ------------------------------------------------------------------ shader
const VERT_HEAD = /* glsl */`
uniform float uSpin;
uniform float uDefl;
varying vec2 vTyreUv;
vec2 tyreRot(vec2 d, float a) { float c = cos(a), s = sin(a); return vec2(d.x * c + d.y * s, -d.x * s + d.y * c); }
`;
// uv girada (para as texturas) e altura local do ponto em relação ao cubo (para o achatamento)
const VERT_UV = /* glsl */`
vec2 spunUv = uv;
float tyreY = 0.0;
float isSide = 0.0;
#ifdef TYRE_RIM
spunUv = vec2(0.5) + tyreRot(uv - 0.5, -uSpin);   // aro (uv do evoGlb: u = z, v = y)
#else
vec2 bu = vec2(uv.x, 1.0 - uv.y);                  // o glTF inverte o v; as texturas usam o v do Blender
if (bu.y > 1.5) {                                  // banda
  tyreY = 0.36 * sin(6.2831853 * bu.x);
  spunUv = vec2(bu.x - uSpin / 6.2831853, bu.y);
} else if (bu.x > 1.5) {                          // flanco de dentro (espelhado)
  vec2 d = vec2(bu.x - 2.5, bu.y - 0.5);
  tyreY = d.y * 0.72; isSide = 1.0;
  spunUv = vec2(0.5) + tyreRot(d, -uSpin);
} else {                                          // flanco de fora
  vec2 d = bu - 0.5;
  tyreY = d.y * 0.72; isSide = 1.0;
  spunUv = vec2(0.5) + tyreRot(d, uSpin);
}
#endif
vTyreUv = spunUv;
`;
const VERT_DEFORM = /* glsl */`
#include <begin_vertex>
if (uDefl > 0.0) {
  // chão a (R − deflexão) do cubo: o que passa é empurrado para cima e o flanco estufa para fora
  float floorY = -(0.36 - uDefl);
  float pen = floorY - tyreY;
  if (pen > 0.0) transformed.y += pen;
  float near = clamp((floorY + 0.07 - tyreY) / 0.07, 0.0, 1.0);
  transformed.x += sign(objectNormal.x) * near * near * uDefl * 0.55 * (isSide > 0.5 ? 1.0 : 0.4);
}
`;

const FRAG_HEAD = /* glsl */`
uniform float uWear;
uniform float uGrain;
uniform float uBlister;
varying vec2 vTyreUv;
float tyHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tyNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tyHash(i), tyHash(i + vec2(1, 0)), f.x), mix(tyHash(i + vec2(0, 1)), tyHash(i + vec2(1, 1)), f.x), f.y);
}
`;
// banda: borracha gasta mais clara e áspera, estrias de graining, crateras de bolha
const FRAG_TREAD = /* glsl */`
#include <map_fragment>
{
  vec2 tu = vec2(fract(vTyreUv.x), fract(vTyreUv.y));
  float scuff = tyNoise(tu * vec2(420.0, 26.0)) * 0.6 + tyNoise(tu * vec2(1800.0, 90.0)) * 0.4;
  float worn = uWear * (0.55 + 0.45 * scuff);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.042, 0.041, 0.039), clamp(worn * 1.2, 0.0, 1.0));
  // graining: rolinhos de borracha atravessados na banda (perpendiculares ao giro)
  float g = smoothstep(0.62, 0.9, tyNoise(vec2(tu.x * 1400.0, tu.y * 9.0 + tyNoise(tu * vec2(60.0, 4.0)) * 3.0)));
  g *= smoothstep(0.2, 0.5, tyNoise(tu * vec2(90.0, 5.0)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.072, 0.068), g * uGrain);
  // bolhas: crateras escuras com borda clara, mais no miolo da banda
  vec2 cell = tu * vec2(70.0, 5.0);
  vec2 ci = floor(cell); vec2 cf = fract(cell) - 0.5;
  float has = step(1.0 - uBlister * 0.4, tyHash(ci + 7.3)) * (1.0 - smoothstep(0.25, 0.48, abs(tu.y - 0.5)));
  float r = length(cf * vec2(1.0, 1.8));
  float crater = has * (1.0 - smoothstep(0.18, 0.3, r));
  float rim = has * smoothstep(0.2, 0.3, r) * (1.0 - smoothstep(0.3, 0.4, r));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), crater);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.085, 0.08), rim * 0.8);
}
`;

export interface TyreWheelUniforms {
  uSpin: { value: number }; uDefl: { value: number };
  uWear: { value: number }; uGrain: { value: number }; uBlister: { value: number };
}

function patch(m: THREE.MeshStandardMaterial, u: TyreWheelUniforms, tread: boolean): void {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = VERT_HEAD + sh.vertexShader
      .replace('#include <uv_vertex>', VERT_UV + '\n#undef MAP_UV\n#define MAP_UV spunUv\n#undef NORMALMAP_UV\n#define NORMALMAP_UV spunUv\n#include <uv_vertex>')
      .replace('#include <begin_vertex>', VERT_DEFORM);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader;
    if (tread) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', FRAG_TREAD);
  };
  m.customProgramCacheKey = () => (tread ? 'vrgrip-tread' : 'vrgrip-side');
}

/** Gira só a uv (aro dos rivais, cuja malha é estática). */
export function patchRimSpin(m: THREE.MeshStandardMaterial, u: { uSpin: { value: number } }): void {
  const uu = { ...u, uDefl: { value: 0 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uu);
    sh.vertexShader = '#define TYRE_RIM\n' + VERT_HEAD + sh.vertexShader
      .replace('#include <uv_vertex>', VERT_UV + '\n#undef MAP_UV\n#define MAP_UV spunUv\n#include <uv_vertex>');
  };
  m.customProgramCacheKey = () => 'vrgrip-rim';
}

/**
 * Pneus de um carro: 4 jogos de materiais (jogador: cada roda gira, achata e gasta por si) ou um
 * jogo só (rivais mesclados: as quatro rodas compartilham o estado).
 */
export class TyreSkin {
  readonly wheels: { tread: THREE.MeshStandardMaterial; side: THREE.MeshStandardMaterial; u: TyreWheelUniforms; vis: number; blur: boolean }[] = [];
  compound: Compound;
  constructor(compound: Compound, perWheel: boolean) {
    this.compound = compound;
    const n = perWheel ? 4 : 1;
    for (let i = 0; i < n; i++) {
      const u: TyreWheelUniforms = { uSpin: { value: 0 }, uDefl: { value: 0.008 }, uWear: { value: 0 }, uGrain: { value: 0 }, uBlister: { value: 0 } };
      const tread = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.78, metalness: 0, envMapIntensity: 0.12, normalScale: new THREE.Vector2(1.4, 1.4) });
      const side = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, envMapIntensity: 0.14 });
      tread.name = 'tyre-tread'; side.name = 'tyre-side';
      patch(tread, u, true); patch(side, u, false);
      this.wheels.push({ tread, side, u, vis: 0, blur: false });
    }
    this.setCompound(compound);
  }

  setCompound(c: Compound): void {
    this.compound = c;
    for (const w of this.wheels) {
      w.side.map = tex(`side_${c}`, true, 'webp'); w.side.needsUpdate = true;
      w.tread.normalMap = tex(`tread_${treadKind(c)}_nor`, false); w.tread.needsUpdate = true;
      w.blur = false;
    }
  }

  /** Rodas fora do carro durante a troca no box (o pneu solto da baia aparece no lugar). */
  setHidden(hidden: boolean): void {
    for (const w of this.wheels) { w.tread.visible = !hidden; w.side.visible = !hidden; }
  }

  /** Roda a roda (FL, FR, RL, RR); rivais mesclados (um material só) somem enquanto qualquer roda está fora. */
  setHiddenWheels(off: readonly boolean[]): void {
    if (this.wheels.length === 4) this.wheels.forEach((w, i) => { w.tread.visible = !off[i]; w.side.visible = !off[i]; });
    else this.setHidden(off.some(Boolean));
  }

  materials(i: number): [THREE.Material, THREE.Material] {
    const w = this.wheels[Math.min(i, this.wheels.length - 1)];
    return [w.tread, w.side];
  }

  /**
   * Avança o giro visível de uma roda: dAngle = ω·dt do quadro. Acima de ~0,18 rad/quadro o passo
   * aparente fica fixo para frente (a câmera não resolve o giro real) e acima de ~0,5 o flanco borra.
   */
  spin(i: number, dAngle: number): number {
    const w = this.wheels[i]; if (!w) return 0;
    const a = Math.abs(dAngle);
    const step = a > 0.18 ? Math.sign(dAngle) * (0.19 + 0.03 * Math.min(1, a / 3)) : dAngle;
    w.vis = (w.vis + step) % (Math.PI * 2);
    w.u.uSpin.value = w.vis;
    const blur = a > 0.5;
    if (blur !== w.blur) {
      w.blur = blur;
      w.side.map = tex(`side_${this.compound}${blur ? '_blur' : ''}`, true, 'webp');
    }
    return step;
  }

  /** Estado do pneu: achatamento (m), desgaste, graining e bolhas (0..1). */
  setState(i: number, defl: number, wear: number, grain: number, blister: number): void {
    const w = this.wheels[i]; if (!w) return;
    w.u.uDefl.value = defl; w.u.uWear.value = wear; w.u.uGrain.value = grain; w.u.uBlister.value = blister;
    const s = 1.4 * (1 - 0.85 * Math.min(1, wear)); // sulcos e furinhos somem com o desgaste
    w.tread.normalScale.set(s, s);
    w.tread.roughness = 0.78 + 0.12 * wear;
  }

  dispose(): void { for (const w of this.wheels) { w.tread.dispose(); w.side.dispose(); } }
}
