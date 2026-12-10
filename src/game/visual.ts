/**
 * Visual do jogo a partir de look.json (o mesmo arquivo que os scripts do Blender leem):
 * materiais PBR com microvariação de rugosidade e relevo, AgX com contraste "Medium High",
 * bloom nos emissivos (discos de freio, faíscas, luzes, painéis) e borrão de movimento radial.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import LOOK from './look.json';

export { LOOK };
export type PbrKey = keyof typeof LOOK.pbr;

/** Cor do Principled BSDF (linear) como THREE.Color. */
export function pbrColor(key: PbrKey): THREE.Color {
  const [r, g, b] = LOOK.pbr[key].color;
  return new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
}

export function socket(name: keyof typeof LOOK.sockets, out = new THREE.Vector3()): THREE.Vector3 {
  const [x, y, z] = LOOK.sockets[name];
  return out.set(x, y, z);
}

// ruído fractal em mosaico (equivale ao Noise Texture com Detail 8 do Blender)
const noiseCache = new Map<string, THREE.DataTexture>();
function noiseTexture(key: PbrKey): THREE.DataTexture {
  let t = noiseCache.get(key);
  if (t) return t;
  const N = 256;
  const r = LOOK.pbr[key].roughness;
  // faixa do Map Range do script: rugosidade ±0.12, gravada como fração do valor máximo
  const hi = Math.min(0.96, r + 0.12), lo = Math.max(0.03, r - 0.12);
  let seed = key.length * 7919 + key.charCodeAt(0);
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const acc = new Float32Array(N * N);
  for (let oct = 0, amp = 1, cells = 8; oct < 5; oct++, amp *= 0.55, cells *= 2) {
    const grid = new Float32Array(cells * cells).map(() => rand());
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = (x / N) * cells, gy = (y / N) * cells;
      const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const g = (i: number, j: number) => grid[((j % cells) * cells) + (i % cells)];
      const v = g(x0, y0) * (1 - sx) * (1 - sy) + g(x0 + 1, y0) * sx * (1 - sy) + g(x0, y0 + 1) * (1 - sx) * sy + g(x0 + 1, y0 + 1) * sx * sy;
      acc[y * N + x] += v * amp;
    }
  }
  let mn = Infinity, mx = -Infinity;
  for (const v of acc) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const f = (acc[i] - mn) / (mx - mn);
    const rough = (lo + (hi - lo) * f) / hi; // roughnessMap multiplica material.roughness (= hi)
    data[i * 4] = Math.round(f * 255); // R: altura (bumpMap)
    data[i * 4 + 1] = Math.round(rough * 255); // G: rugosidade
    data[i * 4 + 2] = 0; data[i * 4 + 3] = 255;
  }
  t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = 4; t.needsUpdate = true; t.userData.shared = true;
  noiseCache.set(key, t);
  return t;
}

export interface PbrOptions {
  /** Troca a cor-base pela do arquivo (materiais sem textura de cor). */
  color?: boolean;
  /** Repetições da microtextura por unidade de UV (as UVs de cada malha têm escala própria). */
  repeat?: number;
  /** Aplica relevo (bumpMap). Desligado onde já há normalMap forte. */
  bump?: boolean;
  /** Malha sem UV (ex.: zebras com cor por vértice): só os valores, sem microtextura. */
  maps?: boolean;
}

/** Aplica o preset PBR de look.json num material existente (mantém mapas de cor e normais). */
export function applyPbr<M extends THREE.MeshStandardMaterial>(mat: M, key: PbrKey, o: PbrOptions = {}): M {
  const p = LOOK.pbr[key];
  if (o.color) mat.color.copy(pbrColor(key));
  mat.metalness = p.metallic;
  mat.roughness = Math.min(0.96, p.roughness + 0.12);
  if (o.maps === false) {
    mat.roughness = p.roughness;
    if (mat instanceof THREE.MeshPhysicalMaterial) { mat.clearcoat = p.coat; mat.clearcoatRoughness = 0.08; }
    mat.needsUpdate = true;
    return mat;
  }
  const tex = noiseTexture(key);
  const rep = o.repeat ?? 1;
  const rm = tex.clone(); rm.repeat.set(rep, rep); rm.userData.shared = true;
  mat.roughnessMap = rm;
  if (o.bump !== false && p.bump > 0) { mat.bumpMap = rm; mat.bumpScale = p.bump * 1.6; }
  if (mat instanceof THREE.MeshPhysicalMaterial) { mat.clearcoat = p.coat; mat.clearcoatRoughness = 0.08; }
  mat.needsUpdate = true;
  return mat;
}

/**
 * Cor de foto (calibrada pela referência onboard de dia): AgX + gradação na própria curva de tom,
 * então vale igual no celular (sem pós) e no PC. Branco do sol neutro-quente (tira o azulado),
 * meios-tons erguidos (a foto tem mediana ~0,5; o jogo estava em ~0,27), contraste em S suave e
 * saturação leve. Valores em look.json → render.grade.
 */
