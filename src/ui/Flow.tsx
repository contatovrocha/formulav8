import { LAYOUTS, type LayoutId } from '../game/Track';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, ArrowLeft, Zap, Trophy, Timer, Users, Moon, Sun, CloudRain } from 'lucide-react';
import type { ShowroomScene, ShowroomOptions } from '../game/ShowroomScene';
import type { CarLook } from '../game/CarModel';
import type { FigureLook } from '../game/Figure';
import { TEAMS, RIVALS, teamById, type Team } from '../career/teams';
import { SEASON, type RaceEvent } from '../career/calendar';
import type { DriverProfile } from '../career/types';
import type { CarSetup, TyreCompound } from '../simulation/FormulaVehicle';
import type { SessionResult } from '../game/RaceScene';
import { formatLap } from '../game/format';
import { pointsFor, standings, type Championship } from '../career/weekend';

export type Mode = 'quick' | 'champ' | 'practice';

function Shell({ title, step, onBack, children, action, className = '' }: {
  title: string; step?: string; onBack?: () => void; children: ReactNode; action?: ReactNode; className?: string;
}) {
  return (
    <div className={`flow ${className}`}>
      <header className="flow-head">
        {onBack && <button className="flow-back" onClick={onBack} aria-label="Voltar"><ArrowLeft size={20} /></button>}
        <h1>{title}</h1>
        {step && <span className="flow-step">{step}</span>}
      </header>
      <div className="flow-body">{children}</div>
      {action && <footer className="flow-foot">{action}</footer>}
    </div>
  );
}

