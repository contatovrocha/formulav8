import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { numberTexture } from './textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CarLook {
  color: string;
  accent?: string;
  number: number;
}

export interface WheelDisplay {
  gear: string;
  speed: number;
  rpmFrac: number;
  lapTime: string;
  delta: string;
}

// EVO-26 (cotas conceituais): comprimento 5.630, entre-eixos 3.400, largura 2.000,
// balanços 1.229 (diant.) / 1.005 (tras.), bitolas 1.600 / 1.550, rodas 18" com pneus de
// 720 mm de diâmetro (355 mm de largura na frente, 405 mm atrás). Metros; +z = frente.
export const EVO = { length: 5630, width: 2000, height: 970, wheelbase: 3400, trackF: 1600, trackR: 1550, overF: 1229, overR: 1005, tyreD: 720, tyreWF: 355, tyreWR: 405 };
const FRONT_Z = 1.7;
const REAR_Z = -1.7;
const TRACK_F = 0.8;
const TRACK_R = 0.775;
const R_FRONT = 0.36;
const R_REAR = 0.36;
const W_FRONT = 0.355;
const W_REAR = 0.405;
export const TYRE_RADIUS = 0.36;

export class CarModel {
  readonly group = new THREE.Group();
  readonly cockpitEye = new THREE.Vector3(0, 0.8, 0.02);
  private readonly frontPivots: THREE.Group[] = [];
  private readonly spinners: THREE.Group[] = [];
  private readonly steeringSpin = new THREE.Group();
  private readonly helmet = new THREE.Group();
  private readonly screenCtx: CanvasRenderingContext2D;
  private readonly screenTex: THREE.CanvasTexture;
  private readonly rainLight: THREE.MeshStandardMaterial;
  readonly materials: THREE.Material[] = [];

