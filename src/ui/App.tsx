import { useEffect, useMemo, useRef, useState } from 'react';
import { Gamepad2, Star, Timer, X, Flag, RotateCcw, Pause, Settings as Gear, Volume2, VolumeX } from 'lucide-react';
import type { RaceScene, CameraMode, Telemetry } from '../game/RaceScene';
import type { ShowroomScene } from '../game/ShowroomScene';
import { formatLap, formatSector } from '../game/format';
import { unlockAudio } from '../game/audio/EngineAudio';
import { loadSettings, saveSettings, type Settings } from '../settings';
import { clearCareer, loadBestLap, loadCareer, recordLap, saveBestLap, saveCareer } from '../career/localSave';
import { CATEGORY_LABEL, CATEGORY_NAME, type DriverProfile, type RacingCategory } from '../career/types';
import { SEASON } from '../career/calendar';
import { CATEGORY_ORDER } from '../career/progression';

type Screen = 'menu' | 'race';
type Modal = null | 'driver' | 'calendar' | 'settings';

const COLORS = ['#c8102e', '#0b2a6f', '#f4f4f2', '#ff7a00', '#0f8f6f', '#141414'];
const TEAM = 'VANTOR';
const PARTNERS = [
  { n: 'ORBITA', c: '#ffffff', b: '#0d0f12' }, { n: 'KESTREL', c: '#0d1a3a', b: '#e9eef5' }, { n: 'NOVA', c: '#ffd400', b: '#c8102e' },
  { n: 'AURUM', c: '#141414', b: '#f2b705' }, { n: 'VELTA', c: '#ffffff', b: '#1a3d8f' }, { n: 'CINDER', c: '#e8eaed', b: '#2a2d33' },
  { n: 'HALCYON', c: '#0a3d2e', b: '#d9efe6' }, { n: 'STRATA', c: '#ffffff', b: '#4d4f55' },
];

