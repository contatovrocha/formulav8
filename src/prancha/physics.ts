import { EVO26 } from '../simulation/params';
import { magic, peakSlip, type MagicCoeffs } from '../simulation/tyre';
import { FormulaVehicle } from '../simulation/FormulaVehicle';
import type { VehicleState } from '../simulation/types';

/**
 * Seção "Física do EVO-26" da prancha: fórmulas e números calculados com os MESMOS parâmetros
 * (src/simulation/params.ts) e o MESMO modelo de pneu/carro que o jogo usa.
 */
const V = EVO26.vehicle, CH = EVO26.chassis, TY = EVO26.tyre, G = EVO26.geometry, C = EVO26.collision;
const L = G.wheelbase, m = V.mass, g = V.gravity, k = V.downforceK;
const f1 = (x: number) => x.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const f0 = (x: number) => Math.round(x).toLocaleString('pt-BR');
const kmh = (v: number) => f0(v * 3.6);

function cornerSpeed(R: number, aero: boolean): number {
  // m·v²/R = μ·(m·g + m·k·v²)  →  v² = μ·g / (1/R − μ·k)
  const den = 1 / R - V.mu * (aero ? k : 0);
  return den <= 0 ? Infinity : Math.sqrt((V.mu * g) / den);
}

/** Curva lateral do pneu (Fy/Fz por α) como SVG. */
function tyreSvg(): string {
  const W = 420, H = 170, pad = 30;
  const pts = (c: MagicCoeffs, mu: number) => Array.from({ length: 61 }, (_, i) => {
    const a = (i / 60) * 0.3; const y = magic(a, c) * mu;
    return `${pad + (a / 0.3) * (W - pad * 2)},${H - pad - (y / 1.6) * (H - pad * 2)}`;
  }).join(' ');
  const pk = peakSlip(TY.front); const px = pad + (pk / 0.3) * (W - pad * 2);
  return `<svg viewBox="0 0 ${W} ${H}" class="fsvg">
    <line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="#5b79b5"/><line x1="${pad}" y1="${pad / 2}" x2="${pad}" y2="${H - pad}" stroke="#5b79b5"/>
    <polyline points="${pts(TY.front, V.mu)}" fill="none" stroke="#ffd700" stroke-width="2.5"/>
    <polyline points="${pts(TY.rear, V.mu * TY.rear.grip)}" fill="none" stroke="#7fb2ff" stroke-width="1.6" stroke-dasharray="5 4"/>
    <line x1="${px}" y1="${pad / 2}" x2="${px}" y2="${H - pad}" stroke="#ff6b6b" stroke-dasharray="3 3"/>
    <text x="${px + 4}" y="${pad}" fill="#ff9b9b" font-size="11">pico ${f1(pk * 57.3)}° · gruda ← → escorrega</text>
    <text x="${W - pad}" y="${H - 8}" fill="#9fb3d9" font-size="11" text-anchor="end">ângulo de deriva α (0–17°)</text>
    <text x="${pad + 4}" y="${pad / 2 + 10}" fill="#9fb3d9" font-size="11">μ efetivo (Fy/Fz)</text>
    <text x="${W - pad}" y="${pad + 6}" fill="#ffd700" font-size="11" text-anchor="end">dianteiro ━  traseiro ╌</text></svg>`;
}

/** Simula o carro do jogo: aceleração lateral estável em curva com volante cheio. */
function steadyLatG(kmhIn: number): number {
  const veh = new FormulaVehicle(); let s: VehicleState = { x: 0, z: 0, heading: 0, speed: kmhIn / 3.6, steer: 0, rpm: 9000, gear: 6, distance: 0 };
  for (let i = 0; i < 360; i++) s = veh.step(s, { throttle: 0.35, brake: 0, steering: 1 }, 1 / 120, { grip: 1, extraDrag: 0 });
  return Math.abs(s.speed * (s.yawRate ?? 0)) / g;
}

