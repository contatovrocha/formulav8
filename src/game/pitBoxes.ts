/**
 * Boxes das equipes no pit lane: interior das garagens (piso, paredes, luzes, pneus, armários,
 * monitores e o nome da equipe), a equipe de mecânicos em formação na baia, os macacos dianteiro e
 * traseiro (front jack / rear jack), as pistolas pneumáticas e os jogos de pneus com cobertor.
 *
 * Referencial: um grupo na linha de largada, girado com a reta (x local = esquerda da pista, z local
 * = metros a partir da linha), o mesmo de Track.buildStartArea e de simulation/pitLane.ts. Cada baia
 * tem o seu grupo com o referencial do carro parado (x = esquerda do carro, z = frente).
 */
import * as THREE from 'three';
import { PIT, boxS } from '../simulation/pitLane';
import type { PitStopPlan } from '../simulation/pitCrew';
import { mergeStaticByMaterial } from './drawCalls';
import { makeHuman, humansReady, seedOf, type Human } from './humans';
import { GARAGE_DEPTH, GARAGE_HEIGHT } from './Track';

export interface PitTeam { name: string; color: string; accent: string }

/** Rodas do carro parado (x, z) no referencial do carro: eixos a ±1,7 m, bitola ~1,6 m. */
const WHEELS: [number, number][] = [[0.8, 1.7], [-0.8, 1.7], [0.8, -1.7], [-0.8, -1.7]];
const LIFT = 0.14;

type Role = 'gun' | 'off' | 'on' | 'jackF' | 'jackR' | 'stab' | 'chief';
interface Member { h: Human; role: Role; wheel: number; ready: THREE.Vector3; work: THREE.Vector3; ry: number }

const smooth = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

