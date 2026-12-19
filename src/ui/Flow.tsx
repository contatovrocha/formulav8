import { LAYOUTS, type LayoutId } from '../game/Track';
import { useEffect, useRef, useState, type ReactNode, type PointerEvent as RPE } from 'react';
import { ChevronLeft, ChevronRight, ArrowLeft, Zap, Trophy, Timer, Users, Moon, Sun, CloudRain, Flag as FlagIcon } from 'lucide-react';
import { Logo, V8Mark } from './Brand';
import { CircuitBanner } from './Info';
import { CIRCUIT_COUNTRY as CIRCUIT_COUNTRY_CODE, COUNTRY_NAME, DRIVER_COUNTRY, Flag, circuitPhoto, countryOf, photoUrl } from './media';
import type { ShowroomScene, ShowroomOptions } from '../game/ShowroomScene';
import type { CarLook } from '../game/CarModel';
import type { FigureLook } from '../game/Figure';
import { TEAMS, RIVALS, teamById, type Team } from '../career/teams';
import { rosterWorld } from '../career/roster';
import { ALL_CIRCUITS, SEASON, type RaceEvent } from '../career/calendar';
import type { DriverProfile } from '../career/types';
import type { CarSetup, TyreCompound } from '../simulation/FormulaVehicle';
import type { SessionResult } from '../game/RaceScene';
import { formatLap } from '../game/format';
import { prefetchSky } from '../game/prefetch';
import { bodyFor } from '../game/carBody';
import { pointsFor, standings, type Championship } from '../career/weekend';
import { playRevIn, stopRevIn } from '../game/audio/RevIn';
import { COMPOUNDS } from '../simulation/tyres';
import { Slash } from './Slash';

export type Mode = 'quick' | 'champ' | 'quali' | 'practice';

