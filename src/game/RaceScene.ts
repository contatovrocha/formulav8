import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { InputController } from './InputController';
import { FormulaVehicle } from '../simulation/FormulaVehicle';
import type { SurfaceEnv, VehicleState } from '../simulation/types';
import { HALF_WIDTH, KERB_WIDTH, Track } from './Track';
import { CarModel, type CarLook } from './CarModel';
import { LapTimer, type LapEvent } from '../simulation/track/LapTimer';
import { EngineAudio } from './audio/EngineAudio';
import type { Quality } from '../settings';

export type CameraMode = 'chase' | 'cockpit' | 'tv';
export type RacePhase = 'grid' | 'lights' | 'racing';

export interface Telemetry {
  speed: number; // km/h
  gear: string;
  rpm: number;
  rpmFrac: number;
  lap: number;
  lapTime: number | null; // s
  lastLap: number | null;
  bestLap: number | null;
  offTrack: boolean;
  lapValid: boolean;
  sectors: (number | null)[];
  bestSectors: (number | null)[];
  phase: RacePhase;
  lightsOn: number;
  jumpStart: boolean;
  paused: boolean;
  x: number;
  z: number;
  heading: number;
}

export interface RaceSceneOptions {
  look: CarLook;
  bestLap: number | null;
  onTelemetry: (t: Telemetry) => void;
  onLap: (lap: LapEvent) => void;
  onToggleCamera: () => void;
  onPause: () => void;
  quality: Quality;
  audio: AudioContext | null;
  volume: number;
}

import { formatLap } from './format';
export { formatLap };

const SUN_ELEVATION = 6;
const SUN_AZIMUTH = 14;

