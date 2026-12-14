import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

/** Pedido de confirmação para tudo que muda a trajetória do jogador (apagar carreira, trocar de equipe, abandonar sessão…). */
export interface ConfirmAsk {
  title: string;
  text: string;
  ok: string;           // texto do botão que confirma
  cancel?: string;      // padrão: VOLTAR
  danger?: boolean;     // vermelho forte: perde progresso
}

type Pending = ConfirmAsk & { done: (v: boolean) => void };
let show: ((p: Pending | null) => void) | null = null;

/** Abre a janela de confirmação e resolve true só se o jogador confirmar. */
export function askConfirm(a: ConfirmAsk): Promise<boolean> {
  if (!show) return Promise.resolve(window.confirm(`${a.title}\n\n${a.text}`));
  return new Promise((resolve) => show!({ ...a, done: resolve }));
}

/** Montado uma vez na raiz: desenha a janela por cima de qualquer tela (menus ou corrida). */
export function ConfirmHost() {
  const [p, setP] = useState<Pending | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { show = setP; return () => { show = null; }; }, []);
  const close = (v: boolean) => { p?.done(v); setP(null); };
  useEffect(() => {
    if (!p) return;
    cancelRef.current?.focus(); // foco no "voltar": ENTER sem querer não apaga nada
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(false); }
      else e.stopImmediatePropagation(); // a corrida por trás não recebe as teclas
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p]);
  if (!p) return null;
  return (
    <div className="cf-bg" onClick={() => close(false)} role="presentation">
      <div className={`cf-card${p.danger ? ' danger' : ''}`} role="alertdialog" aria-modal="true" aria-labelledby="cf-t" aria-describedby="cf-d" onClick={(e) => e.stopPropagation()}>
        <div className="cf-ico"><AlertTriangle size={26} /></div>
        <h2 id="cf-t">{p.title}</h2>
        <p id="cf-d">{p.text}</p>
        <div className="cf-actions">
          <button ref={cancelRef} className="btn-ghost" onClick={() => close(false)}>{p.cancel ?? 'VOLTAR'}</button>
          <button className="btn-red" onClick={() => close(true)}>{p.ok}</button>
        </div>
      </div>
    </div>
  );
}
