/**
 * Gerador dos circuitos: cada pista é uma sequência de retas (S) e arcos de raio fixo (R = direita,
 * L = esquerda). Duas retas marcadas com comprimento '?' são resolvidas para o traçado fechar
 * exatamente no ponto de largada. Imprime comprimento, tempo de volta estimado (mesmo perfil de
 * velocidade dos bots), folga entre trechos e grava os pontos em src/game/layouts.gen.ts.
 * Uso: node --experimental-strip-types tools/circuits.mts
 */
import { writeFileSync } from 'node:fs';
import { speedProfile } from '../src/simulation/ai/racingLine.ts';

type Cmd = ['S', number | '?'] | ['R' | 'L', number, number];
const DEF: Record<string, { name: string; cmds: Cmd[] }> = {
  // rápidos: retas longas e curvas de alta
  vale: { name: 'Vale Rubro', cmds: [
    ['S', 900], ['R', 40, 95], ['S', 250], ['L', 120, 50], ['R', 180, 70], ['S', '?'], ['R', 30, 75], ['S', 350],
    ['L', 90, 60], ['R', 60, 100], ['S', '?'], ['R', 220, 45], ['S', 300], ['L', 50, 70], ['R', 45, 95], ['S', 400],
    ['R', 160, 60], ['S', 300]] },
  costa: { name: 'Costa Âmbar', cmds: [
    ['S', 800], ['R', 25, 90], ['S', 200], ['L', 25, 90], ['S', 150], ['R', 70, 90], ['S', '?'], ['R', 30, 120],
    ['S', 300], ['L', 120, 60], ['R', 120, 60], ['S', '?'], ['R', 25, 80], ['S', 250], ['L', 40, 80], ['R', 60, 130],
    ['S', 150], ['L', 150, 40], ['R', 50, 60], ['S', 250]] },
  serra: { name: 'Serra Alta', cmds: [
    ['S', 1000], ['R', 35, 100], ['S', 300], ['R', 250, 50], ['S', '?'], ['R', 28, 150], ['S', 500], ['L', 200, 60],
    ['S', '?'], ['R', 80, 90], ['S', 300], ['L', 60, 70], ['R', 45, 100], ['S', 300]] },
  // sinuosos: muitas curvas e freadas fortes para ultrapassar
  planicie: { name: 'Nova Aurora', cmds: [
    ['S', 700], ['R', 30, 80], ['L', 60, 60], ['R', 60, 90], ['S', '?'], ['L', 70, 45], ['R', 70, 90], ['L', 70, 45], ['S', 250], ['R', 25, 130], ['S', 300], ['L', 80, 80],
    ['R', 80, 80], ['L', 40, 60], ['R', 40, 60], ['S', '?'], ['L', 70, 45], ['R', 70, 90], ['L', 70, 45], ['S', 300], ['R', 120, 50], ['S', 350], ['R', 35, 70], ['S', 500]] },
  lago: { name: 'Lago Frio', cmds: [
    ['S', 750], ['R', 50, 70], ['L', 50, 70], ['R', 35, 90], ['S', '?'], ['R', 45, 60], ['L', 45, 60], ['S', 200], ['R', 150, 45], ['L', 70, 75], ['R', 30, 150],
    ['S', '?'], ['L', 70, 45], ['R', 70, 90], ['L', 70, 45], ['S', 300], ['L', 100, 50], ['R', 40, 110], ['S', 450], ['R', 60, 50], ['L', 80, 40], ['R', 50, 80], ['S', 300]] },
  porto: { name: 'Porto Vesper', cmds: [
    ['S', 850], ['R', 22, 110], ['S', 300], ['L', 30, 70], ['R', 90, 70], ['S', '?'], ['L', 70, 45], ['R', 70, 90], ['L', 70, 45], ['S', 250], ['R', 25, 160], ['S', 600],
    ['L', 40, 90], ['R', 120, 30], ['S', '?'], ['R', 40, 70], ['L', 40, 70], ['S', 200], ['R', 30, 100], ['L', 60, 50], ['R', 35, 100], ['S', 280]] },
};

// Abre as curvas fechadas/médias para casar com o carro (750 cv, ~5 g): grampos continuam lentos,
// mas as de 2ª/3ª marcha viram curvas de alta como num autódromo real. RSCALE=1 = traçado original.
const RSCALE = Number(process.env.RSCALE ?? 1.6);
function openRadius(r: number): number { return r >= 150 ? r : Math.min(150, Math.max(r * RSCALE, 34)); }