export function physicsSection(): string {
  const v300 = 300 / 3.6;
  const down300 = m * k * v300 * v300;
  const a = L * (1 - CH.frontWeight), b = L * CH.frontWeight;
  const brakeA = V.mu * (g + k * v300 * v300);
  const dFz = (m * brakeA * CH.cgHeight) / L;
  const w300 = v300 / (G.tyreDiameter / 2);
  const rows: [string, string, string][] = [
    ['Pneu (Pacejka)', 'Fy = D·sin(C·atan(B·α − E·(B·α − atan(B·α)))), D = μ·Fz', `B ${TY.front.B} · C ${TY.front.C} · E ${TY.front.E} → pico em α = ${f1(peakSlip(TY.front) * 57.3)}° (traseiro ${f1(peakSlip(TY.rear) * 57.3)}°)`],
    ['Deriva', 'αd = δ − atan((vy + a·r)/vx) · αt = −atan((vy − b·r)/vx)', `a = ${f1(a * 1000)} mm · b = ${f1(b * 1000)} mm (${f0(CH.frontWeight * 100)}% do peso na frente)`],
    ['Carro (bicicleta dinâmica)', 'm(v̇x − vy·r) = ΣFx · m(v̇y + vx·r) = ΣFy · Iz·ṙ = a·Fyd − b·Fyt', `m ${f0(m)} kg · Iz ${f0(CH.yawInertia)} kg·m² · passo interno 2 ms`],
    ['Círculo de atrito', '√(Fx² + Fy²) ≤ μ·Fz', 'frear ou acelerar em curva tira força lateral (sai de frente/de traseira)'],
    ['Escorregamento', 'κ = (ω·r − v)/v', `pico de tração κ ≈ ${TY.peakSlipRatio} · na largada as traseiras patinam (giram mais que as dianteiras)`],
    ['Sensibilidade à carga', 'μ = μ0·(1 − k·(Fz/Fz0 − 1))', `k = ${TY.loadSensitivity}: o eixo que ganha carga não ganha aderência na mesma proporção`],
    ['Pressão aerodinâmica', 'F = ½·ρ·v²·ClA (aqui m·k·v²)', `a 300 km/h: ${f0(down300)} N = ${f1(down300 / (m * g))}× o peso · ${f0(CH.aeroBalance * 100)}% no eixo dianteiro`],
    ['Transferência na freada', 'ΔFz = m·a·h/L', `freando ${f1(brakeA / g)} g a 300 km/h: ${f0(dFz)} N vão para a frente (h = ${CH.cgHeight} m)`],
    ['Roda', 'ω = v/r', `a 300 km/h: ${f0(w300)} rad/s = ${f1(w300 / (2 * Math.PI))} voltas/s = ${f0((w300 / 60) * 57.3)}°/quadro a 60 fps → raios viram borrão`],
    ['Zebra', 'f = v / passo', `passo ${EVO26.kerb.pitch} m: ${f0(150 / 3.6 / EVO26.kerb.pitch)} Hz a 150 km/h, ${f0(250 / 3.6 / EVO26.kerb.pitch)} Hz a 250 · aderência ×${EVO26.surfaces.kerb.grip} e oscila −${f0(EVO26.kerb.bumpGripLoss * 100)}%: ajuda na geometria (raio maior), não na aderência`],
    ['Muro', 'J = −(1+e)·vn / (1/m + (r×n)²/Iz) · Jt ≤ μ·J · Δr = (r × J)/Iz', `e = ${C.restitutionWall} · μ raspada = ${C.wallFriction}: só a velocidade contra o muro leva o choque; batida no canto gira o carro`],
    ['Carro com carro', 'm1·v1 + m2·v2 = m1·v1′ + m2·v2′', `traseira e = ${C.restitutionRear} · lado e = ${C.restitutionSide} · atrito entre pneus μ = ${C.carFriction}`],
    ['Pancada (g)', 'a = v²/(2·d)', `200 km/h numa barreira que absorve 2,5 m: ${f0((200 / 3.6) ** 2 / (2 * 2.5) / g)} g`],
  ];
  const corners = [50, 100, 200].map((R) => [R, cornerSpeed(R, false), cornerSpeed(R, true)] as const);
  const lat = [120, 200, 280].map((v) => [v, steadyLatG(v)] as const);
  return `<section class="p fis"><h2>FÍSICA DO EVO-26 · FÓRMULAS E NÚMEROS USADOS NO JOGO</h2>
  <div class="fgrid">
    <table class="ftab"><tr><th>Conceito</th><th>Fórmula</th><th>EVO-26</th></tr>${rows.map(([c, fm, n]) => `<tr><td>${c}</td><td><code>${fm}</code></td><td>${n}</td></tr>`).join('')}</table>
    <div>
      <h3>Curva do pneu (Pacejka)</h3>${tyreSvg()}
      <h3>Velocidade máxima de curva · v² = μ·g / (1/R − μ·k)</h3>
      <table class="ftab sm"><tr><th>Raio</th><th>Sem asa</th><th>Com asa</th></tr>${corners.map(([R, a0, a1]) => `<tr><td>${R} m</td><td>${kmh(a0)} km/h</td><td>${Number.isFinite(a1) ? kmh(a1) + ' km/h' : 'sem limite'}</td></tr>`).join('')}</table>
      <h3>Simulação do jogo · volante cheio, aceleração lateral estável</h3>
      <table class="ftab sm"><tr><th>Velocidade</th><th>Lateral</th></tr>${lat.map(([v, gl]) => `<tr><td>${v} km/h</td><td>${f1(gl)} g</td></tr>`).join('')}</table>
    </div>
  </div>
  <p class="note">Valores de ordem de grandeza de um monoposto de fórmula, calibrados para jogo; não são medições de pista nem de túnel de vento.</p>
</section>`;
}
