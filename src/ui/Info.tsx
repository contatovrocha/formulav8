/**
 * Janelas da tela inicial: tudo que aparece ali abre uma janelinha com contexto (fecha no X, no Esc
 * ou clicando fora). Pilotos/equipes em carrossel, circuitos em cartões com foto e bandeira,
 * grid completo, patrocinadores, ficha do carro e categorias.
 */
import { Slash } from './Slash';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X, ArrowLeft, MapPin, CalendarDays, Gauge } from 'lucide-react';
import { RIVALS, TEAMS, teamById, type Team } from '../career/teams';
import { ALL_CIRCUITS, type RaceEvent } from '../career/calendar';
import { CATEGORY_NAME, type DriverProfile, type RacingCategory } from '../career/types';
import { LAYOUTS } from '../game/Track';
import { CIRCUIT_COUNTRY, COUNTRY_NAME, DRIVER_COUNTRY, Flag, SPONSORS, circuitPhoto, countryOf, myPhoto, photoUrl, teamTone } from './media';
import { TrackMap } from './Flow';
import { V8Mark } from './Brand';

export function InfoModal({ tag, title, onClose, children, size = 'md', className = '' }: {
  tag?: string; title?: ReactNode; onClose: () => void; children: ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    box.current?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="ix-bg" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" className={`ix ix-${size} ${className}`} onClick={(e) => e.stopPropagation()}>
        <header className="ix-head">
          <div>{tag && <span className="ix-tag">{tag}</span>}{title && <h2>{title}</h2>}</div>
          <button className="ix-x" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
        </header>
        <div className="ix-body">{children}</div>
      </div>
    </div>
  );
}

const lastName = (n: string) => n.split(' ').slice(-1)[0];
const firstName = (n: string) => n.split(' ').slice(0, -1).join(' ');

/** Faixa que rola de lado com setas (carrossel de cartões). */
function Strip({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const go = (d: number) => { const el = ref.current; if (el) el.scrollBy({ left: d * el.clientWidth * 0.8, behavior: 'smooth' }); };
  return (
    <div className={`strip-wrap ${className}`}>
      <button className="strip-arrow l" onClick={() => go(-1)} aria-label="Anterior"><ChevronLeft size={22} /></button>
      <div className="strip-row" ref={ref}>{children}</div>
      <button className="strip-arrow r" onClick={() => go(1)} aria-label="Próximo"><ChevronRight size={22} /></button>
    </div>
  );
}

// ------------------------------------------------------------------ pilotos e equipes
export function DriverCard({ id, onClick }: { id: string; onClick?: () => void }) {
  const r = RIVALS.find((x) => x.id === id)!;
  const t = teamById(r.team);
  const [c1, c2] = teamTone(t);
  return (
    <button className="dcard" style={{ ['--c1' as string]: c1, ['--c2' as string]: c2 }} onClick={onClick}>
      <span className="dcard-name"><small>{firstName(r.name)}</small><b>{lastName(r.name)}</b></span>
      <img src={photoUrl(id)} alt={r.name} loading="lazy" draggable={false} />
      <span className="dcard-foot"><Flag code={DRIVER_COUNTRY[id]} /><em>{r.number}</em><i>{t.name}</i></span>
    </button>
  );
}

function PlayerCard({ driver, team }: { driver: DriverProfile | null; team: Team }) {
  const [c1, c2] = teamTone(team);
  return (
    <div className="dcard me" style={{ ['--c1' as string]: c1, ['--c2' as string]: c2 }}>
      <span className="dcard-name"><small>{driver ? firstName(driver.name) || 'Piloto' : 'Seu'}</small><b>{driver ? lastName(driver.name) : 'Piloto'}</b></span>
      <img src={myPhoto(driver)} alt={driver?.name ?? 'Você'} loading="lazy" draggable={false} />
      <span className="dcard-foot"><Flag code={countryOf(driver?.nationality)} /><em>{driver?.number ?? 27}</em><i>VOCÊ</i></span>
    </div>
  );
}

function DriverDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const r = RIVALS.find((x) => x.id === id)!;
  const t = teamById(r.team);
  const [c1, c2] = teamTone(t);
  const mate = RIVALS.find((x) => x.team === r.team && x.id !== id)!;
  const lead = RIVALS.filter((x) => x.team === r.team)[0].id === id;
  return (
    <div className="ddetail" style={{ ['--c1' as string]: c1, ['--c2' as string]: c2 }}>
      <button className="ix-back" onClick={onBack}><ArrowLeft size={16} /> PILOTOS</button>
      <div className="ddetail-photo"><img src={photoUrl(id)} alt={r.name} /><span className="ddetail-num">{r.number}</span></div>
      <div className="ddetail-info">
        <span className="ix-tag">{lead ? '1º PILOTO' : '2º PILOTO'} · {t.name}</span>
        <h3><small>{firstName(r.name)}</small>{lastName(r.name)}</h3>
        <p className="ddetail-flag"><Flag code={DRIVER_COUNTRY[id]} /> {COUNTRY_NAME[DRIVER_COUNTRY[id]]}</p>
        <dl>
          <div><dt>{r.code}</dt><dd>CÓDIGO</dd></div>
          <div><dt>#{r.number}</dt><dd>NÚMERO</dd></div>
          <div><dt>{t.model}</dt><dd>CARRO</dd></div>
          <div><dt>{Math.round(r.skill * 100)}</dt><dd>RITMO</dd></div>
        </dl>
        <p className="dim">Companheiro de equipe: {mate.name}. {t.name} {t.tag}, carro {t.model}.</p>
      </div>
    </div>
  );
}

