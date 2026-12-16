/**
 * Foto do piloto (você): enviar uma imagem, que vira um retrato 600×800 (como as fotos dos outros pilotos)
 * e fica salva no perfil (navegador + nuvem, se tiver login). Aparece na ficha, nos resultados e nas manchetes.
 */
import { useRef } from 'react';
import { Camera, Trash2 } from 'lucide-react';

async function toPortrait(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const W = 600, H = 800;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    // cobre o retrato; corte puxado para cima (rosto costuma estar no terço de cima)
    const s = Math.max(W / img.width, H / img.height);
    const w = img.width * s, h = img.height * s;
    g.drawImage(img, (W - w) / 2, Math.min(0, (H - h) * 0.2), w, h);
    return c.toDataURL('image/webp', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

export function PhotoPick({ photo, onChange }: { photo?: string; onChange: (p: string | undefined) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="photo-pick">
      <span className="photo-pick-img">{photo ? <img src={photo} alt="Sua foto" /> : <Camera size={22} />}</span>
      <div>
        <button type="button" className="btn-ghost" onClick={() => ref.current?.click()}>{photo ? 'TROCAR FOTO' : 'ENVIAR FOTO'}</button>
        {photo && <button type="button" className="btn-ghost" onClick={() => onChange(undefined)} aria-label="Remover foto"><Trash2 size={14} /></button>}
        <small>Retrato de frente, do peito para cima. Fundo liso fica melhor.</small>
      </div>
      <input ref={ref} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) onChange(await toPortrait(f)); e.target.value = ''; }} />
    </div>
  );
}
