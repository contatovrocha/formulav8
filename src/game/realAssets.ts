/**
 * Assets reais (Poly Haven, CC0): céus HDRI e texturas PBR fotografadas.
 *
 * O jogo monta tudo primeiro com o procedural (abre na hora) e troca pelos assets reais quando
 * eles chegam, sem travar a largada. Céu: o HDRI vira fundo e mapa de ambiente; o sol do HDRI é
 * achado pelo pixel mais forte e a luz direcional (que dá a sombra) é alinhada com ele. No mapa de
 * ambiente o disco do sol é cortado, senão a luz dele contaria duas vezes (HDRI + direcional).
 */
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { ThemeId } from './Scenery';
import { loadKtx2 } from './ktx2';

const BASE = './';

/** Céu de cada circuito (mesma hora do dia e cor do tema). */
export const HDRI_FOR: Record<ThemeId | 'wet' | 'night', string> = {
  vale: 'kloofendal_48d_partly_cloudy_puresky', // tarde clara (o pôr do sol entra no meio da corrida)
  costa: 'kloofendal_48d_partly_cloudy_puresky', // meio da tarde, céu aberto
  serra: 'rustig_koppie_puresky', // manhã com nuvens altas
  dunas: 'qwantani_sunset_puresky', // sol rente, laranja
  lago: 'table_mountain_1_puresky', // fim de tarde
  cidade: 'belfast_sunset_puresky', // entardecer urbano
  baia: 'kloofendal_48d_partly_cloudy_puresky', // tarde clara sobre a baía
  jardim: 'table_mountain_1_puresky', // fim de tarde dourado
  selva: 'kloofendal_48d_partly_cloudy_puresky', // tarde úmida com nuvens
  neon: 'belfast_sunset_puresky', // entardecer (a final é à noite)
  wet: 'kloofendal_overcast_puresky', // encoberto (chuva)
  night: 'kloppenheim_02_puresky', // noite limpa
};

export interface HdriSky {
  texture: THREE.DataTexture;
  env: THREE.Texture;
  /** Direção do sol (mundo, normalizada). */
  sunDir: THREE.Vector3;
  /** Cor do sol (linear, normalizada pelo brilho). */
  sunColor: THREE.Color;
  /** Cor média do horizonte (linear), para a névoa casar com o céu. */
  horizon: THREE.Color;
  /** Fator que leva o céu (sem o sol) a brilho médio 1 (já aplicado no env; use no fundo). */
  norm: number;
}