export function PeopleModal({ tab: tab0 = 'drivers', driver, team, onClose }: { tab?: 'drivers' | 'teams'; driver: DriverProfile | null; team: Team; onClose: () => void }) {
  const [tab, setTab] = useState(tab0);
  const [open, setOpen] = useState<string | null>(null);
  const order = [...TEAMS].sort((a, b) => a.gap - b.gap);
  return (
    <InfoModal onClose={onClose} size="lg" className="ix-people">
      <div className="pp-top">
        <div className="pp-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'drivers'} className={tab === 'drivers' ? 'on' : ''} onClick={() => { setTab('drivers'); setOpen(null); }}>Pilotos</button>
          <button role="tab" aria-selected={tab === 'teams'} className={tab === 'teams' ? 'on' : ''} onClick={() => { setTab('teams'); setOpen(null); }}>Equipes</button>
        </div>
        <h2 className="pp-title">{tab === 'drivers' ? 'CONHEÇA OS PILOTOS' : 'CONHEÇA AS EQUIPES'}</h2>
        <p className="pp-sub">{tab === 'drivers' ? '22 pilotos, 11 equipes e uma vaga que é sua. Toque num piloto para ver a ficha.' : 'Onze equipes, dois carros cada, ordenadas pelo ritmo de corrida.'}</p>
      </div>
      {tab === 'drivers' && !open && (
        <Strip className="pp-strip">
          <PlayerCard driver={driver} team={team} />
          {order.flatMap((t) => RIVALS.filter((r) => r.team === t.id)).map((r) => <DriverCard key={r.id} id={r.id} onClick={() => setOpen(r.id)} />)}
        </Strip>
      )}
      {tab === 'drivers' && open && <DriverDetail id={open} onBack={() => setOpen(null)} />}
      {tab === 'teams' && (
        <Strip className="pp-strip">
          {order.map((t, k) => <TeamCard key={t.id} team={t} pos={k + 1} mine={t.id === team.id} driver={driver} />)}
        </Strip>
      )}
    </InfoModal>
  );
}

function TeamCard({ team: t, pos, mine, driver }: { team: Team; pos: number; mine: boolean; driver: DriverProfile | null }) {
  const ds = RIVALS.filter((r) => r.team === t.id);
  // na sua equipe você assume o 2º carro: sua foto no lugar do 2º piloto
  const me = mine ? <figure key="me"><img src={myPhoto(driver)} alt="" loading="lazy" /><figcaption><Flag code={countryOf(driver?.nationality)} /> {driver ? lastName(driver.name) : 'Você'}</figcaption></figure> : null;
  const ink = (() => { const n = parseInt(t.card[0].slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.62 ? '#111' : '#fff'; })();
  return (
    <div className={`tcard ${mine ? 'mine' : ''}`} style={{ ['--c1' as string]: t.card[0], ['--c2' as string]: t.card[1], ['--fg' as string]: ink }}>
      <span className="tcard-pos">P{pos}</span>
      <div className="tcard-logo">{t.id === 'fc' ? <V8Mark size={44} /> : <img src={`./brands/${t.sponsor}.png`} alt="" className={t.logoTone === 'color' ? '' : t.logoTone} />}</div>
      <h3>{t.name}<small>{t.tag} · {t.model}</small></h3>
      <div className="tcard-drivers">
        {(me ? ds.slice(0, 1) : ds).map((r) => (
          <figure key={r.id}><img src={photoUrl(r.id)} alt="" loading="lazy" /><figcaption><Flag code={DRIVER_COUNTRY[r.id]} /> {lastName(r.name)}</figcaption></figure>
        ))}
        {me}
      </div>
      <div className="tcard-stats">
        {([['MOTOR', t.stats.motor], ['AERO', t.stats.aero], ['FREIO', t.stats.freio]] as const).map(([l, v]) => (
          <Slash key={l} v={(v - 60) / 40} n={14} label={l} value={v} />
        ))}
      </div>
      {mine && <span className="tcard-mine">SUA EQUIPE</span>}
    </div>
  );
}

// ------------------------------------------------------------------ circuitos
export function CircuitBanner({ index, event, onClick, compact = false }: { index: number; event?: RaceEvent; onClick?: () => void; compact?: boolean }) {
  const e = event ?? ALL_CIRCUITS[index];
  const cc = CIRCUIT_COUNTRY[e.layout];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`cband ${compact ? 'compact' : ''}`} onClick={onClick}>
      <span className="cband-photo" style={{ backgroundImage: `url(${circuitPhoto(e.layout)})` }} />
      <span className="cband-text">
        <Flag code={cc} />
        <small>ETAPA {e.round}</small>
        <b>{e.short.replace(/^GP (do |da |das |de )?/, '').toUpperCase()}</b>
        <em>{e.date.toUpperCase()}</em>
      </span>
    </Tag>
  );
}