  constructor(look: CarLook) {
    const paint = this.mat(new THREE.MeshPhysicalMaterial({ color: look.color, metalness: 0.35, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 }));
    const accent = this.mat(new THREE.MeshPhysicalMaterial({ color: look.accent ?? '#f4f4f2', metalness: 0.2, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }));
    const carbon = this.mat(new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.4, roughness: 0.45 }));
    const dark = this.mat(new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.6 }));
    const rubber = this.mat(new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 }));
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

    // assoalho e chassi
    add(new THREE.BoxGeometry(1.6, 0.04, 3.7), carbon, [0, 0.07, -0.25]);
    add(new THREE.BoxGeometry(0.05, 0.05, 3.4), carbon, [0.76, 0.08, -0.25]);
    add(new THREE.BoxGeometry(0.05, 0.05, 3.4), carbon, [-0.76, 0.08, -0.25]);
    add(rbox(0.74, 0.5, 2.1, 0.16), paint, [0, 0.37, 0.55]);
    // bico
    add(new THREE.CylinderGeometry(0.08, 0.24, 1.95, 20), paint, [0, 0.3, 1.95], [Math.PI / 2 + 0.07, 0, 0], [1.45, 1, 0.62]);
    add(new THREE.CylinderGeometry(0.03, 0.09, 1.2, 12), accent, [0, 0.36, 2.1], [Math.PI / 2 + 0.07, 0, 0], [1.2, 1, 0.5]);
    // cockpit
    add(rbox(0.5, 0.12, 0.8, 0.05), dark, [0, 0.6, 0.32]);
    add(rbox(0.66, 0.08, 0.3, 0.03), paint, [0, 0.62, 0.86]);
    // sidepods
    for (const sx of [1, -1]) {
      add(rbox(0.5, 0.42, 1.55, 0.16), paint, [sx * 0.6, 0.33, -0.25], [0, sx * 0.05, 0]);
      add(rbox(0.44, 0.3, 0.04, 0.02), dark, [sx * 0.6, 0.36, 0.53]);
      add(new THREE.BoxGeometry(0.5, 0.03, 1.1), accent, [sx * 0.6, 0.55, -0.4]);
      // retrovisor
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), carbon, [sx * 0.37, 0.68, 0.82], [0, 0, sx * 1.1]);
      add(rbox(0.13, 0.055, 0.04, 0.015), paint, [sx * 0.47, 0.72, 0.82]);
      add(new THREE.PlaneGeometry(0.11, 0.04), this.mat(new THREE.MeshStandardMaterial({ color: 0x9fb5c8, metalness: 1, roughness: 0.05 })), [sx * 0.47, 0.72, 0.798], [0, Math.PI, 0]);
      // bargeboard
      add(new THREE.BoxGeometry(0.02, 0.28, 0.6), carbon, [sx * 0.88, 0.2, 0.75]);
    }
    // tampa do motor + entrada de ar + barbatana
    add(rbox(0.36, 0.4, 0.62, 0.12), paint, [0, 0.82, -0.28]);
    add(rbox(0.22, 0.16, 0.04, 0.04), dark, [0, 0.9, 0.04]);
    add(new THREE.CylinderGeometry(0.1, 0.3, 1.95, 20), paint, [0, 0.58, -1.35], [-Math.PI / 2, 0, 0], [1.4, 1, 1.25]);
    add(new THREE.BoxGeometry(0.02, 0.26, 1.2), accent, [0, 0.88, -1.1], [0.05, 0, 0]);
    // halo
    const ring = new THREE.CatmullRomCurve3([
      [-0.33, 0.6, -0.14], [-0.34, 0.85, 0.12], [-0.24, 0.93, 0.45], [0, 0.95, 0.6], [0.24, 0.93, 0.45], [0.34, 0.85, 0.12], [0.33, 0.6, -0.14],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    add(new THREE.TubeGeometry(ring, 48, 0.026, 10), titanium, [0, 0, 0]);
    const pylon = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.95, 0.6), new THREE.Vector3(0, 0.82, 0.8), new THREE.Vector3(0, 0.63, 0.95)]);
    add(new THREE.TubeGeometry(pylon, 12, 0.03, 8), titanium, [0, 0, 0]);
    // asa dianteira
    add(new THREE.BoxGeometry(2.0, 0.025, 0.5), carbon, [0, 0.1, 2.68]);
    add(new THREE.BoxGeometry(1.8, 0.02, 0.24), accent, [0, 0.17, 2.52], [-0.35, 0, 0]);
    add(new THREE.BoxGeometry(1.7, 0.02, 0.18), paint, [0, 0.24, 2.44], [-0.55, 0, 0]);
    for (const sx of [1, -1]) add(new THREE.BoxGeometry(0.025, 0.28, 0.66), paint, [sx * 0.985, 0.18, 2.6]);
    // asa traseira
    for (const sx of [1, -1]) add(new THREE.BoxGeometry(0.025, 0.56, 0.68), carbon, [sx * 0.5, 0.74, -2.33]);
    add(new THREE.BoxGeometry(1.0, 0.03, 0.34), paint, [0, 0.77, -2.42], [0.18, 0, 0]);
    add(new THREE.BoxGeometry(1.0, 0.025, 0.22), accent, [0, 0.93, -2.53], [0.5, 0, 0]);
    add(new THREE.BoxGeometry(0.06, 0.42, 0.16), carbon, [0, 0.54, -2.3]);
    add(new THREE.BoxGeometry(0.06, 0.3, 0.5), carbon, [0, 0.52, -2.05]);
    add(new THREE.BoxGeometry(0.95, 0.02, 0.14), carbon, [0, 0.44, -2.5]);
    add(new THREE.BoxGeometry(1.05, 0.2, 0.6), carbon, [0, 0.15, -2.15], [-0.25, 0, 0]);
    add(new THREE.BoxGeometry(0.12, 0.06, 0.03), this.rainLight, [0, 0.34, -2.46]);
    // número
    const num = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.21), this.mat(new THREE.MeshStandardMaterial({ map: numberTexture(look.number), transparent: true, roughness: 0.4 })));
    num.position.set(0, 0.405, 1.7); num.rotation.set(-Math.PI / 2 + 0.07, 0, Math.PI); this.group.add(num);
    for (const sx of [1, -1]) {
      const side = num.clone();
      side.position.set(sx * 0.29, 0.75, -0.6); side.rotation.set(0, sx * Math.PI / 2, 0); side.scale.setScalar(0.9);
      this.group.add(side);
    }

    // rodas
    for (const [z, width, R, TRACK_X] of [[FRONT_Z, W_FRONT, R_FRONT, TRACK_F], [REAR_Z, W_REAR, R_REAR, TRACK_R]] as const) {
      for (const sx of [1, -1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * TRACK_X, R, z);
        const spin = new THREE.Group();
        pivot.add(spin);
        add(new THREE.CylinderGeometry(R, R, width, 36), rubber, [0, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], spin);
        add(new THREE.TorusGeometry(R - 0.005, 0.03, 8, 36), rubber, [sx * width / 2, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], spin);
        add(new THREE.CylinderGeometry(0.24, 0.24, width + 0.01, 24), rim, [0, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], spin);
        add(new THREE.TorusGeometry(0.29, 0.012, 6, 36), this.mat(new THREE.MeshStandardMaterial({ color: 0xe8352e, roughness: 0.5 })), [sx * (width / 2 + 0.006), 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], spin);
        add(new THREE.CylinderGeometry(0.06, 0.06, width + 0.03, 6), carbon, [0, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], spin);
        for (let k = 0; k < 5; k++) {
          add(new THREE.BoxGeometry(0.02, 0.4, 0.04), rim, [sx * (width / 2 + 0.004), 0, 0], [(k / 5) * Math.PI, 0, 0], [1, 1, 1], spin);
        }
        this.group.add(pivot);
        this.spinners.push(spin);
        if (z === FRONT_Z) this.frontPivots.push(pivot);
        // suspensão
        for (const [y0, y1, dz] of [[0.28, 0.25, 0.25], [0.28, 0.25, -0.25], [0.48, 0.45, 0.2], [0.48, 0.45, -0.2]]) {
          this.arm(new THREE.Vector3(sx * 0.3, y0, z + dz), new THREE.Vector3(sx * (TRACK_X - 0.12), y1 + 0.05, z), carbon);
        }
      }
    }

    // capacete
    add(new THREE.SphereGeometry(0.15, 24, 16), this.mat(new THREE.MeshPhysicalMaterial({ color: 0xf4f4f2, clearcoat: 1, roughness: 0.25 })), [0, 0.0, 0], [0, 0, 0], [1, 1.05, 1.15], this.helmet);
    add(new THREE.BoxGeometry(0.22, 0.06, 0.08), dark, [0, 0.02, 0.12], [0, 0, 0], [1, 1, 1], this.helmet);
    add(new THREE.BoxGeometry(0.31, 0.03, 0.2), paint, [0, 0.06, -0.02], [0, 0, 0], [1, 1, 1], this.helmet);
    this.helmet.position.set(0, 0.74, 0.18);
    this.group.add(this.helmet);

    // volante
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 144;
    this.screenCtx = canvas.getContext('2d')!;
    this.screenTex = new THREE.CanvasTexture(canvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const wheel = new THREE.Group();
    wheel.position.set(0, 0.67, 0.6);
    wheel.rotation.x = 0.42;
    wheel.add(this.steeringSpin);
    this.group.add(wheel);
    const ws = this.steeringSpin;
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

  private mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private arm(a: THREE.Vector3, b: THREE.Vector3, material: THREE.Material) {
    const len = a.distanceTo(b);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, len, 6), material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  update(steerAngle: number, rollDistance: number): void {
    for (const p of this.frontPivots) p.rotation.y = steerAngle;
    const rot = rollDistance / TYRE_RADIUS;
    for (const s of this.spinners) s.rotation.x = rot;
    this.steeringSpin.rotation.z = -steerAngle * 6;
  }

  setCockpit(on: boolean): void {
    this.helmet.visible = !on;
  }

  setBraking(on: boolean): void {
    this.rainLight.emissiveIntensity = on ? 6 : 2.2;
  }

  updateDisplay(d: WheelDisplay): void {
    const c = this.screenCtx; const w = 256; const h = 144;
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
    this.screenTex.needsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const m of this.materials) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); }
    this.screenTex.dispose();
  }
}

/**
 * Versão leve para os bots: mesma carroceria, mas mesclada em ~1 malha por material
 * (sem volante/cockpit animado). Reduz ~100 draw calls por carro para ~10.
 */
export function bakedCar(look: CarLook, shadows: boolean): { group: THREE.Group; dispose: () => void } {
  const full = new CarModel(look);
  full.group.updateMatrixWorld(true);
  const skip = new Set<THREE.Object3D>();
  full.group.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) skip.add(o); });
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  full.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || skip.has(o)) return;
    let p: THREE.Object3D | null = o; let inWheel = false;
    while (p) { if (p.position.z === 0.6 && p.position.y === 0.67) inWheel = true; p = p.parent; } // volante
    if (inWheel) return;
    const m = o.material as THREE.Material;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!byMat.has(m)) byMat.set(m, []);
    byMat.get(m)!.push(g);
  });
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  for (const [m, list] of byMat) {
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!merged) continue;
    geos.push(merged);
    const mesh = new THREE.Mesh(merged, m);
    mesh.castShadow = shadows; mesh.receiveShadow = false;
    group.add(mesh);
  }
  full.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  return { group, dispose: () => { geos.forEach((g) => g.dispose()); full.dispose(); } };
}
