/**
 * Pintura do EVO-26 (render "pintura nova" do Blender, tools/blender/evo26_livery.py): azul-marinho
 * com tampa do motor e entrada de ar em amarelo, frisos vermelhos no bico e nos sidepods e as
 * marcas do projeto aplicadas na própria carroceria. Tudo no shader, pela posição no referencial do
 * carro (x à esquerda, y para cima, z para a frente): sem malhas novas nem chamadas de desenho a mais.
 *
 * Adesivos: um mapa visto de cima (canvas) projetado nas faces viradas para cima.
 */
import * as THREE from 'three';
import type { BrandId } from './brands';

/** Área coberta pelo mapa de cima (m, referencial do carro). */
const MOBILE = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (typeof window !== 'undefined' && window.innerWidth < 900));
// celular: metade da resolução (¼ da memória de vídeo; na tela pequena as marcas seguem legíveis)
const X0 = -1.0, X1 = 1.0, Z0 = -2.75, Z1 = 3.0, PX = MOBILE ? 128 : 256;
export type Decal = { img: BrandId | 'num'; x: number; z: number; w: number; h: number; color?: string };

/** Adesivos do EVO-26 na pintura (bico, sidepods, tampa amarela) e no carbono (asas). */
const EVO_PAINT: Decal[] = [
  { img: 'clubedoroi', x: 0, z: 1.15, w: 0.22, h: 0.13 },
  { img: 'falume', x: 0, z: 2.0, w: 0.19, h: 0.06 },
  { img: 'hallschool', x: 0, z: 2.3, w: 0.15, h: 0.05 },
  { img: 'num', x: 0, z: -0.45, w: 0.24, h: 0.2, color: '#0e1846' },
  { img: 'falume', x: 0.43, z: 0.18, w: 0.3, h: 0.09 }, { img: 'falume', x: -0.43, z: 0.18, w: 0.3, h: 0.09 },
  { img: 'million', x: 0.43, z: -0.27, w: 0.12, h: 0.15 }, { img: 'million', x: -0.43, z: -0.27, w: 0.12, h: 0.15 },
];
const EVO_CARBON: Decal[] = [
  { img: 'v8', x: 0, z: -2.42, w: 0.72, h: 0.3 },
  { img: 'v8', x: 0.4, z: 2.72, w: 0.38, h: 0.16 }, { img: 'falume', x: -0.4, z: 2.72, w: 0.42, h: 0.12 },
  { img: 'hallschool', x: 0.36, z: 2.55, w: 0.22, h: 0.07 }, { img: 'hallschool', x: -0.36, z: 2.55, w: 0.22, h: 0.07 },
];

/**
 * Mesmas regras para as outras equipes: patrocinador no bico, nos sidepods e nas duas asas, número
 * na tampa do motor (na cor de contraste com o acento).
 */
export function liveryDecals(sponsor: BrandId | undefined, evo: boolean, numColor: string): { paint: Decal[]; carbon: Decal[] } {
  if (evo) return { paint: EVO_PAINT, carbon: EVO_CARBON };
  const sp = sponsor ?? 'v8';
  return {
    paint: [
      { img: sp, x: 0, z: 1.15, w: 0.22, h: 0.13 },
      { img: 'num', x: 0, z: -0.45, w: 0.24, h: 0.2, color: numColor },
      { img: sp, x: 0.43, z: 0.18, w: 0.3, h: 0.09 }, { img: sp, x: -0.43, z: 0.18, w: 0.3, h: 0.09 },
    ],
    carbon: [
      { img: sp, x: 0, z: -2.42, w: 0.72, h: 0.3 },
      { img: sp, x: 0.4, z: 2.72, w: 0.4, h: 0.14 }, { img: sp, x: -0.4, z: 2.72, w: 0.4, h: 0.14 },
    ],
  };
}

const imgs = new Map<string, Promise<HTMLImageElement>>();
function load(id: string): Promise<HTMLImageElement> {
  if (!imgs.has(id)) imgs.set(id, new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `./brands/${id}.png`; }));
  return imgs.get(id)!;
}

/** Mapa de cima: canvas com o topo = traseira e a direita = x positivo (lado esquerdo do piloto). */
/**
 * Um mapa por conjunto de adesivos + número: antes cada material (carroceria, cada flap, carro
 * perto e longe) criava o seu, ~80 mapas de 512×1472 (≈ 316 MB de vídeo) no grid de 22 carros,
 * o que derrubava o iPhone quando a câmera ia para a pista.
 */
