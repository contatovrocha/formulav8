import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarModel, EVO } from '../game/CarModel';
import { makeFigure } from '../game/Figure';
import './prancha.css';

/**
 * Prancha EVO-26 gerada a partir do MESMO modelo 3D usado no jogo.
 * Tudo aqui é conceitual: nenhuma cota foi validada em CAD/CFD.
 */
const SPEC = EVO;
const LOOK = { color: '#1c2540', accent: '#0d0f14', number: 26 };

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(2);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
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
  ['01', 'Asa dianteira', '2.000 × 500 mm', [0, 0.12, 2.68]],
  ['02', 'Bico e estrutura de impacto', '1.950 × 380 mm', [0, 0.3, 2.1]],
  ['03', 'Suspensão dianteira push-rod', 'envergadura 740 mm', [0.5, 0.42, 1.7]],
  ['04', 'Monocoque (célula de sobrevivência)', '2.180 × 740 mm', [0, 0.4, 0.55]],
  ['05', 'Halo', '620 × 560 mm', [0, 0.95, 0.4]],
  ['06', 'Volante e coluna', '270 × 140 mm', [0, 0.67, 0.6]],
  ['07', 'Sidepods e radiadores', '1.550 × 420 mm', [0.6, 0.33, -0.25]],
  ['08', 'Assoalho Venturi e difusor', '3.700 × 1.600 mm', [0, 0.08, -0.6]],
  ['09', 'Unidade de potência V6 híbrida', '720 × 610 × 580 mm', [0, 0.82, -0.4]],
  ['10', 'Câmbio sequencial de 8 marchas', '580 × 440 mm', [0, 0.52, -2.05]],
  ['11', 'Escape e wastegate', 'saída central', [0, 0.34, -2.46]],
  ['12', 'Asa traseira e DRS', '1.000 × 560 mm', [0, 0.85, -2.45]],
  ['13', 'Freios carbono-carbono', 'disco 330 mm', [0.775, 0.36, -1.7]],
  ['14', 'Rodas 18" e pneus', '720 mm Ø · 355 D / 405 T', [-0.8, 0.36, 1.7]],
];
const callPts = PARTS.map(([, , , p]) => { const v = explode(...p).project(exCam); return [(v.x + 1) * 320, (1 - v.y) * 320]; });
scene.remove(exploded);

// piloto
scene.add(driver.group);
const dCam = new THREE.PerspectiveCamera(24, 0.62, 0.1, 50); dCam.position.set(1.3, 1.3, 4.6); dCam.lookAt(0, 0.95, 0);
const driverImg = shot(310, 500, dCam);
scene.remove(driver.group);

// cockpit (visão do piloto)
scene.add(car.group); car.setCockpit(true);
const eye = car.group.localToWorld(car.cockpitEye.clone());
const cpCam = new THREE.PerspectiveCamera(70, 1.6, 0.02, 50); cpCam.position.copy(eye); cpCam.lookAt(eye.clone().add(new THREE.Vector3(0, -0.5, 3)));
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

