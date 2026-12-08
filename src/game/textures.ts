import * as THREE from 'three';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

export function canvasTexture(w: number, h: number, draw: Draw, repeat = true): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, colors: string[], size: number, seed: number) {
  const r = rand(seed);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    const s = 0.5 + r() * size;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

/** Mapa de relevo (normal map) gerado de um ruído em tons de cinza: dá textura de brita ao asfalto. */
export function normalFromNoise(size: number, seed: number, strength: number, blobs = 0): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, size, size);
  const r = rand(seed);
  for (let i = 0; i < blobs; i++) { ctx.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},0.04)`; ctx.beginPath(); ctx.arc(r() * size, r() * size, 4 + r() * 30, 0, 7); ctx.fill(); }
  const img = ctx.getImageData(0, 0, size, size); const d = img.data;
  const hgt = new Float32Array(size * size);
  for (let i = 0; i < hgt.length; i++) hgt[i] = d[i * 4] / 255 * 0.3 + r() * 0.7;
  // leve desfoque para virar pedrisco em vez de chiado
  const sm = new Float32Array(hgt.length);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let a = 0; for (let k = -1; k <= 1; k++) for (let l = -1; l <= 1; l++) a += hgt[((y + k + size) % size) * size + ((x + l + size) % size)];
    sm[y * size + x] = a / 9;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const hx = sm[y * size + ((x + 1) % size)] - sm[y * size + ((x - 1 + size) % size)];
    const hy = sm[((y + 1) % size) * size + x] - sm[((y - 1 + size) % size) * size + x];
    let nx = -hx * strength, ny = -hy * strength; const nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l;
    const o = (y * size + x) * 4; d[o] = (nx * 0.5 + 0.5) * 255; d[o + 1] = (ny * 0.5 + 0.5) * 255; d[o + 2] = (nz / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

/** Faixa de borracha da trajetória: escura no meio, some nas bordas. */
export function rubberTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(10,10,12,0)'); g.addColorStop(0.3, 'rgba(10,10,12,0.42)'); g.addColorStop(0.5, 'rgba(8,8,10,0.55)');
    g.addColorStop(0.7, 'rgba(10,10,12,0.42)'); g.addColorStop(1, 'rgba(10,10,12,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const r = rand(5);
    for (let i = 0; i < 90; i++) { ctx.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.1})`; ctx.fillRect(w * (0.25 + r() * 0.5), 0, 1 + r() * 3, h); }
  });
}

