import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Award, Briefcase, Flag, Gauge, Handshake, Heart, HeartCrack, Medal, Star, Timer, TrendingUp, Trophy, Wallet, Eye, Newspaper } from 'lucide-react';
import { loadNotices, markSeen, onNotices, type Notice, type NoticeKind } from '../career/notices';

const ICON: Record<NoticeKind, typeof Star> = {
  win: Trophy, podium: Medal, result: Flag, pole: Gauge, star: Star, fastest: Timer, trophy: Trophy, record: TrendingUp, lead: Flag,
  scout: Eye, offer: Handshake, board: Briefcase, fans: Heart, sponsor: Handshake, money: Wallet, injury: HeartCrack, news: Newspaper, award: Award,
};

/** Faíscas douradas + confete saindo do centro do cartão (só CSS; recria a cada cartão pelo key). */
export function Sparks({ n = 46 }: { n?: number }) {
  const parts = useMemo(() => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
    const r = 140 + Math.random() * 230;
    const conf = i % 3 === 0;
    return {
      conf,
      style: {
        '--dx': `${Math.cos(a) * r}px`, '--dy': `${Math.sin(a) * r * 0.8 - 40}px`,
        '--c': conf ? ['#ffd34d', '#ff3a2a', '#ffffff', '#36c2ff'][i % 4] : ['#ffe27a', '#ffb627', '#fff4c2'][i % 3],
        '--d': `${0.9 + Math.random() * 0.8}s`, '--w': `${conf ? 6 + Math.random() * 4 : 3 + Math.random() * 3}px`,
        '--rot': `${Math.random() * 720 - 360}deg`, animationDelay: `${Math.random() * 0.15}s`,
      } as React.CSSProperties,
    };
  }), [n]);
  return <div className="nt-sparks" aria-hidden>{parts.map((p, i) => <i key={i} className={p.conf ? 'cf' : ''} style={p.style} />)}</div>;
}

/**
 * Fila de avisos reutilizável: mostra os cartões um por um (PRÓXIMO), com faíscas e PARABÉNS nos que são conquista.
 * onSeen é chamado a cada cartão passado (para a fila salva não repetir o que já foi visto); onDone ao fechar.
 */
export function NoticeQueue({ items, onSeen, onDone, title = 'O QUE ACONTECEU' }: { items: Notice[]; onSeen?: (id: string) => void; onDone: () => void; title?: string }) {
  const [k, setK] = useState(0);
  const n = items[Math.min(k, items.length - 1)];
  const last = k >= items.length - 1;
  const next = () => {
    if (n) onSeen?.(n.id);
    if (last) onDone(); else setK(k + 1);
  };
  const skip = () => { items.slice(k).forEach((x) => onSeen?.(x.id)); onDone(); };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); next(); }
      else if (e.key === 'Escape') { e.preventDefault(); skip(); }
      e.stopImmediatePropagation(); // a tela de trás não recebe as teclas (ENTER da home = JOGAR)
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  });
  if (!n) return null;
  const Ico = ICON[n.kind] ?? Award;
  return (
    <div className="nt-bg" role="dialog" aria-modal="true" aria-labelledby="nt-t">
      <div className="nt-wrap">
        <div className="nt-head">
          <span>{title}</span>
          <span className="nt-count">{k + 1}/{items.length}</span>
        </div>
        <div key={n.id} className={`nt-card${n.celebrate ? ' party' : ''}${n.bad ? ' bad' : ''}`}>
          {n.celebrate && <Sparks />}
          {n.celebrate && <div className="nt-congrats">PARABÉNS!</div>}
          {n.tag && <div className="nt-tag">{n.tag}</div>}
          {n.img ? <img className="nt-img" src={n.img} alt="" /> : <div className="nt-ico"><Ico size={30} /></div>}
          {n.big && <div className="nt-big">{n.big}</div>}
          <h2 id="nt-t">{n.title}</h2>
          <p>{n.text}</p>
        </div>
        <div className="nt-dots" aria-hidden>{items.map((x, i) => <i key={x.id} className={i === k ? 'on' : i < k ? 'done' : ''} />)}</div>
        <div className="nt-actions">
          {!last && <button className="btn-ghost" onClick={skip}>PULAR TUDO</button>}
          <button className="btn-red" autoFocus onClick={next}>{last ? 'CONTINUAR' : 'PRÓXIMO'}</button>
        </div>
      </div>
    </div>
  );
}

// portão: o App diz quando a tela permite abrir os avisos (nunca durante a corrida, o pneu ou o resultado)
let gate = false;
let extra: Notice[] | null = null; // lista avulsa (prévia ?previa=avisos), não mexe na fila salva
let stamp = 0;
const subs = new Set<() => void>();
const bump = () => { stamp++; subs.forEach((f) => f()); };
onNotices(bump);
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snap = () => stamp;
/** Libera/bloqueia a fila na tela atual. */
export function setNoticeGate(v: boolean) { if (v !== gate) { gate = v; bump(); } }
/** Mostra uma lista avulsa (sem salvar). */
export function showNotices(list: Notice[]) { extra = list; bump(); }

/** Montado uma vez na raiz: mostra a fila de avisos não vistos (salva no navegador) quando o App libera. */
export function NoticeHost() {
  useSyncExternalStore(sub, snap);
  // a fila do momento em que abriu: avisos novos que chegarem durante a leitura entram na próxima vez
  const [open, setOpen] = useState<Notice[] | null>(null);
  useEffect(() => {
    if (open) return;
    if (extra) { setOpen(extra); return; }
    if (gate) { const l = loadNotices(); if (l.length) setOpen(l); }
  }); // roda a cada mudança da fila/portão
  if (!open || (!gate && !extra)) return null;
  const isExtra = open === extra;
  return <NoticeQueue items={open} onSeen={(id) => { if (!isExtra) markSeen([id]); }} onDone={() => { if (isExtra) extra = null; setOpen(null); }} />;
}