const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Carrega um HDRI equirretangular e prepara fundo, ambiente (sem o disco do sol) e o sol. */
export async function loadHdriSky(renderer: THREE.WebGLRenderer, name: string, opts: { golden?: boolean; small?: boolean } = {}): Promise<HdriSky> {
  const loader = new RGBELoader().setDataType(THREE.FloatType);
  const tex = await loader.loadAsync(`${BASE}hdri/${opts.small ? '1k/' : ''}${name}.hdr`); // celular: versão 1K (~1,2 MB em vez de ~5 MB)
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const img = tex.image as { data: Float32Array; width: number; height: number };
  let { data, width: W, height: H } = img;
  if (opts.small && W > 1024) {
    // celular: céu em 1024×512 (¼ da memória; na tela pequena não se vê diferença)
    const f = W / 1024, w2 = 1024, h2 = Math.round(H / f), d2 = new Float32Array(w2 * h2 * 4);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = Math.floor(y * f); yy < Math.min(H, Math.floor((y + 1) * f)); yy++) for (let xx = Math.floor(x * f); xx < Math.min(W, Math.floor((x + 1) * f)); xx++) {
        const i = (yy * W + xx) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
      }
      const o = (y * w2 + x) * 4; d2[o] = r / n; d2[o + 1] = g / n; d2[o + 2] = b / n; d2[o + 3] = 1;
    }
    data = d2; W = w2; H = h2;
  }
  const ch = data.length / (W * H); // 4 canais
  // sol = pixel mais forte; céu = média do hemisfério de cima sem o sol
  let best = 0, bi = 0, sum = 0, n = 0;
  const hz = new THREE.Color(0, 0, 0); let hn = 0;
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * ch;
    const L = lum(data[i], data[i + 1], data[i + 2]);
    if (L > best) { best = L; bi = y * W + x; }
    if (y > H * 0.43) { hz.r += data[i]; hz.g += data[i + 1]; hz.b += data[i + 2]; hn++; }
  }
  // céu encoberto não tem sol: nenhum pixel fica abaixo de 2% do mais forte e a média dava zero
  // (norm 10⁴, chuva toda branca). O corte do sol passa a valer só acima de 4× a média geral.
  let all = 0, an = 0;
  for (let y = 0; y < H / 2; y += 2) for (let x = 0; x < W; x += 2) {
    const i = (y * W + x) * ch, w = Math.sin(Math.PI * (y + 0.5) / H);
    all += lum(data[i], data[i + 1], data[i + 2]) * w; an += w;
  }
  const sunCut = Math.max(best * 0.02, (all / Math.max(1e-6, an)) * 4);
  for (let y = 0; y < H / 2; y += 2) for (let x = 0; x < W; x += 2) {
    const i = (y * W + x) * ch;
    const L = lum(data[i], data[i + 1], data[i + 2]);
    if (L < sunCut) { sum += L * Math.sin(Math.PI * (y + 0.5) / H); n += Math.sin(Math.PI * (y + 0.5) / H); }
  }
  const skyAvg = Math.max(1e-4, sum / Math.max(1, n));
  const sx = bi % W, sy = Math.floor(bi / W);
  // equirretangular do three: u = atan2(dir.z, dir.x)/(2π) + 0.5, v = asin(dir.y)/π + 0.5 (flipY)
  const u = (sx + 0.5) / W, v = 1 - (sy + 0.5) / H;
  const phi = (u - 0.5) * 2 * Math.PI, el = (v - 0.5) * Math.PI;
  const sunDir = new THREE.Vector3(Math.cos(el) * Math.cos(phi), Math.sin(el), Math.cos(el) * Math.sin(phi)).normalize();
  if (opts.golden) goldenGrade(data, W, H, ch, sunDir, skyAvg);
  // cor do sol: média dos pixels ao redor do disco (antes de cortar)
  const sc = new THREE.Color(0, 0, 0);
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const yy = THREE.MathUtils.clamp(sy + dy, 0, H - 1), xx = (sx + dx + W) % W, i = (yy * W + xx) * ch;
    sc.r += data[i]; sc.g += data[i + 1]; sc.b += data[i + 2];
  }
  const sm = Math.max(sc.r, sc.g, sc.b, 1e-6); sc.multiplyScalar(1 / sm);
  hz.multiplyScalar(1 / Math.max(1, hn));

  // ambiente: corta o disco do sol (o direcional cuida dele) e normaliza o brilho do céu
  const cap = skyAvg * 14;
  const norm = 1 / skyAvg;
  // meia precisão: metade da memória e filtrável em todo aparelho (o iPhone não filtra float32,
  // o ambiente saía preto/serrilhado)
  const toH = THREE.DataUtils.toHalfFloat, one = toH(1);
  const envData = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i += ch) {
    const L = lum(data[i], data[i + 1], data[i + 2]);
    const k = (L > cap ? cap / L : 1) * norm; // ambiente já normalizado (vale para envMap explícito)
    envData[i] = toH(Math.min(data[i] * k, 65000)); envData[i + 1] = toH(Math.min(data[i + 1] * k, 65000)); envData[i + 2] = toH(Math.min(data[i + 2] * k, 65000)); envData[i + 3] = one;
  }
  // fundo: o disco do sol fica forte (o bloom faz a coroa), mas sem os ~10⁴ da foto, que lavavam a tela
  const bgCap = skyAvg * 5;
  for (let i = 0; i < data.length; i += ch) {
    const L = lum(data[i], data[i + 1], data[i + 2]);
    if (L > bgCap) { const k = bgCap / L; data[i] *= k; data[i + 1] *= k; data[i + 2] *= k; }
  }
  // fundo em meia precisão (metade da memória; o float32 da foto é descartado)
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(data[i], 65000));
  const bg = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  bg.mapping = THREE.EquirectangularReflectionMapping; bg.colorSpace = THREE.LinearSRGBColorSpace;
  bg.magFilter = THREE.LinearFilter; bg.minFilter = THREE.LinearFilter; bg.flipY = tex.flipY; bg.needsUpdate = true;
  tex.dispose();
  const envTex = new THREE.DataTexture(envData, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  envTex.mapping = THREE.EquirectangularReflectionMapping; envTex.colorSpace = THREE.LinearSRGBColorSpace;
  envTex.magFilter = THREE.LinearFilter; envTex.minFilter = THREE.LinearFilter; envTex.flipY = true; envTex.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(envTex).texture;
  pmrem.dispose(); envTex.dispose();
  return { texture: bg, env, sunDir, sunColor: sc, horizon: hz, norm };
}

