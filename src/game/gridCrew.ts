/**
 * Cena do grid antes da largada: o piloto do jogador conversa com o engenheiro com o capacete na
 * mão, põe o capacete, sobe no carro e se acomoda; mecânicos trabalham em volta do carro dele e
 * dos carros vizinhos (ajoelhados nas rodas, de braços cruzados, aplaudindo).
 *
 * Tudo no referencial do carro: +z = frente, +x = esquerda do piloto.
 */
import * as THREE from 'three';
import { makeHuman, seedOf, type Human, type HumanClip, type HumanLook } from './humans';

export const GRID_INTRO_TIME = 11.8;

interface Crew { h: Human; near: boolean }

/** Onde ficam os mecânicos de cada carro: [x, z, rotação, clipe]. */
const PLAYER_CREW: [number, number, number, HumanClip][] = [
  [1.05, 1.55, -Math.PI / 2, 'mech_kneel'],   // roda dianteira esquerda
  [-1.05, -1.45, Math.PI / 2, 'mech_kneel'],  // roda traseira direita
  [-1.75, 2.6, -2.5, 'mech_clap'],
  [0.15, 4.3, Math.PI, 'mech_idle'],
];
const BOT_CREW: [number, number, number, HumanClip][] = [
  [1.05, 1.55, -Math.PI / 2, 'mech_kneel'],
  [-1.8, 0.4, Math.PI / 2 + 0.3, 'mech_idle'],
];

export class GridCrew {
  readonly group = new THREE.Group();
  private readonly crew: Crew[] = [];
  private readonly driver: Human | null;
  private readonly engineer: Human | null;
  private readonly driverRoot = new THREE.Group();
  private stage = 0;
  private t = 0;
  /** O piloto já está sentado (o carro volta a mostrar o piloto dele). */
  seated = false;

  constructor(
    private readonly carGroup: THREE.Object3D,
    playerLook: HumanLook & { code: string },
    bots: { group: THREE.Object3D; look: HumanLook }[],
    stress = false,
    nearBots = 7,
  ) {
    // piloto do jogador
    this.driver = makeHuman({ ...playerLook, kind: 'driver', seed: seedOf(playerLook.code) });
    this.engineer = makeHuman({ suit: playerLook.suit, accent: playerLook.accent, kind: 'mech', seed: seedOf(playerLook.code + 'eng') });
    const mechLook: HumanLook = { suit: playerLook.suit, accent: playerLook.accent, kind: 'mech' };
    if (this.driver) {
      this.driverRoot.add(this.driver.group);
      this.carGroup.add(this.driverRoot);
      // ao lado do cockpit (esquerda do carro), de frente para a câmera e para o engenheiro
      this.driver.group.position.set(0.82, 0, 0.28);
      this.driver.group.rotation.y = 0.5;
      this.driver.play('talk', { fade: 0 });
    }
    if (this.engineer) {
      this.engineer.group.position.set(0.55, 0, 1.3);
      this.engineer.group.rotation.y = 2.9;
      this.engineer.play('talk', { fade: 0 });
      this.engineer.setHelmet(false);
      this.group.add(this.engineer.group);
    }
    PLAYER_CREW.forEach(([x, z, ry, clip], i) => {
      const h = makeHuman({ ...mechLook, seed: seedOf(playerLook.code + i) });
      if (!h) return;
      h.group.position.set(x, 0, z); h.group.rotation.y = ry; h.play(clip, { fade: 0 });
      this.group.add(h.group); this.crew.push({ h, near: true });
    });
    this.carGroup.add(this.group); // mecânicos no referencial do carro (ele está parado no grid)
    // carros vizinhos (os mais próximos; ?gridfull põe em todos para medir desempenho)
    const n = stress ? bots.length : Math.min(bots.length, nearBots);
    for (let k = 0; k < n; k++) {
      const b = bots[k];
      const holder = new THREE.Group();
      BOT_CREW.forEach(([x, z, ry, clip], i) => {
        const h = makeHuman({ suit: b.look.suit, accent: b.look.accent, kind: 'mech', seed: seedOf(b.look.suit + k + i) });
        if (!h) return;
        h.group.position.set(x, 0, z); h.group.rotation.y = ry; h.play(clip, { fade: 0 });
        holder.add(h.group); this.crew.push({ h, near: false });
      });
      if (stress) {
        // teste de carga: o piloto de cada carro também em pé ao lado
        const d = makeHuman({ suit: b.look.suit, accent: b.look.accent, helmet: b.look.helmet, kind: 'driver', seed: seedOf(b.look.suit + k) });
        if (d) { d.group.position.set(0.85, 0, 0.3); d.group.rotation.y = -Math.PI / 2; d.play('idle_helmet', { fade: 0 }); holder.add(d.group); this.crew.push({ h: d, near: false }); }
      }
      b.group.add(holder);
      this.extraHolders.push(holder);
    }
  }

  private readonly extraHolders: THREE.Group[] = [];

  get ok(): boolean { return this.driver !== null; }

  /** Cabeça do piloto (mundo), para a câmera da TV acompanhar. */
  focus(out: THREE.Vector3): THREE.Vector3 {
    const head = this.driver?.group.getObjectByName('head');
    if (head) return head.getWorldPosition(out);
    return this.carGroup.getWorldPosition(out).add(new THREE.Vector3(0, 1, 0));
  }

  update(dt: number, camPos: THREE.Vector3): void {
    this.t += dt;
    const d = this.driver;
    if (d) {
      if (this.stage === 0 && this.t > 1.6) { this.stage = 1; d.play('helmet_on', { fade: 0.4 }); }
      if (this.stage === 1 && this.t > 6.0) { this.stage = 15; d.play('idle', { fade: 0.3, at: 0 }); }
      if (this.stage === 15) {
        // vira para o carro antes de subir
        const k = THREE.MathUtils.smoothstep(this.t, 6.0, 6.7);
        d.group.rotation.y = THREE.MathUtils.lerp(0.5, -Math.PI / 2, k);
      }
      if (this.stage === 15 && this.t > 6.7) {
        // passa para o referencial do carro: o clipe de entrar já traz a posição ao lado do cockpit
        this.stage = 2;
        d.group.position.set(0, 0, 0); d.group.rotation.y = 0;
        d.play('climb_in', { fade: 0.15 });
      }
      if (this.stage === 2 && this.t > 11.45) { this.stage = 3; this.seated = true; d.group.visible = false; }
      d.update(dt);
    }
    if (this.engineer) {
      if (this.stage >= 1 && this.engineer.clip === 'talk') this.engineer.play('mech_idle', { fade: 0.6 });
      this.engineer.update(dt);
    }
    // LOD e ritmo: longe da câmera usa o corpo leve e atualiza a 1/2 da taxa
    const p = new THREE.Vector3();
    for (const c of this.crew) {
      c.h.group.getWorldPosition(p);
      const d2 = p.distanceToSquared(camPos);
      c.h.setDetail(d2 < 14 * 14);
      c.h.group.visible = d2 < 90 * 90;
      if (c.h.group.visible) c.h.update(dt);
    }
  }

  /** Vai embora no fim da apresentação (o grid fica limpo para a largada). */
  dispose(): void {
    this.driver?.dispose(); this.engineer?.dispose();
    this.crew.forEach((c) => c.h.dispose());
    this.driverRoot.removeFromParent();
    this.extraHolders.forEach((h) => h.removeFromParent());
    this.group.removeFromParent();
  }

  get humans(): number { return this.crew.length + (this.driver ? 1 : 0) + (this.engineer ? 1 : 0); }
}