export function Shell({ title, step, onBack, children, action, className = '' }: {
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
/** Resumo do campeonato salvo: etapa, pontos, posição e o que falta na etapa. */
function champSummary(c: Championship, rounds: number, cat: string): string {
  if (c.round >= rounds) return `${cat} · Temporada encerrada · ${c.points.player ?? 0} pts`;
  const pos = standings(c).findIndex((x) => x.id === 'player') + 1;
  const pending = c.quali && c.quali.round === c.round ? ' · falta a corrida' : '';
  return `${cat} · Etapa ${c.round + 1}/${rounds} · ${c.points.player ?? 0} pts · P${pos}${pending}`;
}

/** Tela de modos: foto de largada em movimento lento, trama de pontos e a marca no alto (referência de pôster de GP). */
export function ModesScreen({ onPick, onBack, champ, rounds = SEASON.length, cat = 'F4', year = 2027 }: { onPick: (m: Mode) => void; onBack: () => void; champ: Championship | null; rounds?: number; cat?: string; year?: number }) {
  const tiles: { m: Mode | 'online'; icon: ReactNode; t: string; s: string }[] = [
    { m: 'quick', icon: <Zap size={30} />, t: 'CORRIDA', s: '22 carros · 5 voltas · pit stop' },
    { m: 'champ', icon: <Trophy size={30} />, t: 'CAMPEONATO', s: champ ? champSummary(champ, rounds, cat) : `Carreira ${cat} → F1 · sobe e desce` },
    { m: 'quali', icon: <FlagIcon size={30} />, t: 'CLASSIFICAÇÃO', s: 'Volta rápida e grid de largada' },
    { m: 'practice', icon: <Timer size={30} />, t: 'TREINO LIVRE', s: 'Sozinho na pista' },
    { m: 'online', icon: <Users size={30} />, t: 'ONLINE', s: 'Em breve' },
  ];
  return (
    <Shell title="MODO DE JOGO" onBack={onBack} className="modes modes2">
      <div className="mx-bg" aria-hidden><i /><b /><span className="mx-streak a" /><span className="mx-streak b" /><span className="mx-streak c" /></div>
      <div className="mx-hero">
        <div className="mx-brand"><span className="mx-bar" /><Logo size={46} sub={false} /><span className="mx-bar" /></div>
        <h2 className="mx-tag">PURA <b>VELOCIDADE</b></h2>
        <p className="mx-line">TEMPORADA {year} · 22 CARROS · {ALL_CIRCUITS.length} CIRCUITOS</p>
      </div>
      <div className="mode-grid mx-grid">
        {tiles.map((x, i) => (
          <button key={x.m} className={`mode-tile ${x.m === 'online' ? 'off' : ''}`} disabled={x.m === 'online'} autoFocus={i === 0}
            onClick={() => x.m !== 'online' && onPick(x.m)} style={{ animationDelay: `${0.08 * i}s` }}>
            {x.icon}<b>{x.t}</b><small>{x.s}</small>
          </button>
        ))}
      </div>
    </Shell>
  );
}

// --------------------------------------------------------------------- carro
/** Capacete de perfil (avatar do piloto no cartão): cores da equipe, sem rosto. */
export function Helmet({ color, accent, number }: { color: string; accent: string; number?: number }) {
  return (
    <svg viewBox="0 0 64 64" className="helmet" aria-hidden>
      <path d="M10 40c0-16 11-27 26-27 11 0 19 7 20 18l1 9c0 3-2 5-5 5H40l-4 6H17c-4 0-7-3-7-6z" fill={color} stroke="#0006" strokeWidth="1.2" />
      <path d="M13 33c4-11 13-17 25-17" fill="none" stroke={accent} strokeWidth="4" strokeLinecap="round" />
      <path d="M34 26h17c3 0 5 2 5 5v4H38c-3 0-5-2-5-5z" fill="#141821" />
      <path d="M38 28h14" stroke="#ffffff55" strokeWidth="1.6" strokeLinecap="round" />
      {number !== undefined && <text x="22" y="41" textAnchor="middle" fontSize="11" fontWeight="800" fill={accent} fontFamily="Poppins, sans-serif">{number}</text>}
    </svg>
  );
}

/** Cor da equipe que aparece sobre fundo escuro: cores muito escuras usam o acento. */
const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
export const readable = (t: Team) => (lum(t.color) < 0.3 ? t.accent : t.color);


export function CarSelect({ team, number, driver, onChange, onNext, onBack, audio = null, volume = 0.7, mapTeam }: {
  team: string; number: number; driver?: DriverProfile | null; onChange: (t: string) => void; onNext: () => void; onBack: () => void; mapTeam?: (id: string) => Team;
  audio?: AudioContext | null; volume?: number;
}) {
  const T = (id: string) => (mapTeam ? mapTeam(id) : teamById(id)); // carreira: equipes da categoria
  const t = T(team);
  const i = TEAMS.findIndex((x) => x.id === t.id);
  const [dir, setDir] = useState(0);
  const go = (d: number) => { setDir(d); onChange(TEAMS[(i + d + TEAMS.length) % TEAMS.length].id); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  // swipe / arrastar com o mouse
  const drag = useRef<{ x: number; y: number } | null>(null);
  const onDown = (e: RPE) => { drag.current = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: RPE) => {
    const d = drag.current; drag.current = null;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(e.clientY - d.y)) go(dx < 0 ? 1 : -1);
  };
  // carreira: o companheiro é o piloto da sua categoria nessa equipe (pode não ter foto: capacete)
  const cw = rosterWorld();
  const look = { color: t.color, accent: t.accent, number, sponsor: t.sponsor, model: t.id, body: mapTeam && cw ? bodyFor(cw.playerCat) : undefined };
  const wm = cw ? cw.drivers.filter((d) => d.cat === cw.playerCat && d.team === t.id).sort((a, b) => b.rating - a.rating)[0] : undefined;
  const mates = RIVALS.filter((r) => r.team === t.id);
  const lead = wm ? { id: wm.id, name: wm.name, number: wm.number, country: wm.country, photo: !!wm.photo, helmet: wm.helmet } : mates[0] ? { ...mates[0], country: DRIVER_COUNTRY[mates[0].id], photo: true } : undefined;
  const prev = T(TEAMS[(i - 1 + TEAMS.length) % TEAMS.length].id);
  const next = T(TEAMS[(i + 1) % TEAMS.length].id);
  const country = countryOf(driver?.nationality);
  const tone = readable(t);
  return (
    <Shell title="ESCOLHA SEU CARRO" step="1/3" onBack={onBack} className="carsel carsel2"
      action={<Next onClick={onNext} label="ESCOLHER" />}>
      <div className="cs2-room" aria-hidden style={{ ['--tc' as string]: tone }}><i className="cs2-ring" /><i className="cs2-floor" /></div>
      <div className="cs2-brand"><Logo size={30} sub={false} /><span>2027</span></div>
      <div key={t.id} className={`cs2-panels ${dir > 0 ? 'in-r' : dir < 0 ? 'in-l' : ''}`} style={{ ['--tc' as string]: tone }}>
        {([['MOTOR', t.stats.motor], ['AERODINÂMICA', t.stats.aero], ['FREIOS', t.stats.freio]] as const).map(([l, v]) => (
          <div key={l} className="cs2-panel"><span>{l}</span><b>{v}</b><Slash v={(v - 60) / 40} n={14} /></div>
        ))}
        <div className="cs2-panel mate">
          <span>COMPANHEIRO</span>
          {lead && <div className="cs2-mate">{lead.photo ? <img src={photoUrl(lead.id)} alt="" /> : <Helmet color={lead.helmet} accent={t.accent} number={lead.number} />}<div><Flag code={lead.country} /><b>{lead.name.split(' ').slice(-1)[0].toUpperCase()}</b><small>#{lead.number} · {COUNTRY_NAME[lead.country]}</small></div></div>}
        </div>
      </div>
      <button className="cs2-arrow l" onClick={() => go(-1)} aria-label={`Anterior: ${prev.name}`}><ChevronLeft size={26} /></button>
      <button className="cs2-arrow r" onClick={() => go(1)} aria-label={`Próximo: ${next.name}`}><ChevronRight size={26} /></button>
      {/* o 3D fica fora do bloco animado: o canvas não é recriado a cada troca */}
      <div className="cs-stage cs2-stage" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }}>
        <CardStage look={look} dir={dir} audio={audio} volume={volume} />
      </div>
      <div className="cs2-bottom">
        <div className="cs2-me">
          <Flag code={country} className="big" />
          <div><b>{(driver?.name ?? 'Novo Piloto').toUpperCase()}</b><small>{COUNTRY_NAME[country] ?? 'Brasil'} · #{number}</small></div>
        </div>
        <div key={t.id} className="cs2-team" style={{ ['--tc' as string]: tone }}>
          <div className="cs2-teamlogo">{t.logo ? <img src={t.logo} alt="" draggable={false} /> : t.id === 'fc' ? <V8Mark size={30} /> : <img src={`./brands/${t.sponsor}.png`} alt="" className={t.logoTone === 'dark' ? 'white' : t.logoTone} draggable={false} />}</div>
          <div><b>{t.name} <em>{t.id === 'fc' && !t.logo ? 'FORMULA V8' : t.tag}</em></b><small>{t.model}{t.id === 'fc' && !t.logo ? ' · CARRO OFICIAL' : ''}</small></div>
        </div>
      </div>
      <div className="cs-dots cs2-dots">
        {TEAMS.map((x, k) => <button key={x.id} className={x.id === t.id ? 'on' : ''} style={{ background: readable(x) }} onClick={() => go(k - i)} aria-label={x.name} />)}
        <span>{i + 1}/{TEAMS.length}</span>
      </div>
    </Shell>
  );
}

function CardStage({ look, dir, audio, volume }: { look: CarLook; dir: number; audio: AudioContext | null; volume: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const scene = useRef<ShowroomScene | null>(null);
  const init = useRef(look);
  const first = useRef(true);
  const cur = useRef({ look, audio, volume });
  cur.current = { look, audio, volume };
  useEffect(() => {
    let alive = true;
    void import('../game/ShowroomScene').then(({ ShowroomScene: S }) => {
      if (!alive || !ref.current) return;
      const sc = new S(ref.current, init.current, { view: 'card' });
      // o carro entra pela lateral roncando com o motor da própria equipe
      sc.onEnter = (d) => { const c = cur.current; playRevIn(c.audio, c.look.model ?? 'fc', d, 0.75 * c.volume + 0.15); };
      scene.current = sc;
    });
    return () => { alive = false; stopRevIn(); scene.current?.dispose(); scene.current = null; };
  }, []);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    scene.current?.setLook(look, dir);
  }, [look.color, look.accent, look.number, look.sponsor]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="stage3d" ref={ref} />;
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
    createdAt: driver?.createdAt ?? new Date().toISOString(), photo: driver?.photo,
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
        <small className="team-line" style={{ color: readable(team) }}>{team.name} {team.tag}</small>
      </div>
    </Shell>
  );
}

