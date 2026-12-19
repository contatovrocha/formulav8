/**
 * Gerador dos circuitos: cada pista é uma sequência de retas (S) e arcos de raio fixo (R = direita,
 * L = esquerda). Duas retas marcadas com comprimento '?' são resolvidas para o traçado fechar
 * exatamente no ponto de largada. Imprime comprimento, tempo de volta estimado (mesmo perfil de
 * velocidade dos bots), folga entre trechos e grava os pontos em src/game/layouts.gen.ts.
 * Uso: node --experimental-strip-types tools/circuits.mts
 */
import { writeFileSync } from 'node:fs';
import { speedProfile } from '../src/simulation/ai/racingLine.ts';

/** Opções de um trecho: altura no fim (m), largura da pista (m), muro colado (m além da zebra), túnel. */
interface Opt { h?: number; w?: number; wall?: number; tunnel?: boolean; /** ponte (pista elevada sobre água ou desfiladeiro) */ bridge?: boolean }
type Cmd = ['S', number | '?', Opt?] | ['R' | 'L', number, number, Opt?];
/** Polígono de curvas: [x, z, raio, opções da curva, opções da reta que sai dela] (x leste, z norte, m). */
type Corner = [number, number, number, Opt?, Opt?];
interface Def { name: string; cmds: Cmd[]; /** desenho por polígono (vira cmds): a reta dos boxes liga a última curva à primeira */ poly?: { corners: Corner[]; scale?: number; pitBefore?: number; pitOpt?: Opt }; /** fator de abertura das curvas (padrão RSCALE) e raio mínimo */ rscale?: number; rmin?: number; /** largura padrão (m) */ w?: number; /** perfil desenhado (relevo/largura/muros/túnel) */ profile?: boolean }
const DEF: Record<string, Def> = {
  // ---- 4 arquiteturas inspiradas em circuitos reais (doc EVO-26, Bloco 4); nomes fictícios no jogo
  // Interlagos (anti-horário): S em descida logo depois da reta, reta oposta em declive, miolo
  // travado e a subida longa de pé cravado até a reta dos boxes (entrada do pit à esquerda). 43 m.
  vale: { name: 'Vale Rubro', profile: true, w: 13, rscale: 1.45, cmds: [
    ['S', 760, { h: 0 }], ['L', 45, 80, { h: -9, w: 13.5 }], ['R', 70, 55, { h: -14 }], ['L', 200, 75, { h: -18 }],
    ['S', '?', { h: -30, w: 12.5 }], ['L', 60, 75, { h: -31 }], ['L', 110, 60, { h: -30 }], ['S', 200, { h: -27 }],
    ['R', 55, 90, { h: -24, w: 12 }], ['S', 140, { h: -22 }], ['L', 45, 120, { h: -20 }], ['S', 160, { h: -24 }], ['R', 24, 130, { h: -27 }],
    ['S', 150, { h: -31 }], ['L', 70, 85, { h: -36, w: 12.5 }], ['S', '?', { h: -40 }], ['L', 90, 70, { h: -43, w: 13 }],
    ['S', 260, { h: -30 }], ['L', 400, 35, { h: -14 }], ['S', 220, { h: -3 }], ['L', 500, 35, { h: 0 }], ['S', 280, { h: 0 }]] },
  // Mônaco (urbano apertado, horário): reta curta, freada para a 1ª curva, subida forte até o cassino,
  // grampo lentíssimo, túnel rápido em curva e chicane apertada na saída, piscina e retorno. Pista de
  // 9,5–11 m com guard-rail colado (1,2 m além da zebra). 42 m de desnível.
  costa: { name: 'Costa Âmbar', profile: true, w: 10, rscale: 1.0, rmin: 14, cmds: [
    ['S', 720, { h: 0, w: 11 }], ['R', 22, 90, { h: 1, wall: 1.2 }], ['S', 380, { h: 30, wall: 1.2 }], ['L', 25, 90, { h: 40, wall: 1.2 }],
    ['S', 150, { h: 42, wall: 1.2 }], ['R', 40, 90, { h: 36, wall: 1.2 }], ['S', 200, { h: 24, wall: 1.2, w: 9.5 }],
    ['R', 15, 120, { h: 19, wall: 1.2, w: 9.5 }], ['S', 300, { h: 12, wall: 1.4, tunnel: true, w: 11 }], ['L', 120, 60, { h: 6, wall: 1.4, tunnel: true, w: 11 }],
    ['R', 120, 60, { h: 4, wall: 1.2, w: 10.5 }], ['S', 300, { h: 2, wall: 1.2 }], ['R', 20, 80, { h: 1, wall: 1.2, w: 10 }], ['L', 20, 80, { h: 0, wall: 1.2 }],
    ['S', 250, { h: 0, wall: 1.2, w: 10.5 }], ['R', 60, 130, { h: 0, wall: 1.2 }], ['S', 150, { h: 0, wall: 1.2 }], ['L', 35, 40, { h: 0, wall: 1.2 }],
    ['R', 35, 60, { h: 0, wall: 1.2, w: 9.5 }], ['S', 360, { h: 0, w: 11 }]] },
  // Spa (horário): grampo depois da largada, descida rápida até a depressão profunda (compressão
  // máxima) e a subida cega de pé cravado; reta longa, chicane, descida até a dupla rápida de
  // esquerda (265+ km/h), o ponto mais baixo e a volta longa subindo até a chicane do ônibus. 102 m.
  serra: { name: 'Serra Alta', profile: true, w: 13, rscale: 1.5, cmds: [
    ['S', 760, { h: 0, w: 14 }], ['R', 35, 100, { h: -2, w: 13 }], ['S', 300, { h: -30 }], ['L', 190, 38, { h: -36, w: 13.5 }], ['R', 210, 42, { h: -10 }],
    ['R', 250, 46, { h: 0, w: 13 }], ['S', 600, { h: 8 }], ['R', 45, 80, { h: 12, w: 12.5 }], ['L', 45, 50, { h: 14 }], ['R', 60, 120, { h: -12 }],
    ['S', 500, { h: -40, w: 13 }], ['L', 180, 30, { h: -52 }], ['L', 160, 30, { h: -60 }], ['S', 400, { h: -75 }], ['R', 80, 90, { h: -94, w: 12.5 }],
    ['S', 300, { h: -66 }], ['L', 320, 30, { h: -40 }], ['S', 200, { h: -22 }], ['R', 28, 75, { h: -12, w: 12 }], ['L', 28, 75, { h: -6 }],
    ['R', 60, 60, { h: 0, w: 13 }], ['S', 300, { h: 0, w: 14 }]] },
  // Monza (horário, plano: 12 m): retas de 345+ km/h com vácuo, chicanes de freada forte
  // (345 → 85), Curva Grande, Lesmo 1 e 2, Ascari (esquerda-direita-esquerda rápida) e Parabólica.
  planicie: { name: 'Nova Aurora', profile: true, w: 12, rscale: 1.0, rmin: 14, cmds: [
    ['S', 1000, { h: 0, w: 13 }], ['R', 15, 75, { h: 0, w: 12 }], ['L', 15, 75, { h: 0 }], ['R', 300, 85, { h: 2, w: 12.5 }], ['S', 420, { h: 3 }],
    ['L', 15, 75, { h: 3, w: 11.5 }], ['R', 15, 75, { h: 4 }], ['S', 220, { h: 6 }], ['R', 130, 70, { h: 8, w: 12 }], ['S', 160, { h: 10 }], ['R', 110, 65, { h: 12 }],
    ['S', '?', { h: 9, w: 12.5 }], ['L', 120, 35, { h: 6 }], ['R', 140, 55, { h: 5 }], ['L', 160, 30, { h: 4 }], ['S', '?', { h: 2, w: 13 }],
    ['R', 200, 85, { h: 1 }], ['R', 350, 65, { h: 0 }], ['S', 260, { h: 0, w: 13 }]] },
  // ---- 4 circuitos novos (etapas 7–10 da F2/F1), conceitos próprios, sem copiar traçado existente.
  // Lições do que os pilotos pedem: reta longa terminando em grampo de freada forte (ultrapassagem),
  // sequências rápidas encadeadas (esses), saída cega em crista, nada de chicane lenta à toa.
  // Baía Celeste (horário, dia): reta dos boxes no cais, S subindo para o centro, a Ponte Celeste
  // (estaiada, 1,2 km a 18 m sobre a baía) até o grampo do Farol, curvão de alta pela outra margem
  // e a volta pela Ponte do Farol, mais baixa.
  baia: { name: 'Baía Celeste', profile: true, w: 13, rscale: 1, rmin: 12, cmds: [], poly: { scale: 0.72, pitOpt: { w: 14 }, corners: [
    [0, 750, 28, { h: 0 }, { h: 3 }], [230, 800, 110, { h: 5 }, { h: 7 }], [400, 1040, 100, { h: 9 }], [600, 1130, 120, { h: 12 }], [850, 1340, 160, { h: 18 }, { h: 18, bridge: true, w: 13.5 }],
    [2250, 1400, 22, { h: 4, w: 14 }, { h: 2 }], [2060, 1060, 90, { h: 3 }], [2160, 700, 220, { h: 12 }, { h: 12, bridge: true }],
    [1000, 560, 45, { h: 3 }], [700, 300, 60, { h: 1 }], [660, -800, 60, { h: 0 }], [0, -900, 55, { h: 0 }]] } },
  jardim: { name: 'Cidade Jardim', profile: true, w: 12.5, rscale: 1, rmin: 12, cmds: [], poly: { scale: 0.85, pitOpt: { w: 13.5 }, corners: [
    [0, 700, 40, { h: 0 }], [220, 760, 130, { h: 2 }], [380, 940, 130, { h: 4 }], [560, 980, 140, { h: 6 }], [720, 1140, 150, { h: 7 }],
    [1500, 1220, 125, { h: 16, w: 13.5 }, { h: 18 }], [1570, 900, 125, { h: 24 }, { h: 22, bridge: true }], [900, 640, 60, { h: 8 }],
    [960, 250, 22, { h: 2, w: 13.5 }], [600, 120, 90, { h: 1 }], [520, -770, 30, { h: 0, w: 13.5 }], [0, -850, 70, { h: 0 }]] } },
  selva: { name: 'Cachoeira da Selva', profile: true, w: 13, rscale: 1, rmin: 12, cmds: [], poly: { scale: 0.85, pitOpt: { w: 14 }, corners: [
    [0, 760, 30, { h: -1 }, { h: -10 }], [-300, 900, 140, { h: -28 }], [-520, 1250, 160, { h: -50 }, { h: -64 }], [-900, 1350, 120, { h: -56 }, { h: -40 }],
    [-1000, 850, 140, { h: -38 }, { h: -38, bridge: true }], [-1080, 300, 180, { h: -30 }], [-900, 0, 180, { h: -14 }, { h: 2 }], [-1250, -350, 24, { h: 4, w: 14 }, { h: 0 }],
    [-560, -950, 60, { h: -2 }], [-330, -650, 100, { h: 0 }], [-90, -900, 50, { h: 0 }]] } },
  // Metrópole Aurora: ponte pênsil a 32 m, reta descendo e a meia-lua de 180° (raio 165 m) contornando
  // o estádio, que fica no miolo com as pontas abertas viradas para as duas retas.
  neon: { name: 'Metrópole Aurora', profile: true, w: 12.5, rscale: 1, rmin: 12, cmds: [], poly: { scale: 1, pitBefore: 760, pitOpt: { w: 13.5 }, corners: [
    [0, 900, 28, { h: 3 }, { h: 10 }], [560, 1000, 90, { h: 14 }, { h: 18 }], [760, 640, 40, { h: 21, w: 14 }, { h: 25 }], [330, 520, 60, { h: 27 }, { h: 33 }],
    [330, 240, 0, undefined, { h: 34, bridge: true, w: 13 }], [330, -330, 0, undefined, { h: 24 }],
    [330, -1000, 165, { h: 17 }, { h: 16 }], [0, -1000, 165, { h: 6 }]] } },
  // sinuosos: muitas curvas e freadas fortes para ultrapassar
  lago: { name: 'Lago Frio', cmds: [
    ['S', 750], ['R', 50, 70], ['L', 50, 70], ['R', 35, 90], ['S', '?'], ['R', 45, 60], ['L', 45, 60], ['S', 200], ['R', 150, 45], ['L', 70, 75], ['R', 30, 150],
    ['S', '?'], ['L', 70, 45], ['R', 70, 90], ['L', 70, 45], ['S', 300], ['L', 100, 50], ['R', 40, 110], ['S', 450], ['R', 60, 50], ['L', 80, 40], ['R', 50, 80], ['S', 300]] },
  porto: { name: 'Porto Vesper', cmds: [
    ['S', 850], ['R', 22, 110], ['S', 300], ['L', 30, 70], ['R', 90, 70], ['S', '?'], ['L', 70, 45], ['R', 70, 90], ['L', 70, 45], ['S', 250], ['R', 25, 160], ['S', 600],
    ['L', 40, 90], ['R', 120, 30], ['S', '?'], ['R', 40, 70], ['L', 40, 70], ['S', 200], ['R', 30, 100], ['L', 60, 50], ['R', 35, 100], ['S', 280]] },
};


