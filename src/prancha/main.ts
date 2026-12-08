import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarModel } from '../game/CarModel';
import { makeFigure } from '../game/Figure';
import './prancha.css';

/**
 * Prancha FC01 gerada a partir do MESMO modelo 3D usado no jogo.
 * Tudo aqui é conceitual: nenhuma cota foi validada em CAD/CFD.
 */
const SPEC = { length: 5200, width: 1950, height: 1050, wheelbase: 3150, trackF: 1650, trackR: 1600 };
const LOOK = { color: '#0c0d0f', accent: '#ff6a13', number: 1 };
const ORANGE = '#ff6a13';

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
car.updateDisplay({ gear: '7', speed: 312, rpmFrac: 0.9, lapTime: '1:12.408', delta: '-0.214' });
scene.add(car.group);
const driver = makeFigure({ suit: LOOK.color, accent: LOOK.accent, helmet: LOOK.accent }, 'hero');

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
const toSide = (z: number, y: number) => [W / 2 + (z - cx) * S, H / 2 - (y - 0.55) * S];
const toTop = (z: number, x: number) => [W / 2 + (z - cx) * S, 190 + x * S];
function dim(x1: number, y1: number, x2: number, y2: number, label: string, off = 0) {
  const v = x1 === x2;
  const tx = v ? x1 + off : (x1 + x2) / 2; const ty = v ? (y1 + y2) / 2 : y1 + off;
  return `<g class="dim"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-start="url(#a)" marker-end="url(#a)"/>
  <text x="${tx}" y="${ty - 5}" ${v ? `transform="rotate(-90 ${tx} ${ty})"` : ''}>${label}</text></g>`;
}
const defs = `<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10z" fill="#222"/></marker></defs>`;
const [fx] = toSide(1.575, 0); const [rx] = toSide(-1.575, 0);
const [nose] = toSide(box.max.z, 0); const [tail] = toSide(box.min.z, 0);
const [, gy] = toSide(0, 0); const [, hy] = toSide(0, box.max.y);
const sideSvg = `<svg viewBox="0 0 ${W} ${H + 60}">${defs}
  <line class="cl" x1="0" y1="${gy}" x2="${W}" y2="${gy}"/>
  <line class="cl" x1="${fx}" y1="20" x2="${fx}" y2="${H + 20}"/><line class="cl" x1="${rx}" y1="20" x2="${rx}" y2="${H + 20}"/>
  ${dim(rx, H + 18, fx, H + 18, `ENTRE-EIXOS ${SPEC.wheelbase.toLocaleString('pt-BR')}`, 0)}
  ${dim(tail, H + 48, nose, H + 48, `COMPRIMENTO ${SPEC.length.toLocaleString('pt-BR')}`, 0)}
  ${dim(24, gy, 24, hy, `ALTURA ${SPEC.height.toLocaleString('pt-BR')}`, 0)}
  <g class="callouts">
    ${[['1', 2.6, 0.12, 'Asa dianteira'], ['2', 1.92, 0.33, 'Bico / estrutura de impacto'], ['3', 0.55, 0.6, 'Monocoque + halo'], ['4', -0.28, 0.95, 'Entrada de ar superior'], ['5', -0.9, 0.55, 'V8 3,5 L central-traseiro'], ['6', -2.25, 0.85, 'Asa traseira']]
      .map(([n, z, y]) => { const [x, yy] = toSide(z as number, y as number); return `<circle cx="${x}" cy="${yy}" r="9"/><text x="${x}" y="${yy + 4}">${n}</text>`; }).join('')}
  </g></svg>`;
const [tfx] = toTop(1.575, 0); const [trx] = toTop(-1.575, 0);
const topSvg = `<svg viewBox="0 0 ${W} 380">${defs}
  <line class="cl" x1="0" y1="190" x2="${W}" y2="190"/>
  ${dim(tfx + 70, toTop(0, -0.825)[1], tfx + 70, toTop(0, 0.825)[1], `BITOLA D. ${SPEC.trackF.toLocaleString('pt-BR')}`, 14)}
  ${dim(trx - 70, toTop(0, -0.8)[1], trx - 70, toTop(0, 0.8)[1], `BITOLA T. ${SPEC.trackR.toLocaleString('pt-BR')}`, 14)}
  ${dim(W - 40, toTop(0, -0.975)[1], W - 40, toTop(0, 0.975)[1], `LARGURA ${SPEC.width.toLocaleString('pt-BR')}`, 14)}
  </svg>`;

