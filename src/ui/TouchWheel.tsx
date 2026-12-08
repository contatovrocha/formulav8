import { useEffect, useRef, useState } from 'react';
import { touchInput } from '../game/InputController';

/**
 * Direção no celular: volante na tela (arrasta girando, volta ao centro ao soltar) ou
 * inclinação do aparelho (gira o celular como um volante). ±90° de volante = esterço total.
 */
type Mode = 'wheel' | 'tilt';
const KEY = 'formula-career-steer-mode';
const LOCK = 90;       // graus de volante na tela até o batente
const TILT_LOCK = 32;  // graus de inclinação do celular até o batente

type OrientationCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

// padrão: inclinação onde o navegador libera o sensor sem pedir (Android); senão volante até o jogador ativar
function initialMode(): Mode {
  const saved = localStorage.getItem(KEY);
  if (saved === 'tilt' || saved === 'wheel') return saved;
  const D = (window as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
  return D && typeof D.requestPermission !== 'function' ? 'tilt' : 'wheel';
}

export function TouchWheel({ onMode }: { onMode?: (m: Mode) => void }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  useEffect(() => { onMode?.(mode); }, [mode, onMode]);
  const [angle, setAngle] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const drag = useRef<{ cx: number; cy: number; start: number; base: number } | null>(null);
  const zero = useRef<number | null>(null);
  const wheelRef = useRef<HTMLDivElement>(null);

  const apply = (deg: number) => {
    const a = Math.max(-LOCK, Math.min(LOCK, deg));
    setAngle(a);
    touchInput.analog = true;
    touchInput.steering = a / LOCK;
  };

  useEffect(() => () => { touchInput.analog = false; touchInput.steering = 0; }, []);

  // inclinação: zera na posição em que o jogador estava ao ativar
  useEffect(() => {
    if (mode !== 'tilt') return;
    zero.current = null;
    const onOri = (e: DeviceOrientationEvent) => {
      const so = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) as number;
      const landscape = Math.abs(so) === 90 || so === 270;
      const raw = landscape ? (e.beta ?? 0) * (so === 90 ? 1 : -1) : (e.gamma ?? 0);
      if (zero.current === null) zero.current = raw;
      const tilt = raw - zero.current;
      apply((tilt / TILT_LOCK) * LOCK);
    };
    window.addEventListener('deviceorientation', onOri);
    // aparelho sem sensor (ou que não manda leituras): volta para o volante na tela
    const t = setTimeout(() => { if (zero.current === null) { setMode('wheel'); setMsg('Sem sensor de inclinação: usando o volante'); } }, 2000);
    return () => { clearTimeout(t); window.removeEventListener('deviceorientation', onOri); };
  }, [mode]);

  const toggle = async () => {
    if (mode === 'tilt') { setMode('wheel'); localStorage.setItem(KEY, 'wheel'); apply(0); return; }
    const D = (window as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
    if (!D) { setMsg('Este aparelho não informa a inclinação'); return; }
    if (typeof D.requestPermission === 'function') {
      try { if ((await D.requestPermission()) !== 'granted') { setMsg('Permissão de movimento negada'); return; } }
      catch { setMsg('Permissão de movimento negada'); return; }
    }
    setMode('tilt'); localStorage.setItem(KEY, 'tilt');
    setMsg('Segure o celular reto: essa é a posição central');
  };
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 2600); return () => clearTimeout(t); }, [msg]);

  const deg = (e: React.PointerEvent, d: { cx: number; cy: number }) => (Math.atan2(e.clientX - d.cx, -(e.clientY - d.cy)) * 180) / Math.PI;
  const down = (e: React.PointerEvent) => {
    if (mode !== 'wheel') return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const r = wheelRef.current!.getBoundingClientRect();
    const d = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, start: 0, base: angle };
    d.start = deg(e, d); drag.current = d;
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    let delta = deg(e, d) - d.start;
    if (delta > 180) delta -= 360; if (delta < -180) delta += 360;
    apply(d.base + delta);
  };
  const up = () => { drag.current = null; apply(0); };

  return (
    <div className={`t-wheel-wrap ${mode}`}>
      {mode === 'tilt' && <div className="t-tilt" aria-label="Inclinação"><i style={{ transform: `translateX(${(angle / LOCK) * 74}px)` }} /></div>}
      {mode === 'wheel' && <div ref={wheelRef} className={`t-wheel ${mode}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        style={{ transform: `rotate(${angle}deg)` }} aria-label="Volante">
        <svg viewBox="0 0 200 140" width="100%" height="100%">
          <defs>
            <linearGradient id="tw-grip" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2a2f38" /><stop offset="1" stopColor="#0d0f13" /></linearGradient>
          </defs>
          {/* corpo do volante de fórmula: punhos laterais, centro com visor e botões */}
          <path d="M28 18 Q8 20 8 52 L10 104 Q12 130 38 128 L62 118 Q70 114 78 114 L122 114 Q130 114 138 118 L162 128 Q188 130 190 104 L192 52 Q192 20 172 18 L140 22 Q132 23 126 30 L74 30 Q68 23 60 22 Z" fill="url(#tw-grip)" stroke="#ffffff40" strokeWidth="2" />
          <rect x="70" y="42" width="60" height="30" rx="4" fill="#05070a" stroke="#ffd70088" />
          <text x="100" y="63" textAnchor="middle" fontSize="18" fontWeight="800" fill="#ffd700">{Math.round(angle)}°</text>
          <circle cx="58" cy="54" r="7" fill="#e5322d" /><circle cx="142" cy="54" r="7" fill="#2d7be5" />
          <circle cx="62" cy="88" r="6" fill="#ffd700" /><circle cx="138" cy="88" r="6" fill="#26c281" />
          <rect x="96" y="6" width="8" height="14" rx="2" fill="#ffd700" />
        </svg>
      </div>}
      <button className={`t-mode ${mode}`} onClick={toggle}>{mode === 'tilt' ? 'USAR VOLANTE' : 'INCLINAR CELULAR'}</button>
      {msg && <div className="t-msg">{msg}</div>}
    </div>
  );
}