const G = LOOK.render.grade;
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  /* glsl */`vec3 CustomToneMapping( vec3 color ) {
    color *= vec3(${G.white.map((v: number) => v.toFixed(4)).join(', ')});
    vec3 c = AgXToneMapping( color );
    c = pow(max(c, 0.0), vec3(${G.gamma.toFixed(4)}));
    vec3 s = c * c * (3.0 - 2.0 * c);
    c = mix(c, s, ${G.scurve.toFixed(4)});
    // ponto de preto: sombras e pneus pretos de verdade (antes ficavam cinza-chumbo)
    c = max(c - ${(G.toe ?? 0).toFixed(4)}, 0.0) / (1.0 - ${(G.toe ?? 0).toFixed(4)});
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // saturação + vibrance (tons pouco saturados ganham mais: pintura e céu com cor, sem estourar a pele/branco)
    float sat = (max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))) / max(max(c.r, max(c.g, c.b)), 1e-4);
    c = mix(vec3(l), c, ${G.saturation.toFixed(4)} + ${(G.vibrance ?? 0).toFixed(4)} * (1.0 - sat));
    // ombro: o branco para em ~${G.shoulder ?? 1} (como a câmera de vídeo), sem céu/zebra lavados de branco
    vec3 k = smoothstep(0.55, 1.0, c);
    c -= (1.0 - ${(G.shoulder ?? 1).toFixed(4)}) * k * k;
    return clamp(c, 0.0, 1.0);
  }`);

/** Exposição do AgX equivalente aos valores calibrados antes no ACES (AgX é mais escuro e plano). */
export const AGX_GAIN = 1.4;

export function setupRenderer(r: THREE.WebGLRenderer, exposure: number): void {
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.CustomToneMapping; // AgX + gradação de foto (ver acima)
  r.toneMappingExposure = exposure * AGX_GAIN * 2 ** LOOK.render.exposure;
}

// "AgX - Medium High Contrast": curva em S no log, saturação, vinheta e borrão radial pela velocidade
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    // contraste/saturação agora vêm da curva de tom (render.grade), igual no celular; aqui fica neutro
    contrast: { value: 1 },
    saturation: { value: 1 },
    vignette: { value: LOOK.render.vignette },
    blur: { value: 0 },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float contrast, saturation, vignette, blur; varying vec2 vUv;
    void main(){
      vec2 d = vUv - 0.5;
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (blur > 0.001) {
        // obturador de 180°: rastro radial que cresce para as bordas (centro nítido)
        float k = blur * smoothstep(0.08, 0.5, length(d));
        vec3 s = c;
        for (int i = 1; i < 8; i++) s += texture2D(tDiffuse, vUv - d * k * float(i) / 8.0).rgb;
        c = s / 8.0;
      }
      c = clamp((c - 0.5) * contrast + 0.5 + (contrast - 1.0) * 0.03, 0.0, 1.0);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c *= 1.0 - vignette * smoothstep(0.35, 0.85, length(d * vec2(1.15, 1.0)));
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/**
 * OutputPass que entende o CustomToneMapping (AgX + gradação acima). O OutputPass do three só
 * conhece os tone mappings prontos: com o Custom ele não aplicava NENHUM, e no PC (com pós) a
 * imagem saía sem curva de tom: céu, zebra e pintura estourando em branco ("esbranquiçado").
 */
class GradedOutputPass extends OutputPass {
  constructor() {
    super();
    this.material.fragmentShader = this.material.fragmentShader.replace(
      '#elif defined( NEUTRAL_TONE_MAPPING )',
      '#elif defined( CUSTOM_TONE_MAPPING )\n\t\t\t\tgl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );\n\t\t\t#elif defined( NEUTRAL_TONE_MAPPING )');
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean): void {
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    if (renderer.toneMapping === THREE.CustomToneMapping && this.material.defines.CUSTOM_TONE_MAPPING === undefined) {
      this.material.defines.CUSTOM_TONE_MAPPING = '';
      this.material.needsUpdate = true; // vale a partir do próximo quadro
    }
  }
}

/** Pós-processamento do jogo. Em qualidade leve, renderiza direto (só o tone mapping AgX). */
export class PostFX {
  private readonly composer: EffectComposer | null = null;
  private readonly grade: ShaderPass | null = null;
  private readonly bloom: UnrealBloomPass | null = null;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.Camera, enabled: boolean, msaa: boolean) {
    if (!enabled) return;
    const size = renderer.getSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: msaa ? 4 : 0 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    const b = LOOK.render.bloom;
    // bloom em meia resolução: barato e mais macio
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), b.strength, b.radius, b.threshold);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new GradedOutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  /** Borrão de movimento pela velocidade (m/s); some abaixo de ~150 km/h. */
  setSpeed(speed: number): void {
    // no jogo o borrão deixava a imagem turva em alta (render.game_motion_blur); o Blender usa motion_blur
    if (!this.grade || !LOOK.render.game_motion_blur) return;
    const shutter = LOOK.render.shutter_angle / 360;
    this.grade.uniforms.blur.value = Math.max(0, Math.min(0.06, (speed - 42) * 0.0012)) * shutter * 2;
  }

  setBloom(strength: number): void { if (this.bloom) this.bloom.strength = strength; }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  setSize(w: number, h: number): void {
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.bloom?.setSize((w * this.renderer.getPixelRatio()) / 2, (h * this.renderer.getPixelRatio()) / 2);
  }

  dispose(): void {
    this.bloom?.dispose();
    this.composer?.renderTarget1.dispose(); this.composer?.renderTarget2.dispose();
    this.composer?.dispose();
  }
}