const specs: [string, string][] = [
  ['Motor', 'V8 aspirado 3,5 L · 90° · cárter seco'], ['Potência-alvo', '750 cv (simulação: 552 kW)'], ['Rotação-alvo', '11.500 rpm'],
  ['Câmbio', 'Sequencial 7 marchas · borboletas'], ['Tração', 'Traseira · diferencial autoblocante'], ['Chassi', 'Monocoque de fibra de carbono'],
  ['Suspensão', 'Duplo A · push-rod (geometria pendente de simulação)'], ['Freios', 'Carbono-carbono · 6 pistões D / 4 T'],
  ['Pneus', 'Slick 305/680 R18 D · 405/700 R18 T'], ['Massa-alvo', '720 kg com piloto'], ['Aerodinâmica', 'Efeito solo + difusor (sem CFD)'],
];
const mats: [string, string][] = [['Fibra de carbono', 'repeating-linear-gradient(45deg,#1b1d21 0 4px,#2a2d33 4px 8px)'], ['Preto brilhante', '#0c0d0f'], [`Laranja metálico`, `linear-gradient(135deg,#ff8a3d,${ORANGE} 50%,#c94a00)`],
  ['Grafite', '#3a3e45'], ['Titânio (halo)', 'linear-gradient(135deg,#9aa0a8,#5d636b)'], ['Borracha slick', '#141414'], ['Alumínio', 'linear-gradient(135deg,#e3e6ea,#a8afb7)']];
const tree = ['FC01 (raiz · pivô no centro do eixo traseiro)', '├─ Monocoque', '│  ├─ Cockpit ─ SteeringWheel (pivô: coluna)', '│  ├─ Halo', '│  └─ Driver (pivô: quadril)', '├─ Bodywork ─ Sidepods · EngineCover · Mirrors', '├─ FrontWing (pivô: flap móvel)', '├─ RearWing (pivô: DRS conceitual)', '├─ Floor ─ Diffuser', '├─ Powertrain ─ Engine · Gearbox · Exhaust · Radiators', '├─ FrontSuspension_L/R ─ Upright (pivô: esterço)', '│  └─ Wheel_FL/FR (pivô: cubo) ─ Brake_FL/FR', '├─ RearSuspension_L/R ─ Upright', '│  └─ Wheel_RL/RR (pivô: cubo) ─ Brake_RL/RR', '├─ Lights ─ RainLight', '└─ Cameras ─ Cam_Cockpit · Cam_Chase · Cam_TV'];

document.getElementById('sheet')!.innerHTML = `
<header class="tb">
  <div><b>FORMULA CAREER</b><h1>FC01 <span>MASTER ENGINEERING DESIGN BLUEPRINT</span></h1></div>
  <div class="stamp">CONCEITUAL<br/><small>PENDENTE DE VALIDAÇÃO</small></div>
</header>
<section class="p hero"><i>A</i><h2>HERO 3D</h2><img src="${heroImg}" alt="FC01 em perspectiva 3/4"/></section>
<section class="p spec"><i>L</i><h2>ESPECIFICAÇÕES CONCEITUAIS</h2>
  <table>${specs.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
  <p class="note">Modelo do jogo medido: ${mm(size.z)} × ${mm(size.x)} × ${mm(size.y)} mm (C × L × A). Cotas são alvos de desenvolvimento, não medidas homologadas.</p>
</section>
<section class="p ortho"><i>B</i><h2>ORTOGRAFIA · LATERAL E SUPERIOR <small>escala gráfica 1 m = ${S} px · mm</small></h2>
  <div class="view"><img src="${side}"/>${sideSvg}</div>
  <div class="view"><img src="${top}"/>${topSvg}</div>
</section>
<section class="p fr"><i>B</i><h2>FRONTAL · TRASEIRA</h2><div class="pair"><img src="${front}"/><img src="${rear}"/></div></section>
<section class="p ex"><i>D</i><h2>VISTA EXPLODIDA <small>conjuntos separados</small></h2><img src="${explodedImg}"/></section>
<section class="p cp"><i>J</i><h2>COCKPIT · VISÃO DO PILOTO</h2><img src="${cockpitImg}"/><p class="note">Volante: display central, LEDs de troca, marcha, delta, botões de configuração.</p></section>
<section class="p dr"><i>J</i><h2>PILOTO</h2><img src="${driverImg}"/></section>
<section class="p mt"><i>K</i><h2>MATERIAIS</h2><div class="sw">${mats.map(([n, b]) => `<div><span style="background:${b}"></span>${n}</div>`).join('')}</div></section>
<section class="p tr"><i>13</i><h2>HIERARQUIA PARA BLENDER / GLB</h2><pre>${tree.join('\n')}</pre></section>
<footer class="tb foot"><span>PROJETO FC01 · GERAÇÃO 1 · FC V8</span><span>Sem resultados de CFD, estrutura ou cinemática: tudo marcado como conceitual.</span><span>REV. A</span></footer>`;
renderer.dispose();
document.body.dataset.ready = '1';