function trackLen(layout: keyof typeof LAYOUTS) {
  const pts = LAYOUTS[layout]; let len = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; len += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return (len / 1000).toFixed(2).replace('.', ',');
}

export function CircuitsModal({ focus = null, onClose }: { focus?: number | null; onClose: () => void }) {
  const [open, setOpen] = useState<number | null>(focus);
  const e = open !== null ? ALL_CIRCUITS[open] : null;
  return (
    <InfoModal tag="TEMPORADA 2027" title={e ? e.name : 'Circuitos'} onClose={onClose} size="md" className="ix-circ">
      {!e && <div className="cband-list">{ALL_CIRCUITS.map((_, i) => <CircuitBanner key={i} index={i} onClick={() => setOpen(i)} />)}</div>}
      {e && open !== null && (
        <div className="cdetail">
          <button className="ix-back" onClick={() => setOpen(null)}><ArrowLeft size={16} /> TODOS OS CIRCUITOS</button>
          <CircuitBanner index={open} />
          <div className="cdetail-grid">
            <div>
              <p className="cdetail-place"><MapPin size={15} /> {e.place} · <Flag code={CIRCUIT_COUNTRY[e.layout]} /> {COUNTRY_NAME[CIRCUIT_COUNTRY[e.layout]]}</p>
              <p className="cdetail-place"><CalendarDays size={15} /> {e.date}{e.night ? ' · corrida noturna' : ''}</p>
              <p className="cdetail-place"><Gauge size={15} /> {trackLen(e.layout)} km por volta</p>
              <p className="cdetail-blurb">{e.blurb}</p>
            </div>
            <div className="cdetail-map"><TrackMap layout={e.layout} /></div>
          </div>
          <div className="cdetail-nav">
            <button className="btn-ghost" onClick={() => setOpen((open + ALL_CIRCUITS.length - 1) % ALL_CIRCUITS.length)}><ChevronLeft size={16} /> ANTERIOR</button>
            <button className="btn-ghost" onClick={() => setOpen((open + 1) % ALL_CIRCUITS.length)}>PRÓXIMO <ChevronRight size={16} /></button>
          </div>
        </div>
      )}
    </InfoModal>
  );
}

// ------------------------------------------------------------------ grid completo
export function GridModal({ team, onClose, onDriver }: { team: string; onClose: () => void; onDriver?: (id: string) => void }) {
  const order = [...TEAMS].sort((a, b) => a.gap - b.gap);
  return (
    <InfoModal tag="GRID 2027" title="Ritmo das equipes" onClose={onClose} size="md" className="ix-grid">
      <p className="dim small">Diferença de ritmo de corrida para a equipe mais rápida, por volta de 90 s.</p>
      <ol className="grid-list">
        {order.map((t, k) => (
          <li key={t.id} className={t.id === team ? 'me' : ''}>
            <span className="p">{k + 1}</span>
            <i style={{ background: teamTone(t)[0] }} />
            <span className="gl-team"><b>{t.name}</b><small>{t.tag} · {t.model}</small></span>
            <span className="gl-drivers">
              {RIVALS.filter((r) => r.team === t.id).map((r) => (
                <button key={r.id} onClick={() => onDriver?.(r.id)} title={r.name}><img src={photoUrl(r.id)} alt="" loading="lazy" /><Flag code={DRIVER_COUNTRY[r.id]} /></button>
              ))}
            </span>
            <em>{k === 0 ? 'LÍDER' : `+${(t.gap * 0.9).toFixed(3)}`}</em>
          </li>
        ))}
      </ol>
    </InfoModal>
  );
}