// --------------------------------------------------------------------- acerto
const TYRES: { id: TyreCompound; label: string; color: string }[] = [
  { id: 'soft', label: 'MACIO', color: '#ff2a2a' }, { id: 'mid', label: 'MÉDIO', color: '#ffd400' }, { id: 'hard', label: 'DURO', color: '#f4f4f2' },
  { id: 'inter', label: 'INTER', color: '#1fbf6b' }, { id: 'wet', label: 'CHUVA', color: '#2a7de1' },
];

const TYRE_NOTE: Record<TyreCompound, string> = {
  soft: 'O mais rápido no seco. Cai de rendimento na 3ª volta de corrida.',
  mid: 'Equilíbrio entre ritmo e duração. Aguenta até a 4ª volta.',
  hard: 'O que mais dura (cansa na 4ª volta). Precisa de giro para esquentar.',
  inter: 'Pista úmida ou secando. Drena pouca água.',
  wet: 'Chuva forte. Tira muita água, mas morre no seco.',
};

/** Pneu de lado (flanco com a faixa do composto e a roda), desenhado em SVG. */
function TyreArt({ color, letter }: { color: string; letter: string }) {
  return (
    <svg viewBox="0 0 120 120" className="tyre-art" aria-hidden>
      <circle cx="60" cy="60" r="57" fill="#0c0d10" />
      
      <circle cx="60" cy="60" r="48" fill="#17191d" />
      <circle cx="60" cy="60" r="42" fill="none" stroke={color} strokeWidth="5" />
      <path id={`arc-${letter}`} d="M60 60 m-51 0 a51 51 0 1 1 102 0 a51 51 0 1 1 -102 0" fill="none" />
      <text fontSize="8" fontWeight="800" fill={color} fontFamily="Archivo, sans-serif" letterSpacing="2">
        <textPath href={`#arc-${letter}`} startOffset="6%">FORMULA V8</textPath>
      </text>
      <text fontSize="8" fontWeight="800" fill={color} fontFamily="Archivo, sans-serif" letterSpacing="2">
        <textPath href={`#arc-${letter}`} startOffset="56%">{letter}</textPath>
      </text>
      <circle cx="60" cy="60" r="31" fill="url(#rim)" />
      <defs><radialGradient id="rim"><stop offset="0" stopColor="#5b616b" /><stop offset=".7" stopColor="#2a2e35" /><stop offset="1" stopColor="#14161a" /></radialGradient></defs>
      {Array.from({ length: 10 }, (_, k) => {
        const an = (k / 10) * Math.PI * 2;
        return <line key={k} x1={60 + Math.cos(an) * 9} y1={60 + Math.sin(an) * 9} x2={60 + Math.cos(an) * 29} y2={60 + Math.sin(an) * 29} stroke="#0b0c0f" strokeWidth="3.2" />;
      })}
      <circle cx="60" cy="60" r="8" fill="#0b0c0f" stroke={color} strokeWidth="1.5" />
    </svg>
  );
}

