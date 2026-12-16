/**
 * Patrocinadores (marcas do dono do jogo, tools/brands/make.py → public/brands/*.png).
 * Texturas carregadas uma vez e reaproveitadas: decalques nos carros e macacões, placas e
 * faixas da pista. Enquanto a imagem não chega, a placa mostra só o fundo.
 */
import * as THREE from 'three';

/** Marcas do dono do jogo (placas da pista) + logos das equipes fictícias (tools/brands/originais.py, só carros/cartões). */
export type BrandId = 'falume' | 'v8' | 'million' | 'hallschool' | 'clubedoroi' | 'ignis' | 'nordlys' | 'solaris' | 'atlas' | 'korven';
export const BRANDS: BrandId[] = // só as do dono vão para as placas
  ['falume', 'v8', 'million', 'hallschool', 'clubedoroi'];

const imgs = new Map<BrandId, Promise<HTMLImageElement>>();
function image(id: BrandId): Promise<HTMLImageElement> {
  if (!imgs.has(id)) {
    imgs.set(id, new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `./brands/${id}.png`; }));
  }
  return imgs.get(id)!;
}

const decals = new Map<BrandId, THREE.Texture>();
/** Logo com fundo transparente (decalque). Compartilhada: não descartar. */
export function brandTexture(id: BrandId): THREE.Texture {
  let t = decals.get(id);
  if (!t) {
    t = new THREE.TextureLoader().load(`./brands/${id}.png`);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true;
    decals.set(id, t);
  }
  return t;
}

/** Proporção largura/altura de cada logo (para o decalque não esticar). */
export const BRAND_ASPECT: Record<BrandId, number> = { falume: 3.6, v8: 2.3, million: 0.78, hallschool: 3.6, clubedoroi: 1.75, ignis: 3.19, nordlys: 6.74, solaris: 3.58, atlas: 3.44, korven: 3.92 };

function fitDraw(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number): void {
  const s = Math.min(w / img.width, h / img.height);
  ctx.drawImage(img, x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s);
}

const boards = new Map<string, THREE.CanvasTexture>();
/** Placa de LED da beira da pista com uma marca (fundo azul-marinho). */
export function boardTexture(id: BrandId): THREE.CanvasTexture {
  const key = 'b:' + id;
  let t = boards.get(key);
  if (t) return t;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 192;
  const ctx = c.getContext('2d')!;
  const bg = () => {
    const g = ctx.createLinearGradient(0, 0, 0, 192); g.addColorStop(0, '#101a30'); g.addColorStop(1, '#0a1020');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 192);
    ctx.fillStyle = '#ffd700'; ctx.fillRect(0, 0, 1024, 5); ctx.fillRect(0, 187, 1024, 5);
  };
  bg();
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true;
  const tex = t;
  void image(id).then((img) => { bg(); fitDraw(ctx, img, 40, 22, 944, 148); tex.needsUpdate = true; }).catch(() => undefined);
  boards.set(key, t);
  return t;
}

/** Faixa longa com todas as marcas e a do jogo (pórticos e placa da largada). */
export function sponsorBanner(): THREE.CanvasTexture {
  let t = boards.get('banner');
  if (t) return t;
  const W = 2560, H = 320, n = BRANDS.length + 1;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  const draw = (loaded: (HTMLImageElement | null)[]) => {
    ctx.fillStyle = '#0b1324'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < n; i++) {
      const x = (i * W) / n; const w = W / n;
      ctx.fillStyle = i % 2 ? '#111d36' : '#0d1628'; ctx.fillRect(x + 3, 10, w - 6, H - 20);
      const img = i === 0 ? null : loaded[i - 1];
      if (i === 0) {
        ctx.fillStyle = '#ffd700'; ctx.font = '900 110px "Barlow Condensed", Arial Narrow, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('FORMULA V8', x + w / 2, H / 2 + 2, w - 40);
      } else if (img) fitDraw(ctx, img, x + 24, 30, w - 48, H - 60);
    }
    ctx.fillStyle = '#ffd700'; ctx.fillRect(0, 0, W, 5); ctx.fillRect(0, H - 5, W, 5);
  };
  draw([]);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true;
  const tex = t;
  void Promise.all(BRANDS.map((b) => image(b).catch(() => null))).then((l) => { draw(l); tex.needsUpdate = true; });
  boards.set('banner', t);
  return t;
}

// ------------------------------------------------------------------ patrocinadoras fictícias (carreira)
/** Placa de uma patrocinadora fictícia: forma + sigla e o nome, nas cores da empresa (desenhado em canvas). */
export interface BoardSponsor { id: string; name: string; colors: [string, string]; shape: 'circle' | 'hex' | 'slash' | 'square' | 'wave' | 'star'; mark: string }
let trackSponsors: BoardSponsor[] = [];
/** A carreira informa quem patrocina a categoria do jogador; a pista mistura essas placas com as marcas do dono. */
export function setTrackSponsors(list: BoardSponsor[]): void { trackSponsors = list.slice(0, 8); }
export const getTrackSponsors = () => trackSponsors;

export function sponsorBoardTexture(sp: BoardSponsor): THREE.CanvasTexture {
  const key = 's:' + sp.id;
  let t = boards.get(key);
  if (t) return t;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 192;
  const ctx = c.getContext('2d')!;
  const [a, b] = sp.colors;
  ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, 1024, 192);
  ctx.fillStyle = a; ctx.fillRect(0, 0, 1024, 6); ctx.fillRect(0, 186, 1024, 6);
  // logo: forma de 150 px à esquerda
  const cx = 120, cy = 96, R = 72;
  ctx.fillStyle = a; ctx.beginPath();
  const poly = (pts: [number, number][]) => { pts.forEach(([x, y], i) => (i ? ctx.lineTo(cx + x * R, cy + y * R) : ctx.moveTo(cx + x * R, cy + y * R))); ctx.closePath(); };
  if (sp.shape === 'circle') ctx.arc(cx, cy, R, 0, Math.PI * 2);
  else if (sp.shape === 'hex') poly([[0, -1], [0.87, -0.5], [0.87, 0.5], [0, 1], [-0.87, 0.5], [-0.87, -0.5]]);
  else if (sp.shape === 'slash') poly([[-0.5, -0.85], [1, -0.85], [0.5, 0.85], [-1, 0.85]]);
  else if (sp.shape === 'wave') poly([[-1, -0.4], [-0.5, -0.9], [0, -0.4], [0.5, -0.9], [1, -0.4], [1, 0.9], [-1, 0.9]]);
  else if (sp.shape === 'star') poly(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.45 : 1; const ang = -Math.PI / 2 + (i * Math.PI) / 5; return [Math.cos(ang) * r, Math.sin(ang) * r] as [number, number]; }));
  else { ctx.roundRect(cx - R, cy - R, R * 2, R * 2, 18); }
  ctx.fill();
  ctx.fillStyle = b; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `900 ${sp.mark.length > 2 ? 48 : 60}px 'Barlow Condensed', Arial Narrow, sans-serif`;
  ctx.fillText(sp.mark, cx, cy + 4);
  // nome
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff';
  let size = 92; ctx.font = `italic 900 ${size}px 'Barlow Condensed', Arial Narrow, sans-serif`;
  const name = sp.name.toUpperCase();
  while (ctx.measureText(name).width > 780 && size > 40) { size -= 4; ctx.font = `italic 900 ${size}px 'Barlow Condensed', Arial Narrow, sans-serif`; }
  ctx.fillText(name, 225, 100);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true;
  boards.set(key, t);
  return t;
}
