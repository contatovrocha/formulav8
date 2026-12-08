/**
 * Rádio dos menus: toca vídeos do YouTube pelo player oficial incorporado (nada é baixado nem
 * hospedado aqui). Ordem aleatória, com tocar/pausar, anterior e próxima. Durante treino livre,
 * classificação e corrida a música pausa — na pista só se ouvem os motores — e volta ao sair.
 * Vídeos cujo dono não permite incorporação são pulados sozinhos.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pause, Play, SkipBack, SkipForward, Music, ChevronDown, ChevronUp } from 'lucide-react';

interface Song { id: string; title: string }
const SONGS: Song[] = [
  { id: 'xpUZYWX2BoY', title: 'Top Gear (SNES) — Track 1' },
  { id: 'cxAXTHBxgTw', title: 'Top Gear (SNES) — trilha' },
  { id: 'tA7a_EEgwrw', title: 'Top Gear Track 1 — remix synthwave' },
  { id: 'yLgNd5TVZeM', title: 'Top Gear Track 1 — orquestral' },
  { id: '_QmiNC9d788', title: 'Formula 1 Theme — Brian Tyler' },
  { id: 'U4AfqxGJl00', title: 'Formula 1 Theme — clipe' },
  { id: 'JqbHg1NV4TM', title: 'Formula 1 Theme — ao vivo em LA' },
];

// ---- liga/desliga vindo do App (fora da pista = permitido)
let allowed = true;
const listeners = new Set<() => void>();
export function setMusicAllowed(v: boolean): void { if (v !== allowed) { allowed = v; listeners.forEach((l) => l()); } }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

interface YTPlayer { playVideo(): void; pauseVideo(): void; loadVideoById(id: string): void; cueVideoById(id: string): void; setVolume(v: number): void; destroy(): void }
declare global { interface Window { YT?: { Player: new (el: HTMLElement, o: object) => YTPlayer; PlayerState: { ENDED: number; PLAYING: number; PAUSED: number } }; onYouTubeIframeAPIReady?: () => void } }

let apiPromise: Promise<void> | null = null;
function loadApi(): Promise<void> {
  apiPromise ??= new Promise((resolve) => {
    if (window.YT?.Player) return resolve();
    window.onYouTubeIframeAPIReady = () => resolve();
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true;
    document.head.appendChild(s);
  });
  return apiPromise;
}

function shuffled<T>(a: T[]): T[] { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }

export function MusicPlayer() {
  const ok = useSyncExternalStore(subscribe, () => allowed);
  const [order] = useState(() => shuffled(SONGS));
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(() => window.innerWidth > 900 && window.innerHeight > 500);
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const wantPlay = useRef(false);    // usuário quer música tocando
  const idxRef = useRef(0); idxRef.current = idx;

  useEffect(() => {
    let dead = false;
    void loadApi().then(() => {
      if (dead || !host.current || !window.YT) return;
      const el = document.createElement('div'); host.current.appendChild(el);
      player.current = new window.YT.Player(el, {
        width: 200, height: 113, videoId: order[0].id,
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: () => { player.current?.setVolume(60); setReady(true); },
          onStateChange: (e: { data: number }) => {
            const S = window.YT!.PlayerState;
            if (e.data === S.ENDED) next();
            if (e.data === S.PLAYING) { setPlaying(true); if (!allowed) player.current?.pauseVideo(); }
            if (e.data === S.PAUSED) setPlaying(false);
          },
          onError: () => next(), // vídeo indisponível ou sem permissão para incorporar
        },
      });
    });
    return () => { dead = true; player.current?.destroy(); player.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // pista: pausa; fora dela: retoma se a música estava ligada
  useEffect(() => {
    if (!player.current || !ready) return;
    if (!ok) player.current.pauseVideo();
    else if (wantPlay.current) player.current.playVideo();
  }, [ok, ready]);

  function go(i: number) {
    const n = (i + order.length) % order.length; setIdx(n);
    if (wantPlay.current) player.current?.loadVideoById(order[n].id); else player.current?.cueVideoById(order[n].id);
  }
  function next() { go(idxRef.current + 1); }
  function toggle() {
    if (!player.current) return;
    if (playing) { wantPlay.current = false; player.current.pauseVideo(); } else { wantPlay.current = true; player.current.playVideo(); }
  }

  return (
    <div className={`music ${ok ? '' : 'off'} ${open ? 'open' : ''}`} aria-hidden={!ok}>
      <div className="music-video" ref={host} />
      <div className="music-bar">
        <Music size={14} />
        <span className="music-title">{order[idx].title}</span>
        <button onClick={() => go(idx - 1)} aria-label="Anterior" disabled={!ready}><SkipBack size={15} /></button>
        <button onClick={toggle} aria-label={playing ? 'Pausar' : 'Tocar'} disabled={!ready} className="music-play">{playing ? <Pause size={16} /> : <Play size={16} />}</button>
        <button onClick={() => go(idx + 1)} aria-label="Próxima" disabled={!ready}><SkipForward size={15} /></button>
        <button onClick={() => setOpen((o) => !o)} aria-label={open ? 'Recolher vídeo' : 'Mostrar vídeo'}>{open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}</button>
      </div>
    </div>
  );
}