const TYRE_CODE: Record<TyreCompound, string> = { soft: 'V3', mid: 'V2', hard: 'V1', inter: 'IN', wet: 'CH' };

/**
 * Pôster da escolha de pneu: marca do jogo, nome da etapa, o traçado em 3D com o ponto neon e os
 * compostos grandes embaixo (código, nome e o pneu). Só a informação do pneu escolhido.
 */
function TyreBoard({ event, night, opts, sel, onSel, mark }: { event: RaceEvent; night: boolean; opts: typeof TYRES; sel: TyreCompound; onSel: (t: TyreCompound) => void; mark?: (t: TyreCompound) => string | null }) {
  const c = COMPOUNDS[sel];
  const year = (event.date.match(/\d{4}/) ?? ['2027'])[0];
  const country = CIRCUIT_COUNTRY_CODE[event.layout];
  return (
    <div className="tb">
      <header className="tb-head">
        <Logo size={34} sub={false} />
        <div className="tb-title"><span>{event.name.toUpperCase()} {year}</span><h2>{event.place.toUpperCase()}</h2></div>
        {country && <span className="tb-country"><Flag code={country} />{COUNTRY_NAME[country]?.toUpperCase()}</span>}
      </header>
      <div className="tb-track"><Track3D layout={event.layout} night={night} /></div>
      <section className="tb-comp">
        <h3>COMPOSTOS <small>PNEUS <b>VR GRIP</b></small></h3>
        <div className="tb-row" role="radiogroup" aria-label="Pneu">
          {opts.map((t) => {
            const m = mark?.(t.id);
            return (
              <button key={t.id} role="radio" aria-checked={sel === t.id} className={`tb-tyre ${sel === t.id ? 'on' : ''}`} style={{ ['--c' as string]: t.color }} onClick={() => onSel(t.id)}>
                <span className="tb-code"><b>{TYRE_CODE[t.id]}</b><small>{t.label}</small></span>
                <TyreArt color={t.color} letter={t.label} />
                {m && <em className="tb-mark">{m}</em>}
              </button>
            );
          })}
        </div>
        <div className="tb-info" style={{ ['--c' as string]: c.color }}>
          <p>{TYRE_NOTE[sel]}</p>
          <div className="tb-meters">
            <Slash label="ADERÊNCIA" v={(c.grip - 0.8) / 0.25} n={16} />
            <Slash label="DURAÇÃO" v={0.6 / c.wear} n={16} />
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * Antes da sessão: largar com o pneu usado no fim da classificação ou trocar por outro composto.
 */
export function StartTyreScreen({ kind, quali, current, wet, event, night, onPick, onBack }: { kind: string; quali: TyreCompound | null; current: TyreCompound; wet: boolean; event: RaceEvent; night: boolean; onPick: (t: TyreCompound) => void; onBack: () => void }) {
  const opts = TYRES.filter((t) => (wet ? t.id === 'inter' || t.id === 'wet' : t.id !== 'inter' && t.id !== 'wet'));
  const first = quali && opts.some((o) => o.id === quali) ? quali : opts.some((o) => o.id === current) ? current : opts[0].id;
  const [sel, setSel] = useState<TyreCompound>(first);
  return (
    <Shell title={kind === 'race' ? 'PNEU DA LARGADA' : kind === 'quali' ? 'PNEU DA CLASSIFICAÇÃO' : 'PNEU DO TREINO'} step={kind === 'race' ? 'CORRIDA' : kind === 'quali' ? 'CLASSIFICAÇÃO' : 'TREINO'} onBack={onBack} className="tyrepick" action={<Next onClick={() => onPick(sel)} label={kind === 'race' ? 'LARGAR' : 'IR PARA A PISTA'} />}>
      <TyreBoard event={event} night={night} opts={opts} sel={sel} onSel={setSel} mark={(t) => (quali === t ? 'DA CLASSIFICAÇÃO' : null)} />
    </Shell>
  );
}

export function SetupScreen({ setup, onChange, onNext, onBack, event, night }: { setup: CarSetup; onChange: (s: CarSetup) => void; onNext: () => void; onBack: () => void; event: RaceEvent; night: boolean }) {
  const [fine, setFine] = useState(false);
  const slider = (key: 'frontWing' | 'rearWing' | 'brakeBias', label: string, left: string, right: string) => (
    <div className="slider">
      <div className="slider-top"><b>{label}</b><span>{Math.round(setup[key] * 100)}</span></div>
      <input type="range" min={key === 'brakeBias' ? 0.4 : 0} max={key === 'brakeBias' ? 0.7 : 1} step={0.01} value={setup[key]}
        onChange={(e) => onChange({ ...setup, [key]: Number(e.target.value) })} aria-label={label} />
      <div className="slider-ends"><small>{left}</small><small>{right}</small></div>
    </div>
  );
  const pick = (d: number) => { const i = TYRES.findIndex((t) => t.id === setup.tyre); onChange({ ...setup, tyre: TYRES[(i + d + TYRES.length) % TYRES.length].id }); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') pick(-1); if (e.key === 'ArrowRight') pick(1); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  return (
    <Shell title="ESCOLHA OS PNEUS" step="3/3" onBack={onBack} className="tyrepick" action={<Next onClick={onNext} label="PRONTO" />}>
      <TyreBoard event={event} night={night} opts={TYRES} sel={setup.tyre} onSel={(t) => onChange({ ...setup, tyre: t })} />
      <div className="tb-fine">
        <section className={`fine ${fine ? 'open' : ''}`}>
          <button className="fine-head" onClick={() => setFine((f) => !f)} aria-expanded={fine}>
            AJUSTE FINO <small>asas e freio</small> <ChevronRight size={16} className="chev" />
          </button>
          {fine && (
            <div className="fine-body">
              {slider('frontWing', 'ASA DIANTEIRA', 'Reta', 'Curva')}
              {slider('rearWing', 'ASA TRASEIRA', 'Reta', 'Curva')}
              {slider('brakeBias', 'BALANÇO DE FREIO', 'Traseira', 'Dianteira')}
              <button className="btn-ghost" onClick={() => onChange({ ...setup, frontWing: 0.5, rearWing: 0.5, brakeBias: 0.56 })}>PADRÃO</button>
            </div>
          )}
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
  useEffect(() => { prefetchSky(event.layout, wet, night); }, [event.layout, wet, night]);
  return (
    <Shell title={mode === 'champ' ? `ETAPA ${event.round}` : mode === 'quick' ? 'CORRIDA RÁPIDA' : mode === 'quali' ? 'CLASSIFICAÇÃO' : 'TREINO LIVRE'} onBack={onBack}
      className={`round ${night ? 'night' : ''}`} action={<Next onClick={onStart} label="LARGAR" />}>
      <div className="round-bgphoto" style={{ backgroundImage: `url(${circuitPhoto(event.layout)})` }} aria-hidden />
      <div className="round-card">
        <div className="round-row">
          {onChangeEvent && <button className="arrow-s" onClick={() => onChangeEvent(-1)} aria-label="Anterior"><ChevronLeft /></button>}
          <div className="round-banner"><CircuitBanner index={event.round - 1} event={event} compact /><p>{event.place} · {event.short}</p></div>
          {onChangeEvent && <button className="arrow-s" onClick={() => onChangeEvent(1)} aria-label="Próximo"><ChevronRight /></button>}
        </div>
        <Track3D layout={event.layout} night={night} />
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
/** Pista em 3D vista de cima com o ponto neon dando a volta (tela da etapa). */
export function Track3D({ layout, night }: { layout: LayoutId; night: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true; let prev: { dispose: () => void } | null = null;
    void import('../game/TrackPreview').then(({ TrackPreview }) => {
      if (!alive || !ref.current) return;
      prev = new TrackPreview(ref.current, layout, night);
    });
    return () => { alive = false; prev?.dispose(); };
  }, [layout, night]);
  const pts = LAYOUTS[layout];
  let len = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; len += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return (
    <div className="track3d">
      <div className="track3d-canvas" ref={ref} />
      <span>{(len / 1000).toFixed(2).replace('.', ',')} km</span>
    </div>
  );
}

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
          <rect x={-Math.max(w, h) / 120} y={-Math.max(w, h) / 30} width={Math.max(w, h) / 60} height={Math.max(w, h) / 15} fill="#ff3a12" />
          <path d={`M ${Math.max(w, h) / 22} 0 l ${-Math.max(w, h) / 40} ${-Math.max(w, h) / 50} v ${Math.max(w, h) / 25} z`} fill="#ff3a12" />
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
  useEffect(() => { document.querySelector('.res tr.me')?.scrollIntoView({ block: 'center' }); }, []);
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
                  <td><i style={{ background: readable(team) }} /></td>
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

