import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarModel, type CarLook } from './CarModel';

/** Carro em destaque no menu: estúdio escuro, luz de recorte azul e brilho vermelho no chão. */
export class ShowroomScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private car: CarModel;
  private readonly clock = new THREE.Clock();
  private readonly ro: ResizeObserver;

  constructor(private readonly mount: HTMLElement, look: CarLook) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.setClearColor(0x000000, 0);
    mount.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();

    const key = new THREE.SpotLight(0xffffff, 60, 30, 0.5, 0.6, 1.5);
    key.position.set(0, 9, 3); key.target.position.set(0, 0, 0.5); key.castShadow = true;
    this.scene.add(key, key.target);
    for (const sx of [1, -1]) {
      const rim = new THREE.SpotLight(0x3d7bff, 90, 25, 0.45, 0.7, 1.5);
      rim.position.set(sx * 5, 2.5, -3); rim.target.position.set(0, 0.4, 0.5);
      this.scene.add(rim, rim.target);
    }
    const front = new THREE.PointLight(0xff3326, 8, 8, 1.6);
    front.position.set(0, 0.25, 4.5);
    this.scene.add(front);

    const floorTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 512;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(256, 256, 10, 256, 256, 256);
      grad.addColorStop(0, 'rgba(70,80,105,1)'); grad.addColorStop(0.3, 'rgba(24,28,40,0.85)'); grad.addColorStop(0.7, 'rgba(0,0,0,0)');
      g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const floor = new THREE.Mesh(new THREE.CircleGeometry(5, 64), new THREE.MeshStandardMaterial({ map: floorTex, transparent: true, roughness: 0.35, metalness: 0.6 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    this.scene.add(floor);

    this.car = new CarModel(look);
    this.car.group.rotation.y = 0;
    this.scene.add(this.car.group);

    this.camera.position.set(0, 2.3, 8.2);
    this.camera.lookAt(0, 0.45, 0);

    this.ro = new ResizeObserver(this.resize);
    this.ro.observe(mount);
    this.resize();
    this.renderer.setAnimationLoop(this.render);
  }

  setLook(look: CarLook): void {
    this.scene.remove(this.car.group);
    const rot = this.car.group.rotation.y;
    this.car.dispose();
    this.car = new CarModel(look);
    this.car.group.rotation.y = rot;
    this.scene.add(this.car.group);
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.car.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private readonly resize = () => {
    const w = Math.max(1, this.mount.clientWidth); const h = Math.max(1, this.mount.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private readonly render = () => {
    const t = this.clock.getElapsedTime();
    this.car.group.rotation.y = Math.sin(t * 0.3) * 0.16;
    this.renderer.render(this.scene, this.camera);
  };
}
