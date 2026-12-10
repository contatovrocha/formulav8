/**
 * Pôr do sol durante a corrida: o céu de dia vira "hora dourada" aos poucos (~30 s).
 * Fundo = esfera que mistura os dois HDRIs (dia → dourado) no shader; o sol direcional, a névoa e
 * os reflexos acompanham. O céu dourado é girado para o sol ficar baixo sobre a reta principal.
 */
import * as THREE from 'three';

const vert = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;
const frag = /* glsl */`
  uniform sampler2D dayTex, goldTex;
  uniform float k, dayInt, goldInt, yaw;
  uniform vec3 sunG;
  varying vec3 vDir;
  vec2 eqUv(vec3 d) { return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5); }
  void main() {
    vec3 d = normalize(vDir);
    float c = cos(-yaw), s = sin(-yaw);
    vec3 g = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
    vec3 gold = texture2D(goldTex, eqUv(g)).rgb * goldInt;
    // disco do sol do fim de tarde (amarelo-claro, borda nítida) e o halo laranja em volta
    float mu = max(dot(d, sunG), 0.0);
    gold += vec3(1.0, 0.86, 0.55) * smoothstep(0.99985, 0.99993, mu) * 7.0;
    gold += vec3(1.0, 0.55, 0.18) * pow(mu, 180.0) * 2.2 + vec3(1.0, 0.45, 0.12) * pow(mu, 14.0) * 0.22;
    vec3 col = mix(texture2D(dayTex, eqUv(d)).rgb * dayInt, gold, k);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class SkyBlend {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  constructor(day: THREE.Texture, gold: THREE.Texture, dayInt: number, goldInt: number, yaw: number) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag,
      uniforms: { sunG: { value: new THREE.Vector3(0, 1, 0) }, dayTex: { value: day }, goldTex: { value: gold }, k: { value: 0 }, dayInt: { value: dayInt }, goldInt: { value: goldInt }, yaw: { value: yaw } },
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), this.mat);
    this.mesh.scale.setScalar(9000);
    this.mesh.renderOrder = -2;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'EVO26_Sky_GoldenHour';
  }
  set k(v: number) { this.mat.uniforms.k.value = v; }
  dispose(): void { this.mesh.geometry.dispose(); this.mat.dispose(); }
}

/** Gira um vetor em torno de Y (mesma convenção do shader). */
export function rotY(v: THREE.Vector3, yaw: number): THREE.Vector3 {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return new THREE.Vector3(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
}
