/**
 * Efeitos de ambiente da pista: faíscas do assoalho, spray de água, chuva, folhas caindo,
 * helicóptero de transmissão e pássaros. Tudo com pools fixos (sem alocação por quadro).
 */
import * as THREE from 'three';

function dotTexture(soft: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(soft ? 0.25 : 0.4, 'rgba(255,255,255,0.8)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/** Pool de partículas com gravidade, arrasto e cor que esfria com o tempo. */
export class Particles {
  readonly points: THREE.Points;
  private readonly pos: Float32Array; private readonly col: Float32Array;
  private readonly vel: Float32Array; private readonly life: Float32Array; private readonly maxLife: Float32Array;
  private next = 0;
  /** Altura do chão onde as partículas assentam (pista com relevo). */
  ground = 0;
  constructor(private readonly count: number, size: number, private readonly hot: boolean, private readonly gravity = 9.8, private readonly drag = 0.6) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(count * 3).fill(-9999); this.col = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3); this.life = new Float32Array(count); this.maxLife = new Float32Array(count).fill(1);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.PointsMaterial({ size, map: dotTexture(!hot), vertexColors: true, transparent: true, depthWrite: false,
      blending: hot ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: hot ? 1 : 0.55, sizeAttenuation: true });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
  }
  emit(p: THREE.Vector3, v: THREE.Vector3, life: number): void {
    const i = this.next; this.next = (this.next + 1) % this.count;
    this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3);
    this.life[i] = life; this.maxLife[i] = life;
  }
  update(dt: number): void {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3; const d = Math.exp(-this.drag * dt);
      this.vel[k] *= d; this.vel[k + 2] *= d; this.vel[k + 1] = this.vel[k + 1] * d - this.gravity * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < this.ground + 0.01) { this.pos[k + 1] = this.ground + 0.01; this.vel[k + 1] *= -0.3; }
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      if (this.hot) { this.col[k] = 1; this.col[k + 1] = 0.35 + 0.6 * t; this.col[k + 2] = 0.1 + 0.6 * t * t; }
      else { this.col[k] = this.col[k + 1] = this.col[k + 2] = 0.85 * t; }
      if (this.life[i] <= 0) this.pos[k + 1] = -9999;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
  dispose(): void { this.points.geometry.dispose(); (this.points.material as THREE.PointsMaterial).map?.dispose(); (this.points.material as THREE.Material).dispose(); }
}

/**
 * Faíscas de titânio "de verdade": cada uma é um risco (borrão de movimento do obturador)
 * do tamanho da distância que percorre em ~1/45 s, branco-amarelado na ponta e alaranjado
 * na cauda, esfriando para vermelho; ricocheteiam no asfalto perdendo energia e rolam.
 */
