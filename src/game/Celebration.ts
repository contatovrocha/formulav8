/**
 * Festa depois da corrida: vencedor de pé em cima do carro com fogos de artifício, depois o
 * pódio com os três primeiros (hino, troféus erguidos e banho de espumante).
 * Pilotos, troféus, garrafas e pódio vêm do Blender (people.ts); as partículas são daqui.
 */
import * as THREE from 'three';
import { makeDriver, propClone, type DriverFigure, type DriverLook, type DriverPose } from './people';
import { humansReady, makeHuman, seedOf, type Human } from './humans';

// ------------------------------------------------------------------ partículas simples (pool)
class Burst {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly base: Float32Array;
  private next = 0;
  constructor(private readonly max: number, size: number, private readonly drag: number, private readonly gravity: number, additive: boolean) {
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.base = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -9999;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({
      size, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: !additive,
    }));
    this.points.frustumCulled = false;
  }
  emit(p: THREE.Vector3, v: THREE.Vector3, c: THREE.Color, life: number): void {
    const i = this.next; this.next = (this.next + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3);
    this.base.set([c.r, c.g, c.b], i * 3); this.life[i] = life;
  }
  update(dt: number): void {
    const k = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -9999; continue; }
      this.life[i] -= dt;
      this.vel[i * 3] *= k; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.gravity * dt; this.vel[i * 3 + 2] *= k;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const f = Math.min(1, this.life[i] * 1.6);
      this.col[i * 3] = this.base[i * 3] * f; this.col[i * 3 + 1] = this.base[i * 3 + 1] * f; this.col[i * 3 + 2] = this.base[i * 3 + 2] * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
  dispose(): void { this.points.geometry.dispose(); (this.points.material as THREE.Material).dispose(); }
}

const FIREWORK_COLORS = [0xff3b2f, 0xffd24a, 0xffffff, 0xff8a3d, 0x7fd0ff, 0xff4fa3];

/** Fogos de artifício: rojões explodindo em esferas de faíscas sobre a reta. */
export class Fireworks {
  private readonly sparks = new Burst(5000, 0.9, 0.9, 3.2, true);
  private timer = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly c = new THREE.Color();
  constructor(scene: THREE.Scene, private readonly center: THREE.Vector3, private readonly spread: THREE.Vector3) {
    scene.add(this.sparks.points);
  }
  update(dt: number): void {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.35 + Math.random() * 0.6;
      const p = this.tmp.copy(this.center).add(new THREE.Vector3((Math.random() - 0.5) * this.spread.x, 35 + Math.random() * this.spread.y, (Math.random() - 0.5) * this.spread.z));
      this.c.setHex(FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)]);
      const speed = 14 + Math.random() * 10;
      for (let i = 0; i < 260; i++) {
        this.v.randomDirection().multiplyScalar(speed * (0.75 + Math.random() * 0.25));
        this.sparks.emit(p, this.v, this.c, 1.4 + Math.random() * 0.9);
      }
    }
    this.sparks.update(dt);
  }
  dispose(): void { this.sparks.points.removeFromParent(); this.sparks.dispose(); }
}

// ------------------------------------------------------------------ piloto em cima do carro
export class WinnerOnCar {
  readonly group = new THREE.Group();
  private readonly fig: DriverFigure | null;
  private readonly alt: DriverFigure | null;
  /** Piloto humano animado (humans.glb): pula com os punhos para o alto e depois acena. */
  private readonly human: Human | null;
  private waving = false;
  private climbing = false;
  private since = 0;
  constructor(look: DriverLook, code = '') {
    this.human = humansReady() ? makeHuman({ suit: look.suit, accent: look.accent, helmet: look.helmet, helmetAccent: look.suit, kind: 'driver', seed: seedOf(code || look.suit) }) : null;
    if (this.human) {
      this.fig = null; this.alt = null;
      this.group.add(this.human.group);
      // sai do cockpit (clipe no referencial do carro) e termina de pé no chassi, onde este grupo fica
      const h = this.human;
      h.group.position.set(0, -0.56, -0.55);
      this.climbing = true;
      h.play('climb_out', { fade: 0, once: true, then: () => {
        h.group.position.set(0, 0, 0); this.climbing = false; this.since = 0;
        h.play('celebrate', { fade: 0 });
      } });
      return;
    }
    this.fig = makeDriver(look, 'Car');
    this.alt = makeDriver(look, 'Wave');
    if (this.fig) this.group.add(this.fig.group);
    if (this.alt) { this.alt.group.visible = false; this.group.add(this.alt.group); }
  }
  get ok(): boolean { return this.fig !== null || this.human !== null; }
  /** Pula de alegria e alterna punhos erguidos / aceno para a torcida. */
  update(t: number, dt = 1 / 60): void {
    if (this.human) {
      this.since += dt;
      const wave = !this.climbing && this.since % 8 > 4.8;
      if (wave !== this.waving) { this.waving = wave; this.human.play(wave ? 'wave' : 'celebrate', { fade: 0.4 }); }
      this.human.update(dt);
      return;
    }
    const jump = Math.max(0, Math.sin(t * 5.2)) * 0.06 * (Math.sin(t * 0.7) > -0.3 ? 1 : 0);
    this.group.children.forEach((c) => { c.position.y = jump; });
    if (this.fig && this.alt) { const wave = t % 7 > 5; this.fig.group.visible = !wave; this.alt.group.visible = wave; }
    this.group.rotation.y = Math.sin(t * 0.5) * 0.25;
  }
  dispose(): void { this.fig?.dispose(); this.alt?.dispose(); this.human?.dispose(); }
}