/**
 * Polígono com cantos arredondados → trechos S/R/L. A largada fica na reta que liga a última curva à
 * primeira, `pitBefore` m depois da saída da última curva; a reta começa no rumo norte (b = 0).
 */
function polyToCmds(d: Def): Cmd[] {
  const P = d.poly!; const k = P.scale ?? 1; const C = P.corners.map(([x, z, r, a, e]) => ({ x: x * k, z: z * k, r: r * k, a, e }));
  const n = C.length; const hd = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(b.x - a.x, b.z - a.z);
  // divisores de reta (raio 0) ficam exatamente sobre a reta entre as curvas vizinhas
  C.forEach((c, i) => { if (c.r > 0) return; let a = i, b = i; do a = (a - 1 + n) % n; while (C[a].r === 0); do b = (b + 1) % n; while (C[b].r === 0);
    const dx = C[b].x - C[a].x, dz = C[b].z - C[a].z; const t = ((c.x - C[a].x) * dx + (c.z - C[a].z) * dz) / (dx * dx + dz * dz); c.x = C[a].x + dx * t; c.z = C[a].z + dz * t; });
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const turn = C.map((c, i) => wrap(hd(c, C[(i + 1) % n]) - hd(C[(i - 1 + n) % n], c)));
  const tl = C.map((c, i) => c.r * Math.tan(Math.abs(turn[i]) / 2));
  const edge = (i: number) => { const a = C[i], b = C[(i + 1) % n]; return Math.hypot(b.x - a.x, b.z - a.z) - tl[i] - tl[(i + 1) % n]; };
  const cmds: Cmd[] = [];
  const pit = edge(n - 1); const before = P.pitBefore ?? 380;
  if (pit < before + 780) console.warn(`  ${d.name}: reta dos boxes curta (${pit.toFixed(0)} m)`);
  cmds.push(['S', pit - before, { ...(P.pitOpt ?? {}), h: 0 }]);
  for (let i = 0; i < n; i++) {
    const deg = Math.abs(turn[i]) * 180 / Math.PI; const c = C[i];
    if (c.r > 0) cmds.push([turn[i] > 0 ? 'R' : 'L', c.r, deg, c.a]); // raio 0 = só divide a reta (ex.: começo/fim de ponte)
    if (i < n - 1) { const L = edge(i); if (L < 0) console.warn(`  ${d.name}: curvas ${i}/${i + 1} se sobrepõem (${L.toFixed(0)} m)`); cmds.push(['S', Math.max(1, L), c.e]); }
  }
  cmds.push(['S', before, { ...(P.pitOpt ?? {}), h: 0 }]);
  // duas curvas iguais coladas (reta ~0 entre elas) viram um arco só: meia-lua de 180° sem reta no meio
  for (let i = 1; i + 1 < cmds.length; i++) {
    const a = cmds[i - 1], s = cmds[i], b = cmds[i + 1];
    if (s[0] === 'S' && (s[1] as number) < 5 && a[0] !== 'S' && a[0] === b[0] && a[1] === b[1]) {
      cmds.splice(i - 1, 3, [a[0], a[1], (a[2] as number) + (b[2] as number), b[3]] as Cmd); i--;
    }
  }
  return cmds;
}
for (const d of Object.values(DEF)) if (d.poly) d.cmds = polyToCmds(d);