export class RaceScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(62, 1, 0.05, 6000);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly input = new InputController();
  private readonly vehicle = new FormulaVehicle();
  private readonly track: Track;
  private readonly timer = new LapTimer(24, 1.0);
  private engine: EngineAudio | null = null;
  private phase: RacePhase = 'grid';
  private phaseTime = 0;
  private lightsOn = 0;
  private lightsOutAt = 0;
  private jumpStart = false;
  private gridPos = new THREE.Vector3();
  private paused = false;
  private throttle = 0;
  private readonly car: CarModel;
  private readonly sun = new THREE.DirectionalLight(0xffc28a, 3.4);
  private readonly sunDir = new THREE.Vector3();
  private readonly clock = new THREE.Clock();
  private state!: VehicleState;
  private trackIndex = -1;
  private accumulator = 0;
  private cameraMode: CameraMode = 'chase';
  private readonly fixedDt = 1 / 120;
  private simTime = 0;
  private offTrack = false;
  private telemetryTimer = 0;
  private displayTimer = 0;
  private braking = false;
  private camInit = false;

  constructor(private readonly mount: HTMLElement, private readonly opts: RaceSceneOptions) {
    const lite = opts.quality === 'leve';
    this.renderer = new THREE.WebGLRenderer({ antialias: !lite, powerPreference: 'high-performance' });
    this.track = new Track(lite);
    this.timer.bestLap = opts.bestLap;
    this.renderer.setPixelRatio(lite ? 1 : Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(mount.clientWidth, mount.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.62;
    mount.appendChild(this.renderer.domElement);

    this.car = new CarModel(opts.look);
    this.buildWorld();
    this.resetCar();

    this.input.onKey = (key) => {
      if (key === 'c') opts.onToggleCamera();
      if (key === 'r' && !this.paused) this.resetCar(true);
      if (key === 'escape' || key === 'p') opts.onPause();
    };
    if (opts.audio) this.engine = new EngineAudio(opts.audio, opts.volume);
    this.input.attach();
    this.resize();
    window.addEventListener('resize', this.resize);
    this.renderer.setAnimationLoop(this.render);
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.car.setCockpit(mode === 'cockpit');
    this.camInit = false;
  }

  setPaused(p: boolean): void {
    this.paused = p;
    if (p) this.engine?.update(4000, 0, 0, 0);
  }

  setVolume(v: number): void {
    this.engine?.setVolume(v);
  }

  /** Volta ao grid e repete o procedimento de largada. */
  restart(): void {
    this.trackIndex = -1;
    this.resetCar(false);
    const best = this.timer.bestLap; const bestSectors = this.timer.bestSectors;
    Object.assign(this.timer, new LapTimer(24, 1.0));
    this.timer.bestLap = best; this.timer.bestSectors = bestSectors;
    this.phase = 'grid'; this.phaseTime = 0; this.lightsOn = 0; this.jumpStart = false;
    this.paused = false;
    this.setLights(0);
  }

  private setLights(n: number): void {
    this.track.startLights.forEach((m, i) => { m.emissiveIntensity = i < n ? 3 : 0; m.color.setHex(i < n ? 0x550000 : 0x1a0505); });
  }

  minimap(): [number, number][] {
    return this.track.minimap();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.engine?.dispose();
    this.input.detach();
    window.removeEventListener('resize', this.resize);
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => { (material as THREE.MeshStandardMaterial).map?.dispose(); material.dispose(); });
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private buildWorld(): void {
    const sky = new Sky();
    sky.scale.setScalar(10000);
    const u = sky.material.uniforms;
    u.turbidity.value = 7;
    u.rayleigh.value = 2.2;
    u.mieCoefficient.value = 0.006;
    u.mieDirectionalG.value = 0.86;
    const phi = THREE.MathUtils.degToRad(90 - SUN_ELEVATION);
    const theta = THREE.MathUtils.degToRad(SUN_AZIMUTH);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(this.sunDir);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const skyScene = new THREE.Scene();
    skyScene.add(sky);
    this.scene.environment = pmrem.fromScene(skyScene, 0, 0.1, 20000).texture;
    pmrem.dispose();
    this.scene.add(sky);
    this.scene.environmentIntensity = 0.9;
    this.scene.fog = new THREE.Fog(0xd8a77c, 260, 1500);

    this.scene.add(new THREE.HemisphereLight(0xffd9b5, 0x2f3b26, 0.7));
    this.sun.castShadow = true;
    const shadowSize = this.opts.quality === 'leve' ? 1024 : 2048;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    this.scene.add(this.track.group);
    this.scene.add(this.car.group);
  }

  private resetCar(keepLap = false): void {
    const n = this.track.samples.length;
    const idx = keepLap && this.trackIndex >= 0 ? this.trackIndex : (this.track.startIndex - 10 + n) % n;
    const s = this.track.samples[idx];
    const lateral = keepLap ? 0 : 2.8;
    this.state = {
      x: s.pos.x + s.left.x * lateral, z: s.pos.z + s.left.z * lateral,
      heading: Math.atan2(s.tan.x, s.tan.z), speed: 0, steer: 0, rpm: 4000, gear: 0,
      distance: this.state?.distance ?? 0,
    };
    this.trackIndex = idx;
    this.camInit = false;
    if (!keepLap) this.gridPos.set(this.state.x, 0, this.state.z);
  }

  private physicsStep(dt: number): void {
    const q = this.track.query(this.state.x, this.state.z, this.trackIndex);
    const absLat = Math.abs(q.lateral);
    const env: SurfaceEnv = { grip: 1, extraDrag: 0 };
    const onKerb = q.sample.corner && absLat > HALF_WIDTH && absLat < HALF_WIDTH + KERB_WIDTH;
    const runoff = q.sample.corner && absLat < HALF_WIDTH + KERB_WIDTH + 9;
    this.offTrack = absLat > HALF_WIDTH + (q.sample.corner ? KERB_WIDTH : 0.3) + 0.6;
    if (onKerb) env.grip = 0.93;
    if (this.offTrack) {
      if (runoff) { env.grip = 0.85; env.extraDrag = 0.5; }
      else { env.grip = 0.5; env.extraDrag = 2.5 + 0.004 * this.state.speed ** 2; }
    }

    const input = this.input.read();
    this.braking = input.brake > 0;
    this.throttle = input.throttle;
    this.updateStartProcedure(dt);
    const next = this.vehicle.step(this.state, input, dt, env);

    // colisão com os muros
    const nq = this.track.query(next.x, next.z, q.index);
    const limitL = nq.sample.wallL - 1.0;
    const limitR = -(nq.sample.wallR - 1.0);
    if (nq.lateral > limitL || nq.lateral < limitR) {
      const target = THREE.MathUtils.clamp(nq.lateral, limitR, limitL);
      const push = target - nq.lateral;
      next.x += nq.sample.left.x * push;
      next.z += nq.sample.left.z * push;
      const trackHeading = Math.atan2(nq.sample.tan.x, nq.sample.tan.z);
      const forward = Math.cos(next.heading - trackHeading) >= 0;
      const align = forward ? trackHeading : trackHeading + Math.PI;
      const diff = Math.atan2(Math.sin(align - next.heading), Math.cos(align - next.heading));
      next.heading += diff * 0.35;
      next.speed *= 0.55 + 0.4 * Math.cos(diff);
    }
    this.state = next;

    // largada queimada: carro andou antes das luzes apagarem
    if (this.phase !== 'racing' && !this.jumpStart && this.gridPos.distanceTo(new THREE.Vector3(next.x, 0, next.z)) > 1.2) {
      this.jumpStart = true;
    }

    // cronometragem por checkpoints e setores
    const n = this.track.samples.length;
    const rel = (nq.index - this.track.startIndex + n) % n;
    this.trackIndex = nq.index;
    this.simTime += dt;
    const events = this.timer.update(rel / n, this.simTime, this.offTrack, dt);
    if (this.jumpStart && this.timer.lap === 1) this.timer.invalidate('jump-start');
    for (const e of events) if (e.type === 'lap') this.opts.onLap(e);
  }

  private updateStartProcedure(dt: number): void {
    if (this.phase === 'racing') return;
    this.phaseTime += dt;
    if (this.phase === 'grid' && this.phaseTime > 1.5) {
      this.phase = 'lights'; this.phaseTime = 0;
      this.lightsOutAt = 5 + 0.4 + Math.random() * 2.2; // intervalo aleatório controlado
    }
    if (this.phase === 'lights') {
      const on = Math.min(5, Math.floor(this.phaseTime) + 1);
      if (on !== this.lightsOn) { this.lightsOn = on; this.setLights(on); }
      if (this.phaseTime >= this.lightsOutAt) {
        this.phase = 'racing'; this.lightsOn = 0; this.setLights(0);
      }
    }
  }

  private readonly resize = (): void => {
    const width = Math.max(1, this.mount.clientWidth);
    const height = Math.max(1, this.mount.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private readonly render = (): void => {
    const frameDt = Math.min(this.clock.getDelta(), 0.05);
    this.accumulator += frameDt;
    if (this.paused) this.accumulator = 0;
    while (this.accumulator >= this.fixedDt) {
      this.physicsStep(this.fixedDt);
      this.accumulator -= this.fixedDt;
    }

    const s = this.state;
    this.car.group.position.set(s.x, 0, s.z);
    this.car.group.rotation.y = s.heading;
    this.car.update(-s.steer, s.distance);
    this.car.setBraking(this.braking);

    const forward = new THREE.Vector3(Math.sin(s.heading), 0, Math.cos(s.heading));
    const carPos = this.car.group.position;
    const k = this.camInit ? 1 - Math.exp(-frameDt * 7) : 1;
    let fov = 62;
    if (this.cameraMode === 'cockpit') {
      const eye = this.car.group.localToWorld(this.car.cockpitEye.clone());
      this.camera.position.copy(eye);
      this.camera.position.y += Math.sin(this.simTime * 47) * 0.0015 * Math.min(1, Math.abs(s.speed) / 60);
      this.camera.lookAt(eye.clone().addScaledVector(forward, 20).add(new THREE.Vector3(0, -0.45, 0)));
      fov = 74;
    } else {
      const back = this.cameraMode === 'tv' ? 4.6 : 6.2;
      const up = this.cameraMode === 'tv' ? 0.95 : 1.75;
      const desired = carPos.clone().addScaledVector(forward, -back).add(new THREE.Vector3(0, up, 0));
      this.camera.position.lerp(desired, k);
      this.camera.lookAt(carPos.clone().addScaledVector(forward, 5).add(new THREE.Vector3(0, 0.75, 0)));
      fov = 58 + Math.min(14, Math.abs(s.speed) * 0.14);
    }
    this.camInit = true;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, frameDt * 4);
      this.camera.updateProjectionMatrix();
    }

    this.sun.position.copy(carPos).addScaledVector(this.sunDir, 250);
    this.sun.target.position.copy(carPos);

    this.engine?.update(this.paused ? 4000 : s.rpm, this.paused ? 0 : this.throttle, Math.abs(s.speed), this.paused ? 0 : s.slip ?? 0);
    const t = this.timer;
    const lapTime = t.lapStart === null ? null : this.simTime - t.lapStart;
    const gear = s.gear === -1 ? 'R' : s.gear === 0 ? 'N' : String(s.gear);
    const rpmFrac = THREE.MathUtils.clamp((s.rpm - 4000) / 8000, 0, 1);
    this.displayTimer += frameDt;
    if (this.displayTimer > 0.1) {
      this.displayTimer = 0;
      const delta = t.bestLap !== null && t.lastLap !== null ? t.lastLap - t.bestLap : 0;
      this.car.updateDisplay({ gear, speed: Math.abs(s.speed) * 3.6, rpmFrac, lapTime: formatLap(lapTime), delta: `${delta >= 0 ? '+' : '-'}${Math.abs(delta).toFixed(3)}` });
    }
    this.telemetryTimer += frameDt;
    if (this.telemetryTimer > 1 / 15) {
      this.telemetryTimer = 0;
      this.opts.onTelemetry({
        speed: Math.abs(s.speed) * 3.6, gear, rpm: s.rpm, rpmFrac, lap: Math.max(1, t.lap), lapTime,
        lastLap: t.lastLap, bestLap: t.bestLap, offTrack: this.offTrack, x: s.x, z: s.z, heading: s.heading,
        lapValid: t.valid, sectors: [...t.currentSectors], bestSectors: [...t.bestSectors],
        phase: this.phase, lightsOn: this.lightsOn, jumpStart: this.jumpStart, paused: this.paused,
      });
    }

    this.renderer.render(this.scene, this.camera);
  };
}
