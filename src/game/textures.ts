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

export function asphaltTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#3a3d41';
    ctx.fillRect(0, 0, w, h);
    const r = rand(7);
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? '20,22,25' : '80,82,86'},${0.05 + r() * 0.07})`;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 20 + r() * 80, 10 + r() * 40, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    noise(ctx, w, h, 26000, ['#2b2d30', '#45484d', '#55585d', '#303236', '#62656a'], 2.2, 3);
  });
}

export function grassTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#46732f';
    ctx.fillRect(0, 0, w / 2, h);
    ctx.fillStyle = '#3c6629';
    ctx.fillRect(w / 2, 0, w / 2, h);
    noise(ctx, w, h, 30000, ['#335a22', '#4f7f37', '#5a8a3c', '#2f5320', '#628f45'], 2, 11);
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
