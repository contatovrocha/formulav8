import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Flag, RotateCcw } from 'lucide-react';
import type { ShowroomScene } from '../game/ShowroomScene';
import type { SessionConfig, SessionKind, SessionResult } from '../game/RaceScene';
import { formatLap } from '../game/format';
import { unlockAudio } from '../game/audio/EngineAudio';
import { loadSettings, saveSettings, type Settings } from '../settings';
import { clearCareer, loadBestLap, loadCareer, saveBestLap, saveCareer } from '../career/localSave';
import { CATEGORY_LABEL, type DriverProfile, type RacingCategory } from '../career/types';
import { SEASON } from '../career/calendar';
import { TEAMS, DIFFICULTY_OFFSET, botPace, codeOf, rivalsFor, teamById } from '../career/teams';
import { applyRace, keepStorage, loadChamp, loadSetup, loadTeam, saveChamp, saveSetup, saveTeam, type Championship } from '../career/weekend';
import { SettingsPanel } from './SettingsPanel';
import { cloudEnabled, signInGoogle, signOut, watchCloud, type CloudUser } from '../career/cloud';
import { Home } from './Home';
import { CarModal, CircuitsModal, GridModal, PeopleModal, SeriesModal, SponsorModal, StatModal } from './Info';
import { setMusicAllowed } from './MusicPlayer';
import { RaceView, type IntroCard } from './RaceView';
import { ResultsScreen2 } from './Results';
import { CarSelect, DriverSelect, ModesScreen, RoundIntro, SetupScreen, type Mode } from './Flow';

type Step = 'menu' | 'modes' | 'car' | 'driver' | 'setup' | 'intro' | 'session' | 'results';
type Modal = null | 'driver' | 'calendar' | 'settings';
type Info = null | { k: 'people'; tab: 'drivers' | 'teams' } | { k: 'circuits'; focus: number | null } | { k: 'grid' } | { k: 'sponsor'; id: string } | { k: 'car' } | { k: 'series' } | { k: 'speed' };

const COLORS = ['#c8102e', '#0b2a6f', '#f4f4f2', '#ff7a00', '#0f8f6f', '#141414'];
const RACE_LAPS = 5; // corrida de 5 voltas = GP de 71 (pneu e combustível na escala 14,2×)
const QUALI_TIME = 180;

