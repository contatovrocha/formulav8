import * as THREE from 'three';
import { quietRenderer } from './glQuiet';
import { GENERATED_LAYOUTS } from './layouts.gen';

type LayoutId = keyof typeof GENERATED_LAYOUTS;

/**
 * Prévia do circuito na tela da etapa: a pista em 3D vista de cima (asfalto, zebras nas curvas,
 * linha de largada, grade de transmissão no chão) e um ponto neon simples dando a volta.
 * Mesma curva do jogo (Catmull-Rom centrípeta fechada) e o mesmo espelhamento do minimapa.
 */
export class TrackPreview {
  private readonly renderer = quietRenderer(new THREE.WebGLRenderer({ antialias: true, alpha: true }));
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 10, 20000);
  private readonly ro: ResizeObserver;
  private readonly clock = new THREE.Clock();
  private readonly pts: THREE.Vector3[] = [];
  private readonly dot: THREE.Group;
  private readonly trail: THREE.Line;
  private readonly trailPos: Float32Array;
  private readonly size: number;
  private readonly center = new THREE.Vector3();
  private disposed = false;
  private readonly TRAIL = 70;

  constructor(private readonly mount: HTMLElement, layout: LayoutId, night = false) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    mount.appendChild(this.renderer.domElement);

    // curva do jogo, x espelhado como no minimapa
    const raw = GENERATED_LAYOUTS[layout] as unknown as [number, number][];
    const curve = new THREE.CatmullRomCurve3(raw.map(([x, z]) => new THREE.Vector3(-x, 0, z)), true, 'centripetal');
    const N = 1400;
    for (let i = 0; i < N; i++) this.pts.push(curve.getPointAt(i / N));
    const box = new THREE.Box3().setFromPoints(this.pts);
    box.getCenter(this.center);
    for (const p of this.pts) p.sub(this.center);
    const sz = box.getSize(new THREE.Vector3());
    this.size = Math.max(sz.x, sz.z);
    const S = this.size / 560; // larguras exageradas para ler bem de cima

    // curvatura → zebras nas curvas
    const tan: THREE.Vector3[] = []; const left: THREE.Vector3[] = []; const curv: number[] = [];
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 1 + N) % N], b = this.pts[(i + 1) % N];
      const t = b.clone().sub(a).normalize(); tan.push(t); left.push(new THREE.Vector3(t.z, 0, -t.x));
    }
    for (let i = 0; i < N; i++) {
      const t0 = tan[(i - 4 + N) % N], t1 = tan[(i + 4) % N];
      const ds = this.pts[(i + 4) % N].distanceTo(this.pts[(i - 4 + N) % N]);
      curv.push(Math.asin(Math.max(-1, Math.min(1, t0.x * t1.z - t0.z * t1.x))) / Math.max(ds, 1e-3));
    }
    const corner = curv.map((_, i) => { for (let k = -10; k <= 10; k++) if (Math.abs(curv[(i + k + N) % N]) > 1 / 170) return true; return false; });

    const ribbon = (inner: number, outer: number, y: number, color: (i: number, side: number) => THREE.Color | null) => {
      const pos: number[] = []; const col: number[] = []; const idx: number[] = [];
      for (let i = 0; i <= N; i++) {
        const k = i % N; const p = this.pts[k]; const l = left[k];
        for (const side of [0, 1]) {
          const o = side ? outer : inner;
          pos.push(p.x + l.x * o, y, p.z + l.z * o);
          const c = color(k, side) ?? new THREE.Color(0, 0, 0); col.push(c.r, c.g, c.b);
        }
        if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx); g.computeVertexNormals();
      return g;
    };
    const asphaltW = 11 * S;
    const mat = (o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide, ...o });
    // área de escape (mais larga, escura), asfalto, zebras e linhas brancas
    this.scene.add(new THREE.Mesh(ribbon(-asphaltW * 2.2, asphaltW * 2.2, 0.2 * S, () => new THREE.Color(night ? 0x121722 : 0x1f2530)), mat()));
    // base elevada do asfalto (dá espessura, parece maquete)
    const base = new THREE.Mesh(ribbon(-asphaltW, asphaltW, 1.2 * S, () => new THREE.Color(0x4a505b)), mat({ roughness: 0.9 }));
    base.castShadow = true; base.receiveShadow = true; this.scene.add(base);
    const red = new THREE.Color(0xe0201a), white = new THREE.Color(0xf2f2f2), line = new THREE.Color(0xdfe3e8);
    for (const sgn of [-1, 1]) {
      this.scene.add(new THREE.Mesh(ribbon(sgn * asphaltW * 0.92, sgn * asphaltW * 0.97, 1.3 * S, () => line), mat()));
      const kerb = ribbon(sgn * asphaltW, sgn * asphaltW * 1.45, 1.25 * S, (i) => (corner[i] ? (Math.floor(i / 6) % 2 ? red : white) : null));
      const km = new THREE.Mesh(kerb, mat()); km.visible = true;
      // sem zebra nas retas: some com transparência por vértice (cor preta → mesma cor da área de escape)
      const col = kerb.getAttribute('color') as THREE.BufferAttribute;
      const esc = new THREE.Color(night ? 0x121722 : 0x1f2530);
      for (let v = 0; v < col.count; v++) if (col.getX(v) === 0 && col.getY(v) === 0 && col.getZ(v) === 0) col.setXYZ(v, esc.r, esc.g, esc.b);
      this.scene.add(km);
    }
    // linha de largada quadriculada
    {
      const p = this.pts[0], l = left[0], t = tan[0];
      const c = document.createElement('canvas'); c.width = 64; c.height = 8; const g = c.getContext('2d')!;
      for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#fff'; g.fillRect(x * 4, y * 4, 4, 4); }
      const tx = new THREE.CanvasTexture(c); tx.magFilter = THREE.NearestFilter; tx.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(asphaltW * 2, asphaltW * 0.5), new THREE.MeshBasicMaterial({ map: tx }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.atan2(-l.z, l.x); // largura ao longo da pista de lado a lado
      m.position.set(p.x + t.x * 0.001, 1.4 * S, p.z);
      this.scene.add(m);
    }
    // chão com grade de transmissão
    {
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
      g.fillStyle = night ? '#070a10' : '#0d1118'; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(255,255,255,0.09)'; g.lineWidth = 2; g.strokeRect(0, 0, 256, 256);
      const tx = new THREE.CanvasTexture(c); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(30, 30); tx.colorSpace = THREE.SRGBColorSpace;
      tx.anisotropy = 8;
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(this.size * 3, this.size * 3), new THREE.MeshStandardMaterial({ map: tx, roughness: 1 }));
      ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
      this.scene.add(ground);
    }
    this.scene.fog = new THREE.Fog(0x07090d, this.size * 2.2, this.size * 4);

    this.scene.add(new THREE.HemisphereLight(0xc8d4ec, 0x1a1d24, night ? 1.0 : 1.8));
    const sun = new THREE.DirectionalLight(0xffffff, night ? 1.2 : 2.8);
    sun.position.set(this.size * 0.4, this.size, this.size * 0.3);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = sc.bottom = -this.size * 0.7; sc.right = sc.top = this.size * 0.7; sc.far = this.size * 3;
    this.scene.add(sun);
    this.renderer.shadowMap.enabled = true;

    // ponto neon: núcleo + halo aditivo + rastro curto
    this.dot = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(5 * S, 20, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff6a1a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(46 * S);
    const light = new THREE.PointLight(0xff5a14, 40, 90 * S, 1.2);
    this.dot.add(core, halo, light);
    this.scene.add(this.dot);
    this.trailPos = new Float32Array(this.TRAIL * 3);
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    const tc = new Float32Array(this.TRAIL * 3);
    for (let i = 0; i < this.TRAIL; i++) { const f = 1 - i / this.TRAIL; tc.set([1 * f, 0.42 * f, 0.1 * f], i * 3); }
    tg.setAttribute('color', new THREE.BufferAttribute(tc, 3));
    this.trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);

    this.ro = new ResizeObserver(this.resize);
    this.ro.observe(mount);
    this.resize();
    this.renderer.setAnimationLoop(this.render);
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Sprite) {
        o.geometry?.dispose();
        const m = o.material as THREE.Material & { map?: THREE.Texture | null };
        m.map?.dispose(); m.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private readonly resize = () => {
    const w = Math.max(1, this.mount.clientWidth), h = Math.max(1, this.mount.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private lastDraw = 0;
  // teto de 60 quadros/s nos menus (em monitor de 120/144 Hz a vitrine desenhava o dobro à toa)
  private readonly render = (now?: number) => {
    if (now !== undefined) { const el = now - this.lastDraw, iv = 1000 / 60; if (el < iv - 1.5) return; this.lastDraw = el > 3 * iv ? now : now - (el % iv); }
    if (this.disposed) return;
    const t = this.clock.getElapsedTime();
    // câmera de cima, levemente inclinada e balançando devagar: lê como maquete 3D
    const fit = (this.size * 0.6) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.min(1, this.camera.aspect * 0.95);
    const az = Math.sin(t * 0.12) * 0.3, tilt = 0.62;
    this.camera.position.set(Math.sin(az) * Math.sin(tilt) * fit, Math.cos(tilt) * fit, Math.cos(az) * Math.sin(tilt) * fit);
    this.camera.lookAt(0, 0, this.size * 0.04);
    // ponto neon: uma volta a cada 9 s, com rastro
    const N = this.pts.length;
    const u = ((t / 9) % 1) * N;
    const at = (f: number) => { const i = Math.floor(f) % N, j = (i + 1) % N, k = f - Math.floor(f); return this.pts[i].clone().lerp(this.pts[j], k); };
    const S = this.size / 560;
    const p = at(u); this.dot.position.set(p.x, 5 * S, p.z);
    for (let i = 0; i < this.TRAIL; i++) {
      const q = at((u - i * 2.2 + N * 4) % N);
      this.trailPos.set([q.x, 3 * S, q.z], i * 3);
    }
    (this.trail.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    const pulse = 1 + Math.sin(t * 6) * 0.12;
    (this.dot.children[1] as THREE.Sprite).scale.setScalar(46 * S * pulse);
    this.renderer.render(this.scene, this.camera);
  };
}

function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,170,90,0.9)'); r.addColorStop(0.45, 'rgba(255,90,20,0.35)'); r.addColorStop(1, 'rgba(255,60,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
