import { useEffect, useMemo, useRef, useState } from 'react';
import { Star, Timer, X, Flag, RotateCcw, Settings as Gear } from 'lucide-react';
import type { ShowroomScene } from '../game/ShowroomScene';
import type { SessionConfig, SessionKind, SessionResult } from '../game/RaceScene';
import { formatLap } from '../game/format';
import { unlockAudio } from '../game/audio/EngineAudio';
import { loadSettings, saveSettings, type Settings } from '../settings';
import { clearCareer, loadBestLap, loadCareer, saveBestLap, saveCareer } from '../career/localSave';
import { CATEGORY_LABEL, CATEGORY_NAME, type DriverProfile, type RacingCategory } from '../career/types';
import { SEASON } from '../career/calendar';
import { CATEGORY_ORDER } from '../career/progression';
import { TEAMS, DIFFICULTY_OFFSET, botPace, codeOf, rivalsFor, teamById } from '../career/teams';
import { Logo, V8Mark } from './Brand';
import { applyRace, loadChamp, loadSetup, loadTeam, saveChamp, saveSetup, saveTeam, type Championship } from '../career/weekend';
import { SettingsPanel } from './SettingsPanel';
import { setMusicAllowed } from './MusicPlayer';
import { RaceView, type IntroCard } from './RaceView';
import { CarSelect, DriverSelect, ModesScreen, ResultsScreen, RoundIntro, SetupScreen, TrackMap, type Mode } from './Flow';

type Step = 'menu' | 'modes' | 'car' | 'driver' | 'setup' | 'intro' | 'session' | 'results';
type Modal = null | 'driver' | 'calendar' | 'settings';

const COLORS = ['#c8102e', '#0b2a6f', '#f4f4f2', '#ff7a00', '#0f8f6f', '#141414'];
const PARTNERS = ['falume', 'v8', 'million', 'hallschool', 'clubedoroi'];
const PARTNER_NAMES: Record<string, string> = { falume: 'Falume', v8: 'V8', million: 'E-commerce Million', hallschool: 'Hall School', clubedoroi: 'Clube do RØI' };
const RACE_LAPS = 5; // corrida de 5 voltas = GP de 71 (pneu e combustível na escala 14,2×)
const QUALI_TIME = 180;