export default function App() {
  const [screen, setScreen] = useState<Screen>('menu');
  const [modal, setModal] = useState<Modal>(null);
  const [driver, setDriver] = useState<DriverProfile | null>(() => loadCareer()?.driver ?? null);
  const [bestLap, setBestLap] = useState<number | null>(() => loadBestLap());
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const updateSettings = (s: Settings) => { setSettings(s); saveSettings(s); };

  const look = useMemo(() => ({ color: driver?.color ?? COLORS[0], number: driver?.number ?? 27 }), [driver]);

  useEffect(() => {
    if (screen !== 'menu' || modal) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) startRace(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function startRace() {
    if (!driver) { setModal('driver'); return; }
    if (settings.sound) setAudio(unlockAudio());
    setScreen('race');
  }

  return screen === 'race' && driver ? (
    <RaceView driver={driver} bestLap={bestLap} onBest={(t) => { setBestLap(t); saveBestLap(t); }} onExit={() => setScreen('menu')} look={look}
      settings={settings} onSettings={updateSettings} audio={settings.sound ? audio : null} />
  ) : (
    <div className="stage">
      <div className="slash slash-a" /><div className="slash slash-b" />
      <main className="site">
        <div className="strip">
          <span className="strip-logo">FC</span>
          <nav><a className="tv"><b>FC</b> TV</a></nav>
        </div>
        <header className="mainbar">
          <div className="series">
            {CATEGORY_ORDER.slice().reverse().map((c) => (
              <span key={c} className={`series-${c} ${driver?.category === c ? 'on' : ''}`}>{c === 'F1' ? 'FC' : c}</span>
            ))}
          </div>
          <nav className="mainnav">
            <a onClick={startRace}>JOGAR</a><a onClick={() => setModal('driver')}>PILOTO</a><a onClick={() => setModal('calendar')}>CARREIRA</a><a onClick={() => setModal('settings')} aria-label="Ajustes"><Gear size={15} /></a>
          </nav>
        </header>

        <section className="hero">
          <div className="hero-left">
            <span className="tag">TEMPORADA 2027</span>
            <h1><span className="outline">FEITO PARA</span><b>Dominar</b></h1>
            <p className="sub">{CATEGORY_NAME[driver?.category ?? 'F4']}</p>
            <div className="ctas">
              <button className="btn-red btn-play" onClick={startRace} autoFocus>JOGAR</button>
              <button className="btn-live" onClick={() => setModal('driver')}><i>FC</i> PILOTO</button>
            </div>
            <article className="news">
              <p className="date">PRÓXIMA ETAPA</p>
              <h3>{SEASON[0].short.toUpperCase()}</h3>
              <p>{SEASON[0].date}</p>
            </article>
          </div>

          <Showroom look={look} />

          <aside className="hero-right">
            <div className="team"><b>{TEAM}</b><span>RACING</span></div>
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
                <span className="big-num">?</span>
                <span className="who"><b>Criar piloto</b><small>F4</small></span>
                <Star size={14} className="star" />
              </button>
            )}
          </aside>
        </section>

        <div className="hint"><kbd>ENTER</kbd> Jogar</div>
        <footer className="partners">
          {PARTNERS.map((p) => <span key={p.n} style={{ color: p.c, background: p.b }}>{p.n}</span>)}
        </footer>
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

function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  return (
    <div className="settings">
      <span className="lbl">Gráficos</span>
      <div className="seg">
        {(['leve', 'alta'] as const).map((q) => (
          <button type="button" key={q} className={settings.quality === q ? 'on' : ''} onClick={() => onChange({ ...settings, quality: q })}>{q === 'leve' ? 'LEVE' : 'ALTA'}</button>
        ))}
      </div>
      <span className="lbl">Som</span>
      <div className="vol">
        <button type="button" className="icon" onClick={() => onChange({ ...settings, sound: !settings.sound })} aria-label="Som">
          {settings.sound ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
        <input type="range" min={0} max={1} step={0.05} value={settings.volume} disabled={!settings.sound}
          onChange={(e) => onChange({ ...settings, volume: Number(e.target.value) })} aria-label="Volume" />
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

function sectorClass(t: number | null | undefined, best: number | null | undefined): string {
  if (t === null || t === undefined) return '';
  if (best === null || best === undefined || t <= best + 1e-6) return 'purple';
  return t - best < 0.25 ? 'green' : 'yellow';
}

function RaceView({ driver, bestLap, onBest, onExit, look, settings, onSettings, audio }: {
  driver: DriverProfile; bestLap: number | null; onBest: (t: number) => void; onExit: () => void; look: { color: string; number: number };
  settings: Settings; onSettings: (s: Settings) => void; audio: AudioContext | null;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const raceRef = useRef<RaceScene | null>(null);
  const [camera, setCamera] = useState<CameraMode>('chase');
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [map, setMap] = useState<[number, number][]>([]);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState<{ text: string; ok: boolean } | null>(null);
  const cams: CameraMode[] = ['chase', 'tv', 'cockpit'];
  const camRef = useRef(camera);
  camRef.current = camera;
  const bestRef = useRef(bestLap);
  const [showHelp, setShowHelp] = useState(true);
  useEffect(() => { if (tel?.phase === 'racing' && (tel?.speed ?? 0) > 80) setShowHelp(false); }, [tel?.phase, tel?.speed]);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 2600); return () => clearTimeout(t); }, [flash]);

  useEffect(() => {
    let alive = true;
    void import('../game/RaceScene').then(({ RaceScene: Scene }) => {
      if (!alive || !mountRef.current) return;
      const game = new Scene(mountRef.current, {
        look, bestLap, quality: settings.quality, audio, volume: settings.volume,
        onTelemetry: setTel,
        onLap: (e) => {
          setFlash({ text: e.valid ? formatLap(e.lapTime) : 'VOLTA INVÁLIDA', ok: e.valid });
          if (e.valid) recordLap(e.lapTime);
          if (e.valid && (bestRef.current === null || e.lapTime < bestRef.current)) { bestRef.current = e.lapTime; onBest(e.lapTime); }
        },
        onToggleCamera: () => setCamera(cams[(cams.indexOf(camRef.current) + 1) % cams.length]),
        onPause: () => setPaused((p) => !p),
      });
      game.setCameraMode(camRef.current);
      raceRef.current = game;
      setMap(game.minimap());
      setLoading(false);
    });
    return () => { alive = false; raceRef.current?.dispose(); raceRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { raceRef.current?.setCameraMode(camera); }, [camera]);
  useEffect(() => { raceRef.current?.setPaused(paused); }, [paused]);
  useEffect(() => { raceRef.current?.setVolume(settings.sound ? settings.volume : 0); }, [settings.sound, settings.volume]);

  const bounds = useMemo(() => {
    const xs = map.map((p) => p[0]); const zs = map.map((p) => p[1]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  }, [map]);
  const toMap = (x: number, z: number) => {
    const w = bounds.maxX - bounds.minX; const h = bounds.maxZ - bounds.minZ; const s = 150 / Math.max(w, h);
    return [10 + (bounds.maxX - x) * s, 10 + (bounds.maxZ - z) * s];
  };
  const path = map.length ? map.map((p, i) => `${i ? 'L' : 'M'}${toMap(p[0], p[1]).map((v) => v.toFixed(1)).join(',')}`).join('') + 'Z' : '';
  const dot = tel ? toMap(tel.x, tel.z) : [0, 0];
  const leds = 15;
  const prestart = tel && tel.phase !== 'racing';

  return (
    <div className="race">
      <div className="race-canvas" ref={mountRef} />
      {loading && <div className="loading"><span className="series-F1">FC</span><i /></div>}
      <div className="race-top">
        <div className={`lapbox ${tel && !tel.lapValid ? 'invalid' : ''}`}>
          <span className="tag">VOLTA {tel?.lap ?? 1}</span>
          <b>{formatLap(tel?.lapTime ?? null)}</b>
          <div className="sectors">
            {[0, 1, 2].map((i) => <span key={i} className={sectorClass(tel?.sectors[i], tel?.bestSectors[i])}>{formatSector(tel?.sectors[i])}</span>)}
          </div>
          <small className="best">MELHOR {formatLap(tel?.bestLap ?? bestLap)}</small>
        </div>
        <div className="race-actions">
          <div className="camsw">
            {cams.map((c) => <button key={c} className={camera === c ? 'on' : ''} onClick={() => setCamera(c)}>{c === 'chase' ? 'ATRÁS' : c === 'tv' ? 'TV' : 'COCKPIT'}</button>)}
          </div>
          <button className="btn-ghost" onClick={() => setPaused(true)} aria-label="Pausar"><Pause size={14} /></button>
        </div>
      </div>

      {prestart && (
        <div className="lights">{[0, 1, 2, 3, 4].map((i) => <i key={i} className={(tel?.lightsOn ?? 0) > i ? 'on' : ''} />)}</div>
      )}
      {tel?.jumpStart && tel.lap <= 1 && <div className="offtrack">LARGADA QUEIMADA</div>}
      {tel?.offTrack && !tel.jumpStart && <div className="offtrack">FORA DA PISTA</div>}
      {flash && <div className={`flash ${flash.ok ? 'ok' : 'bad'}`}>{flash.text}</div>}

      <div className="race-bottom">
        <div className="driver-pill"><span>{driver.number}</span>{driver.name}</div>
        <div className="speedo">
          <div className="leds">{Array.from({ length: leds }, (_, i) => <i key={i} className={(tel?.rpmFrac ?? 0) * leds > i ? (i < 5 ? 'g' : i < 10 ? 'r' : 'b') : ''} />)}</div>
          <div className="speed-row"><b>{Math.round(tel?.speed ?? 0)}</b><span>KM/H</span><strong>{tel?.gear ?? 'N'}</strong></div>
        </div>
        <svg className="minimap" viewBox="0 0 170 170">
          <path d={path} />
          <circle cx={dot[0]} cy={dot[1]} r="5" />
        </svg>
      </div>

      {showHelp && !paused && (
        <div className="help">
          <div className="pad"><kbd className="w">W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></div>
          <div className="help-row"><span><kbd>C</kbd> câmera</span><span><kbd>R</kbd> voltar à pista</span><span><kbd>ESC</kbd> pausa</span><span><Gamepad2 size={16} /> controle</span></div>
          <b>{prestart ? 'Espere as luzes apagarem' : 'Acelere!'}</b>
        </div>
      )}

      {paused && (
        <div className="pause">
          <div className="pause-card">
            <h2>Pausa</h2>
            <button className="btn-red wide" onClick={() => setPaused(false)}>CONTINUAR</button>
            <button className="btn-ghost wide" onClick={() => { raceRef.current?.restart(); setPaused(false); setShowHelp(true); }}><RotateCcw size={13} /> REINICIAR</button>
            <SettingsPanel settings={settings} onChange={onSettings} />
            <button className="btn-ghost wide" onClick={onExit}>MENU PRINCIPAL</button>
          </div>
        </div>
      )}
    </div>
  );
}