function Stage({ look, opts, figure, className }: { look: CarLook; opts: ShowroomOptions; figure?: FigureLook; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const scene = useRef<ShowroomScene | null>(null);
  const init = useRef({ look, opts });
  useEffect(() => {
    let alive = true;
    void import('../game/ShowroomScene').then(({ ShowroomScene: S }) => {
      if (!alive || !ref.current) return;
      scene.current = new S(ref.current, init.current.look, init.current.opts);
    });
    return () => { alive = false; scene.current?.dispose(); scene.current = null; };
  }, []);
  useEffect(() => { if (opts.view !== 'driver') scene.current?.setLook(look); }, [look.color, look.accent, look.number]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (figure) scene.current?.setFigure(figure); }, [figure?.suit, figure?.accent, figure?.helmet]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={`stage3d ${className ?? ''}`} ref={ref} />;
}

const Next = ({ onClick, label = 'CONTINUAR' }: { onClick: () => void; label?: string }) => (
  <button className="btn-red btn-next" onClick={onClick} autoFocus>{label} <ChevronRight size={18} /></button>
);

// --------------------------------------------------------------------- modos
export function ModesScreen({ onPick, onBack, champ }: { onPick: (m: Mode) => void; onBack: () => void; champ: Championship | null }) {
  const tiles: { m: Mode | 'online'; icon: ReactNode; t: string; s: string }[] = [
    { m: 'quick', icon: <Zap size={34} />, t: 'CORRIDA RÁPIDA', s: '12 carros · 3 voltas' },
    { m: 'champ', icon: <Trophy size={34} />, t: 'CAMPEONATO', s: champ ? `Etapa ${Math.min(champ.round + 1, SEASON.length)}/${SEASON.length}` : '6 etapas' },
    { m: 'practice', icon: <Timer size={34} />, t: 'TREINO LIVRE', s: 'Sozinho na pista' },
    { m: 'online', icon: <Users size={34} />, t: 'DUELO ONLINE', s: 'Em breve' },
  ];
  return (
    <Shell title="MODO DE JOGO" onBack={onBack} className="modes">
      <div className="mode-grid">
        {tiles.map((x, i) => (
          <button key={x.m} className={`mode-tile ${x.m === 'online' ? 'off' : ''}`} disabled={x.m === 'online'} autoFocus={i === 0}
            onClick={() => x.m !== 'online' && onPick(x.m)}>
            {x.icon}<b>{x.t}</b><small>{x.s}</small>
          </button>
        ))}
      </div>
    </Shell>
  );
}

// --------------------------------------------------------------------- carro
export function CarSelect({ team, number, onChange, onNext, onBack }: {
  team: string; number: number; onChange: (t: string) => void; onNext: () => void; onBack: () => void;
}) {
  const t = teamById(team);
  const i = TEAMS.indexOf(t);
  const go = (d: number) => onChange(TEAMS[(i + d + TEAMS.length) % TEAMS.length].id);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  const look = { color: t.color, accent: t.accent, number, sponsor: t.sponsor };
  const mates = RIVALS.filter((r) => r.team === t.id);
  return (
    <Shell title="SELEÇÃO DE CARRO" step="1/3" onBack={onBack} className="studio" action={<Next onClick={onNext} />}>
      <Stage look={look} opts={{ view: 'side' }} className="stage-side" />
      <button className="arrow left" onClick={() => go(-1)} aria-label="Anterior"><ChevronLeft size={34} /></button>
      <button className="arrow right" onClick={() => go(1)} aria-label="Próximo"><ChevronRight size={34} /></button>
      <div className="team-banner" style={{ ['--tc' as string]: t.color, ['--ta' as string]: t.accent }}>
        <b>{t.name}</b><span>{t.tag}</span>
        <div className="bars"><label>CARRO</label><i><em style={{ width: `${t.rating * 100}%` }} /></i></div>
        <small>Companheiro: {mates[0]?.name}</small>
      </div>
      <div className="dots">{TEAMS.map((x) => <i key={x.id} className={x.id === t.id ? 'on' : ''} style={{ background: x.color }} />)}</div>
    </Shell>
  );
}

// --------------------------------------------------------------------- piloto
const HELMETS = ['#f4f4f2', '#c8102e', '#ffd400', '#1a3d8f', '#0f8f6f', '#141414', '#ff7a00'];

export function DriverSelect({ driver, team, onSave, onBack }: {
  driver: DriverProfile | null; team: Team; onSave: (d: DriverProfile) => void; onBack: () => void;
}) {
  const [name, setName] = useState(driver?.name ?? 'Novo Piloto');
  const [number, setNumber] = useState(driver?.number ?? 27);
  const [helmet, setHelmet] = useState(driver?.color && HELMETS.includes(driver.color) ? driver.color : HELMETS[0]);
  const figure = { suit: team.color, accent: team.accent, helmet, sponsor: team.sponsor };
  const save = () => onSave({
    name: name.trim() || 'Novo Piloto', nationality: driver?.nationality ?? 'Brasil', number: Math.min(99, Math.max(1, number || 1)),
    category: driver?.category ?? 'F4', color: helmet, reputation: driver?.reputation ?? 10, points: driver?.points ?? 0,
    createdAt: driver?.createdAt ?? new Date().toISOString(),
  });
  return (
    <Shell title="SELEÇÃO DE PILOTO" step="2/3" onBack={onBack} className="studio dark" action={<Next onClick={save} />}>
      <Stage look={{ color: team.color, accent: team.accent, number, sponsor: team.sponsor }} opts={{ view: 'driver', figure }} figure={figure} className="stage-driver" />
      <div className="driver-form">
        <span className="big-num">{number}</span>
        <input aria-label="Nome" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
        <div className="num-row">
          <button onClick={() => setNumber((n) => Math.max(1, n - 1))} aria-label="Menos">−</button>
          <b>#{number}</b>
          <button onClick={() => setNumber((n) => Math.min(99, n + 1))} aria-label="Mais">+</button>
        </div>
        <div className="swatches">
          {HELMETS.map((c) => <button key={c} className={c === helmet ? 'on' : ''} style={{ background: c }} onClick={() => setHelmet(c)} aria-label={`Capacete ${c}`} />)}
        </div>
        <small className="team-line" style={{ color: team.color === '#f4f4f2' ? '#fff' : team.color }}>{team.name} {team.tag}</small>
      </div>
    </Shell>
  );
}

// --------------------------------------------------------------------- acerto
const TYRES: { id: TyreCompound; label: string; color: string }[] = [
  { id: 'soft', label: 'MACIO', color: '#ff2a2a' }, { id: 'mid', label: 'MÉDIO', color: '#ffd400' }, { id: 'hard', label: 'DURO', color: '#f4f4f2' },
  { id: 'inter', label: 'INTER', color: '#1fbf6b' }, { id: 'wet', label: 'CHUVA', color: '#2a7de1' },
];

export function SetupScreen({ setup, onChange, onNext, onBack }: { setup: CarSetup; onChange: (s: CarSetup) => void; onNext: () => void; onBack: () => void }) {
  const slider = (key: 'frontWing' | 'rearWing' | 'brakeBias', label: string, left: string, right: string) => (
    <div className="slider">
      <div className="slider-top"><b>{label}</b><span>{Math.round(setup[key] * 100)}</span></div>
      <input type="range" min={key === 'brakeBias' ? 0.4 : 0} max={key === 'brakeBias' ? 0.7 : 1} step={0.01} value={setup[key]}
        onChange={(e) => onChange({ ...setup, [key]: Number(e.target.value) })} aria-label={label} />
      <div className="slider-ends"><small>{left}</small><small>{right}</small></div>
    </div>
  );
  return (
    <Shell title="ACERTO DO CARRO" step="3/3" onBack={onBack} className="setup" action={<Next onClick={onNext} label="PRONTO" />}>
      <div className="setup-grid">
        <section>
          {slider('frontWing', 'ASA DIANTEIRA', 'Reta', 'Curva')}
          {slider('rearWing', 'ASA TRASEIRA', 'Reta', 'Curva')}
          {slider('brakeBias', 'BALANÇO DE FREIO', 'Traseira', 'Dianteira')}
          <button className="btn-ghost" onClick={() => onChange({ ...setup, frontWing: 0.5, rearWing: 0.5, brakeBias: 0.56 })}>PADRÃO</button>
        </section>
        <section>
          <b className="sec-title">PNEUS</b>
          <div className="tyres">
            {TYRES.map((t) => (
              <button key={t.id} className={setup.tyre === t.id ? 'on' : ''} onClick={() => onChange({ ...setup, tyre: t.id })}>
                <i style={{ borderColor: t.color }}><em style={{ color: t.color }}>{t.label[0]}</em></i><span>{t.label}</span>
              </button>
            ))}
          </div>
          <p className="setup-hint">Pista seca: macio é o mais rápido.</p>
        </section>
      </div>
    </Shell>
  );
}

// --------------------------------------------------------------------- abertura da etapa
export function RoundIntro({ event, mode, onStart, onBack, onChangeEvent, night, onNight, wet, onWet, nextKind }: {
  event: RaceEvent; mode: Mode; onStart: () => void; onBack: () => void; onChangeEvent?: (d: number) => void;
  night: boolean; onNight?: (n: boolean) => void; wet: boolean; onWet?: (w: boolean) => void; nextKind: 'quali' | 'race' | 'practice';
}) {
  return (
    <Shell title={mode === 'champ' ? `ETAPA ${event.round}` : mode === 'quick' ? 'CORRIDA RÁPIDA' : 'TREINO LIVRE'} onBack={onBack}
      className={`round ${night ? 'night' : ''}`} action={<Next onClick={onStart} label="LARGAR" />}>
      <div className="round-card">
        <div className="round-row">
          {onChangeEvent && <button className="arrow-s" onClick={() => onChangeEvent(-1)} aria-label="Anterior"><ChevronLeft /></button>}
          <div>
            <span className="tag">ROUND {event.round}</span>
            <h2>{event.place}</h2>
            <p>{event.short}</p>
          </div>
          {onChangeEvent && <button className="arrow-s" onClick={() => onChangeEvent(1)} aria-label="Próximo"><ChevronRight /></button>}
        </div>
        <TrackMap layout={event.layout} />
        {onNight && (
          <div className="seg day-night">
            <button className={!night ? 'on' : ''} onClick={() => onNight(false)}><Sun size={15} /> DIA</button>
            <button className={night ? 'on' : ''} onClick={() => onNight(true)}><Moon size={15} /> NOITE</button>
            {onWet && <button className={wet ? 'on' : ''} onClick={() => onWet(!wet)}><CloudRain size={15} /> CHUVA</button>}
          </div>
        )}
        {!onWet && wet && <div className="wet-tag"><CloudRain size={14} /> PISTA MOLHADA</div>}
        {mode !== 'practice' && (
          <div className="sessions">
            <span className={nextKind === 'quali' ? 'on' : mode === 'champ' ? 'done' : 'skip'}>CLASSIFICAÇÃO</span>
            <span className={nextKind === 'race' ? 'on' : ''}>CORRIDA</span>
          </div>
        )}
      </div>
    </Shell>
  );
}

// --------------------------------------------------------------------- traçado
export function TrackMap({ layout }: { layout: LayoutId }) {
  const pts = LAYOUTS[layout];
  const xs = pts.map((p) => p[0]); const zs = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const pad = 80; const w = maxX - minX + pad * 2; const h = maxZ - minZ + pad * 2;
  // mesmo sentido do minimapa da corrida: x espelhado
  const pt = (p: readonly number[]) => `${(maxX - p[0] + pad).toFixed(0)},${(p[1] - minZ + pad).toFixed(0)}`;
  let len = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; len += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  const [sx, sz] = pt(pts[0]).split(',').map(Number); const [nx, nz] = pt(pts[3]).split(',').map(Number);
  const ang = Math.atan2(nz - sz, nx - sx) * 180 / Math.PI;
  return (
    <div className="trackmap">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet">
        <polygon points={pts.map(pt).join(' ')} fill="none" stroke="#000" strokeWidth={Math.max(w, h) / 28} strokeLinejoin="round" opacity="0.5" />
        <polygon points={pts.map(pt).join(' ')} fill="none" stroke="#fff" strokeWidth={Math.max(w, h) / 70} strokeLinejoin="round" />
        <g transform={`translate(${sx},${sz}) rotate(${ang})`}>
          <rect x={-Math.max(w, h) / 120} y={-Math.max(w, h) / 30} width={Math.max(w, h) / 60} height={Math.max(w, h) / 15} fill="#e10600" />
          <path d={`M ${Math.max(w, h) / 22} 0 l ${-Math.max(w, h) / 40} ${-Math.max(w, h) / 50} v ${Math.max(w, h) / 25} z`} fill="#e10600" />
        </g>
      </svg>
      <span>{(len / 1000).toFixed(2).replace('.', ',')} km</span>
    </div>
  );
}

// --------------------------------------------------------------------- resultados
export function nameOf(id: string, driver: DriverProfile | null): { name: string; team: Team } {
  if (id === 'player') return { name: driver?.name ?? 'Você', team: teamById('vantor') };
  const r = RIVALS.find((x) => x.id === id)!;
  return { name: r.name, team: teamById(r.team) };
}

export function ResultsScreen({ result, driver, playerTeam, champ, onNext, nextLabel, onMenu }: {
  result: SessionResult; driver: DriverProfile | null; playerTeam: Team; champ: Championship | null;
  onNext?: () => void; nextLabel?: string; onMenu: () => void;
}) {
  const race = result.kind === 'race';
  const me = result.rows.findIndex((r) => r.id === 'player') + 1;
  return (
    <Shell title={race ? 'RESULTADO DA CORRIDA' : 'RESULTADO DA CLASSIFICAÇÃO'} className="results"
      action={<>{onNext && <Next onClick={onNext} label={nextLabel} />}<button className="btn-ghost" onClick={onMenu}>MENU</button></>}>
      <div className="results-wrap">
        <div className="podium-me"><span>P{me}</span><b>{driver?.name}</b><small>{race ? `${pointsFor(me, result.rows[me - 1]?.time !== null)} pts` : 'posição de largada'}</small></div>
        <table className="res">
          <tbody>
            {result.rows.map((r, i) => {
              const who = nameOf(r.id, driver);
              const team = r.id === 'player' ? playerTeam : who.team;
              return (
                <tr key={r.id} className={r.id === 'player' ? 'me' : ''}>
                  <td className="pos">{i + 1}</td>
                  <td><i style={{ background: team.color }} /></td>
                  <td className="nm">{who.name}<small>{team.name}</small></td>
                  <td className="tm">{race ? (i === 0 ? formatLap(r.time) : r.gap !== null ? `+${r.gap.toFixed(3)}` : 'NÃO TERMINOU') : r.time !== null ? (i === 0 ? formatLap(r.time) : `+${(r.gap ?? 0).toFixed(3)}`) : 'SEM TEMPO'}</td>
                  {race && <td className="pts">{pointsFor(i + 1, r.time !== null) || ''}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
        {race && champ && (
          <div className="champ-box">
            <b>CAMPEONATO</b>
            <ol>{standings(champ).slice(0, 5).map((s) => <li key={s.id} className={s.id === 'player' ? 'me' : ''}><span>{nameOf(s.id, driver).name}</span><em>{s.pts}</em></li>)}</ol>
          </div>
        )}
      </div>
    </Shell>
  );
}

