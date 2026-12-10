import { useEffect, useState } from 'react';

/**
 * Modo de teste ?refpista: cola a foto de referência (public/ref/pista.jpg, fora do git) por cima
 * do jogo, na mesma tela, para comparar luz, cor e enquadramento. Tecla V troca:
 * sobreposta 50% → metade/metade → só o jogo. ?refpista=sol usa o pôr do sol; &split abre dividido.
 */
const MODES = ['50%', 'metade', 'jogo'] as const;

export function RefOverlay() {
  const on = typeof location !== 'undefined' && location.search.includes('refpista');
  const [mode, setMode] = useState(on && location.search.includes('split') ? 1 : 0);
  // ?refpista = onboard de dia; ?refpista=sol = pôr do sol
  const file = on && location.search.includes('refpista=sol') ? 'por-do-sol.jpg' : 'pista.jpg';
  useEffect(() => {
    if (!on) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'v' || e.key === 'V') setMode((m) => (m + 1) % MODES.length); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [on]);
  if (!on) return null;
  const style: React.CSSProperties = {
    position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none', zIndex: 50,
    opacity: mode === 0 ? 0.5 : mode === 1 ? 1 : 0,
    clipPath: mode === 1 ? 'inset(0 0 0 50%)' : 'none',
  };
  return (
    <>
      <img src={`./ref/${file}`} alt="" style={style} />
      <div style={{ position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 51, background: '#000a', color: '#fff', font: '600 12px sans-serif', padding: '4px 10px', borderRadius: 4, pointerEvents: 'none' }}>
        REFERÊNCIA · {MODES[mode]} (V troca)
      </div>
      {mode === 1 && <div style={{ position: 'absolute', top: 0, bottom: 0, left: '50%', width: 2, background: '#FFD700', zIndex: 51, pointerEvents: 'none' }} />}
    </>
  );
}