export default function App() {
  const [step, setStep] = useState<Step>('menu');
  const [modal, setModal] = useState<Modal>(null);
  useEffect(() => setMusicAllowed(step !== 'session'), [step]); // na pista, só motores
  const [driver, setDriver] = useState<DriverProfile | null>(() => loadCareer()?.driver ?? null);
  const [bestLap, setBestLap] = useState<number | null>(() => loadBestLap());
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const [mode, setMode] = useState<Mode>('quick');
  const [team, setTeamState] = useState(() => loadTeam());
  const [setup, setSetupState] = useState(() => loadSetup());
  const [champ, setChamp] = useState<Championship | null>(() => loadChamp());
  const [quickEvent, setQuickEvent] = useState(0);
  const [quickNight, setQuickNight] = useState(false);
  const [quickWet, setQuickWet] = useState(false);
  const [kind, setKind] = useState<SessionKind>('race');
  const [grid, setGrid] = useState<string[]>([]);
  const [quali, setQuali] = useState<SessionResult | null>(null);
  const [result, setResult] = useState<SessionResult | null>(null);
  const [runKey, setRunKey] = useState(0);
  const updateSettings = (s: Settings) => { setSettings(s); saveSettings(s); };
  const setTeam = (t: string) => { setTeamState(t); saveTeam(t); };
  const setSetup = (s: typeof setup) => { setSetupState(s); saveSetup(s); };

  const teamObj = teamById(team);
  const look = useMemo(() => ({ color: teamObj.color, accent: teamObj.accent, number: driver?.number ?? 27, sponsor: teamObj.sponsor, model: teamObj.id }), [teamObj, driver]);
  const eventIdx = mode === 'champ' ? Math.min(champ?.round ?? 0, SEASON.length - 1) : quickEvent;
  const event = SEASON[eventIdx];
  const nextRound = Math.min(champ?.round ?? 0, SEASON.length - 1);
  const night = mode === 'champ' ? event.night : quickNight;
  const wet = mode === 'champ' ? event.layout === 'lago' : quickWet; // Lago Frio: chuva no fim de semana

  useEffect(() => {
    if (step !== 'menu' || modal) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) play(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function play() {
    if (settings.sound && !audio) setAudio(unlockAudio());
    setStep('modes');
  }

  const opponents = () => rivalsFor(team).map((r) => {
    const t = teamById(r.team);
    return { id: r.id, code: r.code, look: { color: t.color, accent: t.accent, number: r.number, sponsor: t.sponsor, model: t.id }, pace: botPace(r, settings.difficulty), spread: t.spread, teamGap: t.gap, driverGap: r.gap, difficulty: DIFFICULTY_OFFSET[settings.difficulty], team: TEAMS.findIndex((x) => x.id === t.id) };
  });

  function quickGrid(): string[] {
    const ops = opponents().sort((a, b) => b.pace - a.pace + (Math.random() - 0.5) * 0.02).map((o) => o.id);
    ops.splice(Math.floor(ops.length / 2), 0, 'player'); // larga no meio do grid
    return ops;
  }

  /** Campeonato é da equipe escolhida: trocar de equipe ou abandonar uma sessão no meio recomeça do zero. */
  function resetChamp() { saveChamp(null); setChamp(null); }

  function startWeekend() {
    setQuali(null); setResult(null);
    if (mode === 'practice') setKind('practice');
    else if (mode === 'quick') { setKind('race'); setGrid(quickGrid()); }
    else setKind('quali');
    setRunKey((k) => k + 1);
    setStep('session');
  }

  function onFinish(r: SessionResult) {
    setResult(r);
    if (r.kind === 'quali') { setQuali(r); setGrid(r.rows.map((x) => x.id)); }
    if (r.kind === 'race' && mode === 'champ') {
      const base = champ ?? { team, round: 0, points: {} };
      const next = applyRace({ ...base, team }, r.rows.map((x) => ({ id: x.id, finished: x.time !== null })));
      setChamp(next); saveChamp(next);
    }
    setStep('results');
  }

  function afterResults() {
    if (result?.kind === 'quali') { setKind('race'); setRunKey((k) => k + 1); setStep('session'); return; }
    if (mode === 'champ' && champ && champ.round >= SEASON.length) { saveChamp(null); setChamp(null); setStep('menu'); return; }
    setStep('intro');
  }

  const session: SessionConfig = {
    kind, layout: event.layout, night, wet, laps: RACE_LAPS, duration: QUALI_TIME, grid, opponents: kind === 'practice' ? [] : opponents(),
    setup, brakeArrows: settings.brakeArrows, gravity: settings.gravity, playerCode: codeOf(driver?.name ?? 'Você'), playerTeam: TEAMS.findIndex((x) => x.id === teamObj.id), playerPitTime: 2.55 + 0.85 * Math.min(1, teamObj.gap / 4.1),
  };

  const introCard: IntroCard | null = kind === 'race' ? {
    position: grid.indexOf('player') + 1, name: driver?.name ?? 'Você', team: `${teamObj.name} ${teamObj.tag}`,
    time: quali ? formatLap(quali.rows.find((x) => x.id === 'player')?.time ?? null) : '—', color: teamObj.color, number: driver?.number ?? 27,
  } : null;

  if (step === 'modes') return <ModesScreen champ={champ} onBack={() => setStep('menu')} onPick={(m) => { if (m === 'champ' && champ && champ.round >= SEASON.length) { saveChamp(null); setChamp(null); } else if (m === 'champ' && champ) setTeamState(champ.team); setMode(m); setStep('car'); }} />;
  if (step === 'car') return <CarSelect team={team} number={driver?.number ?? 27} driver={driver} onChange={setTeam} onBack={() => setStep('modes')} onNext={() => { if (mode === 'champ' && champ && team !== champ.team) resetChamp(); setStep('driver'); }} audio={settings.sound ? audio : null} volume={settings.volume} />;
  if (step === 'driver') return <DriverSelect driver={driver} team={teamObj} onBack={() => setStep('car')} onSave={(d) => { saveCareer(d); setDriver(d); setStep('setup'); }} />;
  if (step === 'setup') return <SetupScreen setup={setup} onChange={setSetup} onBack={() => setStep('driver')} onNext={() => setStep('intro')} />;
  if (step === 'intro') {
    return (
      <RoundIntro event={event} mode={mode} night={night} wet={wet} onWet={mode === 'champ' ? undefined : setQuickWet} onBack={() => setStep('setup')} onStart={startWeekend}
        nextKind={mode === 'practice' ? 'practice' : mode === 'quick' ? 'race' : 'quali'}
        onChangeEvent={mode === 'champ' ? undefined : (d) => setQuickEvent((i) => (i + d + SEASON.length) % SEASON.length)}
        onNight={mode === 'champ' ? undefined : setQuickNight} />
    );
  }
  if (step === 'session') {
    return (
      <RaceView key={runKey} session={session} look={look} bestLap={bestLap} intro={introCard} title={event.place.toUpperCase()}
        onBest={(t) => { setBestLap(t); saveBestLap(t); }} onExit={() => { if (mode === 'champ') resetChamp(); setStep('menu'); }} onFinish={onFinish}
        onRestart={() => setRunKey((k) => k + 1)} settings={settings} onSettings={updateSettings} audio={settings.sound ? audio : null} />
    );
  }
  if (step === 'results' && result) {
    const seasonOver = mode === 'champ' && (champ?.round ?? 0) >= SEASON.length && result.kind === 'race';
    return (
      <ResultsScreen result={result} driver={driver} playerTeam={teamObj} champ={mode === 'champ' ? champ : null} onMenu={() => setStep('menu')}
        onNext={afterResults}
        nextLabel={result.kind === 'quali' ? 'CORRIDA' : seasonOver ? 'FIM DA TEMPORADA' : mode === 'champ' ? 'PRÓXIMA ETAPA' : 'CORRER DE NOVO'} />
    );
  }

  return (
    <div className="stage">
      <div className="slash slash-a" /><div className="slash slash-b" />
      <main className="site">
        <header className="topbar">
          <Logo size={30} />
          <div className="series">
            {CATEGORY_ORDER.slice().reverse().map((c) => (
              <span key={c} className={`series-${c} ${driver?.category === c ? 'on' : ''}`}>{c === 'F1' ? 'V8' : c}</span>
            ))}
          </div>
          <nav className="mainnav">
            <a onClick={play}>JOGAR</a><a onClick={() => setModal('driver')}>PILOTO</a><a onClick={() => setModal('calendar')}>CARREIRA</a><a onClick={() => setModal('settings')} aria-label="Ajustes"><Gear size={15} /></a>
          </nav>
        </header>

        <section className="hero">
          <div className="hero-ghost" aria-hidden>{teamObj.model.replace('-', '')}</div>
          <div className="hero-left">
            <span className="tag">TEMPORADA 2027 · {CATEGORY_LABEL[driver?.category ?? 'F4']}</span>
            <h1><span className="outline">FEITO PARA</span><b>Dominar</b></h1>
            <p className="sub">{CATEGORY_NAME[driver?.category ?? 'F4']}</p>
            <div className="ctas">
              <button className="btn-red btn-play" onClick={play} autoFocus>JOGAR</button>
              <button className="btn-live" onClick={() => setModal('driver')}><V8Mark size={14} /> PILOTO</button>
            </div>
            <dl className="hero-stats">
              <div><dt>22</dt><dd>CARROS</dd></div>
              <div><dt>11</dt><dd>EQUIPES</dd></div>
              <div><dt>{SEASON.length}</dt><dd>ETAPAS</dd></div>
              <div><dt>350</dt><dd>KM/H</dd></div>
            </dl>
          </div>

          <Showroom look={look} />

          <aside className="hero-right">
            <div className="team" style={{ ['--tc' as string]: teamObj.id === 'fc' ? teamObj.accent : teamObj.color }}><b>{teamObj.name}</b><span>{teamObj.id === 'fc' ? 'FORMULA V8' : teamObj.tag}</span></div>
            {driver ? (
              <>
                <button className="driver-card" onClick={() => setModal('driver')}>
                  <span className="big-num">{driver.number}</span>
                  <span className="who"><span><em>{driver.name.split(' ').slice(0, -1).join(' ')}</em> <b>{driver.name.split(' ').slice(-1)[0]}</b></span><small>Pontos {driver.points ?? 0}</small></span>
                  <Star size={14} className="star" />
                </button>
                <span className="chip">{CATEGORY_NAME[driver.category]}</span>
                <span className="chip"><Timer size={10} /> Melhor volta {formatLap(bestLap)}</span>
              </>
            ) : (
              <button className="driver-card empty" onClick={() => setModal('driver')}>
                <span className="big-num">+</span>
                <span className="who"><b>Criar piloto</b><small>Comece na F4</small></span>
              </button>
            )}
          </aside>
        </section>

        <section className="bcast">
          <article className="bc-card bc-next">
            <header><span className="bc-tag">PRÓXIMA ETAPA</span><span className="bc-round">R{String(SEASON[nextRound].round).padStart(2, '0')}</span></header>
            <div className="bc-next-body">
              <div className="bc-map"><TrackMap layout={SEASON[nextRound].layout} /></div>
              <div>
                <h3>{SEASON[nextRound].short.toUpperCase()}</h3>
                <p>{SEASON[nextRound].place}</p>
                <p className="dim">{SEASON[nextRound].date}</p>
              </div>
            </div>
          </article>
          <article className="bc-card bc-tower">
            <header><span className="bc-tag">GRID 2027</span><span className="bc-round">RITMO</span></header>
            <ol>
              {[...TEAMS].sort((x, y) => x.gap - y.gap).slice(0, 5).map((t, k) => (
                <li key={t.id} className={t.id === team ? 'me' : ''}><span className="p">{k + 1}</span><i style={{ background: t.id === 'fc' ? t.accent : t.color }} /><b>{t.name}</b><em>{k === 0 ? 'LÍDER' : `+${(t.gap * 0.9).toFixed(3)}`}</em></li>
              ))}
            </ol>
          </article>
          <article className="bc-card bc-car">
            <header><span className="bc-tag">SEU CARRO</span><span className="bc-round">{teamObj.model}</span></header>
            <div className="bc-gauges">
              {([['MOTOR', teamObj.stats.motor], ['AERO', teamObj.stats.aero], ['FREIO', teamObj.stats.freio]] as const).map(([l, v]) => (
                <div key={l} className="gauge" style={{ ['--v' as string]: v }}><b>{v}</b><small>{l}</small></div>
              ))}
            </div>
          </article>
        </section>

        <footer className="partners">
          <span className="partners-label">PATROCINADORES OFICIAIS</span>
          <div className="partners-row">
            {PARTNERS.map((p) => <span key={p} className="partner-logo"><img src={`./brands/${p}.png`} alt={PARTNER_NAMES[p]} /></span>)}
          </div>
        </footer>
        <div className="hint"><kbd>ENTER</kbd> Jogar</div>
      </main>

      {modal === 'driver' && (
        <DriverModal driver={driver} onClose={() => setModal(null)}
          onSave={(d) => { saveCareer(d); setDriver(d); setModal(null); }}
          onReset={() => { clearCareer(); setDriver(null); setBestLap(null); setModal(null); }} />
      )}
      {modal === 'calendar' && <CalendarModal onClose={() => setModal(null)} driver={driver} />}
      {modal === 'settings' && <SettingsModal settings={settings} onChange={updateSettings} onClose={() => setModal(null)} />}
    </div>
  );
}

function Showroom({ look }: { look: { color: string; number: number } }) {
  const ref = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ShowroomScene | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  useEffect(() => {
    let alive = true;
    void import('../game/ShowroomScene').then(({ ShowroomScene: Scene }) => {
      if (!alive || !ref.current) return;
      sceneRef.current = new Scene(ref.current, lookRef.current);
    });
    return () => { alive = false; sceneRef.current?.dispose(); sceneRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { sceneRef.current?.setLook(look); }, [look]);
  return <div className="showroom" ref={ref} />;
}

function DriverModal({ driver, onClose, onSave, onReset }: {
  driver: DriverProfile | null; onClose: () => void; onSave: (d: DriverProfile) => void; onReset: () => void;
}) {
  const [name, setName] = useState(driver?.name ?? 'Novo Piloto');
  const nationality = driver?.nationality ?? 'Brasil';
  const [number, setNumber] = useState(driver?.number ?? 27);
  const [color, setColor] = useState(driver?.color ?? COLORS[0]);
  const category: RacingCategory = driver?.category ?? 'F4';

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => {
        e.preventDefault();
        onSave({
          name: name.trim() || 'Novo Piloto', nationality: nationality.trim() || 'Brasil', number: Math.min(99, Math.max(1, number || 1)),
          category, color, reputation: driver?.reputation ?? 10, points: driver?.points ?? 0, createdAt: driver?.createdAt ?? new Date().toISOString(),
        });
      }}>
        <div className="modal-head"><span className="tag">PILOTO</span><button type="button" className="icon" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
        <h2>Piloto</h2>
        <label>Nome<input autoFocus value={name} maxLength={28} onChange={(e) => setName(e.target.value)} /></label>
        <label>Número<input type="number" min={1} max={99} value={number} onChange={(e) => setNumber(Number(e.target.value))} /></label>
        <span className="lbl">Cor</span>
        <div className="swatches">
          {COLORS.map((c) => <button type="button" key={c} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Cor ${c}`} />)}
        </div>
        <button className="btn-red wide" type="submit"><Flag size={14} /> {driver ? 'SALVAR' : 'PRONTO'}</button>
        {driver && <button type="button" className="btn-ghost wide" onClick={onReset}><RotateCcw size={13} /> NOVA CARREIRA</button>}
      </form>
    </div>
  );
}

function CalendarModal({ onClose, driver }: { onClose: () => void; driver: DriverProfile | null }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal cal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><span className="tag">TEMPORADA 2027</span><button className="icon" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
        <h2>Carreira {driver ? CATEGORY_LABEL[driver.category] : 'F4'}</h2>
        <ol>
          {SEASON.map((e) => (
            <li key={e.round}><span className="rd">{String(e.round).padStart(2, '0')}</span><span><b>{e.short}</b><small>{e.date}</small></span></li>
          ))}
        </ol>
        <p className="note">Top 3 = sobe de categoria</p>
      </div>
    </div>
  );
}



function SettingsModal({ settings, onChange, onClose }: { settings: Settings; onChange: (s: Settings) => void; onClose: () => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Ajustes</h2><button className="icon" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
        <SettingsPanel settings={settings} onChange={onChange} />
      </div>
    </div>
  );
}