export function asphaltTexture() {
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#4c5055';
    ctx.fillRect(0, 0, w, h);
    const r = rand(7);
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? '20,22,25' : '80,82,86'},${0.05 + r() * 0.07})`;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 20 + r() * 80, 10 + r() * 40, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    noise(ctx, w, h, 110000, ['#3a3d41', '#55595e', '#666a6f', '#43464a', '#74787d', '#2f3134'], 2.4, 3);
    // remendos e marcas de pneu longitudinais
    for (let i = 0; i < 14; i++) { ctx.fillStyle = `rgba(15,15,18,${0.05 + r() * 0.06})`; ctx.fillRect(r() * w, 0, 2 + r() * 6, h); }
  });
}

export function grassTexture() {
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#46732f';
    ctx.fillRect(0, 0, w / 2, h);
    ctx.fillStyle = '#3c6629';
    ctx.fillRect(w / 2, 0, w / 2, h);
    noise(ctx, w, h, 160000, ['#335a22', '#4f7f37', '#5a8a3c', '#2f5320', '#628f45', '#3f6b2b'], 2, 11);
  });
}

export function wallTexture() {
  return canvasTexture(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#d9d9d6';
    ctx.fillRect(0, 0, w, h);
    const panels = 4;
    for (let i = 0; i < panels; i++) {
      const x = (i * w) / panels;
      const red = i % 2 === 0;
      ctx.fillStyle = red ? '#c8262d' : '#f2f2f0';
      ctx.fillRect(x + 4, 14, w / panels - 8, h - 28);
      ctx.fillStyle = red ? '#ffffff' : '#11151a';
      ctx.font = '900 58px "Barlow Condensed", Arial Narrow, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FORMULA CAREER', x + w / panels / 2, h / 2 + 2, w / panels - 36);
    }
    ctx.fillStyle = '#9a9a96';
    ctx.fillRect(0, 0, w, 6);
    ctx.fillRect(0, h - 6, w, 6);
  });
}

export function fenceTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(200,205,210,0.9)';
    ctx.lineWidth = 2;
    for (let i = -w; i < w * 2; i += 16) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + h, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i + h, 0); ctx.lineTo(i, h); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(70,75,80,1)';
    ctx.fillRect(0, 0, 6, h);
    ctx.fillRect(0, 0, w, 4);
  });
}

export function crowdTexture() {
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#1c1f24';
    ctx.fillRect(0, 0, w, h);
    const r = rand(21);
    const shirts = ['#c8262d', '#f2f2f2', '#2457c5', '#f5c518', '#222', '#e86f2c', '#1d9a6c', '#8b1d2c', '#ffffff'];
    for (let y = 8; y < h; y += 16) {
      for (let x = 4; x < w; x += 9) {
        if (r() < 0.12) continue;
        const ox = x + (r() - 0.5) * 3;
        ctx.fillStyle = shirts[Math.floor(r() * shirts.length)];
        ctx.fillRect(ox - 3, y, 7, 8);
        ctx.fillStyle = r() > 0.5 ? '#e0b48f' : '#8a5a3c';
        ctx.beginPath(); ctx.arc(ox, y - 2, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  });
}

export function checkerTexture() {
  return canvasTexture(256, 64, (ctx, w, h) => {
    const s = 16;
    for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
      ctx.fillStyle = ((x + y) / s) % 2 === 0 ? '#f4f4f4' : '#141414';
      ctx.fillRect(x, y, s, s);
    }
  }, false);
}

export function garageTexture() {
  return canvasTexture(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#e7e9eb';
    ctx.fillRect(0, 0, w, h);
    const doors = 8;
    for (let i = 0; i < doors; i++) {
      const x = (i * w) / doors + 10;
      const g = ctx.createLinearGradient(0, 30, 0, h);
      g.addColorStop(0, '#2c3540');
      g.addColorStop(1, '#a9b4bf');
      ctx.fillStyle = g;
      ctx.fillRect(x, 30, w / doors - 20, h - 30);
      ctx.fillStyle = '#c8262d';
      ctx.fillRect(x, 18, w / doors - 20, 8);
    }
  });
}

export function windowTexture() {
  return canvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#20303d';
    ctx.fillRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,200,150,0.45)');
    g.addColorStop(1, 'rgba(60,90,120,0.2)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cfd5da';
    for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 3, h);
  });
}

export function numberTexture(num: number) {
  return canvasTexture(256, 160, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 140px "Barlow Condensed", Arial Narrow, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#111';
    ctx.strokeText(String(num), w / 2, h / 2 + 6);
    ctx.fillText(String(num), w / 2, h / 2 + 6);
  }, false);
}

/** Guard-rail Armco: duas ondas de aço galvanizado com reflexo, postes e parafusos. */
export function armcoTexture() {
  return canvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#6f757b'; ctx.fillRect(0, 0, w, h);
    for (const top of [8, 66]) {
      const g = ctx.createLinearGradient(0, top, 0, top + 54);
      g.addColorStop(0, '#8d949a'); g.addColorStop(0.18, '#d9dee2'); g.addColorStop(0.35, '#9aa1a7'); g.addColorStop(0.5, '#646a70');
      g.addColorStop(0.65, '#a7aeb4'); g.addColorStop(0.82, '#e2e6e9'); g.addColorStop(1, '#7b8288');
      ctx.fillStyle = g; ctx.fillRect(0, top, w, 54);
    }
    const r = rand(17);
    for (let i = 0; i < 400; i++) { ctx.fillStyle = `rgba(60,50,40,${r() * 0.12})`; ctx.fillRect(r() * w, r() * h, 2 + r() * 10, 1 + r() * 3); }
    ctx.fillStyle = '#3c4044';
    for (const x of [6, w / 2 + 6]) for (const y of [34, 92]) { ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); }
  });
}

/** Marbles: borracha solta fora da trajetória (pontos escuros em faixa). */
export function marblesTexture() {
  return canvasTexture(256, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const r = rand(33);
    for (let i = 0; i < 2600; i++) {
      const x = w * (0.5 + (r() + r() + r() - 1.5) * 0.45);
      ctx.fillStyle = `rgba(12,12,14,${0.25 + r() * 0.5})`;
      ctx.beginPath(); ctx.arc(x, r() * h, 0.8 + r() * 2.2, 0, 7); ctx.fill();
    }
  });
}

/** Trama de fibra de carbono 2×2 (sarja) + mapa de normais correspondente. */
let carbonCache: { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } | null = null;
export function carbonTextures() {
  if (carbonCache) return carbonCache;
  const S = 256, cell = 16;
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
  const n = document.createElement('canvas'); n.width = n.height = S; const h = n.getContext('2d')!;
  for (let y = 0; y < S / cell; y++) for (let x = 0; x < S / cell; x++) {
    const warp = ((x + y) >> 1) % 2 === 0; // sarja: muda a cada 2 células na diagonal
    const grd = warp ? g.createLinearGradient(x * cell, 0, x * cell + cell, 0) : g.createLinearGradient(0, y * cell, 0, y * cell + cell);
    grd.addColorStop(0, '#0d0f12'); grd.addColorStop(0.5, warp ? '#2a2e35' : '#20242a'); grd.addColorStop(1, '#0d0f12');
    g.fillStyle = grd; g.fillRect(x * cell, y * cell, cell, cell);
    const ng = warp ? h.createLinearGradient(x * cell, 0, x * cell + cell, 0) : h.createLinearGradient(0, y * cell, 0, y * cell + cell);
    ng.addColorStop(0, warp ? 'rgb(60,128,255)' : 'rgb(128,60,255)'); ng.addColorStop(0.5, 'rgb(128,128,255)'); ng.addColorStop(1, warp ? 'rgb(196,128,255)' : 'rgb(128,196,255)');
    h.fillStyle = ng; h.fillRect(x * cell, y * cell, cell, cell);
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(n);
  for (const t of [map, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); t.anisotropy = 8; }
  carbonCache = { map, normal };
  return carbonCache;
}
