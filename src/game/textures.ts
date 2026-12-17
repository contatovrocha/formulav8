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
    // referências que passam por baixo do carro (sem elas a pista parece uma esteira lisa):
    // emendas transversais da pavimentação, trincas seladas com piche e remendos retangulares
    for (const y0 of [h * 0.18, h * 0.66]) {
      ctx.fillStyle = 'rgba(18,19,21,0.55)'; ctx.fillRect(0, y0, w, 5);
      ctx.fillStyle = 'rgba(120,124,130,0.18)'; ctx.fillRect(0, y0 + 5, w, 2);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      ctx.strokeStyle = `rgba(10,10,12,${0.35 + r() * 0.25})`; ctx.lineWidth = 3 + r() * 3;
      ctx.beginPath(); let x = r() * w, y = r() * h; ctx.moveTo(x, y);
      for (let k = 0; k < 9; k++) { x += (r() - 0.5) * 140; y += (r() - 0.3) * 60; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? '28,30,33' : '92,95,99'},0.32)`;
      ctx.fillRect(r() * w * 0.8, r() * h * 0.8, 90 + r() * 160, 60 + r() * 120);
    }
  });
}

export function grassTexture() {
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    // faixas de corte do cortador (claro/escuro), manchas e folhas
    ctx.fillStyle = '#46752f'; ctx.fillRect(0, 0, w / 2, h);
    ctx.fillStyle = '#3f6c2a'; ctx.fillRect(w / 2, 0, w / 2, h);
    const r = rand(11);
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? '95,120,50' : '30,60,20'},${0.05 + r() * 0.08})`;
      ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 30 + r() * 120, 20 + r() * 80, r() * 3, 0, Math.PI * 2); ctx.fill();
    }
    noise(ctx, w, h, 140000, ['#335a22', '#4f7f37', '#5a8a3c', '#2f5320', '#628f45', '#3f6b2b', '#6e9a4c'], 1.6, 11);
    ctx.lineWidth = 1;
    for (let i = 0; i < 26000; i++) { // folhas de grama
      const x = r() * w, y = r() * h; const l = 2 + r() * 4;
      ctx.strokeStyle = ['#5d8f3e', '#2c4f1d', '#73a050', '#3c6a28'][Math.floor(r() * 4)];
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * 2, y - l); ctx.stroke();
    }
  });
}

/** Areia do deserto: grão fino, marcas de vento onduladas. */
export function sandTexture() {
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#d2a067'; ctx.fillRect(0, 0, w, h);
    const r = rand(51);
    for (let i = 0; i < 50; i++) { ctx.fillStyle = `rgba(${r() > 0.5 ? '235,190,130' : '160,110,60'},${0.06 + r() * 0.08})`; ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 60 + r() * 160, 30 + r() * 80, r() * 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 9) { // ondulações do vento
      ctx.strokeStyle = `rgba(150,100,55,${0.08 + r() * 0.08})`; ctx.beginPath();
      for (let x = 0; x <= w; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.02 + y * 0.3) * 4);
      ctx.stroke();
    }
    noise(ctx, w, h, 90000, ['#c8955c', '#dcae78', '#b98650', '#e6bd88'], 1.4, 52);
  });
}