/** Texto da equipe para o fundo da garagem e a faixa da fachada. */
function teamTexture(team: PitTeam, w: number, h: number, big: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, w, h); grd.addColorStop(0, team.color); grd.addColorStop(1, '#0b0d12');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.fillStyle = team.accent; g.fillRect(0, big ? h * 0.78 : h - 8, w, big ? h * 0.05 : 8);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${Math.round(h * (big ? 0.2 : 0.5))}px Arial`;
  g.fillText(team.name.toUpperCase(), w / 2, big ? h * 0.42 : h * 0.5, w * 0.9);
  if (big) { g.font = `700 ${Math.round(h * 0.08)}px Arial`; g.globalAlpha = 0.75; g.fillText('PIT CREW · GARAGE', w / 2, h * 0.64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Tela dos monitores da garagem: tempos e telemetria (texto fictício). */
function screenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 144;
  const g = c.getContext('2d')!;
  g.fillStyle = '#05070c'; g.fillRect(0, 0, 256, 144);
  g.font = 'bold 13px monospace'; g.fillStyle = '#9ef0c8';
  ['LAP   S1     S2     S3', '12  27.3   35.5   29.6', '13  27.1   35.6   29.4', 'TYRE  FL 92  FR 95', 'FUEL  STD  58%'].forEach((l, i) => g.fillText(l, 10, 22 + i * 24));
  g.strokeStyle = '#ffd700'; g.beginPath(); for (let x = 0; x < 256; x += 4) g.lineTo(x, 132 - 10 * Math.sin(x * 0.07) - 4 * Math.sin(x * 0.23)); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Interior das 11 garagens. Estático: tudo vira poucas malhas (por material) e instâncias.
 * `lite` (celular): sem monitores nem armários, metade dos pneus nas prateleiras.
 */
export function buildGarages(teams: PitTeam[], lite: boolean): THREE.Group {
  const g = new THREE.Group(); g.name = 'EVO26_Garages';
  const G0 = PIT.garage, G1 = PIT.garage + GARAGE_DEPTH, H = GARAGE_HEIGHT;
  const half = PIT.boxGap / 2;
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.32, metalness: 0.05, emissive: 0x30343a, emissiveIntensity: 0.35 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf2f3f4, roughness: 0.7, emissive: 0x9aa0a6, emissiveIntensity: 0.18 });
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.8 });
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.2 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0, shadow = false) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; m.castShadow = shadow; g.add(m); return m;
  };
  const z0 = boxS(0) - half, z1 = boxS(PIT.teams - 1) + half;
  // piso de epóxi claro (o concreto do pit lane termina na fachada) e forro escuro com luminárias
  const floorGeo = new THREE.PlaneGeometry(G1 - G0, z1 - z0); floorGeo.rotateX(-Math.PI / 2);
  add(floorGeo, floorMat, (G0 + G1) / 2, 0.014, (z0 + z1) / 2);
  const ceilGeo = new THREE.PlaneGeometry(G1 - G0, z1 - z0); ceilGeo.rotateX(Math.PI / 2);
  add(ceilGeo, ceilMat, (G0 + G1) / 2, H - 0.02, (z0 + z1) / 2);
  // paredes entre garagens (uma a cada 16 m)
  const divGeo = new THREE.BoxGeometry(G1 - G0, H, 0.3);
  for (let k = 0; k <= PIT.teams; k++) add(divGeo, wallMat, (G0 + G1) / 2, H / 2, z0 + k * PIT.boxGap, 0, true);
  const lampGeo = new THREE.BoxGeometry(0.25, 0.05, 5.5);
  const backGeo = new THREE.PlaneGeometry(PIT.boxGap - 0.3, H);
  const headGeo = new THREE.PlaneGeometry(PIT.boxGap - 0.6, 1.1);
  for (let t = 0; t < PIT.teams; t++) {
    const sb = boxS(t); const team = teams[t] ?? teams[0];
    for (const dx of [2.5, 5, 7.5]) add(lampGeo, lightMat, G0 + dx, H - 0.06, sb);
    // fundo com as cores e o nome da equipe; faixa com o nome na fachada, sobre a porta
    const back = new THREE.MeshStandardMaterial({ map: teamTexture(team, 512, 160, true), roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.25 });
    back.emissiveMap = back.map;
    add(backGeo, back, G1 - 0.05, H / 2, sb, -Math.PI / 2);
    const head = new THREE.MeshStandardMaterial({ map: teamTexture(team, 1024, 72, false), roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.4 });
    head.emissiveMap = head.map;
    add(headGeo, head, G0 - 0.03, H + 0.7, sb, -Math.PI / 2);
  }
  // prateleiras de pneus (dos dois lados de cada garagem) com pneus empilhados — instanciados
  const rackGeo = new THREE.BoxGeometry(2.6, 2.2, 0.9);
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.6, metalness: 0.4 });
  const tyreGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.38, 18); tyreGeo.rotateZ(Math.PI / 2);
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.85 });
  const perRack = lite ? 4 : 8;
  const tyres = new THREE.InstancedMesh(tyreGeo, rubber, PIT.teams * 2 * perRack);
  const m4 = new THREE.Matrix4(); let n = 0;
  for (let t = 0; t < PIT.teams; t++) {
    const sb = boxS(t);
    for (const side of [-1, 1]) {
      const rz = sb + side * (half - 0.75);
      add(rackGeo, rackMat, G1 - 2.2, 1.1, rz);
      for (let k = 0; k < perRack; k++) {
        const col = k % 2, row = Math.floor(k / 2);
        m4.makeRotationY(Math.PI / 2).setPosition(G1 - 2.85 + col * 1.3, 0.4 + row * 0.5, rz);
        tyres.setMatrixAt(n++, m4);
      }
    }
  }
  tyres.count = n; tyres.castShadow = true; g.add(tyres);
  if (!lite) {
    // armários de ferramentas na cor da equipe, monitores pendurados e asa dianteira reserva na parede
    const cab = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 1.05, 1.4), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.5 }), PIT.teams * 3);
    const wing = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.32, 1.7), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.2 }), PIT.teams);
    const col = new THREE.Color();
    let c = 0;
    for (let t = 0; t < PIT.teams; t++) {
      const sb = boxS(t); col.set((teams[t] ?? teams[0]).color);
      for (const dz of [-2.2, 0, 2.2]) { m4.makeTranslation(G1 - 0.45, 0.53, sb + dz); cab.setMatrixAt(c, m4); cab.setColorAt(c++, col); }
      m4.makeTranslation(G1 - 0.1, 2.6, sb); wing.setMatrixAt(t, m4); wing.setColorAt(t, col);
    }
    g.add(cab, wing);
    const scr = new THREE.MeshStandardMaterial({ map: screenTexture(), emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.3 });
    scr.emissiveMap = scr.map;
    const frame = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.5 });
    const monGeo = new THREE.BoxGeometry(0.08, 0.62, 1.05); const scrGeo = new THREE.PlaneGeometry(0.98, 0.55);
    const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6);
    for (let t = 0; t < PIT.teams; t++) {
      const sb = boxS(t);
      for (const dz of [-0.6, 0.6]) {
        add(monGeo, frame, G0 + 1.6, H - 1.4, sb + dz);
        add(scrGeo, scr, G0 + 1.55, H - 1.4, sb + dz, -Math.PI / 2);
      }
      add(poleGeo, frame, G0 + 1.6, H - 0.6, sb);
    }
  }
  mergeStaticByMaterial(g);
  return g;
}

/** Pneu solto (com faixa do composto) e o cobertor térmico na cor da equipe. */
function tyreProp(rubber: THREE.Material, band: THREE.Material, blanket: THREE.Material | null): THREE.Group {
  const t = new THREE.Group();
  const geo = new THREE.CylinderGeometry(0.36, 0.36, 0.38, 20); geo.rotateZ(Math.PI / 2);
  t.add(new THREE.Mesh(geo, rubber));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.018, 6, 24), band); ring.rotation.y = Math.PI / 2; ring.position.x = 0.195; t.add(ring);
  const ring2 = ring.clone(); ring2.position.x = -0.195; t.add(ring2);
  if (blanket) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.42, 20), blanket); b.rotation.z = Math.PI / 2; b.name = 'blanket'; t.add(b); }
  t.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
  return t;
}

const BAND: Record<string, number> = { soft: 0xe8222a, mid: 0xf3c613, hard: 0xf2f2ee, inter: 0x1fae55, wet: 0x1f6fe0 };

/**
 * Mapa linear por trechos: `t` (cronômetro da parada) → tempo do clipe. `at` e `clip` têm os mesmos
 * marcos (ver os comentários de cada clipe em tools/blender/humans/clips.py).
 */
function track(t: number, at: number[], clip: number[]): number {
  if (t <= at[0]) return clip[0];
  for (let i = 1; i < at.length; i++) {
    if (t <= at[i]) { const u = (t - at[i - 1]) / Math.max(1e-4, at[i] - at[i - 1]); return clip[i - 1] + (clip[i] - clip[i - 1]) * u; }
  }
  return clip[clip.length - 1];
}
/** marcos dos clipes (s do clipe) */
const GUN = [0, 0.30, 0.50, 0.62, 0.90, 1.00, 1.25, 1.40, 2.0];
const OFF = [0, 0.30, 0.70, 1.20, 1.60, 2.2];
const ON = [0, 0.30, 0.60, 0.80, 1.20, 2.0];
const JACK = [0, 0.25, 1.40, 1.55, 1.95, 2.4];
const SIGNAL = [0, 1.30, 1.60, 2.0];

/**
 * Uma baia: equipe (humanos), macacos, pistolas e pneus. A parada segue o roteiro sorteado em
 * pitCrew.ts (rollPitStop): cada mecânico toca o seu clipe do Blender preso ao cronômetro, então a
 * troca dura o tempo real da equipe (2–3,5 s), com roda presa, pistola falhando e troca de bico
 * quando acontecem. Pneus passam de mão em mão: o velho sai nas mãos de quem tira, o novo vem nas
 * mãos de quem põe.
 */
export class PitBox {
  readonly group = new THREE.Group();
  private readonly crew: Member[] = [];
  private readonly jackF = new THREE.Group();
  private readonly jackR = new THREE.Group();
  private readonly oldT: THREE.Group[] = [];
  private readonly newT: THREE.Group[] = [];
  private readonly guns: THREE.Mesh[] = [];
  private readonly nose: THREE.Mesh;
  private readonly oldNose: THREE.Mesh;
  private readonly bandMat = new THREE.MeshStandardMaterial({ color: 0xf3c613, roughness: 0.5 });
  private state: 'ready' | 'service' | 'done' = 'ready';
  private doneT = 0;
  private plan: PitStopPlan | null = null;
  lift = 0;
  /** carro desta equipe parado aqui (para o RaceScene levantar o carro certo) */
  busy = false;
  /** quem está na baia agora (carro do jogador ou rival), para aplicar `lift` no carro certo */
  owner: unknown = null;
  /** rodas fora do carro agora (0 = diant. esq., 1 = diant. dir., 2 = tras. esq., 3 = tras. dir.) */
  readonly wheelsOff = [false, false, false, false];
  get wheelOff(): boolean { return this.wheelsOff.some(Boolean); }

  constructor(readonly team: number, look: PitTeam, full: boolean, withHumans: boolean) {
    this.group.position.set(PIT.box, 0, boxS(team));
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.5, metalness: 0.6 });
    const teamMat = new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.45, metalness: 0.3 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffd700, roughness: 0.4, metalness: 0.5 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.85 });
    const blanket = new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.95 });
    // macaco: base com berço que encaixa sob o bico (ou atrás do difusor) e cabo longo até o mecânico
    const mkJack = (grp: THREE.Group, len: number) => {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.35), dark); base.position.y = 0.05; grp.add(base);
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.18), gold); cradle.name = 'cradle'; cradle.position.y = 0.16; grp.add(cradle);
      for (const x of [-0.24, 0.24]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10), rubber); w.rotation.z = Math.PI / 2; w.position.set(x, 0.06, 0.1); grp.add(w); }
      const handle = new THREE.Group(); handle.name = 'handle'; handle.position.set(0, 0.12, 0.1); handle.rotation.x = -0.55;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, len, 8), teamMat); bar.rotation.x = Math.PI / 2; bar.position.z = len / 2; handle.add(bar);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8), dark); grip.rotation.z = Math.PI / 2; grip.position.z = len; handle.add(grip);
      grp.add(handle);
      grp.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
    };
    mkJack(this.jackF, 1.55); this.jackF.position.set(0, 0, 3.05); this.group.add(this.jackF);
    mkJack(this.jackR, 1.45); this.jackR.position.set(2.4, 0, -3.6); this.jackR.rotation.y = Math.PI; this.group.add(this.jackR);
    // pistolas pneumáticas (vão para a mão de quem aperta a porca) com mangueira até o pórtico
    const gunGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.32, 10); gunGeo.rotateZ(Math.PI / 2);
    const hoseGeo = new THREE.CylinderGeometry(0.02, 0.02, 4.9, 6);
    WHEELS.forEach(([wx, wz]) => {
      const sx = Math.sign(wx);
      const gun = new THREE.Mesh(gunGeo, dark); gun.position.set(sx * 1.2, 0.36, wz); gun.castShadow = true; this.group.add(gun); this.guns.push(gun);
      const hose = new THREE.Mesh(hoseGeo, rubber); hose.position.set(sx * 1.3, 2.8, wz + 0.15); hose.rotation.z = sx * 0.05; this.group.add(hose);
      // pneu velho (aparece quando sai da roda) e jogo novo com cobertor, ao lado do mecânico
      const o = tyreProp(rubber, this.bandMat, null); o.visible = false; this.group.add(o); this.oldT.push(o);
      const nw = tyreProp(rubber, this.bandMat, blanket); nw.position.set(sx * 2.0, 0.36, wz - 0.85); this.group.add(nw); this.newT.push(nw);
    });
    // bico novo (vem da garagem) e o velho (sai pela frente) na troca de asa dianteira
    const noseGeo = new THREE.BoxGeometry(1.7, 0.12, 0.9);
    this.nose = new THREE.Mesh(noseGeo, teamMat); this.nose.visible = false; this.nose.castShadow = true; this.group.add(this.nose);
    this.oldNose = new THREE.Mesh(noseGeo, teamMat); this.oldNose.visible = false; this.oldNose.castShadow = true; this.group.add(this.oldNose);
    if (withHumans && humansReady()) this.makeCrew(look, full);
  }

  private makeCrew(look: PitTeam, full: boolean): void {
    const add = (role: Role, wheel: number, ready: [number, number], work: [number, number], ry: number) => {
      const h = makeHuman({ suit: look.color, accent: look.accent, kind: 'mech', seed: seedOf(look.name + role + wheel) });
      if (!h) return;
      h.group.position.set(ready[0], 0, ready[1]); h.group.rotation.y = ry;
      h.play('mech_idle', { fade: 0 });
      h.setDetail(true); // materiais do corpo perto compilam no carregamento (não na chegada ao box)
      if (!full) h.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; }); // sombra só na baia do jogador
      this.group.add(h.group);
      this.crew.push({ h, role, wheel, ready: new THREE.Vector3(ready[0], 0, ready[1]), work: new THREE.Vector3(work[0], 0, work[1]), ry });
    };
    const wheelAim = (x: number, z: number, wx: number, wz: number) => Math.atan2(wx - x, wz - z);
    WHEELS.forEach(([wx, wz], i) => {
      const sx = Math.sign(wx); const face = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      // pistola de frente para a porca; quem tira (à frente da roda) e quem põe (atrás) virados para o cubo
      add('gun', i, [sx * 1.65, wz], [sx * 1.42, wz], face);
      add('on', i, [sx * 2.05, wz - 0.85], [sx * 1.75, wz - 0.62], wheelAim(sx * 1.75, wz - 0.62, wx * 1.1, wz) + Math.PI);
      if (full) add('off', i, [sx * 2.05, wz + 0.85], [sx * 1.75, wz + 0.62], wheelAim(sx * 1.75, wz + 0.62, wx * 1.1, wz) + Math.PI);
    });
    add('jackF', 0, [0, 4.75], [0, 4.75], Math.PI);
    add('jackR', 0, [2.4, -5.1], [0, -5.1], 0);
    if (full) {
      add('stab', 0, [1.75, 0.1], [1.35, 0.1], -Math.PI / 2);
      add('stab', 1, [-1.75, 0.1], [-1.35, 0.1], Math.PI / 2);
      add('chief', 0, [3.3, 3.6], [3.3, 3.6], -Math.PI / 2 - 0.5);
    }
    // a pistola vai para a mão direita de quem aperta (segue o clipe do Blender)
    for (const m of this.crew) {
      if (m.role !== 'gun' || !m.h.has('mech_gun')) continue;
      const hand = m.h.bone('hand_r'); const gun = this.guns[m.wheel];
      if (!hand || !gun) continue;
      hand.updateWorldMatrix(true, false);
      const s = new THREE.Vector3(); hand.getWorldScale(s);
      gun.position.set(0, 0.09 / s.y, 0.02 / s.z); gun.rotation.set(0, 0, 0); gun.scale.set(1 / s.x, 1 / s.y, 1 / s.z);
      hand.add(gun);
    }
  }

  get humans(): number { return this.crew.length; }

  /** Começo da parada: composto novo e o roteiro sorteado (pitCrew.rollPitStop). */
  begin(compound: string, plan: PitStopPlan, owner: unknown, carWorld?: THREE.Vector3): void {
    this.state = 'service'; this.busy = true; this.owner = owner; this.plan = plan;
    // a baia acompanha onde o carro realmente parou (o piloto para a ~1 m da marca)
    if (carWorld && this.group.parent) {
      const l = this.group.parent.worldToLocal(carWorld.clone());
      this.group.position.set(THREE.MathUtils.clamp(l.x, PIT.box - 1, PIT.box + 1), 0, THREE.MathUtils.clamp(l.z, boxS(this.team) - 2, boxS(this.team) + 2));
    }
    this.bandMat.color.setHex(BAND[compound] ?? 0xf3c613);
    this.nose.visible = !!plan.nose; this.nose.position.set(3.2, 0.9, 3.0);
    this.oldNose.visible = false;
    this.jackF.position.x = 0;
    for (const m of this.crew) {
      m.h.group.position.copy(m.work); m.h.group.rotation.y = m.ry;
      if (m.role === 'stab') m.h.play('mech_stab', { fade: 0.12 });
      else if (m.role === 'chief' && !m.h.has('mech_signal')) m.h.play('mech_idle', { fade: 0.2 });
      else if (!m.h.has('mech_gun')) m.h.play(m.role === 'jackF' || m.role === 'jackR' ? 'mech_idle' : 'mech_kneel', { fade: 0.12 });
    }
    this.newT.forEach((t) => { const b = t.getObjectByName('blanket'); if (b) b.visible = false; });
    this.service(0);
  }

  /** Quadro da parada pelo tempo que falta (cronômetro da simulação). */
  progress(remaining: number): void { if (this.plan) this.service(Math.max(0, this.plan.total - remaining)); }

  private static readonly hl = new THREE.Vector3();
  private static readonly hr = new THREE.Vector3();
  /** Ponto entre as duas mãos de um mecânico, no referencial da baia (onde o pneu está). */
  private handsMid(m: Member, out: THREE.Vector3): THREE.Vector3 | null {
    const l = m.h.bone('hand_l'), r = m.h.bone('hand_r');
    if (!l || !r) return null;
    // ossos já atualizados no quadro anterior (Human.update): sem recalcular o esqueleto aqui
    l.getWorldPosition(PitBox.hl); r.getWorldPosition(PitBox.hr);
    out.addVectors(PitBox.hl, PitBox.hr).multiplyScalar(0.5);
    return this.group.worldToLocal(out);
  }

  /** Quadro da parada: t = tempo desde que o carro parou (também continua um pouco depois da saída). */
  private service(t: number): void {
    const P = this.plan; if (!P) return;
    // macacos: a frente sobe sobre o macaco já encaixado, o de trás entra e sobe; descem juntos no fim
    const up = smooth(t / Math.max(0.08, P.rearUp)), down = 1 - smooth((t - P.jackDown) / 0.2);
    this.lift = LIFT * Math.min(up, down);
    this.jackR.position.x = 2.4 * (1 - smooth(t / Math.max(0.05, P.rearIn + 0.12)));
    for (const j of [this.jackF, this.jackR]) {
      const h = j.getObjectByName('handle')!; const c = j.getObjectByName('cradle')!;
      h.rotation.x = -(0.55 - 0.45 * (this.lift / LIFT)); // o mecânico puxa o cabo para baixo e o berço sobe
      c.position.y = 0.16 + this.lift;
    }
    if (t > P.go + 0.2) this.jackF.position.x = 2.3 * smooth((t - P.go - 0.2) / 0.4); // macaco da frente sai do caminho
    const hasClips = this.crew.length > 0 && this.crew[0].h.has('mech_gun');
    WHEELS.forEach(([wx, wz], i) => {
      const w = P.wheels[i]; const sx = Math.sign(wx);
      this.wheelsOff[i] = t >= w.nutOff + 0.02 && t < w.on && t < P.go;
      const o = this.oldT[i], nw = this.newT[i];
      const offM = hasClips ? this.crew.find((m) => m.role === 'off' && m.wheel === i) : undefined;
      const onM = hasClips ? this.crew.find((m) => m.role === 'on' && m.wheel === i) : undefined;
      // pneu velho: sai do cubo nas mãos de quem tira; depois fica no chão atrás dele
      o.visible = t >= w.nutOff + 0.02;
      const a = smooth((t - w.nutOff) / Math.max(0.05, w.off - w.nutOff));
      if (offM && t < w.off + 1.6) { if (this.handsMid(offM, o.position)) o.position.y = Math.max(0.36, o.position.y - 0.05); }
      else if (t < w.off + 1.6) o.position.set(sx * (0.8 + 1.0 * a), 0.36 + this.lift * (1 - a), wz + 0.8 * a);
      else o.position.y = 0.36;
      // pneu novo: nas mãos de quem põe até encaixar; encaixado, a roda do carro aparece de novo
      nw.visible = t < w.on;
      const b = smooth((t - (w.off - 0.3)) / Math.max(0.05, w.on - (w.off - 0.3)));
      if (onM && nw.visible) { if (this.handsMid(onM, nw.position)) nw.position.y = Math.max(0.36, nw.position.y - 0.05); }
      else if (nw.visible) nw.position.set(sx * (2.0 - 1.2 * b), 0.36 + this.lift * b, wz - 0.85 * (1 - b));
      // sem clipe (modelo antigo/celular sem equipe), a pistola só encosta e volta
      if (!hasClips) this.guns[i].position.x = sx * (1.2 - 0.25 * (t > w.gunOn && t < w.done ? 1 : 0));
    });
    // gente: cada um no seu clipe, preso ao cronômetro
    for (const m of this.crew) {
      if (!hasClips) continue;
      const w = P.wheels[m.wheel] ?? P.wheels[0];
      switch (m.role) {
        case 'gun': m.h.scrub('mech_gun', track(t, [0, w.gunOn, w.nutOff, w.nutOff + 0.12, w.on - 0.1, w.on, w.nutOn, w.done, w.done + 0.6], GUN)); break;
        case 'off': m.h.scrub('mech_tyre_off', track(t, [0, Math.max(0.02, w.nutOff - 0.05), w.off, w.off + 0.5, w.off + 0.9, w.off + 1.5], OFF)); break;
        case 'on': m.h.scrub('mech_tyre_on', track(t, [0, Math.max(0.03, w.off - 0.2), w.on, w.on + 0.15, w.on + 0.6, w.on + 1.4], ON)); break;
        case 'jackF': m.h.scrub('mech_jack', track(t, [0, P.frontUp, P.jackDown, P.go, P.go + 0.4, P.go + 0.85], JACK)); break;
        case 'jackR': m.h.scrub('mech_jack', track(t, [0, P.rearUp, P.jackDown, P.go, P.go + 0.4, P.go + 0.85], JACK)); break;
        case 'chief': m.h.scrub('mech_signal', track(t, [0, P.go - 0.1, P.go + 0.25, P.go + 0.7], SIGNAL)); break;
        default: break;
      }
    }
    // troca de bico: o velho sai para a frente, o novo vem da garagem e encaixa
    if (P.nose) {
      const len = P.nose.end - P.nose.start;
      const out = smooth((t - P.nose.start) / (len * 0.35));
      const inn = smooth((t - P.nose.start - len * 0.45) / (len * 0.45));
      this.oldNose.visible = t > P.nose.start && out < 1;
      this.oldNose.position.set(-0.2 - 3.0 * out, 0.25 + 0.4 * Math.sin(out * Math.PI), 2.9 + 0.6 * out);
      this.nose.visible = inn < 1;
      this.nose.position.set(3.2 * (1 - inn), 0.9 - 0.65 * inn, 3.0 - 0.4 * inn);
    }
  }

  /** Carro liberado: a equipe termina o movimento (passo para o lado, pneus no chão) e depois volta. */
  release(): void {
    if (this.state !== 'service') return;
    this.state = 'done'; this.doneT = 0; this.lift = 0; this.wheelsOff.fill(false); this.owner = null;
    const hasClips = this.crew.length > 0 && this.crew[0].h.has('mech_gun');
    if (!hasClips) {
      this.jackR.position.x = 0; this.jackF.position.x = 2.3;
      for (const m of this.crew) {
        if (m.role === 'jackF') m.h.group.position.set(2.7, 0, 4.75);
        m.h.play(m.role === 'chief' ? 'mech_clap' : 'mech_idle', { fade: 0.3 });
      }
    }
    WHEELS.forEach((_, i) => { this.newT[i].visible = false; });
  }

  private static readonly tmp = new THREE.Vector3();
  private static readonly sphere = new THREE.Sphere(new THREE.Vector3(), 6.5);
  private crewVis = true;
  private shadows = true;
  private animT = 0;

  update(dt: number, camPos: THREE.Vector3, frustum?: THREE.Frustum): void {
    if (this.state === 'done') {
      this.doneT += dt;
      // os clipes continuam ~1,5 s depois da luz verde (macaco sai do caminho, pneus vão para o chão)
      if (this.plan && this.doneT < 1.6) this.service(this.plan.go + this.doneT);
      else if (this.doneT < 1.7) for (const m of this.crew) m.h.play(m.role === 'chief' ? 'mech_clap' : 'mech_idle', { fade: 0.4 });
      // volta à formação de espera com pneus novos (com cobertor) para a próxima parada
      if (this.doneT > 6) {
        this.state = 'ready'; this.busy = false; this.plan = null;
        this.jackR.position.x = 2.4;
        for (const m of this.crew) { m.h.group.position.copy(m.ready); m.h.play('mech_idle', { fade: 0.3 }); }
        WHEELS.forEach(([wx, wz], i) => {
          const sx = Math.sign(wx); this.oldT[i].visible = false;
          const nw = this.newT[i]; nw.visible = true; nw.position.set(sx * 2.0, 0.36, wz - 0.85);
          const b = nw.getObjectByName('blanket'); if (b) b.visible = true;
        });
        this.jackF.position.x = 0; this.oldNose.visible = false; this.nose.visible = false;
        for (const j of [this.jackF, this.jackR]) { j.getObjectByName('handle')!.rotation.x = -0.55; j.getObjectByName('cradle')!.position.y = 0.16; }
      }
    }
    // desempenho: equipamento da baia (macacos, pistolas, pneus com cobertor: ~40 peças por baia)
    // não aparece além de ~75 m (detalhe de poucos pixels); eram ~500 desenhos por quadro na largada
    const pb = this.group.getWorldPosition(PitBox.tmp);
    const near = pb.distanceToSquared(camPos) < 75 * 75 || this.state !== 'ready';
    if (near !== this.group.visible) this.group.visible = near;
    if (!near) return;
    // sombra só das baias bem perto (longe a sombra de um macaco/pneu some no chão do box)
    const sh = pb.distanceToSquared(camPos) < 30 * 30;
    if (sh !== this.shadows) { this.shadows = sh; this.group.traverse((o) => { if (o instanceof THREE.Mesh && o.userData.cs !== false) { if (o.userData.cs === undefined) o.userData.cs = o.castShadow; o.castShadow = sh && o.userData.cs; } }); }
    if (!this.crew.length) return;
    // desempenho: os corpos animados não têm recorte próprio (frustumCulled = false), então a baia
    // inteira some fora do campo de visão ou além de 55 m; longe anima a meio ritmo (menos durante a parada)
    const p = this.group.getWorldPosition(PitBox.tmp);
    const d2 = p.distanceToSquared(camPos);
    PitBox.sphere.center.copy(p); PitBox.sphere.center.y += 1;
    const vis = d2 < 55 * 55 && (!frustum || frustum.intersectsSphere(PitBox.sphere));
    if (vis !== this.crewVis) { this.crewVis = vis; for (const m of this.crew) m.h.group.visible = vis; }
    if (!vis) return;
    this.animT += dt;
    const far = d2 > 22 * 22 && this.state === 'ready';
    if (far && this.animT < 1 / 30) return;
    const step = this.animT; this.animT = 0;
    for (const m of this.crew) {
      m.h.setDetail(d2 < 14 * 14);
      m.h.update(step);
    }
  }

  dispose(): void {
    this.crew.forEach((m) => m.h.dispose());
    this.group.removeFromParent();
  }
}