/**
 * "Hora dourada": recolore a foto do céu de pôr do sol para o laranja intenso de fim de tarde
 * (horizonte laranja-avermelhado, alto do céu âmbar, amarelo em volta do sol, nuvens acesas),
 * mantendo o brilho de cada pixel da foto: a luz continua física, só a cor muda.
 */
function goldenGrade(data: Float32Array, W: number, H: number, ch: number, sun: THREE.Vector3, skyAvg: number): void {
  // entardecer de verdade: laranja só no horizonte do lado do sol; o alto do céu esfria para um
  // azul de fim de tarde e o lado oposto fica lilás/rosado (antes o céu inteiro virava laranja,
  // como um filtro por cima da tela)
  const hor = [1.0, 0.45, 0.16], away = [0.78, 0.6, 0.72], high = [0.4, 0.52, 0.92], near = [1.0, 0.6, 0.22], shade = [0.55, 0.36, 0.42];
  const norm = (c: number[]) => { const l = lum(c[0], c[1], c[2]); return c.map((x) => x / l); };
  const nh = norm(hor), na = norm(away), nhi = norm(high), nn = norm(near), ns = norm(shade);
  const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let y = 0; y < H; y++) {
    const el = (1 - (y + 0.5) / H - 0.5) * Math.PI;
    const ce = Math.cos(el), se = Math.sin(el);
    const tHigh = THREE.MathUtils.smoothstep(el, 0.04, 0.9);
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * ch;
      const L = lum(data[i], data[i + 1], data[i + 2]);
      const phi = ((x + 0.5) / W - 0.5) * 2 * Math.PI;
      const cosSun = ce * Math.cos(phi) * sun.x + se * sun.y + ce * Math.sin(phi) * sun.z;
      const toward = Math.pow(Math.max(0, (cosSun + 1) / 2), 3);
      let w = mix(na, nh, toward);
      w = mix(w, nhi, tHigh * (1 - 0.6 * Math.pow(Math.max(0, cosSun), 4)));
      w = mix(w, nn, Math.pow(Math.max(0, cosSun), 10));
      const rel = L / skyAvg;
      if (rel < 0.8) w = mix(w, ns, (0.8 - rel) * 0.5); // sombra das nuvens: cinza-rosado, não vermelho
      const k = 0.85, boost = 1.1;
      data[i] = data[i] * (1 - k) + L * w[0] * boost * k;
      data[i + 1] = data[i + 1] * (1 - k) + L * w[1] * boost * k;
      data[i + 2] = data[i + 2] * (1 - k) + L * w[2] * boost * k;
    }
  }
}

// ------------------------------------------------------------------ texturas PBR
/** Celular (mesmo critério da cena da corrida). */
export const IS_MOBILE = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (typeof window !== 'undefined' && window.innerWidth < 900));

/**
 * No celular, foto maior que 1024 px é reduzida antes de ir para a placa: uma 2048² ocupa ~22 MB
 * de memória de vídeo (com mipmaps), 4× a de 1024², e na tela do telefone não se vê diferença.
 */
export function fitForDevice<T extends THREE.Texture>(t: T, max = 1024): T {
  const im = t.image as { width?: number; height?: number } | undefined;
  if (!IS_MOBILE || (t as THREE.Texture & { isCompressedTexture?: boolean }).isCompressedTexture || !im?.width || !im.height || Math.max(im.width, im.height) <= max) return t;
  const k = max / Math.max(im.width, im.height);
  const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  const ctx = c.getContext('2d'); if (!ctx) return t;
  ctx.drawImage(im as CanvasImageSource, 0, 0, c.width, c.height);
  (im as { close?: () => void }).close?.(); // ImageBitmap: solta a original já
  t.image = c; t.needsUpdate = true;
  return t;
}

const texCache = new Map<string, Promise<THREE.Texture>>();
const texLoader = new THREE.TextureLoader();

export function realTexture(file: string, srgb: boolean): Promise<THREE.Texture> {
  const key = `${file}|${srgb}`;
  let p = texCache.get(key);
  if (!p) {
    // celular: versão KTX2 (comprimida na placa); se faltar, a foto original
    const load = (): Promise<THREE.Texture> => texLoader.loadAsync(`${BASE}textures/${file}`);
    p = (IS_MOBILE ? loadKtx2(`textures/${file.replace(/\.[a-z]+$/, '')}`, srgb).catch(load) : load()).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 16; // o renderizador limita ao máximo da placa; chão nítido em ângulo rasante
      t.userData.shared = true;
      return fitForDevice(t);
    });
    texCache.set(key, p);
  }
  return p;
}