function build(cmds: Cmd[], free: [number, number]) {
  // percorre com as retas livres valendo free[]
  let x = 0, z = 0, b = 0; let fi = 0; const pts: [number, number, number][] = []; // x,z,curv
  const ds = 5;
  for (const c of cmds) {
    if (c[0] === 'S') {
      const L = c[1] === '?' ? free[fi++] : c[1];
      const n = Math.max(1, Math.round(Math.abs(L) / ds));
      for (let i = 0; i < n; i++) { pts.push([x, z, 0]); x += Math.sin(b) * L / n; z += Math.cos(b) * L / n; }
    } else {
      const [t, r0, deg] = c; const r = openRadius(r0); const sgn = t === 'R' ? 1 : -1; const ang = deg * Math.PI / 180;
      const n = Math.max(2, Math.round(r * ang / ds));
      for (let i = 0; i < n; i++) { pts.push([x, z, sgn / r]); const da = sgn * ang / n; const L = r * ang / n;
        x += Math.sin(b + da / 2) * L; z += Math.cos(b + da / 2) * L; b += da; }
    }
  }
  return { pts, end: [x, z], heading: b };
}

const svgs: string[] = [];
for (const [id, d] of Object.entries(DEF)) {
  const turn = d.cmds.reduce((s, c) => s + (c[0] === 'R' ? c[2] : c[0] === 'L' ? -c[2] : 0), 0);
  // fechamento linear nas duas retas livres
  const e0 = build(d.cmds, [0, 0]).end, e1 = build(d.cmds, [1, 0]).end, e2 = build(d.cmds, [0, 1]).end;
  const a = [e1[0] - e0[0], e1[1] - e0[1]], c2 = [e2[0] - e0[0], e2[1] - e0[1]];
  const det = a[0] * c2[1] - a[1] * c2[0];
  const A = (-e0[0] * c2[1] + e0[1] * c2[0]) / det, B = (a[0] * -e0[1] - a[1] * -e0[0]) / det;
  const { pts, end } = build(d.cmds, [A, B]);
  const n = pts.length, step = 5;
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
  console.log(`${id}: giro=${turn}° livres=${A.toFixed(0)}/${B.toFixed(0)} fim=${end.map((q) => q.toFixed(1))} comp=${(n * step / 1000).toFixed(2)} km volta=${(lap / 60 | 0)}:${(lap % 60).toFixed(1).padStart(4, '0')} vmin=${(Math.min(...v) * 3.6).toFixed(0)} km/h pé-embaixo=${(full / (n * step) * 100).toFixed(0)}% folga=${minGap.toFixed(0)} m`);
  const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
  const x0 = Math.min(...xs) - 60, z0 = Math.min(...zs) - 60, w = Math.max(...xs) - x0 + 60, h = Math.max(...zs) - z0 + 60;
  svgs.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${z0} ${w} ${h}" width="420" height="${420 * h / w}" style="background:#111;margin:6px"><polyline fill="none" stroke-width="10" points="${pts.map((q) => q.slice(0, 2).join(',')).join(' ')}" stroke="#ddd"/>${pts.filter((_, i) => i % 4 === 0).map((q, i) => `<circle cx="${q[0]}" cy="${q[1]}" r="6" fill="hsl(${Math.min(120, (v[i * 4] - 15) * 1.6)},90%,50%)"/>`).join('')}<circle cx="0" cy="0" r="18" fill="#f00"/><text x="${x0 + 20}" y="${z0 + 60}" font-size="50" fill="#fff">${id} ${(n * step / 1000).toFixed(2)} km ${(lap / 60 | 0)}:${(lap % 60).toFixed(1)}</text></svg>`);
  (DEF[id] as any).out = pts.filter((_, i) => i % 2 === 0).map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]); // 10 m, 0,1 m: sem dobras falsas
}
writeFileSync('/tmp/claude-0/s/677467460568/scratchpad/circuits.html', `<body style="background:#000">${svgs.join('')}</body>`);
if (process.argv.includes('--write')) {
  const body = Object.entries(DEF).map(([id, d]) => `  ${id}: ${JSON.stringify((d as any).out)},`).join('\n');
  writeFileSync(new URL('../src/game/layouts.gen.ts', import.meta.url), `// Gerado por tools/circuits.mts — não editar à mão.\nexport const GENERATED_LAYOUTS = {\n${body}\n} as const;\n`);
}