// ------------------------------------------------------------------ pódio
export interface PodiumEntry { look: DriverLook; code: string }

function backdropTexture(title: string, entries: PodiumEntry[]): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1024;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 1024); grd.addColorStop(0, '#0b1324'); grd.addColorStop(1, '#16233d');
  g.fillStyle = grd; g.fillRect(0, 0, 2048, 1024);
  // trama fina de painel de LED
  g.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < 1024; y += 6) g.fillRect(0, y, 2048, 2);
  g.fillStyle = '#ffd700'; g.fillRect(0, 70, 2048, 8); g.fillRect(0, 946, 2048, 8);
  g.font = '900 92px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#ffffff';
  g.fillText('FORMULA CAREER', 1024, 190);
  g.font = '600 46px system-ui, sans-serif'; g.fillStyle = '#c9d4ea';
  g.fillText(title.toUpperCase(), 1024, 262);
  // faixas com as cores das equipes no lugar das bandeiras (2º, 1º, 3º)
  const order = [entries[1], entries[0], entries[2]];
  order.forEach((e, i) => {
    if (!e) return;
    const x = 360 + i * 520; const y = 360;
    g.fillStyle = e.look.suit; g.fillRect(x, y, 300, 190);
    g.fillStyle = e.look.accent; g.fillRect(x, y + 120, 300, 40);
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 4; g.strokeRect(x, y, 300, 190);
    g.font = '800 64px system-ui, sans-serif'; g.fillStyle = '#ffffff'; g.fillText(e.code, x + 150, y + 270);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

interface Stand { figs: Partial<Record<DriverPose, DriverFigure>>; trophy: THREE.Object3D | null; bottle: THREE.Object3D | null; root: THREE.Group; tip: THREE.Object3D; human: Human | null }

export class PodiumStage {
  readonly group = new THREE.Group();
  private readonly stands: Stand[] = [];
  private readonly spray = new Burst(2400, 0.07, 1.2, 9.8, false);
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly foam = new THREE.Color(0xfff6dc);
  private stage = -1;
  private sprayT = 0;
  constructor(scene: THREE.Scene, title: string, entries: PodiumEntry[]) {
    scene.add(this.spray.points);
    // piso (carpete) e painel ao fundo, para o palco não depender do cenário em volta
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x1f5a34, roughness: 0.95 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(13, 0.1, 8), floorMat); floor.position.set(0, -0.05, 0.6); floor.receiveShadow = true;
    const tex = backdropTexture(title, entries);
    const wallMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35 });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(13, 6.5, 0.3), wallMat); wall.position.set(0, 3.25, -2.6);
    this.group.add(floor, wall);
    this.disposables.push(floorMat, floor.geometry, wallMat, wall.geometry, tex);
    const podium = propClone('Podium'); if (podium) this.group.add(podium);
    const spots: [number, number][] = [[0, 0.5], [-2.3, 0.32], [2.3, 0.22]];
    entries.slice(0, 3).forEach((e, i) => {
      const root = new THREE.Group(); root.position.set(spots[i][0], spots[i][1], 0);
      // os de fora ficam levemente virados para o centro
      root.rotation.y = i === 1 ? 0.18 : i === 2 ? -0.18 : 0;
      const figs: Stand['figs'] = {};
      const human = humansReady() ? makeHuman({ suit: e.look.suit, accent: e.look.accent, kind: 'driver', seed: seedOf(e.code) }) : null;
      if (human) {
        human.setHelmet(false); // no pódio já sem capacete
        human.play('anthem', { fade: 0 });
        root.add(human.group); this.disposables.push(human);
        this.group.add(root);
        this.stands.push({ figs, trophy: null, bottle: null, root, tip: new THREE.Object3D(), human });
        return;
      }
      for (const pose of ['Stand', 'Trophy', 'Spray'] as DriverPose[]) {
        const f = makeDriver(e.look, pose);
        if (!f) continue;
        f.group.visible = pose === 'Stand';
        root.add(f.group); figs[pose] = f; this.disposables.push(f);
      }
      const trophy = propClone('Trophy');
      if (trophy) { trophy.scale.setScalar(i === 0 ? 1.15 : 0.9); root.add(trophy); }
      const bottle = propClone('Bottle');
      const tip = new THREE.Object3D(); tip.position.set(0, 0.35, 0);
      if (bottle) { bottle.add(tip); root.add(bottle); }
      this.group.add(root);
      this.stands.push({ figs, trophy, bottle, root, tip, human: null });
    });
    this.setStage(0);
  }

  /** 0 = hino (em pé, troféu e garrafa no degrau) · 1 = troféus erguidos · 2 = banho de espumante. */
  private setStage(n: number): void {
    if (n === this.stage) return;
    this.stage = n;
    const pose: DriverPose = n === 0 ? 'Stand' : n === 1 ? 'Trophy' : 'Spray';
    for (const s of this.stands) {
      if (s.human) { s.human.play(n === 0 ? 'anthem' : n === 1 ? 'trophy' : 'spray', { fade: 0.5, at: 0 }); continue; }
      for (const [p, f] of Object.entries(s.figs)) f!.group.visible = p === pose;
      const fig = s.figs[pose];
      const hands = fig?.hands ?? [];
      const mid = hands.length === 2 ? hands[0].clone().add(hands[1]).multiplyScalar(0.5) : new THREE.Vector3(0, 1.2, 0.3);
      if (s.trophy) {
        if (n === 1) { s.trophy.position.set(mid.x, mid.y - 0.32 * s.trophy.scale.y, mid.z); }
        else { s.trophy.position.set(-0.42, 0, 0.32); }
      }
      if (s.bottle) {
        if (n === 2) { s.bottle.position.set(mid.x, mid.y - 0.1, mid.z); s.bottle.rotation.set(0.95, 0, 0); }
        else { s.bottle.position.set(0.4, 0, 0.35); s.bottle.rotation.set(0, 0, 0); }
      }
    }
  }

  update(t: number, dt: number): void {
    this.setStage(t < 4.5 ? 0 : t < 9.5 ? 1 : 2);
    if (this.stage === 1) {
      // troféus sobem e descem (comemorando)
      for (const s of this.stands) if (s.trophy) s.trophy.position.y += Math.sin(t * 6) * 0.004;
    }
    this.stands.forEach((s, i) => {
      if (!s.human) return;
      // no espumante cada um mira num lado: o vencedor varre o palco, os outros dois se viram para ele
      const base = i === 1 ? 0.18 : i === 2 ? -0.18 : 0;
      const aim = this.stage !== 2 ? base : i === 0 ? Math.sin(t * 1.1) * 0.55 : i === 1 ? 0.85 + Math.sin(t * 1.7) * 0.2 : -0.85 + Math.sin(t * 1.5 + 1) * 0.2;
      s.root.rotation.y += (aim - s.root.rotation.y) * (1 - Math.exp(-dt * 2.5));
      s.human.update(dt);
    });
    if (this.stage === 2) {
      this.stands.forEach((s, i) => {
        if (s.human) {
          // espumante sai da boca da garrafa depois de sacudir (o clipe aponta a garrafa a partir de ~1 s)
          const ct = (this.sprayT += dt / 3);
          if (ct < 1.0) return;
          s.root.updateMatrixWorld(true);
          const p = s.human.bottleTip(this.tmp);
          const base = s.human.bottleBone.getWorldPosition(new THREE.Vector3());
          const dir = p.clone().sub(base).normalize();
          for (let k = 0; k < 14; k++) {
            this.v.copy(dir).multiplyScalar(5.5 + Math.random() * 3).add(new THREE.Vector3((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.4));
            this.spray.emit(p, this.v, this.foam, 0.9 + Math.random() * 0.6);
          }
          return;
        }
        if (!s.bottle) return;
        // cada um mira num companheiro, balançando a garrafa
        const aim = i === 0 ? Math.sin(t * 1.3) * 0.6 : i === 1 ? -0.5 + Math.sin(t * 1.7) * 0.25 : 0.5 + Math.sin(t * 1.5) * 0.25;
        s.bottle.rotation.set(0.95 + Math.sin(t * 9 + i) * 0.12, 0, aim);
        s.root.updateMatrixWorld(true);
        const p = s.tip.getWorldPosition(this.tmp);
        const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(s.tip.getWorldQuaternion(new THREE.Quaternion()));
        for (let k = 0; k < 14; k++) {
          this.v.copy(dir).multiplyScalar(5.5 + Math.random() * 3).add(new THREE.Vector3((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.4));
          this.spray.emit(p, this.v, this.foam, 0.9 + Math.random() * 0.6);
        }
      });
    }
    this.spray.update(dt);
  }

  dispose(): void {
    this.spray.points.removeFromParent(); this.spray.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }
}
