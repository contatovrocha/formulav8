import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarModel, EVO } from '../game/CarModel';
import { makeFigure } from '../game/Figure';
import { loadCockpit, loadPhotoCockpit } from '../game/cockpit';
import { setupRenderer } from '../game/visual';
import './prancha.css';
import { physicsSection } from './physics';

/**
 * Prancha EVO-26 gerada a partir do MESMO modelo 3D usado no jogo.
 * Tudo aqui é conceitual: nenhuma cota foi validada em CAD/CFD.
 */
const SPEC = EVO;
// ?cor=ff6a00&acc=e4e6e9 mostra a pintura de outra equipe (conferência de cores)
const Q = new URLSearchParams(location.search);
const LOOK = { color: Q.get('cor') ? '#' + Q.get('cor') : '#1e293b', accent: Q.get('acc') ? '#' + Q.get('acc') : '#ffd700', number: 26 };

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(2);
renderer.outputColorSpace = THREE.SRGBColorSpace;
setupRenderer(renderer, 1.05);
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.9;
const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(4, 8, 5); key.castShadow = true;
scene.add(key, new THREE.HemisphereLight(0xffffff, 0x8890a0, 0.6));

const car = new CarModel(LOOK);
car.updateDisplay({ gear: '8', speed: 312, rpmFrac: 0.9, lapTime: '1:12.408', delta: '-0.214' });
scene.add(car.group);
const driver = makeFigure({ suit: LOOK.color, accent: '#7f93c9', helmet: '#7f93c9' }, 'hero');

// medidas reais do modelo do jogo
const box = new THREE.Box3().setFromObject(car.group);
const size = box.getSize(new THREE.Vector3());
const mm = (v: number) => Math.round(v * 1000).toLocaleString('pt-BR');

function shot(w: number, h: number, cam: THREE.Camera, bg: string | null = null): string {
  renderer.setSize(w, h, false);
  renderer.setClearColor(bg ? new THREE.Color(bg) : 0x000000, bg ? 1 : 0);
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL('image/png');
}

function ortho(w: number, h: number, S: number, pos: THREE.Vector3, up: THREE.Vector3, center: THREE.Vector3) {
  const c = new THREE.OrthographicCamera(-w / 2 / S, w / 2 / S, h / 2 / S, -h / 2 / S, 0.1, 50);
  c.position.copy(center).add(pos); c.up.copy(up); c.lookAt(center);
  return c;
}

// --------------------------------------------------------------- vistas
const S = 140; // px por metro
const W = 860; const H = 260;
const cx = (box.min.z + box.max.z) / 2;
const side = shot(W, H, ortho(W, H, S, new THREE.Vector3(-10, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0.55, cx)));
const top = shot(W, 380, ortho(W, 380, S, new THREE.Vector3(0, 10, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, cx)));
const front = shot(380, H, ortho(380, H, S, new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0.55, 0)));
const rear = shot(380, H, ortho(380, H, S, new THREE.Vector3(0, 0, -10), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0.55, 0)));

