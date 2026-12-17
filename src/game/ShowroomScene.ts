import * as THREE from 'three';
import { quietRenderer } from './glQuiet';
import { LOOK, setupRenderer } from './visual';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarModel, type CarLook } from './CarModel';
import { carGlb, evoGlb, loadEvoGlb, loadTeamGlb, TEAM_MODELS } from './evoGlb';
import { makeFigure, type FigureLook } from './Figure';
import { loadPeople, makeDriver, peopleReady } from './people';
import { humansReady, loadHumans, makeHuman, seedOf, type Human, type HumanClip } from './humans';

export interface ShowroomOptions { view?: 'hero' | 'side' | 'driver' | 'card'; figure?: FigureLook }

/** Estúdio do menu (carro em destaque), da seleção de carro (vista lateral) e da seleção de piloto. */
export class ShowroomScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly renderer = quietRenderer(new THREE.WebGLRenderer({ antialias: true, alpha: true }));
  private car: CarModel;
  private look: CarLook;
  private disposed = false;
  private readonly clock = new THREE.Clock();
  private readonly ro: ResizeObserver;
  private figure: { group: THREE.Group; dispose: () => void } | null = null;
  private human: Human | null = null;
  private humanStep = 0;
  private figLook: FigureLook | null = null;
  private readonly view: 'hero' | 'side' | 'driver' | 'card';
  /** Cartão da seleção: carro novo entra deslizando (de -1 = esquerda, 1 = direita). */
  private slide = { from: 0, t0: -99 };
  /** Direção da entrada que espera a carroceria da equipe terminar de baixar. */
  private pendingDir = 0;
  /** Chamado quando o carro começa a entrar (para tocar o ronco junto). */
  onEnter: ((dir: number) => void) | null = null;

  constructor(private readonly mount: HTMLElement, look: CarLook, opts: ShowroomOptions = {}) {
    this.view = opts.view ?? 'hero';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    setupRenderer(this.renderer, 0.8); // estúdio: mais baixo para o amarelo do bico não estourar no AgX
    this.renderer.shadowMap.enabled = true;
    this.renderer.setClearColor(0x000000, 0);
    // mesma gradação do jogo (contraste/saturação do look.json) sem perder o fundo transparente
    this.renderer.domElement.style.filter = `contrast(${LOOK.render.contrast}) saturate(${LOOK.render.saturation})`;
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
    if (this.view === 'card') {
      // cartão colorido: sem disco de estúdio nem luz vermelha, só a sombra no "chão" do cartão
      floor.visible = false; front.visible = false;
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), new THREE.ShadowMaterial({ opacity: 0.38 }));
      shadow.rotation.x = -Math.PI / 2; shadow.receiveShadow = true;
      this.scene.add(shadow);
      key.position.set(1.5, 9, 0.5); key.angle = 0.7; key.intensity = 80;
      this.scene.traverse((o) => { if (o instanceof THREE.SpotLight && o !== key) o.color.set(0xffffff); });
    }

    this.car = new CarModel(look);
    this.look = look;
    if (this.view === 'card') { this.pendingDir = 1; this.car.group.visible = false; } // 1ª vez: entra pela direita
    this.ensureModel(look);
    // tela de escolha: baixa os carros das outras equipes em segundo plano (troca instantânea no swipe)
    if (this.view === 'card') setTimeout(() => { for (const m of TEAM_MODELS) void loadTeamGlb(m, 'full'); }, 1200);
    this.car.group.rotation.y = 0;
    this.scene.add(this.car.group);

    this.camera.position.set(0, 2.3, 8.2);
    this.camera.lookAt(0, 0.45, 0);
    if (this.view === 'side') { this.camera.position.set(7.6, 1.5, 0.6); this.camera.lookAt(0, 0.4, 0.15); }
    if (this.view === 'card') this.camera.fov = 22; // perfil puro; distância ajustada em resize()
    if (this.view === 'driver') {
      this.car.group.visible = false;
      this.setFigure(opts.figure ?? { suit: look.color, accent: look.accent ?? '#fff' });
      this.camera.fov = 26; this.camera.position.set(0, 1.25, 5.6); this.camera.lookAt(0, 1.0, 0);
    }

    this.ro = new ResizeObserver(this.resize);
    this.ro.observe(mount);
    this.resize();
    this.renderer.setAnimationLoop(this.render);
  }

  setLook(look: CarLook, dir = 0): void {
    this.look = look;
    if (dir) this.pendingDir = dir;
    this.scene.remove(this.car.group);
    const rot = this.car.group.rotation.y;
    this.car.dispose();
    this.car = new CarModel(look);
    this.car.group.rotation.y = rot;
    this.scene.add(this.car.group);
    this.ensureModel(look);
  }

  private ready(look: CarLook): boolean {
    const id = look.body ?? look.model;
    return !!(id ? carGlb('full', id) : evoGlb('full'));
  }

  /** Carrega a carroceria da equipe (e o EVO-26 por baixo) e remonta o carro quando chegar.
   * Na tela de escolha o carro só aparece e desliza quando a carroceria certa já está pronta
   * (antes ele surgia parado no lugar depois do download, sem a entrada pela lateral). */
  private ensureModel(look: CarLook): void {
    if (this.ready(look)) {
      this.car.group.visible = true;
      if (this.view === 'card' && this.pendingDir) {
        this.slide = { from: this.pendingDir, t0: Infinity }; // o relógio começa depois do 1º quadro (compilação)
        this.pendingDir = 0;
      }
      return;
    }
    if (this.view === 'card' && this.pendingDir) this.car.group.visible = false;
    const id = look.body ?? look.model;
    const p = id ? loadTeamGlb(id, 'full') : loadEvoGlb('full');
    void p.then((g) => { if (g && !this.disposed && this.look === look) this.setLook(look); });
  }

  setFigure(look: FigureLook): void {
    if (this.figure) { this.scene.remove(this.figure.group); this.figure.dispose(); }
    this.human = null;
    this.figLook = look;
    // piloto humano animado: respira, olha em volta, conversa, põe e tira o capacete
    const h = humansReady() ? makeHuman({ suit: look.suit, accent: look.accent, helmet: look.helmet ?? look.accent, helmetAccent: look.suit, kind: 'driver', seed: seedOf(look.suit + look.accent + (look.helmet ?? '')) }) : null;
    if (h) {
      this.human = h; this.humanStep = 0;
      this.figure = h;
      this.scene.add(h.group);
      this.nextHumanClip();
      return;
    }
    if (!peopleReady() || !humansReady()) void loadHumans().then((b) => { if (b && !this.disposed && this.figLook === look) this.setFigure(look); });
    // piloto do Blender (capacete, HANS, braços cruzados) com as cores da equipe; o boneco antigo só enquanto carrega
    const d = peopleReady() ? makeDriver({ suit: look.suit, accent: look.accent, helmet: look.helmet ?? look.accent, sponsor: look.sponsor }, 'Arms') : null;
    this.figure = d ?? makeFigure(look, 'hero');
    this.scene.add(this.figure.group);
    if (!d) void loadPeople().then((g) => { if (g && !this.disposed && this.figLook === look) this.setFigure(look); });
  }

  /** Roteiro da tela do piloto: capacete na mão → põe → em pé de capacete → tira → conversa. */
  private nextHumanClip(): void {
    const h = this.human; if (!h) return;
    const seq: HumanClip[] = ['idle_helmet', 'helmet_on', 'idle', 'helmet_off', 'talk'];
    const clip = seq[this.humanStep % seq.length];
    const hold = clip === 'idle_helmet' ? 6 : clip === 'idle' ? 5 : clip === 'talk' ? 6 : 0;
    this.humanStep++;
    if (hold) { h.play(clip, { fade: 0.5 }); this.humanTimer = hold; }
    else { h.play(clip, { fade: 0.4, once: true, then: () => this.nextHumanClip() }); this.humanTimer = Infinity; }
  }

  private humanTimer = 0;
  private lastT = 0;

  dispose(): void {
    this.disposed = true;
    this.figure?.dispose();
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
    if (this.view === 'card') {
      // o carro (~5,6 m) ocupa ~78% da largura, ou a altura se o cartão for largo demais
      const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const d = Math.max(3.3 / (t * this.camera.aspect), 1.5 / t);
      this.camera.position.set(d, 0.55 + d * 0.035, 0.15); this.camera.lookAt(0, 0.62, 0.15);
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private lastDraw = 0;
  // teto de 60 quadros/s nos menus (em monitor de 120/144 Hz a vitrine desenhava o dobro à toa)
  private readonly render = (now?: number) => {
    if (now !== undefined) { const el = now - this.lastDraw, iv = 1000 / 60; if (el < iv - 1.5) return; this.lastDraw = el > 3 * iv ? now : now - (el % iv); }
    const t = this.clock.getElapsedTime();
    if (this.view === 'hero') this.car.group.rotation.y = Math.sin(t * 0.3) * 0.16;
    else if (this.view === 'side') this.car.group.rotation.y = Math.sin(t * 0.25) * 0.08;
    else if (this.view === 'card') {
      // o 1º quadro do carro novo compila os shaders (pode levar meio segundo no celular):
      // ele é desenhado já fora da tela e só então a entrada começa a contar
      if (this.slide.t0 === Infinity) this.slide.t0 = -1;
      else if (this.slide.t0 === -1) { this.slide.t0 = t; this.onEnter?.(this.slide.from); } // ronco junto com o movimento
      const k = this.slide.t0 < 0 ? 0 : Math.min(1, (t - this.slide.t0) / 0.8);
      const e = 1 - Math.pow(1 - k, 3);
      // tela: direita = -z (câmera em +x olhando para -x)
      this.car.group.position.z = this.slide.from ? -this.slide.from * 9 * (1 - e) : 0;
    }
    if (this.human) {
      const dt = Math.min(0.05, t - this.lastT);
      this.humanTimer -= dt;
      if (this.humanTimer <= 0) this.nextHumanClip();
      this.human.update(dt);
      this.human.group.rotation.y = Math.sin(t * 0.15) * 0.18;
    } else if (this.figure) this.figure.group.rotation.y = Math.sin(t * 0.4) * 0.25;
    this.lastT = t;
    this.renderer.render(this.scene, this.camera);
  };
}