export class Sparks {
  readonly points: THREE.LineSegments;
  private readonly pos: Float32Array; private readonly col: Float32Array;
  private readonly p: Float32Array; private readonly vel: Float32Array;
  private readonly life: Float32Array; private readonly maxLife: Float32Array;
  private next = 0;
  ground = 0;
  constructor(private readonly count: number) {
    this.pos = new Float32Array(count * 6).fill(-9999); this.col = new Float32Array(count * 6);
    this.p = new Float32Array(count * 3); this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count); this.maxLife = new Float32Array(count).fill(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.points = new THREE.LineSegments(g, m);
    this.points.frustumCulled = false;
  }
  emit(p: THREE.Vector3, v: THREE.Vector3, life: number): void {
    const i = this.next; this.next = (this.next + 1) % this.count;
    this.p.set([p.x, p.y, p.z], i * 3);
    // dispersão de jato (fagulhas não saem todas iguais)
    const j = 0.75 + Math.random() * 0.5;
    this.vel.set([v.x * j, v.y * (0.6 + Math.random() * 0.8), v.z * j], i * 3);
    this.life[i] = life * (0.5 + Math.random() * 0.7); this.maxLife[i] = this.life[i];
  }
  update(dt: number): void {
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < this.count; i++) {
      const k = i * 3; const q = i * 6;
      if (this.life[i] <= 0) { if (this.pos[q + 1] !== -9999) { this.pos[q + 1] = this.pos[q + 4] = -9999; } continue; }
      this.life[i] -= dt;
      const vx = (this.vel[k] *= drag), vz = (this.vel[k + 2] *= drag);
      let vy = (this.vel[k + 1] = this.vel[k + 1] * drag - 9.8 * dt);
      this.p[k] += vx * dt; this.p[k + 1] += vy * dt; this.p[k + 2] += vz * dt;
      if (this.p[k + 1] < this.ground + 0.012) { // ricochete no asfalto
        this.p[k + 1] = this.ground + 0.012; vy = this.vel[k + 1] = -vy * 0.32;
        this.vel[k] *= 0.7; this.vel[k + 2] *= 0.7; this.life[i] -= 0.04;
      }
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      const blur = 0.022; // ~1/45 s de exposição
      this.pos[q] = this.p[k]; this.pos[q + 1] = this.p[k + 1]; this.pos[q + 2] = this.p[k + 2];
      this.pos[q + 3] = this.p[k] - vx * blur; this.pos[q + 4] = Math.max(this.ground + 0.01, this.p[k + 1] - vy * blur); this.pos[q + 5] = this.p[k + 2] - vz * blur;
      // temperatura: branco quente -> amarelo -> laranja -> vermelho apagando
      const h = Math.min(1, t * 1.4);
      const r = 1.6 * Math.min(1, t * 3), gg = (0.25 + 1.1 * h * h) * Math.min(1, t * 3), b = 0.05 + 0.9 * h * h * h;
      this.col[q] = r; this.col[q + 1] = gg; this.col[q + 2] = b * Math.min(1, t * 3);
      this.col[q + 3] = r * 0.55; this.col[q + 4] = gg * 0.35; this.col[q + 5] = b * 0.15;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
  dispose(): void { this.points.geometry.dispose(); (this.points.material as THREE.Material).dispose(); }
}

/** Chuva caindo em volta da câmera (linhas curtas). */
export class Rain {
  readonly lines: THREE.LineSegments;
  private readonly pos: Float32Array;
  constructor(private readonly n = 2500) {
    this.pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) this.reset(i, new THREE.Vector3(), true);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.35 }));
    this.lines.frustumCulled = false;
  }
  private reset(i: number, c: THREE.Vector3, anyY: boolean) {
    const x = c.x + (Math.random() - 0.5) * 60, z = c.z + (Math.random() - 0.5) * 60, y = c.y + (anyY ? Math.random() * 25 : 25);
    this.pos.set([x, y, z, x + 0.05, y - 0.7, z], i * 6);
  }
  update(dt: number, cam: THREE.Vector3): void {
    for (let i = 0; i < this.n; i++) {
      const k = i * 6; const dy = 18 * dt;
      this.pos[k + 1] -= dy; this.pos[k + 4] -= dy;
      if (this.pos[k + 4] < 0 || Math.abs(this.pos[k] - cam.x) > 35 || Math.abs(this.pos[k + 2] - cam.z) > 35) this.reset(i, cam, this.pos[k + 4] >= 0);
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
  dispose(): void { this.lines.geometry.dispose(); (this.lines.material as THREE.Material).dispose(); }
}

/** Folhas caindo devagar perto da câmera. */
export class Leaves {
  readonly mesh: THREE.InstancedMesh;
  private readonly st: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3 }[] = [];
  private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion();
  constructor(n = 40) {
    const geo = new THREE.PlaneGeometry(0.09, 0.06);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xb8862f, side: THREE.DoubleSide, roughness: 0.9 }), n);
    this.mesh.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      this.st.push({ p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(Math.random() * 3, Math.random() * 3, Math.random() * 3) });
      c.setHSL(0.07 + Math.random() * 0.08, 0.6, 0.3 + Math.random() * 0.15); this.mesh.setColorAt(i, c);
    }
  }
  update(dt: number, cam: THREE.Vector3, time: number): void {
    this.st.forEach((l, i) => {
      if (l.p.y < 0 || l.p.distanceToSquared(cam) > 45 * 45) {
        l.p.set(cam.x + (Math.random() - 0.5) * 60, 4 + Math.random() * 8, cam.z + (Math.random() - 0.5) * 60);
        l.v.set(0.6 + Math.random(), -0.5 - Math.random() * 0.4, 0.3);
      }
      l.p.addScaledVector(l.v, dt); l.p.x += Math.sin(time * 1.3 + i) * 0.4 * dt;
      l.r.set(l.r.x + l.w.x * dt, l.r.y + l.w.y * dt, l.r.z + l.w.z * dt);
      this.m.compose(l.p, this.q.setFromEuler(l.r), new THREE.Vector3(1, 1, 1)); this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Helicóptero de TV circulando alto sobre o circuito. */
export class Helicopter {
  readonly group = new THREE.Group();
  private readonly rotor: THREE.Mesh; private readonly tailRotor: THREE.Mesh;
  constructor(private readonly center: THREE.Vector3, private readonly radius: number) {
    const body = new THREE.MeshStandardMaterial({ color: 0xe8e8e6, roughness: 0.4, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.6 });
    const cab = new THREE.Mesh(new THREE.SphereGeometry(1.2, 16, 12), body); cab.scale.set(1, 0.9, 1.8);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1.0, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a2533, metalness: 0.8, roughness: 0.1 }));
    glass.position.set(0, 0.2, 1.1); glass.rotation.x = Math.PI / 2.4; glass.scale.set(0.9, 0.9, 0.6);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.32, 4.2, 10), body); boom.rotation.x = Math.PI / 2; boom.position.set(0, 0.3, -3.2);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.6), body); fin.position.set(0, 0.8, -5.1);
    for (const sx of [1, -1]) { const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3, 6), dark); skid.rotation.x = Math.PI / 2; skid.position.set(sx * 0.8, -1.2, 0); this.group.add(skid); }
    this.rotor = new THREE.Mesh(new THREE.BoxGeometry(9, 0.04, 0.25), dark); this.rotor.position.y = 1.3;
    const r2 = this.rotor.clone(); r2.rotation.y = Math.PI / 2; this.rotor.add(r2);
    this.tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.4, 0.12), dark); this.tailRotor.position.set(0.2, 0.8, -5.2);
    this.group.add(cab, glass, boom, fin, this.rotor, this.tailRotor);
  }
  private readonly vel = new THREE.Vector3();
  private following = false;
  /** 0..1 o quanto está na passagem rasante. */
  low = 0;
  /**
   * Segue um carro como helicóptero de transmissão: fica atrás e ao lado, a ~55 m de altura,
   * com voo suave (sem teleporte ao trocar de alvo).
   */
  follow(target: THREE.Vector3, heading: number, dt: number, time: number): void {
    this.blink(time);
    // de tempos em tempos (~a cada 50 s) desce para uma passagem rasante a ~14 m, bem mais perto
    const cyc = (time % 50) / 50;
    const low = THREE.MathUtils.smoothstep(cyc, 0.62, 0.72) * (1 - THREE.MathUtils.smoothstep(cyc, 0.86, 0.96));
    this.low = low;
    const back = 38 - 22 * low, side = 28 - 14 * low, alt = (52 + Math.sin(time * 0.4) * 4) * (1 - low) + (14 + Math.sin(time * 0.9) * 2) * low;
    const want = new THREE.Vector3(target.x - Math.sin(heading) * back + Math.cos(heading) * side, alt, target.z - Math.cos(heading) * back - Math.sin(heading) * side);
    if (!this.following) { this.group.position.copy(want); this.following = true; }
    const k = 1 - Math.exp(-dt * 0.9);
    const prev = this.group.position.clone();
    this.group.position.lerp(want, k);
    this.vel.lerp(this.group.position.clone().sub(prev).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-dt * 3));
    // nariz apontado para o carro filmado, inclinando para frente conforme a velocidade
    const yaw = Math.atan2(target.x - this.group.position.x, target.z - this.group.position.z);
    this.group.rotation.set(Math.min(0.25, this.vel.length() * 0.004), yaw, 0, 'YXZ');
    this.rotor.rotation.y = time * 40; this.tailRotor.rotation.x = time * 60;
  }
  private beacons: { m: THREE.MeshBasicMaterial; on: THREE.Color; ph: number }[] = [];
  /**
   * Noite: holofote de busca embaixo do nariz (o "lanterna" que passa varrendo a pista), facho
   * visível no ar e luzes de navegação piscando (vermelha, verde e o strobo branco).
   */
  setNight(): void {
    const spot = new THREE.SpotLight(0xfff2dc, 9000, 0, 0.16, 0.55, 2);
    spot.position.set(0, -1.1, 0.8);
    spot.target.position.set(0, -60, 14);
    this.group.add(spot, spot.target);
    const len = 60;
    const coneG = new THREE.CylinderGeometry(0.25, Math.tan(0.16) * len, len, 20, 1, true);
    coneG.translate(0, -len / 2, 0);
    const cone = new THREE.Mesh(coneG, new THREE.MeshBasicMaterial({ color: 0x2a2620, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    cone.position.copy(spot.position); cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -60, 14).normalize());
    cone.frustumCulled = false;
    this.group.add(cone);
    const dot = (c: number, x: number, y: number, z: number, ph: number) => {
      const m = new THREE.MeshBasicMaterial({ color: c, fog: false }); const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), m);
      b.position.set(x, y, z); this.group.add(b); this.beacons.push({ m, on: new THREE.Color(c).multiplyScalar(8), ph });
    };
    dot(0xff2020, -0.95, 0, 0.2, 0); dot(0x20ff50, 0.95, 0, 0.2, 0); dot(0xffffff, 0, 1.0, -5.2, 0.5);
  }
  private blink(time: number): void {
    for (const b of this.beacons) {
      const strobe = b.ph > 0 ? (time + b.ph) % 1.2 < 0.08 : (time % 1.6) < 1.0;
      b.m.color.copy(b.on).multiplyScalar(strobe ? 1 : 0.05);
    }
  }

  update(time: number): void {
    this.blink(time);
    this.following = false;
    const a = time * 0.05;
    this.group.position.set(this.center.x + Math.cos(a) * this.radius, 140 + Math.sin(time * 0.3) * 6, this.center.z + Math.sin(a) * this.radius);
    this.group.rotation.set(0.08, -a, 0.12);
    this.rotor.rotation.y = time * 40; this.tailRotor.rotation.x = time * 60;
  }
}