/** Caixa de brita de piçarra: cascalho laterítico alaranjado, pedras soltas e sulcos. */
export function gravelTexture() {
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#a8673a'; ctx.fillRect(0, 0, w, h);
    const r = rand(33);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? '190,130,80' : '110,60,30'},${0.08 + r() * 0.1})`;
      ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 40 + r() * 140, 20 + r() * 70, r() * 3, 0, Math.PI * 2); ctx.fill();
    }
    const stones = ['#c58a57', '#8e5129', '#d9a273', '#6f3d1e', '#b97a46', '#e3b58a', '#5a311a', '#9c6b48'];
    for (let i = 0; i < 52000; i++) {
      const x = r() * w, y = r() * h, s = 1 + r() * 3.2;
      ctx.fillStyle = 'rgba(40,20,8,0.35)'; ctx.beginPath(); ctx.ellipse(x + 0.8, y + 0.9, s, s * 0.75, 0, 0, Math.PI * 2); ctx.fill(); // sombra
      ctx.fillStyle = stones[Math.floor(r() * stones.length)];
      ctx.beginPath(); ctx.ellipse(x, y, s, s * (0.6 + r() * 0.3), r() * 3, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 9; i++) { ctx.fillStyle = 'rgba(70,35,15,0.10)'; ctx.fillRect(0, r() * h, w, 3 + r() * 8); } // marcas do rastelo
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
      ctx.fillText('FORMULA V8', x + w / panels / 2, h / 2 + 2, w / panels - 36);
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
  return canvasTexture(1024, 512, (ctx, w, h) => {
    // degraus de concreto com pessoas: cabelo, rosto, camiseta com sombra, braços erguidos,
    // bonés, alguns em pé, bandeiras e cadeiras vazias
    ctx.fillStyle = '#2a2d33'; ctx.fillRect(0, 0, w, h);
    const r = rand(21);
    const shirts = ['#c8262d', '#f2f2f2', '#2457c5', '#f5c518', '#222', '#e86f2c', '#1d9a6c', '#8b1d2c', '#ffffff', '#5b6b7d', '#ff7aa8', '#0f2a5c'];
    const skins = ['#f1c7a3', '#e0b48f', '#c48b62', '#8a5a3c', '#5e3b26'];
    const hair = ['#1b1410', '#3b2a1e', '#6b4a2e', '#c9a36a', '#222', '#8d8d8d'];
    const row = 32;
    for (let y = 0; y < h; y += row) {
      ctx.fillStyle = '#3d4148'; ctx.fillRect(0, y + row - 7, w, 7); // degrau
      ctx.fillStyle = '#1d2025'; ctx.fillRect(0, y + row - 8, w, 1);
      for (let x = 6; x < w; x += 15) {
        const ox = x + (r() - 0.5) * 4;
        if (r() < 0.08) { ctx.fillStyle = '#7a1f24'; ctx.fillRect(ox - 5, y + 14, 10, 10); continue; } // cadeira vazia
        const stand = r() < 0.25 ? -5 : 0; const by = y + 12 + stand;
        const shirt = shirts[Math.floor(r() * shirts.length)];
        ctx.fillStyle = shirt; ctx.beginPath(); ctx.roundRect(ox - 6, by + 6, 12, 14, 3); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(ox + 2, by + 7, 4, 13);
        const skin = skins[Math.floor(r() * skins.length)];
        if (r() < 0.22) { ctx.strokeStyle = skin; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(ox - 5, by + 8); ctx.lineTo(ox - 8, by - 4); ctx.moveTo(ox + 5, by + 8); ctx.lineTo(ox + 8, by - 4); ctx.stroke(); }
        ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(ox, by + 1, 4.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = hair[Math.floor(r() * hair.length)]; ctx.beginPath(); ctx.arc(ox, by - 0.5, 4.5, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
        if (r() < 0.15) { ctx.fillStyle = shirts[Math.floor(r() * shirts.length)]; ctx.fillRect(ox - 5, by - 4, 10, 3); ctx.fillRect(ox - 1, by - 3, 7, 2); } // boné
        if (r() < 0.03) { const fc = shirts[Math.floor(r() * 8)]; ctx.fillStyle = '#ccc'; ctx.fillRect(ox + 6, by - 18, 1.5, 24); ctx.fillStyle = fc; ctx.fillRect(ox + 7, by - 18, 16, 10); } // bandeira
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
  // 512 px com a mesma escala de trama de antes (célula de 32 px), agora com os filamentos de
  // cada feixe, brilho que muda com a direção do feixe e leve variação de tom (resina)
  const S = 512, cell = 32;
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
  const n = document.createElement('canvas'); n.width = n.height = S; const h = n.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < S / cell; y++) for (let x = 0; x < S / cell; x++) {
    const warp = ((x + y) >> 1) % 2 === 0; // sarja 2×2: muda a cada 2 células na diagonal
    const x0 = x * cell, y0 = y * cell;
    const tone = (rnd() - 0.5) * 6;
    const hi = warp ? 46 + tone : 37 + tone, lo = 14;
    // feixe: abaulado (escuro nas bordas, claro no meio)
    const grd = warp ? g.createLinearGradient(x0, 0, x0 + cell, 0) : g.createLinearGradient(0, y0, 0, y0 + cell);
    const col = (v: number) => `rgb(${Math.round(v * 0.92)},${Math.round(v * 0.97)},${Math.round(v * 1.06)})`;
    grd.addColorStop(0, col(lo)); grd.addColorStop(0.18, col(hi * 0.7)); grd.addColorStop(0.5, col(hi)); grd.addColorStop(0.82, col(hi * 0.7)); grd.addColorStop(1, col(lo));
    g.fillStyle = grd; g.fillRect(x0, y0, cell, cell);
    // filamentos ao longo do feixe
    g.globalAlpha = 0.22;
    for (let k = 0; k < 9; k++) {
      const o = 2 + rnd() * (cell - 4);
      g.fillStyle = rnd() < 0.5 ? '#050608' : '#4a5058';
      if (warp) g.fillRect(x0 + o, y0, 1, cell); else g.fillRect(x0, y0 + o, cell, 1);
    }
    g.globalAlpha = 1;
    // normal: abaulamento do feixe + sulco entre feixes
    const ng = warp ? h.createLinearGradient(x0, 0, x0 + cell, 0) : h.createLinearGradient(0, y0, 0, y0 + cell);
    ng.addColorStop(0, warp ? 'rgb(40,128,230)' : 'rgb(128,40,230)'); ng.addColorStop(0.5, 'rgb(128,128,255)'); ng.addColorStop(1, warp ? 'rgb(216,128,230)' : 'rgb(128,216,230)');
    h.fillStyle = ng; h.fillRect(x0, y0, cell, cell);
    h.globalAlpha = 0.18;
    for (let k = 0; k < 7; k++) {
      const o = 2 + rnd() * (cell - 4);
      h.fillStyle = warp ? 'rgb(100,128,255)' : 'rgb(128,100,255)';
      if (warp) h.fillRect(x0 + o, y0, 1, cell); else h.fillRect(x0, y0 + o, cell, 1);
    }
    h.globalAlpha = 1;
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(n);
  for (const t of [map, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); t.anisotropy = 8; }
  carbonCache = { map, normal };
  return carbonCache;
}

/**
 * Roda do EVO-29 (prancha 2029): aro coberto (tampa aerodinâmica) preto brilhante, anel amarelo
 * perto da borda, 5 fendas de ventilação e trava central de titânio. A versão "borrada" (rodando
 * rápido) esfuma as fendas; o anel continua nítido, como na foto de um carro em alta.
 */
const coverCache: Partial<Record<'still' | 'blur', THREE.CanvasTexture>> = {};
export function coverTexture(blur: boolean): THREE.CanvasTexture {
  const key = blur ? 'blur' : 'still';
  if (coverCache[key]) return coverCache[key]!;
  const t = canvasTexture(512, 512, (ctx, w) => {
    const c = w / 2;
    const R = w * 0.5 * (0.236 / 0.37);
    ctx.fillStyle = '#0a0b0d'; ctx.fillRect(0, 0, w, w);
    const g = ctx.createRadialGradient(c - R * 0.25, c - R * 0.3, R * 0.05, c, c, R);
    g.addColorStop(0, '#2b2e33'); g.addColorStop(0.55, '#111215'); g.addColorStop(1, '#060607');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.fill();
    // anel amarelo V8 (como na prancha)
    ctx.strokeStyle = '#ffaa14'; ctx.lineWidth = R * 0.075;
    ctx.beginPath(); ctx.arc(c, c, R * 0.86, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(c, c, R * 0.97, 0, Math.PI * 2); ctx.stroke();
    // fendas de ventilação (5) — dão leitura de giro
    for (let k = 0; k < 5; k++) {
      const a0 = (k / 5) * Math.PI * 2;
      if (!blur) {
        ctx.fillStyle = '#020203';
        ctx.beginPath(); ctx.arc(c, c, R * 0.7, a0, a0 + 0.42); ctx.arc(c, c, R * 0.56, a0 + 0.42, a0, true); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,170,20,0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(c, c, R * 0.7, a0, a0 + 0.42); ctx.stroke();
      } else {
        for (let j = 0; j < 10; j++) {
          ctx.strokeStyle = `rgba(2,2,3,${(0.5 * (1 - j / 10)).toFixed(3)})`; ctx.lineWidth = R * 0.14;
          ctx.beginPath(); ctx.arc(c, c, R * 0.63, a0 - j * 0.06, a0 - j * 0.06 + 0.42); ctx.stroke();
        }
      }
    }
    // trava central
    ctx.fillStyle = '#5c6168'; ctx.beginPath(); ctx.arc(c, c, R * 0.15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffaa14'; ctx.beginPath(); ctx.arc(c, c, R * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#16171a'; ctx.beginPath(); ctx.arc(c, c, R * 0.045, 0, Math.PI * 2); ctx.fill();
  }, false);
  t.anisotropy = 4;
  coverCache[key] = t; return t;
}

/** Aro de magnésio com 10 raios e trava central; versão "borrada" (rodando rápido) em anéis. */
const rimCache: Partial<Record<'still' | 'blur', THREE.CanvasTexture>> = {};
export function rimTexture(blur: boolean): THREE.CanvasTexture {
  const key = blur ? 'blur' : 'still';
  if (rimCache[key]) return rimCache[key]!;
  const t = canvasTexture(512, 512, (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = '#0d0e10'; ctx.fillRect(0, 0, w, w);
    const R = w * 0.5 * (0.236 / 0.37); // raio do aro dentro do pneu (0,236 m de 0,37 m)
    const g = ctx.createRadialGradient(c, c, R * 0.2, c, c, R);
    g.addColorStop(0, '#3a3e44'); g.addColorStop(0.8, '#202327'); g.addColorStop(1, '#4a4f56');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.fill();
    if (!blur) {
      ctx.fillStyle = '#08090a';
      for (let k = 0; k < 10; k++) { // vãos entre os raios
        const a0 = (k / 10) * Math.PI * 2 + 0.11, a1 = ((k + 1) / 10) * Math.PI * 2 - 0.11;
        ctx.beginPath(); ctx.arc(c, c, R * 0.86, a0, a1); ctx.arc(c, c, R * 0.34, a1 - 0.08, a0 + 0.08, true); ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = '#6b7178'; ctx.lineWidth = 2;
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(c + Math.cos(a) * R * 0.34, c + Math.sin(a) * R * 0.34); ctx.lineTo(c + Math.cos(a) * R * 0.86, c + Math.sin(a) * R * 0.86); ctx.stroke(); }
    } else {
      // borrão de movimento: cada raio vira uma cunha esfumada (arrastada no sentido do giro),
      // não um disco liso; com a rotação aparente o olho lê o aro girando rápido
      for (let k = 0; k < 10; k++) {
        const a0 = (k / 10) * Math.PI * 2;
        for (let j = 0; j < 14; j++) {
          const a = a0 - j * 0.035; const alpha = 0.55 * (1 - j / 14);
          ctx.strokeStyle = `rgba(105,112,120,${alpha.toFixed(3)})`; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(c + Math.cos(a) * R * 0.34, c + Math.sin(a) * R * 0.34); ctx.lineTo(c + Math.cos(a) * R * 0.86, c + Math.sin(a) * R * 0.86); ctx.stroke();
        }
      }
      for (let r = R * 0.34; r < R * 0.86; r += 4) { ctx.strokeStyle = `rgba(${Math.random() > 0.5 ? '70,75,82' : '15,16,18'},0.25)`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.fillStyle = '#ffd700'; ctx.beginPath(); ctx.arc(c, c, R * 0.12, 0, Math.PI * 2); ctx.fill(); // trava central
    ctx.fillStyle = '#1a1b1e'; ctx.beginPath(); ctx.arc(c, c, R * 0.06, 0, Math.PI * 2); ctx.fill();
  }, false);
  t.anisotropy = 4;
  rimCache[key] = t; return t;
}
