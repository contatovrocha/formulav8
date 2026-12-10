/**
 * Etapa 4 do plano: céu físico com nuvens.
 * O Sky do three (Preetham) dá a cor do céu pelo sol; por cima vai uma cúpula de nuvens
 * procedurais (FBM em 6 oitavas projetado no plano das nuvens) iluminadas pelo sol: borda
 * prateada contra o sol, base azulada na sombra e sumindo no horizonte. A mesma cena (céu +
 * nuvens) vira o mapa de ambiente (PMREM), então a pintura e o carbono refletem as nuvens.
 */
import * as THREE from 'three';

export interface CloudLook {
  /** 0 = céu limpo, 1 = encoberto. */
  cover: number;
  /** Cor da luz do sol nas nuvens (linear). */
  sunColor: THREE.Color;
  /** Cor da base das nuvens, na sombra. */
  shadow: THREE.Color;
}

const vert = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // sempre no fundo
  }`;

const frag = /* glsl */`
  uniform vec3 sunDir, sunColor, shadowColor;
  uniform float cover, time;
  varying vec3 vDir;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 6; i++) { v += a * noise(p); p = r * p * 2.03 + 11.7; a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    if (d.y < 0.005) discard;
    // projeção no plano das nuvens (perspectiva até o horizonte)
    vec2 uv = d.xz / (d.y + 0.06) * 0.9 + vec2(time * 0.006, time * 0.002);
    float base = fbm(uv);
    float detail = fbm(uv * 3.1 + 5.0);
    float n = base * 0.8 + detail * 0.2;
    float th = mix(0.72, 0.36, cover);
    float dens = smoothstep(th, th + 0.22, n);
    if (dens < 0.003) discard;
    // autossombra: densidade um pouco na direção do sol
    vec2 toSun = normalize(sunDir.xz + 1e-4) * 0.06;
    float nS = fbm(uv + toSun) * 0.8 + fbm((uv + toSun) * 3.1 + 5.0) * 0.2;
    float lit = clamp(1.0 - (nS - n) * 6.0 - dens * 0.35, 0.0, 1.0);
    float mu = max(dot(d, sunDir), 0.0);
    float rim = pow(mu, 12.0) * (1.0 - dens) * 2.5; // borda prateada contra o sol
    vec3 col = mix(shadowColor, sunColor, lit) + sunColor * rim;
    float fade = smoothstep(0.005, 0.16, d.y);
    gl_FragColor = vec4(col, dens * fade * 0.96);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class CloudDome {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;

  constructor(sunDir: THREE.Vector3, look: CloudLook) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag,
      uniforms: {
        sunDir: { value: sunDir.clone().normalize() },
        sunColor: { value: look.sunColor.clone() },
        shadowColor: { value: look.shadow.clone() },
        cover: { value: look.cover },
        time: { value: 0 },
      },
      transparent: true, depthWrite: false, depthTest: true, side: THREE.BackSide, fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), this.mat);
    this.mesh.scale.setScalar(9000);
    this.mesh.renderOrder = -1; // logo depois do céu, antes de tudo
    this.mesh.frustumCulled = false;
    this.mesh.name = 'EVO26_Sky_Clouds';
  }

  /** Nuvens andam devagar (segundos de corrida). */
  update(t: number, cameraPos: THREE.Vector3): void {
    this.mat.uniforms.time.value = t;
    this.mesh.position.copy(cameraPos);
  }

  dispose(): void { this.mesh.geometry.dispose(); this.mat.dispose(); }
}

/** Cobertura e cores das nuvens a partir do tema da pista (sol baixo = nuvens douradas). */
export function cloudLookFor(sunElevationDeg: number, sunColorHex: number, turbidity: number, wet: boolean): CloudLook {
  const sun = new THREE.Color(sunColorHex);
  const low = THREE.MathUtils.clamp(1 - sunElevationDeg / 30, 0, 1);
  const sunColor = sun.clone().multiplyScalar(1.1 + 0.5 * low);
  const shadow = new THREE.Color(0.32, 0.36, 0.44).lerp(new THREE.Color(0.42, 0.3, 0.3), low * 0.6);
  const cover = wet ? 0.95 : THREE.MathUtils.clamp(0.25 + turbidity * 0.025, 0.25, 0.55);
  return { cover, sunColor, shadow };
}
