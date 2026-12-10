/**
 * Cockpit "híbrido" da visão do piloto: a estrutura fotográfica do cockpit (Halo, laterais,
 * banco, bico e pneus dianteiros, recortada com fundo transparente em public/cockpit/frame.webp)
 * vira uma moldura presa à câmera, e por cima dela ficam as peças vivas em 3D: volante que gira,
 * tela, LEDs, luvas e braços. As lâminas dos retrovisores da foto mostram o reflexo ao vivo
 * (texturas das câmeras de RearMirrors). Pelo vão da foto aparece a pista de verdade.
 *
 * A moldura é um plano a FRAME_DIST m do olho: o volante 3D (mais perto) fica na frente dela pelo
 * teste de profundidade. A foto passa pelo mesmo tone mapping do jogo, compensado por `gain`.
 */
import * as THREE from 'three';

/** Retângulos das lâminas dos espelhos na foto (u0, v0, u1, v1; v de baixo para cima), 1344×756 px. */
const PX = (x0: number, y0: number, x1: number, y1: number) => new THREE.Vector4(x0 / 1344, 1 - y1 / 756, x1 / 1344, 1 - y0 / 756);
const RECT_L = PX(44, 286, 218, 354);
const RECT_R = PX(1126, 286, 1300, 354);
export const FRAME_ASPECT = 1344 / 756;
const FRAME_DIST = 0.9;
/** Deslocamento da foto para baixo, em fração da largura da tela (alinha o horizonte da foto ao do jogo). */
const FRAME_DROP = 0; // a câmera do piloto agora é a calibrada pela própria foto

export class PhotoCockpit {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private ready = false;
  private readonly fwd = new THREE.Vector3();
  private readonly upv = new THREE.Vector3();

  constructor() {
    const tex = new THREE.TextureLoader().load('./cockpit/frame.webp', () => { this.ready = true; });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.anisotropy = 4;
    const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: tex }, mirL: { value: black }, mirR: { value: black },
        rectL: { value: RECT_L }, rectR: { value: RECT_R }, gain: { value: 1 },
      },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D map, mirL, mirR; uniform vec4 rectL, rectR; uniform float gain; varying vec2 vUv;
        vec2 inRect(vec4 r) { return (vUv - r.xy) / (r.zw - r.xy); }
        void main(){
          vec4 c = texture2D(map, vUv);
          c.rgb *= gain;
          vec2 l = inRect(rectL), r = inRect(rectR);
          // lâmina do espelho: imagem da câmera traseira, espelhada na horizontal
          if (all(greaterThanEqual(l, vec2(0.0))) && all(lessThanEqual(l, vec2(1.0)))) c = vec4(texture2D(mirL, vec2(1.0 - l.x, l.y)).rgb * 0.88, 1.0);
          else if (all(greaterThanEqual(r, vec2(0.0))) && all(lessThanEqual(r, vec2(1.0)))) c = vec4(texture2D(mirR, vec2(1.0 - r.x, r.y)).rgb * 0.88, 1.0);
          if (c.a < 0.01) discard;
          gl_FragColor = c;
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, depthTest: true,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
  }

  get loaded(): boolean { return this.ready; }

  /** Espelho esquerdo do piloto = x positivo do carro (sx = 1). */
  setMirrors(left: THREE.Texture | null, right: THREE.Texture | null): void {
    if (left) this.mat.uniforms.mirL.value = left;
    if (right) this.mat.uniforms.mirR.value = right;
  }

  /** Compensa a exposição do jogo para a foto sair com o brilho original depois do tone mapping. */
  setGain(g: number): void { this.mat.uniforms.gain.value = g; }

  /** Cola a moldura na frente da câmera, cobrindo a largura da tela. */
  place(cam: THREE.PerspectiveCamera): void {
    cam.updateMatrixWorld();
    const h = 2 * FRAME_DIST * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const w = h * cam.aspect;
    cam.getWorldDirection(this.fwd);
    this.upv.set(0, 1, 0).applyQuaternion(cam.quaternion);
    this.mesh.position.copy(cam.position).addScaledVector(this.fwd, FRAME_DIST).addScaledVector(this.upv, -FRAME_DROP * w);
    this.mesh.quaternion.copy(cam.quaternion);
    this.mesh.scale.set(w, w / FRAME_ASPECT, 1);
    this.mesh.updateMatrixWorld();
  }

  dispose(): void {
    (this.mat.uniforms.map.value as THREE.Texture).dispose();
    this.mat.dispose(); this.mesh.geometry.dispose();
  }
}