const hero = new THREE.PerspectiveCamera(28, 1200 / 640, 0.1, 100);
hero.position.set(5.2, 2.3, 6.4); hero.lookAt(0, 0.35, 0.2);
const ground = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShadowMaterial({ opacity: 0.25 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const heroImg = shot(1200, 640, hero);

// vista explodida: cada malha se afasta do centro do carro
const exploded = car.group.clone(true);
scene.remove(car.group, ground); scene.add(exploded);
exploded.updateMatrixWorld(true);
const tmp = new THREE.Box3(); const c = new THREE.Vector3();
exploded.traverse((o) => {
  if (!(o instanceof THREE.Mesh)) return;
  tmp.setFromObject(o).getCenter(c);
  const dir = new THREE.Vector3(c.x * 1.6, c.y - 0.25, c.z * 0.55);
  const parentInv = new THREE.Matrix4().copy(o.parent!.matrixWorld).invert();
  const off = dir.multiplyScalar(0.9).applyMatrix4(new THREE.Matrix4().extractRotation(parentInv));
  o.position.add(off);
});
const exCam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
exCam.position.set(6.5, 6.2, 6.5); exCam.lookAt(0, 0.4, 0);
const explodedImg = shot(640, 640, exCam);
// pontos de chamada: mesma regra de afastamento da explosão, projetados na imagem
const explode = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).add(new THREE.Vector3(x * 1.6, y - 0.25, z * 0.55).multiplyScalar(0.9));
const PARTS: [string, string, string, [number, number, number]][] = [
  ['01', 'Asa dianteira', '2.009 mm', [0, 0.12, 2.68]],
  ['02', 'Bico e estrutura de impacto', '1.320 × 260 mm', [0, 0.3, 2.2]],
  ['03', 'Suspensão dianteira (pushrod e braços)', 'envergadura 740 mm', [0.5, 0.42, 1.7]],
  ['04', 'Monocoque / célula de sobrevivência', '2.180 × 700 mm', [0, 0.4, 0.55]],
  ['05', 'Volante e coluna', '200 × 180 mm', [0, 0.67, 0.6]],
  ['06', 'Halo', '620 × 580 mm', [0, 0.93, 0.4]],
  ['07', 'Sidepods e radiadores', '1.590 × 420 mm', [0.52, 0.4, -0.2]],
  ['08', 'Assoalho Venturi e difusor', '3.650 × 1.650 mm', [0, 0.08, -0.6]],
  ['09', 'Unidade de potência V6 1,6 turbo híbrida', '720 × 610 × 580 mm', [0, 0.8, -0.4]],
  ['10', 'Câmbio sequencial de 8 marchas', '580 × 440 mm', [0, 0.45, -2.05]],
  ['12', 'Escape e wastegate', '', [0, 0.36, -2.46]],
  ['13', 'Asa traseira e DRS', '1.050 × 550 mm', [0, 0.83, -2.3]],
  ['14', 'Freios carbono-carbono', '270 mm Ø', [0.72, 0.36, -1.7]],
  ['15', 'Rodas e pneus', '720 mm Ø · 365 D / 405 T', [-0.8, 0.36, 1.7]],
];
const callPts = PARTS.map(([, , , p]) => { const v = explode(...p).project(exCam); return [(v.x + 1) * 320, (1 - v.y) * 320]; });
scene.remove(exploded);

// piloto
scene.add(driver.group);
const dCam = new THREE.PerspectiveCamera(24, 0.62, 0.1, 50); dCam.position.set(1.3, 1.3, 4.6); dCam.lookAt(0, 0.95, 0);
const driverImg = shot(310, 500, dCam);
scene.remove(driver.group);

// cockpit (visão do piloto)
scene.add(car.group); car.setCockpit(true); car.setPhotoWheel(true, CarModel.PHOTO_WHEEL, CarModel.PHOTO_WHEEL_TILT);
const eye = car.group.localToWorld(car.cockpitEye.clone());
const cpCam = new THREE.PerspectiveCamera(2 * Math.atan(Math.tan(CarModel.COCKPIT_HFOV * Math.PI / 360) / 1.6) * 180 / Math.PI, 1.6, 0.02, 50);
cpCam.position.copy(eye); cpCam.lookAt(car.group.localToWorld(car.cockpitTarget.clone()));
const cockpitImg = shot(640, 400, cpCam, '#cfd5dc');

// --------------------------------------------------------------- cotas (SVG)
const nf = (v: number) => v.toLocaleString('pt-BR');
const toSide = (z: number, y: number) => [W / 2 + (z - cx) * S, H / 2 - (y - 0.55) * S];
const toTop = (z: number, x: number) => [W / 2 + (z - cx) * S, 190 + x * S];
function dim(x1: number, y1: number, x2: number, y2: number, label: string, off = 0) {
  const v = x1 === x2;
  const tx = v ? x1 + off : (x1 + x2) / 2; const ty = v ? (y1 + y2) / 2 : y1 + off;
  return `<g class="dim"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-start="url(#a)" marker-end="url(#a)"/>
  <text x="${tx}" y="${ty - 5}" ${v ? `transform="rotate(-90 ${tx} ${ty})"` : ''}>${label}</text></g>`;
}
const defs = `<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10z" fill="#cfe0ff"/></marker></defs>`;
const fz = SPEC.wheelbase / 2000; const [fx] = toSide(fz, 0); const [rx] = toSide(-fz, 0);
const [nose] = toSide(box.max.z, 0); const [tail] = toSide(box.min.z, 0);
const [, gy] = toSide(0, 0); const [, hy] = toSide(0, box.max.y);
const sideSvg = `<svg viewBox="0 0 ${W} ${H + 60}">${defs}
  <line class="cl" x1="0" y1="${gy}" x2="${W}" y2="${gy}"/>
  <line class="cl" x1="${fx}" y1="20" x2="${fx}" y2="${H + 20}"/><line class="cl" x1="${rx}" y1="20" x2="${rx}" y2="${H + 20}"/>
  ${dim(tail, H + 18, rx, H + 18, nf(SPEC.overR))}${dim(rx, H + 18, fx, H + 18, `ENTRE-EIXOS ${nf(SPEC.wheelbase)}`)}${dim(fx, H + 18, nose, H + 18, nf(SPEC.overF))}
  ${dim(tail, H + 48, nose, H + 48, `COMPRIMENTO ${nf(SPEC.length)}`)}
  ${dim(24, gy, 24, hy, `ALTURA ${nf(SPEC.height)}`)}
  </svg>`;
const topSvg = `<svg viewBox="0 0 ${W} 380">${defs}
  <line class="cl" x1="0" y1="190" x2="${W}" y2="190"/>
  ${dim(fx + 60, toTop(0, -SPEC.trackF / 2000)[1], fx + 60, toTop(0, SPEC.trackF / 2000)[1], `BITOLA D. ${nf(SPEC.trackF)}`, 14)}
  ${dim(rx - 60, toTop(0, -SPEC.trackR / 2000)[1], rx - 60, toTop(0, SPEC.trackR / 2000)[1], `BITOLA T. ${nf(SPEC.trackR)}`, 14)}
  ${dim(W - 40, toTop(0, -1)[1], W - 40, toTop(0, 1)[1], `LARGURA ${nf(SPEC.width)}`, 14)}
  </svg>`;
// chamadas da vista explodida: rótulos nas bordas, linha até a peça
const labels = PARTS.map(([n, name, d], i) => {
  const [px, py] = callPts[i]; const left = px < 320;
  return { n, name, d, px, py, left };
});
const sideLists = { l: labels.filter((l) => l.left).sort((a, b) => a.py - b.py), r: labels.filter((l) => !l.left).sort((a, b) => a.py - b.py) };
const exSvg = `<svg viewBox="-260 0 1160 640">${(['l', 'r'] as const).map((k) => sideLists[k].map((l, i, arr) => {
  const ly = 40 + (i * 560) / Math.max(1, arr.length - 1 || 1); const lx = k === 'l' ? -40 : 680;
  return `<g class="call"><polyline points="${l.px},${l.py} ${k === 'l' ? lx + 10 : lx - 10},${ly} ${lx},${ly}"/><circle cx="${l.px}" cy="${l.py}" r="3.5"/>
  <text x="${lx + (k === 'l' ? -6 : 6)}" y="${ly - 4}" text-anchor="${k === 'l' ? 'end' : 'start'}"><tspan class="n">[${l.n}]</tspan> ${l.name}</text>
  <text class="d" x="${lx + (k === 'l' ? -6 : 6)}" y="${ly + 12}" text-anchor="${k === 'l' ? 'end' : 'start'}">${l.d}</text></g>`;
}).join('')).join('')}</svg>`;

// Somente o que consta na prancha EVO-26; valores de simulação do jogo vêm identificados.
const specs: [string, string][] = [
  ['Comprimento total', `${nf(SPEC.length)} mm`], ['Entre-eixos', `${nf(SPEC.wheelbase)} mm`],
  ['Balanço dianteiro', `${nf(SPEC.overF)} mm`], ['Balanço traseiro', `${nf(SPEC.overR)} mm (a prancha cita 1.095; somaria 5.724)`],
  ['Unidade de potência', 'V6 1,6 L turbo híbrida · 720 × 610 × 580 mm'], ['Câmbio', 'Sequencial de 8 marchas · carcaça 580 × 440 mm'],
  ['Freios', 'Carbono-carbono · 270 mm Ø'], ['Rodas e pneus', '720 mm Ø · 365 mm D / 405 mm T'],
  ['Pintura', 'Carbono aparente + azul-marinho (#111827 a #1E293B) · ponta do bico (B-02) e entrada do airbox em amarelo sólido (#FFD700) · número 26'],
  ['No jogo (simulação)', '552 kW · 800 kg · corte a 12.000 rpm — parâmetros de jogabilidade, não da prancha'],
];
const MATRIX: [string, [string, string][]][] = [
  ['DIANTEIRA', [['[01] Asa dianteira', '2.009 mm'], ['[02] Bico e estrutura de impacto', '1.320 × 260 mm'], ['[03] Pushrod e braços', '740 mm']]],
  ['CHASSI E COCKPIT', [['[04] Monocoque', '2.180 × 700 mm'], ['[05] Volante e coluna', '200 × 180 mm'], ['[06] Halo', '620 × 580 mm']]],
  ['RODAS E PNEUS', [['[15] Diâmetro', '720 mm'], ['[15] Largura dianteira', '365 mm'], ['[15] Largura traseira', '405 mm']]],
  ['FREIOS', [['[14] Carbono-carbono', '270 mm Ø']]],
  ['UNIDADE DE POTÊNCIA', [['[09] V6 1,6 L turbo híbrida', '720 × 610 × 580 mm'], ['[10] Câmbio 8 marchas', '580 × 440 mm'], ['[12] Escape e wastegate', '—']]],
  ['CARROCERIA E AERO', [['[07] Sidepods e radiadores', '1.590 × 420 mm'], ['[08] Assoalho Venturi e difusor', '3.650 × 1.650 mm'], ['[13] Asa traseira e DRS', '1.050 × 550 mm']]],
];
const STEPS: [string, string][] = [
  ['S-01', 'Monocoque e célula de sobrevivência · base da montagem (referência 0,0,0)'],
  ['S-02', 'Subconjuntos de suspensão dianteira e traseira e instalação da caixa de direção'],
  ['S-03', 'Unidade de potência (V6 turbo híbrida) e acumulador integrados à antepara traseira do monocoque'],
  ['S-04', 'Câmbio de 8 marchas e estrutura de impacto traseira acoplados à unidade de potência'],
  ['S-05', 'Assoalho Venturi de carbono e difusor (plano de referência)'],
  ['S-06', 'Radiadores, tubulação dos sidepods, escape e airbox'],
  ['S-07', 'Carroceria, bico, asa dianteira, halo e asa traseira (DRS)'],
  ['S-08', 'Freios de carbono, cubos e rodas/pneus · alinhamento'],
];
const tree = ['EVO-26 (raiz · pivô no centro do eixo traseiro)', '├─ Monocoque', '│  ├─ Cockpit ─ SteeringWheel (pivô: coluna)', '│  ├─ Halo', '│  └─ Driver (pivô: quadril)', '├─ Bodywork ─ Sidepods · EngineCover · Mirrors', '├─ FrontWing (pivô: flap)', '├─ RearWing (pivô: DRS)', '├─ Floor ─ VenturiTunnels · Diffuser', '├─ PowerUnit ─ V6 · Turbo · ERS · Gearbox · Exhaust', '├─ FrontSuspension_L/R ─ Upright (pivô: esterço)', '│  └─ Wheel_FL/FR (pivô: cubo) ─ Brake_FL/FR', '├─ RearSuspension_L/R ─ Upright', '│  └─ Wheel_RL/RR (pivô: cubo) ─ Brake_RL/RR', '└─ Cameras ─ Cam_Cockpit · Cam_Chase · Cam_TV'];

const REV_B = `{
  "vehicle_id": "EVO-26", "revision": "B", "car_number": "26",
  "status": "CONCEITUAL · pendente de validação (CFD/túnel não realizados)",
  "geometry_lock_mm": { "total_length": 5630, "wheelbase": 3400, "front_overhang": 1229,
    "rear_overhang": 1001, "wheel_diameter": 720, "tire_width_front": 365, "tire_width_rear": 405,
    "brake_disc_diameter": 270,
    "note": "1095 (rev. A) somaria 5724 mm; 5630 / 3400 / 1229 mantidos, traseiro = 1001" },
  "livery_lock": { "bodywork": "carbono cru (sarja 2x2 sob verniz) + azul-marinho #111827–#1E293B",
    "accents": "#FFD700 só na ponta do bico (B-02), boca do airbox e câmera T",
    "tyre_marking": "anel amarelo de composto, sem texto",
    "prohibited": ["logos de patrocinadores", "remodelar o chassi fora das cotas"] },
  "changes_vs_rev_A": {
    "B-02_nose": "seção larga e achatada (colher) descendo ao plano principal; ponta 140 mm de largura",
    "B-01_front_wing": "4 elementos encadeados com fenda de 12 mm entre bordo de fuga e de ataque",
    "B-07_sidepods": "entrada de radiador em fenda horizontal (letterbox) de 85 mm",
    "B-10/11_suspension": "duplo A: braços dianteiro e traseiro convergem na manga; pushrod; barra de direção",
    "B-14_brakes": "manga de titânio + tambor do duto em carbono; disco 270 mm visível por dentro, brilha ao frear",
    "materials": "carbono com trama e verniz; pintura com verniz e brilho de seda" },
  "dynamics_in_game": { "launch_squat": "arfagem na aceleração", "brake_dive": "mergulho do bico na freada",
    "roll": "rolagem pela aceleração lateral", "kerb": "vibração + faíscas de titânio do assoalho" }
}`;

document.getElementById('sheet')!.innerHTML = `
<header class="tb">
  <div><b>FORMULA V8</b><h1>EVO-26 <span>PRANCHA DE ENGENHARIA E PROTOCOLO DE MONTAGEM · REV. B</span></h1>
  <p class="sub">Desenho técnico milimétrico · vista explodida · sequência de montagem · escala 1:10 (mm) · referência ISO 2768-mK</p></div>
  <div class="stamp">CONCEITUAL<br/><small>PENDENTE DE VALIDAÇÃO</small></div>
</header>
<section class="p ortho"><h2>ARQUITETURA DIMENSIONAL · 4 VISTAS</h2>
  <div class="view"><img src="${side}"/>${sideSvg}</div>
  <div class="view"><img src="${top}"/>${topSvg}</div>
  <div class="pair"><figure><img src="${front}"/><figcaption>FRONTAL</figcaption></figure><figure><img src="${rear}"/><figcaption>TRASEIRA</figcaption></figure></div>
</section>
<section class="p ex"><h2>MONTAGEM EXPLODIDA ISOMÉTRICA</h2><div class="exwrap"><img src="${explodedImg}"/>${exSvg}</div></section>
<section class="p hero"><h2>EVO-26 · RENDER DO MODELO DO JOGO</h2><img src="${heroImg}" alt="EVO-26 em perspectiva 3/4"/></section>
<section class="p spec"><h2>ESPECIFICAÇÕES CONCEITUAIS</h2>
  <table>${specs.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
  <p class="note">Modelo do jogo medido: ${mm(size.z)} × ${mm(size.x)} × ${mm(size.y)} mm (C × L × A). Cotas são alvos de desenvolvimento, não medidas homologadas.</p>
</section>
<section class="p mx"><h2>MATRIZ DE COMPONENTES E ESPECIFICAÇÕES</h2>
  <div class="matrix">${MATRIX.map(([g, items]) => `<div class="grp"><h3>${g}</h3>${items.map(([n, d]) => `<div class="it"><span>${n}</span><em>${d}</em></div>`).join('')}</div>`).join('')}</div>
</section>
<section class="p st"><h2>PROTOCOLO DE MONTAGEM · S-01 A S-08</h2>
  <ol>${STEPS.map(([k, t]) => `<li><b>${k}</b><span>${t}</span></li>`).join('')}</ol>
</section>
<section class="p cp"><h2>COCKPIT · VISÃO DO PILOTO</h2><img src="${cockpitImg}"/></section>
<section class="p dr"><h2>PILOTO</h2><img src="${driverImg}"/></section>
<section class="p ckb"><h2>PRANCHA DO COCKPIT · SCRIPTS DO BLENDER (tools/blender/cockpit_*.py)</h2>
  <div class="ckgrid">
    <figure><img src="./prancha/cockpit-master.jpg"/><figcaption><b>MASTER</b> · câmera POV do piloto (lente 21 mm)</figcaption></figure>
    <figure><img src="./prancha/cockpit-manual.jpg"/><figcaption><b>MANUAL 100%</b> · vista explodida: Halo e roll hoop, volante, monocoque/cinto, retrovisores/suspensão, pedais e footbox</figcaption></figure>
    <figure><img src="./prancha/cockpit-plan.jpg"/><figcaption><b>PLANO DE PEÇAS</b> · subcoleções 01–04 afastadas</figcaption></figure>
    <figure><img src="./prancha/cockpit-assembled.jpg"/><figcaption><b>MONTADO + MULTIPLICADOR</b> · 90 estrias nos seletores e 48 rebites no chassi</figcaption></figure>
    <figure class="wide"><img src="./prancha/cockpit-foto-3d.jpg"/><figcaption><b>COCKPIT DA FOTO EM 3D</b> (tools/blender/cockpit_photo.py) · foto de referência × jogo: borda e paredes de carbono, apoios de cabeça, banco com cinto de 6 pontos e fivela de titânio, painel de chaves e hastes dos retrovisores · câmera do piloto calibrada pela foto (olho 910 mm, 19° para baixo, FOV 94°)</figcaption></figure>
  </div>
</section>
${physicsSection()}
<section class="p tr"><h2>HIERARQUIA PARA BLENDER / GLB</h2><pre>${tree.join('\n')}</pre></section>
<section class="p revb"><h2>REVISÃO B · ESPECIFICAÇÃO ATUALIZADA (CÓDIGO)</h2><pre>${REV_B.replace(/</g, '&lt;')}</pre></section>
<footer class="tb foot"><span>PROJETO EVO-26 · FORMULA V8</span><span>Sem resultados de CFD, estrutura ou cinemática: tudo marcado como conceitual.</span><span>REV. B</span></footer>`;
// cockpit do Blender (volante OLED, LEDs, cinto de 6 pontos): refaz a vista do piloto com ele
void Promise.all([loadCockpit(), loadPhotoCockpit()]).then(([g, p]) => {
  if (g) {
    car.setEnvironment(scene.environment);
    car.attachCockpit(g, p);
    // render 3/4 de novo: borda de carbono, banco e cinto do cockpit da foto aparecem por fora
    car.setCockpit(false); car.setPhotoWheel(false);
    scene.add(ground);
    const heroEl = document.querySelector<HTMLImageElement>('.hero img');
    if (heroEl) heroEl.src = shot(1200, 640, hero);
    scene.remove(ground);
    car.setCockpit(true); car.setPhotoWheel(true, CarModel.PHOTO_WHEEL, CarModel.PHOTO_WHEEL_TILT);
    car.updateDisplay({ gear: '8', speed: 312, rpmFrac: 0.6, rpm: 10800, lap: '01/52', drs: true, lapTime: '1:12.408', delta: '-0.214' });
    const img = document.querySelector<HTMLImageElement>('.cp img');
    if (img) img.src = shot(640, 400, cpCam, '#cfd5dc');
  }
  renderer.dispose();
  document.body.dataset.ready = '1';
});