export interface RealMatOptions {
  /** Prefixo dos arquivos em public/textures (ex.: 'asphalt' → asphalt_diff.jpg). */
  name: string;
  /** Repetições por unidade de UV da malha. */
  repeat: [number, number];
  /** Troca a cor-base (diff). Desligado = só relevo/rugosidade (cor do material fica). */
  color?: boolean;
  rough?: boolean;
  normalScale?: number;
  /** Quebra a repetição: mistura uma segunda amostra 7× maior (manchas de verdade, sem padrão). */
  macro?: boolean;
  /**
   * Pedrinhas de perto: a mesma foto em escala ~8× menor modula cor e brilho até ~25 m da câmera
   * (agregado de 6–14 mm visível passando sob o carro; longe some, sem cintilar).
   */
  detail?: boolean;
  /** Multiplica a cor (tingir a grama, escurecer o asfalto). */
  tint?: THREE.ColorRepresentation;
}

/** Instala texturas fotografadas num material que já existe (troca quando carregar). */
export function applyReal<M extends THREE.MeshStandardMaterial>(mat: M, o: RealMatOptions): M {
  const jobs: Promise<void>[] = [];
  const set = (t: THREE.Texture) => { const c = t.clone(); c.repeat.set(o.repeat[0], o.repeat[1]); c.needsUpdate = true; c.userData.shared = false; return c; };
  if (o.color !== false) jobs.push(realTexture(`${o.name}_diff.jpg`, true).then((t) => { mat.map = set(t); }));
  jobs.push(realTexture(`${o.name}_nor.jpg`, false).then((t) => {
    mat.normalMap = set(t); mat.normalScale.set(o.normalScale ?? 1, o.normalScale ?? 1);
    mat.bumpMap = null;
  }));
  if (o.rough) jobs.push(realTexture(`${o.name}_rough.jpg`, false).then((t) => { mat.roughnessMap = set(t); }));
  Promise.all(jobs).then(() => {
    if (o.tint !== undefined) mat.color.set(o.tint);
    else if (o.color !== false) mat.color.set(0xffffff);
    if (o.macro) addMacroVariation(mat);
    if (o.detail) addNearDetail(mat);
    mat.needsUpdate = true;
  }).catch(() => { /* sem rede: fica o procedural */ });
  return mat;
}

/** Agregado do asfalto de perto (ver RealMatOptions.detail). */
function addNearDetail(mat: THREE.MeshStandardMaterial): void {
  const prev = mat.onBeforeCompile; const prevKey = mat.customProgramCacheKey?.() ?? '';
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', /* glsl */`
      #include <roughnessmap_fragment>
      #ifdef USE_MAP
        float nearK = 1.0 - smoothstep(6.0, 26.0, length(vViewPosition));
        if (nearK > 0.0) {
          vec3 dt = texture2D(map, mat2(0.6, 0.8, -0.8, 0.6) * vMapUv * 8.3 + 0.21).rgb;
          float dl = dot(dt, vec3(0.333)) / max(dot(diffuseColor.rgb, vec3(0.333)) + 0.05, 0.08);
          float pebble = clamp(dl, 0.45, 1.8);
          diffuseColor.rgb *= mix(1.0, pebble, 0.45 * nearK);
          roughnessFactor = clamp(roughnessFactor * mix(1.0, 1.15 - 0.25 * pebble, nearK), 0.35, 1.0);
        }
      #endif`);
  };
  mat.customProgramCacheKey = () => prevKey + '+detail';
}

/** Antirrepetição: a cor é modulada por uma amostra da mesma textura em escala 1/7 e rodada. */
function addMacroVariation(mat: THREE.MeshStandardMaterial): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', /* glsl */`
      #include <map_fragment>
      #ifdef USE_MAP
        vec2 muv = mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.137;
        vec3 macro = texture2D(map, muv).rgb;
        float ml = dot(macro, vec3(0.333));
        float ref = dot(texture2D(map, vMapUv * 0.031 + 0.37).rgb, vec3(0.333));
        diffuseColor.rgb *= clamp(0.72 + 0.6 * (ml / max(ref, 0.02)) * 0.5, 0.7, 1.25);
      #endif`);
  };
  mat.customProgramCacheKey = () => 'macro';
}
