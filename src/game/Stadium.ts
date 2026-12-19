/**
 * Arena de futebol da Metrópole Aurora (tools/blender/stadium.py → public/models/estadio.glb), com
 * um jogo acontecendo "ao vivo": 22 jogadores, goleiros, árbitro e bola, passes, chutes e gols de
 * verdade, placar no telão. A ponta leste da arena é aberta (sem cobertura) e fica virada para a ponte
 * pênsil: de lá de cima dá para ver o gramado iluminado.
 */
import * as THREE from 'three';
import { gltfLoader } from './gltf';

const PL = 105, PW = 68;
const HOME = 'AURORA', AWAY = 'VESPER';

function rng(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

function planarUv(g: THREE.BufferGeometry, k: number): void {
  const p = g.attributes.position; const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) * k; uv[i * 2 + 1] = p.getZ(i) * k; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

interface Player { team: 0 | 1; gk: boolean; home: THREE.Vector2; pos: THREE.Vector2; vel: THREE.Vector2; ref?: boolean }

export class Stadium {
  readonly group = new THREE.Group();
  private readonly players: Player[] = [];
  private bodies!: THREE.InstancedMesh;
  private ball!: THREE.Mesh;
  private readonly b = { pos: new THREE.Vector2(), vel: new THREE.Vector2(), h: 0, vh: 0 };
  /** gols marcados desde o começo (a corrida ouve e solta o grito de gol da torcida) */
  goals = 0;
  private holder = -1; private nextKick = 1; private score = [0, 0]; private clock = 0; private last = -1;
  private screen: THREE.CanvasTexture | null = null; private screenMin = -1;
  private readonly r = rng(271);
  private readonly disposables: { dispose(): void }[] = [];
  private ready = false;

  constructor(private readonly night: boolean) {
    gltfLoader().loadAsync('./models/estadio.glb').then((g) => this.build(g.scene)).catch((e) => console.warn('estadio.glb indisponível', e));
  }

  private build(root: THREE.Object3D): void {
    const crowd = canvasTex(256, 256, (g) => {
      g.fillStyle = '#1b1d22'; g.fillRect(0, 0, 256, 256); const r = rng(5);
      const cols = ['#e8e8e8', '#20242c', '#c8302a', '#2a5ad8', '#f0c020', '#d8b090', '#8a5a3a', '#f4f4f4'];
      for (let k = 0; k < 2600; k++) { g.fillStyle = cols[Math.floor(r() * cols.length)]; g.fillRect(r() * 256, r() * 256, 2, 3); }
    });
    crowd.repeat.set(1, 1);
    const grass = canvasTex(256, 32, (g) => { for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? '#2f8a2c' : '#39a034'; g.fillRect(k * 32, 0, 32, 32); } });
    this.disposables.push(crowd, grass);
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial; const name = m.name;
      o.castShadow = false; o.receiveShadow = false;
      if (name === 'stand') { planarUv(o.geometry, 1 / 22); m.map = crowd; m.color.set(0xffffff); m.emissiveMap = crowd; m.emissive.set(this.night ? 0x5a5a5a : 0x000000); }
      if (name === 'pitch') { planarUv(o.geometry, 1 / 105); m.map = grass; m.color.set(0xffffff); m.emissiveMap = grass; m.emissive.set(this.night ? 0x9a9a9a : 0x000000); m.emissiveIntensity = 1; }
      if (name === 'lines') { m.emissiveIntensity = this.night ? 1.4 : 0.3; }
      if (name === 'floodlight') { m.emissiveIntensity = this.night ? 14 : 1; }
      if (name === 'led') { m.emissive.set(0x3fd8ff); m.emissiveIntensity = this.night ? 5 : 0.4; }
      if (name === 'glass') { m.emissiveIntensity = this.night ? 1.6 : 0.1; }
      if (name === 'roof' && this.night) { m.emissive.set(0x2a2c30); }
      m.needsUpdate = true;
    });
    // o Blender é z para cima; o glTF já vem y para cima, com x = comprimento do campo
    this.group.add(root);
    // jogadores: corpo (cápsula) + cabeça, cor por instância (time da casa branco/preto, visitante azul, goleiros e árbitro)
    const body = new THREE.CapsuleGeometry(0.32, 1.05, 3, 6); body.translate(0, 0.85, 0);
    const head = new THREE.SphereGeometry(0.2, 6, 4); head.translate(0, 1.72, 0);
    const parts = [body, head].map((g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; });
    const pos = new Float32Array(parts.reduce((s, g) => s + g.attributes.position.array.length, 0)); let off = 0;
    for (const g of parts) { pos.set(g.attributes.position.array as Float32Array, off); off += g.attributes.position.array.length; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.computeVertexNormals();
    const pm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: this.night ? 0.35 : 0 });
    this.disposables.push(pg, pm, body, head, ...parts);
    // 4-4-2 dos dois lados (casa ataca para +x no 1º tempo)
    const shape = [[-48, 0], [-34, -24], [-36, -8], [-36, 8], [-34, 24], [-14, -26], [-16, -9], [-16, 9], [-14, 26], [-3, -8], [-4, 9]];
    for (const team of [0, 1] as const) shape.forEach(([x, y], i) => {
      const s = team === 0 ? 1 : -1; const h = new THREE.Vector2(x * s, y * s);
      this.players.push({ team, gk: i === 0, home: h, pos: h.clone(), vel: new THREE.Vector2() });
    });
    this.players.push({ team: 0, gk: false, home: new THREE.Vector2(0, 12), pos: new THREE.Vector2(0, 12), vel: new THREE.Vector2(), ref: true });
    this.bodies = new THREE.InstancedMesh(pg, pm, this.players.length);
    const kit = [0xf4f4f4, 0x1f5fd8]; const c = new THREE.Color();
    this.players.forEach((p, i) => this.bodies.setColorAt(i, c.setHex(p.ref ? 0x111111 : p.gk ? (p.team ? 0xf0d020 : 0x20c060) : kit[p.team])));
    this.bodies.frustumCulled = false; this.group.add(this.bodies);
    const bg = new THREE.SphereGeometry(0.35, 8, 6); const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: this.night ? 0.6 : 0 });
    this.ball = new THREE.Mesh(bg, bm); this.group.add(this.ball); this.disposables.push(bg, bm);
    // telão virado para a ponta aberta (para quem passa na ponte)
    const c2 = document.createElement('canvas'); c2.width = 512; c2.height = 192;
    this.screen = new THREE.CanvasTexture(c2); this.screen.colorSpace = THREE.SRGBColorSpace;
    const sg = new THREE.PlaneGeometry(34, 12.75); const sm = new THREE.MeshBasicMaterial({ map: this.screen, toneMapped: false });
    const scr = new THREE.Mesh(sg, sm); scr.position.set(PL / 2 + 44, 44, 0); scr.rotation.y = Math.PI / 2; this.group.add(scr);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.2, 14, 36), new THREE.MeshStandardMaterial({ color: 0x15171a })); back.position.set(PL / 2 + 43.3, 44, 0); this.group.add(back);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.2, 37, 1.2), back.material); leg.position.set(PL / 2 + 43.3, 18.5, 0); this.group.add(leg);
    this.disposables.push(sg, sm, this.screen, back.geometry, back.material as THREE.Material, leg.geometry);
    this.kickoff(0); this.drawScreen(); this.ready = true;
  }

  private kickoff(team: number): void {
    this.b.pos.set(0, 0); this.b.vel.set(0, 0); this.b.h = 0; this.b.vh = 0;
    this.players.forEach((p) => p.pos.copy(p.home));
    this.holder = this.players.findIndex((p) => p.team === team && !p.gk && p.home.length() < 12); this.nextKick = 1.5;
  }

  private drawScreen(): void {
    if (!this.screen) return;
    const g = (this.screen.image as HTMLCanvasElement).getContext('2d')!;
    const min = Math.min(90, Math.floor(this.clock / 6)); // 1 minuto de jogo = 6 s
    g.fillStyle = '#05070b'; g.fillRect(0, 0, 512, 192);
    g.fillStyle = '#3fd8ff'; g.fillRect(0, 0, 512, 8);
    g.font = '900 44px Archivo, Arial, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillStyle = '#f4f4f4'; g.fillText(`${HOME}  ${this.score[0]}  ×  ${this.score[1]}  ${AWAY}`, 256, 82);
    g.font = '700 34px Archivo, Arial, sans-serif'; g.fillStyle = '#ffcf3a'; g.fillText(`${String(min).padStart(2, '0')}'  AO VIVO`, 256, 146);
    this.screen.needsUpdate = true; this.screenMin = min;
  }

  /** Avança o jogo (chamado a cada quadro com o tempo da cena em s). */
  update(time: number): void {
    if (!this.ready) return;
    const dt = this.last < 0 ? 0 : Math.min(0.1, time - this.last); this.last = time; if (dt <= 0) return;
    this.clock += dt; if (this.clock > 90 * 6 + 30) { this.clock = 0; this.score = [0, 0]; this.kickoff(0); }
    const r = this.r; const P = this.players; const b = this.b;
    // bola com dono acompanha o pé; sem dono rola com atrito
    if (this.holder >= 0) {
      const h = P[this.holder]; const dir = h.team === 0 ? 1 : -1;
      b.pos.set(h.pos.x + dir * 0.7, h.pos.y); b.vel.set(0, 0);
      h.vel.set(dir * 5.5, (r() - 0.5) * 3); // conduz para o ataque
      this.nextKick -= dt;
      if (this.nextKick <= 0) {
        const goalX = dir * PL / 2; const distGoal = Math.abs(goalX - h.pos.x);
        if (distGoal < 28 && r() < 0.55) { // chute ao gol
          const ty = (r() - 0.5) * 12; const d = new THREE.Vector2(goalX - h.pos.x, ty - h.pos.y).normalize();
          b.vel.copy(d.multiplyScalar(26 + r() * 8)); b.vh = 2 + r() * 4;
        } else { // passe para um companheiro mais à frente
          const mates = P.map((q, i) => ({ q, i })).filter(({ q, i }) => !q.ref && q.team === h.team && i !== this.holder && !q.gk);
          const fw = mates.filter(({ q }) => (q.pos.x - h.pos.x) * dir > -5);
          const pick = (fw.length ? fw : mates)[Math.floor(r() * (fw.length ? fw.length : mates.length))];
          const d = pick.q.pos.clone().sub(h.pos); const L = d.length();
          b.vel.copy(d.normalize().multiplyScalar(Math.min(28, 9 + L * 0.55))); b.vh = L > 25 ? 5 : 0;
        }
        this.holder = -1; this.nextKick = 0.6 + r() * 1.6;
      }
    } else {
      b.pos.addScaledVector(b.vel, dt); b.vel.multiplyScalar(Math.max(0, 1 - 0.55 * dt));
      b.vh -= 9.8 * dt; b.h = Math.max(0, b.h + b.vh * dt); if (b.h === 0 && b.vh < 0) b.vh = -b.vh * 0.35;
      // gol ou saída de bola
      if (Math.abs(b.pos.x) > PL / 2) {
        const team = b.pos.x > 0 ? 0 : 1;
        if (Math.abs(b.pos.y) < 3.66 && b.h < 2.44) { this.score[team]++; this.goals++; this.drawScreen(); this.kickoff(1 - team); return; }
        const gk = P.findIndex((p) => p.gk && p.team === (b.pos.x > 0 ? 1 : 0)); this.holder = gk; P[gk].pos.set(Math.sign(b.pos.x) * (PL / 2 - 6), 0); this.nextKick = 1.2;
      }
      if (Math.abs(b.pos.y) > PW / 2) { b.pos.y = Math.sign(b.pos.y) * (PW / 2 - 0.5); b.vel.set(0, 0); }
      // quem chega primeiro domina
      let best = -1, bd = 1.4 * 1.4;
      P.forEach((p, i) => { if (p.ref || b.h > 1.8) return; const d = p.pos.distanceToSquared(b.pos); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) { this.holder = best; this.nextKick = 0.5 + r() * 1.4; }
    }
    // movimento: cada um segue a sua posição deslocada para o lado da bola; os 2 mais perto pressionam
    const shiftX = THREE.MathUtils.clamp(b.pos.x * 0.55, -25, 25);
    const near = [0, 1].map((t) => P.map((p, i) => ({ p, i })).filter(({ p }) => p.team === t && !p.gk && !p.ref).sort((a, c) => a.p.pos.distanceToSquared(b.pos) - c.p.pos.distanceToSquared(b.pos)).slice(0, 2).map(({ i }) => i));
    P.forEach((p, i) => {
      if (i === this.holder) { p.pos.addScaledVector(p.vel, dt); p.pos.x = THREE.MathUtils.clamp(p.pos.x, -PL / 2, PL / 2); p.pos.y = THREE.MathUtils.clamp(p.pos.y, -PW / 2, PW / 2); return; }
      let tx: number, ty: number, sp = 4.5;
      if (p.ref) { tx = b.pos.x - 8; ty = b.pos.y * 0.5 + 10; sp = 5; }
      else if (p.gk) { tx = p.home.x; ty = THREE.MathUtils.clamp(b.pos.y * 0.15, -3, 3); sp = 3; }
      else if (near[p.team].includes(i) && this.holder >= 0 ? P[this.holder].team !== p.team : near[p.team][0] === i) { tx = b.pos.x; ty = b.pos.y; sp = 7; }
      else { tx = p.home.x + shiftX; ty = p.home.y + (b.pos.y - p.home.y) * 0.25; }
      const d = new THREE.Vector2(tx - p.pos.x, ty - p.pos.y); const L = d.length();
      if (L > 0.3) p.pos.addScaledVector(d.multiplyScalar(Math.min(sp, L * 2) / L), dt);
    });
    // instâncias
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    P.forEach((p, i) => { const a = Math.atan2(b.pos.x - p.pos.x, b.pos.y - p.pos.y); this.bodies.setMatrixAt(i, m.compose(v.set(p.pos.x, 0.02 + Math.abs(Math.sin(time * 9 + i)) * 0.06, p.pos.y), q.setFromAxisAngle(up, a), one)); });
    this.bodies.instanceMatrix.needsUpdate = true;
    this.ball.position.set(b.pos.x, 0.35 + b.h, b.pos.y);
    if (Math.floor(this.clock / 6) !== this.screenMin) this.drawScreen();
  }

  dispose(): void { for (const d of this.disposables) d.dispose(); this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); } }); }
}