// Abre as curvas fechadas/médias para casar com o carro (750 cv, ~5 g): grampos continuam lentos,
// mas as de 2ª/3ª marcha viram curvas de alta como num autódromo real. RSCALE=1 = traçado original.
const RSCALE = Number(process.env.RSCALE ?? 1.6);
function openRadius(r: number, d: Def): number { const k = d.rscale ?? RSCALE; return r >= 150 ? r : Math.min(150, Math.max(r * k, d.rmin ?? 34)); }

function build(d: Def, free: [number, number]) {
  // percorre com as retas livres valendo free[]; cmdAt = índice do trecho de cada ponto
  const cmds = d.cmds;
  let x = 0, z = 0, b = 0; let fi = 0; const pts: [number, number, number][] = []; const cmdAt: number[] = []; const ends: number[] = []; // x,z,curv
  const ds = 5;
  cmds.forEach((c, ci) => {
    if (c[0] === 'S') {
      const L = c[1] === '?' ? free[fi++] : c[1];
      const n = Math.max(1, Math.round(Math.abs(L) / ds));
      for (let i = 0; i < n; i++) { pts.push([x, z, 0]); cmdAt.push(ci); x += Math.sin(b) * L / n; z += Math.cos(b) * L / n; }
    } else {
      const [t, r0, deg] = c; const r = openRadius(r0, d); const sgn = t === 'R' ? 1 : -1; const ang = deg * Math.PI / 180;
      const n = Math.max(2, Math.round(r * ang / ds));
      for (let i = 0; i < n; i++) { pts.push([x, z, sgn / r]); cmdAt.push(ci); const da = sgn * ang / n; const L = r * ang / n;
        x += Math.sin(b + da / 2) * L; z += Math.cos(b + da / 2) * L; b += da; }
    }
    ends.push(pts.length);
  });
  return { pts, end: [x, z], heading: b, cmdAt, ends };
}