export default function App() {
  const [step, setStep] = useState<Step>('menu');
  const [modal, setModal] = useState<Modal>(null);
  const [info, setInfo] = useState<Info>(null);
  useEffect(() => setMusicAllowed(step !== 'session'), [step]); // na pista, só motores
  const [driver, setDriver] = useState<DriverProfile | null>(() => loadCareer()?.driver ?? null);
  const [bestLap, setBestLap] = useState<number | null>(() => loadBestLap());
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const [mode, setMode] = useState<Mode>('quick');
  const [team, setTeamState] = useState(() => loadTeam());
  const [setup, setSetupState] = useState(() => loadSetup());
  const [champ, setChamp] = useState<Championship | null>(() => loadChamp());
  useEffect(() => { keepStorage(); }, []);
  // login com Google (opcional): o save do navegador vai junto para a nuvem e volta em qualquer aparelho
  const [user, setUser] = useState<CloudUser | null>(null);
  useEffect(() => watchCloud(setUser, () => {
    setDriver(loadCareer()?.driver ?? null); setChamp(loadChamp()); setTeamState(loadTeam()); setSetupState(loadSetup()); setBestLap(loadBestLap());
  }), []);
  const [quickEvent, setQuickEvent] = useState(0);
  const [quickNight, setQuickNight] = useState(false);
  const [quickWet, setQuickWet] = useState(false);
  const [kind, setKind] = useState<SessionKind>('race');
  const [grid, setGrid] = useState<string[]>([]);
  const [quali, setQuali] = useState<SessionResult | null>(null);
  const [result, setResult] = useState<SessionResult | null>(null);
  const [runKey, setRunKey] = useState(0);
  // prévia das telas de fim de sessão sem correr: ?previa=classificacao | ?previa=corrida
  useEffect(() => {
    const pv = new URLSearchParams(location.search).get('previa');
    if (pv !== 'classificacao' && pv !== 'corrida') return;
    const ids = [...rivalsFor(team).map((r) => r.id)];
    ids.splice(4, 0, 'player');
    let t = 81.2;
    const rows = ids.map((id, k) => { const time = k === ids.length - 1 && pv === 'corrida' ? null : (t += 0.05 + Math.random() * 0.35); return { id, time, gap: time === null ? null : time - 81.25, laps: 5, best: time }; });
    if (pv === 'corrida') rows.forEach((r) => { if (r.time !== null) { r.time *= 5; r.gap = r.gap! * 9; } });
    setResult({ kind: pv === 'corrida' ? 'race' : 'quali', rows });
    setStep('results');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
    if (step !== 'menu' || modal || info) return;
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

  /** Campeonato é da equipe escolhida: só trocar de equipe (confirmado) recomeça do zero. Sair no meio de uma sessão mantém tudo. */
  function resetChamp() { saveChamp(null); setChamp(null); }
  /** Classificação da etapa atual do campeonato que já foi feita (fica salva no navegador). */
  const champQuali = mode === 'champ' && champ?.quali && champ.quali.round === champ.round ? champ.quali.result : null;

  function startWeekend() {
    setResult(null);
    if (champQuali) { setQuali(champQuali); setGrid(champQuali.rows.map((x) => x.id)); setKind('race'); setRunKey((k) => k + 1); setStep('session'); return; }
    setQuali(null);
    if (mode === 'practice') setKind('practice');
    else if (mode === 'quick') { setKind('race'); setGrid(quickGrid()); }
    else setKind('quali');
    setRunKey((k) => k + 1);
    setStep('session');
  }

  function onFinish(r: SessionResult) {
    setResult(r);
    if (r.kind === 'quali') {
      setQuali(r); setGrid(r.rows.map((x) => x.id));
      if (mode === 'champ') { // grava na hora: voltar ao menu ou fechar o site não perde a classificação
        const base = champ ?? { team, round: 0, points: {} };
        const next = { ...base, team, quali: { round: base.round, result: r } };
        setChamp(next); saveChamp(next);
      }
    }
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

  if (step === 'modes') return <ModesScreen champ={champ} onBack={() => setStep('menu')} onPick={(m) => { if (m === 'champ' && champ && champ.round >= SEASON.length) { saveChamp(null); setChamp(null); } else if (m === 'champ' && champ) { setTeamState(champ.team); setMode(m); setStep('intro'); return; } setMode(m); setStep('car'); }} />;
  if (step === 'car') return <CarSelect team={team} number={driver?.number ?? 27} driver={driver} onChange={setTeam} onBack={() => setStep('modes')} onNext={() => {
      if (mode === 'champ' && champ && team !== champ.team) {
        if (!window.confirm(`Trocar de equipe recomeça o campeonato (você está na etapa ${Math.min(champ.round + 1, SEASON.length)}). Continuar?`)) { setTeam(champ.team); return; }
        resetChamp();
      }
      setStep('driver'); }} audio={settings.sound ? audio : null} volume={settings.volume} />;
  if (step === 'driver') return <DriverSelect driver={driver} team={teamObj} onBack={() => setStep('car')} onSave={(d) => { saveCareer(d); setDriver(d); setStep('setup'); }} />;
  if (step === 'setup') return <SetupScreen setup={setup} onChange={setSetup} onBack={() => setStep('driver')} onNext={() => setStep('intro')} />;
  if (step === 'intro') {
    return (
      <RoundIntro event={event} mode={mode} night={night} wet={wet} onWet={mode === 'champ' ? undefined : setQuickWet} onBack={() => setStep('setup')} onStart={startWeekend}
        nextKind={mode === 'practice' ? 'practice' : mode === 'quick' || champQuali ? 'race' : 'quali'}
        onChangeEvent={mode === 'champ' ? undefined : (d) => setQuickEvent((i) => (i + d + SEASON.length) % SEASON.length)}
        onNight={mode === 'champ' ? undefined : setQuickNight} />
    );
  }
  if (step === 'session') {
    return (
      <RaceView key={runKey} session={session} look={look} bestLap={bestLap} intro={introCard} title={event.place.toUpperCase()}
        onBest={(t) => { setBestLap(t); saveBestLap(t); }} onExit={() => setStep('menu')} onFinish={onFinish}
        onRestart={() => setRunKey((k) => k + 1)} settings={settings} onSettings={updateSettings} audio={settings.sound ? audio : null} />
    );
  }
  if (step === 'results' && result) {
    const seasonOver = mode === 'champ' && (champ?.round ?? 0) >= SEASON.length && result.kind === 'race';
    return (
      <ResultsScreen2 result={result} driver={driver} playerTeam={teamObj} event={event} champ={mode === 'champ' ? champ : null} onMenu={() => setStep('menu')}
        onNext={afterResults}
        nextLabel={result.kind === 'quali' ? (mode === 'quali' ? 'CORRER DESSE GRID' : 'CORRIDA') : seasonOver ? 'FIM DA TEMPORADA' : mode === 'champ' ? 'PRÓXIMA ETAPA' : 'CORRER DE NOVO'} />
    );
  }

  return (
    <div className="stage stage-home">
      <Home driver={driver} team={teamObj} bestLap={bestLap} nextRound={nextRound}
        showroom={<Showroom look={look} view="card" onClick={() => setInfo({ k: 'car' })} />}
        onPlay={play} onDriver={() => setModal('driver')} onCareer={() => setModal('calendar')} onSettings={() => setModal('settings')} open={setInfo}
        account={cloudEnabled() ? { user, onLogin: () => void signInGoogle(), onLogout: () => void signOut() } : null} />

      {modal === 'driver' && (
        <DriverModal driver={driver} onClose={() => setModal(null)}
          onSave={(d) => { saveCareer(d); setDriver(d); setModal(null); }}
          onReset={() => { clearCareer(); setDriver(null); setBestLap(null); setModal(null); }} />
      )}
      {modal === 'calendar' && <CalendarModal onClose={() => setModal(null)} driver={driver} onOpen={(i) => { setModal(null); setInfo({ k: 'circuits', focus: i }); }} />}
      {info?.k === 'people' && <PeopleModal tab={info.tab} driver={driver} team={teamObj} onClose={() => setInfo(null)} />}
      {info?.k === 'circuits' && <CircuitsModal focus={info.focus} onClose={() => setInfo(null)} />}
      {info?.k === 'grid' && <GridModal team={team} onClose={() => setInfo(null)} />}
      {info?.k === 'sponsor' && <SponsorModal id={info.id} onClose={() => setInfo(null)} />}
      {info?.k === 'car' && <CarModal team={teamObj} onClose={() => setInfo(null)} onTeams={() => setInfo({ k: 'people', tab: 'teams' })} />}
      {info?.k === 'series' && <SeriesModal current={driver?.category ?? 'F4'} onClose={() => setInfo(null)} />}
      {info?.k === 'speed' && <StatModal kind="speed" onClose={() => setInfo(null)} onOpen={() => setInfo({ k: 'circuits', focus: null })} />}
      {modal === 'settings' && <SettingsModal settings={settings} onChange={updateSettings} onClose={() => setModal(null)} />}
    </div>
  );
}

function Showroom({ look, onClick, view = 'hero' }: { look: { color: string; number: number }; onClick?: () => void; view?: 'hero' | 'card' }) {
  const ref = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ShowroomScene | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  useEffect(() => {
    let alive = true;
    void import('../game/ShowroomScene').then(({ ShowroomScene: Scene }) => {
      if (!alive || !ref.current) return;
      sceneRef.current = new Scene(ref.current, lookRef.current, { view });
    });
    return () => { alive = false; sceneRef.current?.dispose(); sceneRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { sceneRef.current?.setLook(look); }, [look]);
  return <div className="showroom" ref={ref} onClick={onClick} role="button" aria-label="Ficha do carro" />;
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

function CalendarModal({ onClose, driver, onOpen }: { onClose: () => void; driver: DriverProfile | null; onOpen: (i: number) => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal cal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><span className="tag">TEMPORADA 2027</span><button className="icon" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
        <h2>Carreira {driver ? CATEGORY_LABEL[driver.category] : 'F4'}</h2>
        <ol>
          {SEASON.map((e) => (
            <li key={e.round} role="button" tabIndex={0} onClick={() => onOpen(e.round - 1)}><span className="rd">{String(e.round).padStart(2, '0')}</span><span><b>{e.short}</b><small>{e.date}</small></span></li>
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