// ------------------------------------------------------------------ patrocinadores
export function SponsorModal({ id, onClose }: { id: string; onClose: () => void }) {
  const [i, setI] = useState(Math.max(0, SPONSORS.findIndex((s) => s.id === id)));
  const s = SPONSORS[i];
  const go = (d: number) => setI((k) => (k + d + SPONSORS.length) % SPONSORS.length);
  return (
    <InfoModal tag="PATROCINADOR OFICIAL" title={s.name} onClose={onClose} size="sm" className="ix-sponsor">
      <div className="sp-logo"><img src={`./brands/${s.id}.png`} alt={s.name} /></div>
      <span className="sp-role">{s.role}</span>
      {s.text.map((p, k) => <p key={k}>{p}</p>)}
      <p className="sp-where"><b>Onde aparece no jogo</b>{s.where}</p>
      <div className="sp-nav">
        <button className="btn-ghost" onClick={() => go(-1)} aria-label="Anterior"><ChevronLeft size={16} /></button>
        <span>{i + 1} / {SPONSORS.length}</span>
        <button className="btn-ghost" onClick={() => go(1)} aria-label="Próximo"><ChevronRight size={16} /></button>
      </div>
    </InfoModal>
  );
}

// ------------------------------------------------------------------ carro
export function CarModal({ team: t, onClose, onTeams }: { team: Team; onClose: () => void; onTeams: () => void }) {
  const ds = RIVALS.filter((r) => r.team === t.id);
  const pos = [...TEAMS].sort((a, b) => a.gap - b.gap).indexOf(t) + 1;
  const specs: [string, string][] = [['VELOCIDADE MÁX.', '350 km/h'], ['POTÊNCIA', '750 cv'], ['PESO MÍNIMO', '800 kg'], ['PNEUS', 'VR GRIP']];
  return (
    <InfoModal tag="SEU CARRO" title={`${t.model} · ${t.name}`} onClose={onClose} size="sm" className="ix-car">
      <div className="car-stats">
        {([['MOTOR', t.stats.motor], ['AERO', t.stats.aero], ['FREIO', t.stats.freio]] as const).map(([l, v]) => (
          <Slash key={l} v={(v - 60) / 40} n={16} label={l} value={v} />
        ))}
      </div>
      <dl className="car-specs">{specs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="dim">{t.name} {t.tag} é a {pos}ª equipe em ritmo de corrida. {ds.length ? `Pilotos: ${ds.map((r) => r.name).join(' e ')}; você assume o 2º carro.` : ''}</p>
      <button className="btn-ghost wide" onClick={onTeams}>VER TODAS AS EQUIPES <ChevronRight size={15} /></button>
    </InfoModal>
  );
}

// ------------------------------------------------------------------ categorias
const LADDER: { c: RacingCategory; label: string; color: string; text: string }[] = [
  { c: 'F4', label: 'F4', color: '#7e8a97', text: 'Onde todo piloto começa. Carros mais leves e o primeiro campeonato.' },
  { c: 'F3', label: 'F3', color: '#1756d6', text: 'Mais potência e mais aerodinâmica. O grid fica mais duro.' },
  { c: 'F2', label: 'F2', color: '#2aa8ff', text: 'A antessala da elite: pit stop, estratégia de pneus e corridas longas.' },
  { c: 'F1', label: 'V8', color: '#ff3a12', text: 'A Formula V8: 22 carros, 11 equipes e o título mundial.' },
];

export function SeriesModal({ current, onClose }: { current: RacingCategory; onClose: () => void }) {
  return (
    <InfoModal tag="CARREIRA" title="Categorias" onClose={onClose} size="sm" className="ix-series">
      <ol className="ladder">
        {LADDER.map((s) => (
          <li key={s.c} className={s.c === current ? 'on' : ''} style={{ ['--sc' as string]: s.color }}>
            <b>{s.label}</b><span><strong>{CATEGORY_NAME[s.c]}</strong>{s.text}</span>{s.c === current && <em>VOCÊ ESTÁ AQUI</em>}
          </li>
        ))}
      </ol>
      <p className="dim">Acesso e rebaixamento pelos pontos do ano: F4⇄F3 trocam 6 pilotos, F3⇄F2 trocam 4 e F2⇄F1 trocam 2. Etapas: F4 6, F3 6, F2 8, F1 10. Você corre a sua categoria na pista; as outras são simuladas com a força de cada piloto e carro.</p>
    </InfoModal>
  );
}

export function StatModal({ kind, onClose, onOpen }: { kind: 'speed'; onClose: () => void; onOpen?: () => void }) {
  void kind;
  return (
    <InfoModal tag="FORMULA V8" title="350 km/h" onClose={onClose} size="sm">
      <p>É a velocidade máxima dos carros da Formula V8 nas retas longas, com a asa traseira aberta no vácuo de outro carro.</p>
      <p className="dim">Na Pista Nova Aurora, nas Dunas Douradas, a freada mais forte vai de 345 a 85 km/h em poucos metros.</p>
      {onOpen && <button className="btn-ghost wide" onClick={onOpen}>VER CIRCUITOS <ChevronRight size={15} /></button>}
    </InfoModal>
  );
}