/** Bando de pássaros cruzando o céu de vez em quando. */
export class Birds {
  readonly group = new THREE.Group();
  private readonly wings: [THREE.Mesh, THREE.Mesh][] = [];
  private t = 0;
  constructor(private readonly center: THREE.Vector3, private readonly span: number) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.15, -0.55, 0, -0.08, 0, 0, -0.12], 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({ color: 0x1d1f22, side: THREE.DoubleSide });
    for (let i = 0; i < 9; i++) {
      const bird = new THREE.Group();
      const l = new THREE.Mesh(geo, mat); const r = new THREE.Mesh(geo, mat); r.scale.x = -1;
      bird.add(l, r);
      bird.position.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 4, -Math.abs(i - 4) * 2.5 + Math.random());
      bird.scale.setScalar(1.6); this.group.add(bird); this.wings.push([l, r]);
    }
  }
  update(dt: number, time: number): void {
    this.t += dt;
    const cycle = 70; const k = (this.t % cycle) / cycle; // atravessa o céu e recomeça
    this.group.position.set(this.center.x - this.span + k * this.span * 2, 55 + Math.sin(this.t * 0.2) * 5, this.center.z + Math.sin(this.t * 0.05) * this.span * 0.3);
    this.group.rotation.y = Math.PI / 2;
    this.wings.forEach(([l, r], i) => { const a = Math.sin(time * 9 + i * 0.7) * 0.6; l.rotation.z = a; r.rotation.z = -a; });
  }
}