const specs: [string, string][] = [
  ['Unidade de potência', 'V6 1,6 L turbo + híbrido (MGU-K) · conceitual'], ['Potência-alvo', '≈ 1.000 cv combinados (simulação: 552 kW)'], ['Rotação-alvo', '12.000 rpm'],
  ['Câmbio', 'Sequencial 8 marchas · carcaça de carbono'], ['Tração', 'Traseira · diferencial ativo'], ['Chassi', 'Monocoque de compósito de carbono'],
  ['Suspensão', 'Push-rod D / pull-rod T (geometria pendente de simulação)'], ['Freios', 'Carbono-carbono · pinças de 6 pistões'],
  ['Rodas e pneus', `18" · ${SPEC.tyreD} mm Ø · ${SPEC.tyreWF} D / ${SPEC.tyreWR} T`], ['Massa-alvo', '800 kg com piloto'], ['Aerodinâmica', 'Efeito solo (túneis Venturi) + DRS (sem CFD)'],
];
const MATRIX: [string, [string, string][]][] = [
  ['DIANTEIRA', [['Plano principal da asa', '2.000 × 500 mm'], ['Endplates', '280 × 660 mm'], ['Bico', '1.950 × 380 mm'], ['Estrutura de impacto', 'conceitual']]],
  ['CHASSI E COCKPIT', [['Monocoque', '2.180 × 740 × 640 mm'], ['Halo', '620 × 560 mm'], ['Banco moldado', 'sob medida do piloto'], ['Volante', '270 × 140 mm']]],
  ['RODAS E PNEUS', [['Aro dianteiro', `18" × ${SPEC.tyreWF} mm`], ['Aro traseiro', `18" × ${SPEC.tyreWR} mm`], ['Diâmetro do pneu', `${SPEC.tyreD} mm`], ['Porcas', 'titânio, trava central']]],
  ['SUSPENSÃO E FREIOS', [['Braços triangulares D/T', 'carbono'], ['Push-rods e balancins', 'D push / T pull'], ['Discos', '330 mm carbono-carbono'], ['Dutos de freio', 'conceitual']]],
  ['UNIDADE DE POTÊNCIA', [['Motor V6 1,6 L', '720 × 610 × 580 mm'], ['Turbocompressor', 'eixo único'], ['Bateria e MGU-K', 'conceitual'], ['Câmbio 8 marchas', '580 × 440 mm']]],
  ['CARROCERIA E AERO', [['Sidepods', '1.550 × 420 mm'], ['Tampa do motor e barbatana', '1.950 mm'], ['Assoalho Venturi', '3.700 × 1.600 mm'], ['Asa traseira + DRS', '1.000 × 560 mm']]],
];
const STEPS: [string, string][] = [
  ['S-01', 'Base do monocoque e célula de sobrevivência · ponto de referência 0,0,0'],
  ['S-02', 'Subconjuntos de suspensão dianteira e traseira · caixa de direção'],
  ['S-03', 'Unidade de potência V6 híbrida e bateria · fixação ao monocoque'],
  ['S-04', 'Câmbio de 8 marchas e estrutura de impacto traseira acoplados ao motor'],
  ['S-05', 'Assoalho Venturi e difusor · alinhamento do plano de referência'],
  ['S-06', 'Radiadores, tubulação dos sidepods, escape e entrada de ar'],
  ['S-07', 'Carroceria, bico, asa dianteira, halo e asa traseira com DRS'],
  ['S-08', 'Freios, cubos e rodas 18" com pneus · alinhamento final'],
];
const tree = ['EVO-26 (raiz · pivô no centro do eixo traseiro)', '├─ Monocoque', '│  ├─ Cockpit ─ SteeringWheel (pivô: coluna)', '│  ├─ Halo', '│  └─ Driver (pivô: quadril)', '├─ Bodywork ─ Sidepods · EngineCover · Mirrors', '├─ FrontWing (pivô: flap)', '├─ RearWing (pivô: DRS)', '├─ Floor ─ VenturiTunnels · Diffuser', '├─ PowerUnit ─ V6 · Turbo · ERS · Gearbox · Exhaust', '├─ FrontSuspension_L/R ─ Upright (pivô: esterço)', '│  └─ Wheel_FL/FR (pivô: cubo) ─ Brake_FL/FR', '├─ RearSuspension_L/R ─ Upright', '│  └─ Wheel_RL/RR (pivô: cubo) ─ Brake_RL/RR', '└─ Cameras ─ Cam_Cockpit · Cam_Chase · Cam_TV'];

document.getElementById('sheet')!.innerHTML = `
<header class="tb">
  <div><b>FORMULA CAREER</b><h1>EVO-26 <span>PRANCHA DE ENGENHARIA E PROTOCOLO DE MONTAGEM</span></h1>
  <p class="sub">Desenho técnico milimétrico · vista explodida dos componentes · sequência de montagem · escala gráfica · mm</p></div>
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
<section class="p tr"><h2>HIERARQUIA PARA BLENDER / GLB</h2><pre>${tree.join('\n')}</pre></section>
<footer class="tb foot"><span>PROJETO EVO-26 · FORMULA CAREER</span><span>Sem resultados de CFD, estrutura ou cinemática: tudo marcado como conceitual.</span><span>REV. B</span></footer>`;
renderer.dispose();
document.body.dataset.ready = '1';