const decalCache = new Map<string, THREE.CanvasTexture>();
function decalMap(decals: Decal[], number: number): THREE.CanvasTexture {
  const key = number + '|' + JSON.stringify(decals);
  let t = decalCache.get(key);
  if (!t) { t = drawDecalMap(decals, number); t.userData.shared = true; decalCache.set(key, t); }
  return t;
}

function drawDecalMap(decals: Decal[], number: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = Math.round((X1 - X0) * PX); c.height = Math.round((Z1 - Z0) * PX);
  const g = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const box = (d: Decal) => [(d.x - d.w / 2 - X0) * PX, (d.z - d.h / 2 - Z0) * PX, d.w * PX, d.h * PX] as const;
  for (const d of decals) {
    const [x, y, w, h] = box(d);
    if (d.img === 'num') {
      g.save(); g.fillStyle = d.color ?? '#fff'; g.font = `italic 900 ${Math.round(h * 0.95)}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(number), x + w / 2, y + h / 2); g.restore();
      continue;
    }
    void load(d.img).then((im) => {
      const s = Math.min(w / im.width, h / im.height);
      g.drawImage(im, x + (w - im.width * s) / 2, y + (h - im.height * s) / 2, im.width * s, im.height * s);
      tex.needsUpdate = true;
    }).catch(() => undefined);
  }
  tex.needsUpdate = true;
  return tex;
}

// uRest: da malha para o referencial do carro (identidade na carroceria; posição de repouso nos flaps)
const VERT_DECL = /* glsl */`varying vec3 vCarPos; varying vec3 vCarNrm; uniform mat4 uRest;`;
const VERT_BODY = /* glsl */`#include <begin_vertex>
  vCarPos = (uRest * vec4(position, 1.0)).xyz; vCarNrm = mat3(uRest) * normal;`;
const IDENT = new THREE.Matrix4();
/** userData.rest do material (Matrix4) vira a uniform uRest. */
function rest(m: THREE.Material): { value: THREE.Matrix4 } { return { value: (m.userData.rest as THREE.Matrix4 | undefined) ?? IDENT }; }
const FRAG_DECL = /* glsl */`varying vec3 vCarPos; varying vec3 vCarNrm; uniform sampler2D uLivery;`;
/** Adesivo de cima: só nas faces viradas para cima; `minY` por região evita pintar o que fica embaixo. */
const FRAG_DECAL = /* glsl */`
  vec2 luv = vec2((vCarPos.x - ${X0.toFixed(2)}) / ${(X1 - X0).toFixed(2)}, 1.0 - (vCarPos.z - ${Z0.toFixed(2)}) / ${(Z1 - Z0).toFixed(2)});
  vec4 dec = texture2D(uLivery, luv);
  float upf = smoothstep(0.3, 0.55, normalize(vCarNrm).y);
  diffuseColor.rgb = mix(diffuseColor.rgb, dec.rgb, dec.a * upf * step(LIVERY_MINY, vCarPos.y));`;

function box(lo: string, hi: string, axis: string, soft: string): string {
  return `smoothstep(${lo} - ${soft}, ${lo}, ${axis}) * (1.0 - smoothstep(${hi}, ${hi} + ${soft}, ${axis}))`;
}

/** Pintura da carroceria do EVO-26: amarelo, frisos vermelhos e adesivos de cima. */
export function liveryPaint(m: THREE.MeshPhysicalMaterial, o: { accent: THREE.Color; stripe: THREE.Color; number: number; decals: Decal[]; key: string }): void {
  const tex = decalMap(o.decals, o.number);
  const yel = o.accent.clone(); const red = o.stripe.clone();
  m.onBeforeCompile = function (this: THREE.Material, sh) {
    sh.uniforms.uLivery = { value: tex }; sh.uniforms.uRest = rest(this);
    sh.uniforms.uYel = { value: yel }; sh.uniforms.uRed = { value: red };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERT_DECL}`).replace('#include <begin_vertex>', VERT_BODY);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}\nuniform vec3 uYel; uniform vec3 uRed;\n#define LIVERY_MINY -9.0`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  // tampa do motor e entrada de ar em amarelo (bordas suaves de ~5 cm)
  float yel = ${box('-0.42', '0.42', 'vCarPos.x', '0.05')} * ${box('0.6', '1.2', 'vCarPos.y', '0.05')} * ${box('-0.95', '0.12', 'vCarPos.z', '0.05')};
  // frisos vermelhos: no eixo do bico e na linha da borda dos sidepods
  float red = ${box('-0.018', '0.018', 'vCarPos.x', '0.006')} * ${box('0.2', '0.9', 'vCarPos.y', '0.006')} * ${box('0.75', '2.62', 'vCarPos.z', '0.006')};
  red = max(red, ${box('0.565', '0.582', 'vCarPos.y', '0.004')} * ${box('-0.6', '0.7', 'vCarPos.z', '0.004')} * step(0.3, abs(vCarPos.x)));
  diffuseColor.rgb = mix(diffuseColor.rgb, uYel, yel);
  diffuseColor.rgb = mix(diffuseColor.rgb, uRed, red);
  ${FRAG_DECAL}`);
  };
  m.customProgramCacheKey = () => 'livery-paint';
  m.userData.liveryKey = o.key;
}

/** Carbono da carroceria do EVO-26 com as marcas nas asas (atrás, só no plano de cima da asa). */
/**
 * Trama de carbono 2x2 twill feita no Blender (tools/blender/aaa_ultrareal.py → carbon_twill.webp:
 * R = tom do feixe, G = rugosidade 0.18–0.32, B = altura). Projeção triplanar no referencial do
 * carro: aparece também nas peças do .glb que não têm UV (asas, braços, assoalho) e nos rivais.
 */
let twillTex: THREE.Texture | null = null;
function twill(): THREE.Texture {
  if (!twillTex) {
    twillTex = new THREE.TextureLoader().load('./textures/carbon_twill.webp');
    twillTex.wrapS = twillTex.wrapT = THREE.RepeatWrapping;
    twillTex.anisotropy = 8; twillTex.colorSpace = THREE.NoColorSpace; twillTex.userData.shared = true;
  }
  return twillTex;
}
const TWILL_TILE = 0.05; // m por tile de 16 feixes (feixe de ~3 mm)
const TWILL_DECL = /* glsl */`uniform sampler2D uTwill;
  vec4 twillSample(vec3 p, vec3 n) {
    vec3 w = pow(abs(normalize(n)), vec3(4.0)); w /= (w.x + w.y + w.z);
    p /= ${TWILL_TILE.toFixed(3)};
    return texture2D(uTwill, p.zy) * w.x + texture2D(uTwill, p.xz) * w.y + texture2D(uTwill, p.xy) * w.z;
  }`;
const TWILL_ALBEDO = /* glsl */`
  vec4 tw = twillSample(vCarPos, vCarNrm);
  diffuseColor.rgb *= 0.7 + 0.6 * tw.r;`;
const TWILL_ROUGH = /* glsl */`#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor * (0.6 + 1.6 * tw.g), 0.04, 1.0);`;
// relevo do feixe: gradiente da altura na tela (sem tangente/UV), como o perturbNormalArb do three
const TWILL_NORMAL = /* glsl */`#include <normal_fragment_maps>
  {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    float hh = tw.b * 0.0012;
    float dhx = dFdx(hh), dhy = dFdy(hh);
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
    normal = normalize(abs(det) * normal - grad);
  }`;

export function liveryCarbon(m: THREE.MeshStandardMaterial, o: { number: number; decals: Decal[] }): void {
  const tex = decalMap(o.decals, o.number);
  const tw = twill();
  m.onBeforeCompile = function (this: THREE.Material, sh) {
    sh.uniforms.uLivery = { value: tex }; sh.uniforms.uRest = rest(this); sh.uniforms.uTwill = { value: tw };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERT_DECL}`).replace('#include <begin_vertex>', VERT_BODY);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}\n${TWILL_DECL}\n#define LIVERY_MINY (vCarPos.z < -2.0 ? 0.78 : 0.0)`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${TWILL_ALBEDO}\n${FRAG_DECAL}`)
      .replace('#include <roughnessmap_fragment>', TWILL_ROUGH)
      .replace('#include <normal_fragment_maps>', TWILL_NORMAL);
  };
  m.customProgramCacheKey = () => 'livery-carbon-twill';
}