/**
 * Perfil desenhado ao longo da volta (a cada ponto de 5 m): altura por interpolação cúbica monótona
 * (Fritsch–Carlson, sem "passar do ponto") entre as alturas pedidas no fim de cada trecho; largura,
 * muro colado e túnel por trecho. Cíclico: a volta fecha na altura da largada.
 */
function profileOf(d: Def, cmdAt: number[], ends: number[], step: number) {
  const n = cmdAt.length;
  const ks: [number, number][] = [[0, 0]];
  d.cmds.forEach((c, ci) => { const o = c[c.length - 1] as Opt | undefined; if (o && typeof o === 'object' && o.h !== undefined) ks.push([ends[ci] * step, o.h]); });
  if (ks[ks.length - 1][0] < n * step) ks.push([n * step, 0]);
  // tangentes monótonas
  const m = ks.length; const dl: number[] = []; const tg: number[] = new Array(m).fill(0);
  for (let i = 0; i < m - 1; i++) dl.push((ks[i + 1][1] - ks[i][1]) / Math.max(1e-6, ks[i + 1][0] - ks[i][0]));
  for (let i = 1; i < m - 1; i++) tg[i] = dl[i - 1] * dl[i] <= 0 ? 0 : (dl[i - 1] + dl[i]) / 2;
  for (let i = 0; i < m - 1; i++) {
    if (dl[i] === 0) { tg[i] = 0; tg[i + 1] = 0; continue; }
    const a = tg[i] / dl[i], b = tg[i + 1] / dl[i]; const q = a * a + b * b;
    if (q > 9) { const t = 3 / Math.sqrt(q); tg[i] = t * a * dl[i]; tg[i + 1] = t * b * dl[i]; }
  }
  const y = new Array<number>(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const s = i * step;
    while (k < m - 2 && s > ks[k + 1][0]) k++;
    const [s0, y0] = ks[k], [s1, y1] = ks[k + 1]; const h = s1 - s0; const t = h > 0 ? (s - s0) / h : 0;
    const t2 = t * t, t3 = t2 * t;
    y[i] = (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * tg[k] + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * tg[k + 1];
  }
  // alisa ±60 m (cíclico): rampas e lombadas com transição de verdade, sem "quina" de controle
  for (let pass = 0; pass < 2; pass++) {
    const y0 = y.slice(); const K = 12;
    for (let i = 0; i < n; i++) { let acc = 0; for (let k = -K; k <= K; k++) acc += y0[(i + k + n) % n]; y[i] = acc / (2 * K + 1); }
  }
  const opt = (i: number) => { const c = d.cmds[cmdAt[i]]; const o = c[c.length - 1]; return (o && typeof o === 'object' ? o : {}) as Opt; };
  const w = cmdAt.map((_, i) => opt(i).w ?? d.w ?? 14);
  const wall = cmdAt.map((_, i) => opt(i).wall ?? 0);
  const tunnel = cmdAt.map((_, i) => (opt(i).tunnel ? 1 : 0));
  const bridge = cmdAt.map((_, i) => (opt(i).bridge ? 1 : 0));
  return { y, w, wall, tunnel, bridge };
}

/**
 * Fechamento dos circuitos desenhados: todas as retas (menos a dos boxes, primeira e última) esticam
 * ou encolhem o mínimo possível (em proporção ao próprio comprimento) para a volta fechar na largada:
 * mínimos quadrados com a restrição linear Σ L_i·dir_i = −resto.
 */
function closeLsq(d: Def): void {
  const all = d.cmds.map((c, i) => (c[0] === 'S' && i > 0 && i < d.cmds.length - 1 ? i : -1)).filter((i) => i >= 0);
  for (const i of all) if (d.cmds[i][1] === '?') (d.cmds[i] as any)[1] = 300;
  const want = new Map(all.map((i) => [i, d.cmds[i][1] as number]));
  const MIN = 70; const fixed = new Set<number>();
  const set = (i: number, L: number) => { (d.cmds[i] as any)[1] = L; };
  for (let pass = 0; pass < 12; pass++) {
    const idx = all.filter((i) => !fixed.has(i));
    for (let it = 0; it < 3; it++) {
      const end = () => build(d, [0, 0]).end;
      const e = end();
      const J: [number, number][] = idx.map((i) => { const L = d.cmds[i][1] as number; set(i, L + 1); const e1 = end(); set(i, L); return [e1[0] - e[0], e1[1] - e[1]]; });
      const wi = idx.map((i) => want.get(i)! ** 2);
      let a = 0, b = 0, c = 0;
      J.forEach(([x, z], k) => { a += wi[k] * x * x; b += wi[k] * x * z; c += wi[k] * z * z; });
      const det = a * c - b * b; const rx = -e[0], rz = -e[1];
      const l1 = (c * rx - b * rz) / det, l2 = (a * rz - b * rx) / det;
      idx.forEach((i, k) => set(i, (d.cmds[i][1] as number) + wi[k] * (J[k][0] * l1 + J[k][1] * l2)));
    }
    const bad = idx.filter((i) => (d.cmds[i][1] as number) < MIN);
    if (!bad.length) break;
    for (const i of bad) { fixed.add(i); set(i, MIN); }
  }
}

const svgs: string[] = [];
for (const [id, d] of Object.entries(DEF)) {
  const turn = d.cmds.reduce((s, c) => s + (c[0] === 'R' ? c[2] : c[0] === 'L' ? -c[2] : 0), 0);
  // fechamento linear nas duas retas livres
  const e0 = build(d, [0, 0]).end, e1 = build(d, [1, 0]).end, e2 = build(d, [0, 1]).end;
  const a = [e1[0] - e0[0], e1[1] - e0[1]], c2 = [e2[0] - e0[0], e2[1] - e0[1]];
  const det = a[0] * c2[1] - a[1] * c2[0];
  const A = (-e0[0] * c2[1] + e0[1] * c2[0]) / det, B = (a[0] * -e0[1] - a[1] * -e0[0]) / det;
  if (d.profile) closeLsq(d);
  const { pts, end, cmdAt, ends } = build(d, d.profile ? [0, 0] : [A, B]);
  const n = pts.length, step = 5;
  const prof = d.profile ? profileOf(d, cmdAt, ends, step) : null;
  if (prof) {
    let maxG = 0, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) { maxG = Math.max(maxG, Math.abs(prof.y[(i + 1) % n] - prof.y[i]) / step); minY = Math.min(minY, prof.y[i]); maxY = Math.max(maxY, prof.y[i]); }
    console.log(`  relevo ${id}: desnível ${(maxY - minY).toFixed(0)} m, rampa máx ${(maxG * 100).toFixed(1)}%, largura ${Math.min(...prof.w)}–${Math.max(...prof.w)} m, túnel ${prof.tunnel.filter(Boolean).length * step} m`);
  }
  // curvatura suavizada como no jogo
  const curv = pts.map((_, i) => { let s = 0; for (let k = -6; k <= 6; k++) s += pts[(i + k + n) % n][2]; return s / 13; });
  const v = speedProfile(curv, step);
  const lap = v.reduce((s, vi) => s + step / vi, 0);
  let minGap = 1e9;
  for (let i = 0; i < n; i += 2) for (let j = i + 40; j < n; j += 2) {
    if (n - (j - i) < 40) continue;
    minGap = Math.min(minGap, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
  }
  const full = v.filter((x) => x > 90).length * step;
  if (d.profile) console.log('  retas: ' + d.cmds.filter((c) => c[0] === 'S').map((c) => Math.round(c[1] as number)).join(' '));
  console.log(`${id}: giro=${turn}° livres=${A.toFixed(0)}/${B.toFixed(0)} fim=${end.map((q) => q.toFixed(1))} comp=${(n * step / 1000).toFixed(2)} km volta=${(lap / 60 | 0)}:${(lap % 60).toFixed(1).padStart(4, '0')} vmin=${(Math.min(...v) * 3.6).toFixed(0)} km/h pé-embaixo=${(full / (n * step) * 100).toFixed(0)}% folga=${minGap.toFixed(0)} m`);
  const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
  const x0 = Math.min(...xs) - 60, z0 = Math.min(...zs) - 60, w = Math.max(...xs) - x0 + 60, h = Math.max(...zs) - z0 + 60;
  svgs.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${z0} ${w} ${h}" width="420" height="${420 * h / w}" style="background:#111;margin:6px"><g transform="translate(0 ${2 * z0 + h}) scale(1 -1)"><polyline fill="none" stroke-width="10" points="${pts.map((q) => q.slice(0, 2).join(',')).join(' ')}" stroke="#ddd"/>${pts.filter((_, i) => i % 4 === 0).map((q, i) => `<circle cx="${q[0]}" cy="${q[1]}" r="6" fill="hsl(${Math.min(120, (v[i * 4] - 15) * 1.6)},90%,50%)"/>`).join('')}<circle cx="0" cy="0" r="18" fill="#f00"/></g><text x="${x0 + 20}" y="${z0 + 60}" font-size="50" fill="#fff">${id} ${(n * step / 1000).toFixed(2)} km ${(lap / 60 | 0)}:${(lap % 60).toFixed(1)}</text></svg>`);
  (DEF[id] as any).out = pts.filter((_, i) => i % 2 === 0).map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]); // 10 m, 0,1 m: sem dobras falsas
  if (prof) {
    const ev = <T,>(a: T[]) => a.filter((_, i) => i % 2 === 0);
    (DEF[id] as any).prof = { y: ev(prof.y).map((v) => Math.round(v * 10) / 10), w: ev(prof.w), wall: ev(prof.wall), tunnel: ev(prof.tunnel), ...(prof.bridge.some(Boolean) ? { bridge: ev(prof.bridge) } : {}) };
  }
}
writeFileSync('/tmp/circuits.html', `<body style="background:#000">${svgs.join('')}</body>`);
if (process.argv.includes('--write')) {
  const body = Object.entries(DEF).map(([id, d]) => `  ${id}: ${JSON.stringify((d as any).out)},`).join('\n');
  const profs = Object.entries(DEF).filter(([, d]) => (d as any).prof).map(([id, d]) => `  ${id}: ${JSON.stringify((d as any).prof)},`).join('\n');
  writeFileSync(new URL('../src/game/layouts.gen.ts', import.meta.url), `// Gerado por tools/circuits.mts — não editar à mão.\nexport const GENERATED_LAYOUTS = {\n${body}\n} as const;\n\n/** Perfil desenhado por circuito, um valor por ponto de GENERATED_LAYOUTS (10 m): altura (m), largura (m), muro colado (m além da zebra; 0 = padrão) túnel (0/1) e ponte (0/1, opcional). */\nexport const GENERATED_PROFILES: Partial<Record<keyof typeof GENERATED_LAYOUTS, { y: number[]; w: number[]; wall: number[]; tunnel: number[]; bridge?: number[] }>> = {\n${profs}\n};\n`);
}
