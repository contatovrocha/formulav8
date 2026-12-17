import { Slash } from './Slash';
import { useEffect, useMemo, useRef, useState } from 'react';
import { V8Mark } from './Brand';
import { Gamepad2, Pause, RotateCcw, Video, Flag, Radio } from 'lucide-react';
import type { RaceScene, CameraMode, Telemetry, SessionConfig, SessionResult } from '../game/RaceScene';
import type { CarLook } from '../game/CarModel';
import { formatLap, formatSector } from '../game/format';
import { touchInput } from '../game/InputController';

const TYRE_NAMES: Record<string, string> = { soft: 'MACIO', mid: 'MÉDIO', hard: 'DURO', inter: 'INTER', wet: 'CHUVA' };
const TYRE_LETTER: Record<string, string> = { soft: 'S', mid: 'M', hard: 'H', inter: 'I', wet: 'W' };
import { recordLap } from '../career/localSave';
import type { Settings } from '../settings';
import { setHapticsEnabled } from '../game/haptics';
import { SettingsPanel } from './SettingsPanel';
import { TouchWheel } from './TouchWheel';
import { RefOverlay } from './RefOverlay';
import { askConfirm, type ConfirmAsk } from './Confirm';

function sectorClass(t: number | null | undefined, best: number | null | undefined): string {
  if (t === null || t === undefined) return '';
  if (best === null || best === undefined || t <= best + 1e-6) return 'purple';
  return t - best < 0.25 ? 'green' : 'yellow';
}

const clock = (s: number | null) => {
  if (s === null) return '--:--';
  const m = Math.floor(s / 60); const r = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
};

export interface IntroCard { position: number; name: string; team: string; time: string; color: string; number: number }

const mobileDevice = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || window.innerWidth < 900;

export function RaceView({ session, look, bestLap, onBest, onExit, onFinish, onRestart, champ = false, settings, onSettings, audio, intro, title }: {
  session: SessionConfig; look: CarLook; bestLap: number | null; onBest: (t: number) => void; onExit: () => void;
  onFinish: (r: SessionResult) => void; onRestart: () => void; champ?: boolean; settings: Settings; onSettings: (s: Settings) => void;
  audio: AudioContext | null; intro: IntroCard | null; title: string;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const raceRef = useRef<RaceScene | null>(null);
  const toMenu = useRef(false);
  const [camera, setCamera] = useState<CameraMode>('onboard');
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [map, setMap] = useState<[number, number][]>([]);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [steerMode, setSteerMode] = useState<'wheel' | 'tilt'>('wheel');
  const [flash, setFlash] = useState<{ text: string; ok: boolean } | null>(null);
  const cams: CameraMode[] = ['onboard', 'tcam', 'chase', 'tv', 'cockpit'];
  const camRef = useRef(camera);
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const onSettingsRef = useRef(onSettings); onSettingsRef.current = onSettings;
  camRef.current = camera;
  const bestRef = useRef(bestLap);
  const [touch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  const [showHelp, setShowHelp] = useState(!touch);
  useEffect(() => { if (tel?.phase === 'racing' && (tel?.speed ?? 0) > 80) setShowHelp(false); }, [tel?.phase, tel?.speed]);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 2600); return () => clearTimeout(t); }, [flash]);

  useEffect(() => {
    let alive = true;
    // carroceria do Blender carregada antes de montar a cena (cai no procedural se falhar)
    // se algo falhar (ou travar) no carregamento, mostra o motivo em vez de ficar no "carregando" para sempre
    const slow = setTimeout(() => { if (alive && !raceRef.current) setLoadError('O carregamento está demorando mais que o normal.'); }, 60000);
    // barra de progresso de verdade: arquivos (até 40%), montagem da pista (45%), rivais/shaders (até 100%)
    let done = 0;
    const step = <T,>(pr: Promise<T>): Promise<T> => pr.then((v) => { done++; if (alive) setProgress(0.4 * done / 5); return v; });
    void Promise.all([step(import('../game/RaceScene')), step(import('../game/evoGlb').then((m) => m.preloadEvo([...new Set([look.body ?? look.model, ...session.opponents.map((o) => o.look.body ?? o.look.model)].filter((x): x is string => !!x))], mobileDevice() ? [look.body ?? look.model].filter((x): x is string => !!x) : undefined))), step(import('../game/Scenery').then((m) => m.loadProps())), step(import('../game/people').then((m) => m.loadPeople())), step(import('../game/humans').then((m) => m.loadHumans()))]).then(async ([{ RaceScene: Scene }]) => {
      if (!alive || !mountRef.current) return;
      await new Promise((r) => requestAnimationFrame(r));
      if (!alive || !mountRef.current) return;
      const game = new Scene(mountRef.current, {
        look, bestLap, session, quality: settings.quality, audio, volume: settings.volume, title,
        onTelemetry: setTel,
        onLap: (e) => {
          setFlash({ text: e.valid ? formatLap(e.lapTime) : 'VOLTA INVÁLIDA', ok: e.valid });
          if (e.valid) recordLap(e.lapTime);
          if (e.valid && (bestRef.current === null || e.lapTime < bestRef.current)) { bestRef.current = e.lapTime; onBest(e.lapTime); }
        },
        onToggleCamera: () => setCamera(cams[(cams.indexOf(camRef.current) + 1) % cams.length]),
        onPause: () => setPaused((p) => !p),
        onBrakeAssist: (on) => onSettingsRef.current({ ...settingsRef.current, brakeAssist: on }),
        // MENU no fim: o resultado é gravado igual (onFinish) e depois volta ao menu em vez de seguir
        onFinish: (r) => { onFinish(r); if (toMenu.current) onExit(); },
      });
      game.setCameraMode(camRef.current);
      raceRef.current = game;
      setMap(game.minimap());
      setProgress(0.45);
      await game.ready((k) => { if (alive) setProgress(0.45 + 0.55 * k); });
      if (!alive) return;
      setLoading(false);
      setLoadError(null);
    }).catch((e: unknown) => {
      console.error('falha ao montar a corrida', e);
      if (alive) setLoadError(e instanceof Error ? e.message : String(e));
    }).finally(() => clearTimeout(slow));
    return () => { alive = false; clearTimeout(slow); raceRef.current?.dispose(); raceRef.current = null; Object.assign(touchInput, { throttle: 0, brake: 0, steering: 0, analog: false }); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { raceRef.current?.setCameraMode(camera); }, [camera]);
  useEffect(() => { raceRef.current?.setPaused(paused); }, [paused]);
  useEffect(() => { raceRef.current?.setBrakeAssist(settings.brakeAssist !== false); }, [settings.brakeAssist]);
  // trocou de aba/app: pausa (senão o motor fica gritando no fundo e o carro anda sozinho ao voltar)
  useEffect(() => { const v = () => { if (document.hidden && raceRef.current) setPaused(true); }; document.addEventListener('visibilitychange', v); return () => document.removeEventListener('visibilitychange', v); }, []);
  useEffect(() => { setHapticsEnabled(settings.vibration); }, [settings.vibration]);
  useEffect(() => { raceRef.current?.setVolume(settings.sound ? settings.volume : 0); }, [settings.sound, settings.volume]);

  const bounds = useMemo(() => {
    const xs = map.map((p) => p[0]); const zs = map.map((p) => p[1]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  }, [map]);
  const toMap = (x: number, z: number) => {
    const w = bounds.maxX - bounds.minX; const h = bounds.maxZ - bounds.minZ; const s = 110 / Math.max(w, h);
    return [80 - (w * s) / 2 + (bounds.maxX - x) * s, 80 - (h * s) / 2 + (bounds.maxZ - z) * s];
  };
  const path = map.length ? map.map((p, i) => `${i ? 'L' : 'M'}${toMap(p[0], p[1]).map((v) => v.toFixed(1)).join(',')}`).join('') + 'Z' : '';
  const dot = tel ? toMap(tel.x, tel.z) : [0, 0];
  const leds = 15;
  const prestart = tel && (tel.phase === 'grid' || tel.phase === 'lights');
  const cine = !!tel?.post && tel.post !== 'flag';
  const inIntro = tel?.phase === 'intro' || cine;
  const kind = session.kind;
  const sessionName = kind === 'quali' ? 'classificação' : 'corrida';
  /** No campeonato, o que muda a trajetória pede confirmação (clique sem querer não apaga nada). */
  const guard = (run: () => void, ask: ConfirmAsk) => { if (!champ) { run(); return; } void askConfirm(ask).then((y) => { if (y) run(); }); };
  const next = () => { if (raceRef.current && !raceRef.current.advance() && kind === 'practice') onExit(); };
  /** fim da sessão → menu: encerra (o resultado conta e fica salvo) e vai ao menu */
  const toMenuNow = () => { toMenu.current = true; const g = raceRef.current; if (g && kind !== 'practice') g.endSession(); else onExit(); };

  const hold = (key: 'throttle' | 'brake', v: number) => ({
    onPointerDown: (e: React.PointerEvent) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); touchInput[key] = v; },
    onPointerUp: () => { touchInput[key] = 0; }, onPointerCancel: () => { touchInput[key] = 0; }, onPointerLeave: () => { touchInput[key] = 0; },
  });


  return (
    <div className={`race ${inIntro ? 'is-intro' : ''}`}>
      <div className="race-canvas" ref={mountRef} onClick={() => raceRef.current?.skipIntro()} />
      <RefOverlay />
      {loading && <div className="loading"><V8Mark size={64} /><i />{loadError
        ? <div className="load-error"><b>Não foi possível abrir a corrida</b><p>{loadError}</p><div><button onClick={() => location.reload()}>TENTAR DE NOVO</button><button onClick={onExit}>VOLTAR</button></div></div>
        : <><small>CARREGANDO</small><b className="load-bar"><b style={{ width: `${Math.round(progress * 100)}%` }} /></b></>}</div>}

      {!inIntro && (
        <>
          <div className="hud-left">
            <svg className="minimap" viewBox="0 0 160 160">
              <circle cx="80" cy="80" r="78" className="mm-bg" />
              <path d={path} />
              {tel?.cars.map((c, i) => { const p = toMap(c.x, c.z); return <circle key={i} cx={p[0]} cy={p[1]} r="3.4" style={{ fill: c.color }} className="mm-bot" />; })}
              <circle cx={dot[0]} cy={dot[1]} r="5" className="mm-me" />
            </svg>
            {kind !== 'practice' && tel && (
              <div className="tower">
                <div className="tower-head">
                  {kind === 'race' ? <><b>VOLTA {tel.lap}/{tel.totalLaps}</b><span>CORRIDA</span></> : <><b>{tel.flag ? '🏁 ÚLTIMA' : clock(tel.timeLeft)}</b><span>CLASSIFICAÇÃO</span></>}
                </div>
                <ol>
                  {tel.tower.map((r, i) => (
                    <li key={r.id} className={r.isPlayer ? 'me' : ''}>
                      <span className="pos">{i + 1}</span><i style={{ background: r.color }} /><span className="code">{r.code}{kind === 'race' && r.tyre && <b className={`tw-tyre ${r.tyre}`} title={`${r.stops ?? 0} parada(s)`}>{TYRE_LETTER[r.tyre]}{(r.stops ?? 0) > 0 && <sup>{r.stops}</sup>}</b>}</span>
                      <span className="gap">{kind === 'race'
                        ? (r.inPit ? <em className="tw-box">BOX</em> : i === 0 ? (r.finished ? '🏁' : 'LÍDER') : r.gap === null ? '' : `+${r.gap.toFixed(1)}`)
                        : (r.out ? 'OUT LAP' : i === 0 ? formatLap(r.best) : `+${(r.gap ?? 0).toFixed(3)}`)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>

          <div className="hud-right">
            <div className="race-actions">
              <button className="hud-btn" onClick={() => setCamera(cams[(cams.indexOf(camera) + 1) % cams.length])} aria-label="Câmera"><Video size={18} /></button>
              <button className="hud-btn" onClick={() => setPaused(true)} aria-label="Pausar"><Pause size={18} /></button>
              {touch && <button className="hud-btn" onClick={() => raceRef.current?.recover()} aria-label="Voltar à pista"><RotateCcw size={18} /></button>}
            </div>
            <div className={`lapbox ${tel && !tel.lapValid ? 'invalid' : ''}`}>
              <span className="tag">{kind === 'race' && tel?.position ? `P${tel.position}` : `VOLTA ${tel?.lap ?? 1}`}</span>
              <b>{formatLap(tel?.lapTime ?? null)}</b>
              <div className="sectors">
                {[0, 1, 2].map((i) => <span key={i} className={sectorClass(tel?.sectors[i], tel?.bestSectors[i])}>{formatSector(tel?.sectors[i])}</span>)}
              </div>
              <small className="best">MELHOR {formatLap(tel?.bestLap ?? (kind === 'practice' ? bestLap : null))}</small>
            </div>
          </div>
        </>
      )}

      {tel?.phase === 'intro' && intro && (
        <div className="intro-card">
          <span className="ic-pos">{intro.position}</span>
          <div className="ic-body" style={{ borderColor: intro.color }}>
            <b>{intro.name}</b>
            <span>{intro.team}</span>
            <small>{intro.time}</small>
          </div>
          <em className="ic-skip">{touch ? 'Toque' : 'Clique ou ENTER'} para pular</em>
          <div className="ic-title">GRID DE LARGADA · {title}</div>
        </div>
      )}

      {prestart && (
        <div className="lights">{[0, 1, 2, 3, 4].map((i) => <i key={i} className={(tel?.lightsOn ?? 0) > i ? 'on' : ''} />)}</div>
      )}
      {tel?.post === 'flag' && <div className="flash ok big"><Flag size={22} /> {kind === 'race' ? 'BANDEIRADA' : 'FIM DA SESSÃO'}</div>}
      {cine && tel?.postLabel && <div className={`post-label ${tel.post}`}>{tel.post === 'replay' && <i className="rec" />}{tel.postLabel}</div>}
      {tel?.post === 'podium' && tel.podium && (
        <div className="podium-names">{[1, 0, 2].map((i) => tel.podium![i] && (
          <div key={i} className={`pn p${i + 1} ${tel.podium![i].isPlayer ? 'me' : ''}`}><b>{i + 1}</b><i style={{ background: tel.podium![i].color }} /><span>{tel.podium![i].code}</span></div>
        ))}</div>
      )}
      {tel?.post && !paused && <div className="post-actions"><button className="btn-ghost" onClick={toMenuNow}>MENU</button><button className="btn-red" onClick={next}>CONTINUAR ›</button></div>}
      {tel?.jumpStart && tel.lap <= 1 && tel.phase !== 'finished' && <div className="offtrack">LARGADA QUEIMADA</div>}
      {tel?.offTrack && !tel.jumpStart && tel.phase !== 'finished' && <div className="offtrack">FORA DA PISTA{touch && (tel.speed ?? 0) < 15 && <button className="offtrack-btn" onClick={() => raceRef.current?.recover()}><RotateCcw size={13} /> VOLTAR À PISTA</button>}</div>}
      {tel?.tyres && !inIntro && (
        <div className="tyre-hud" title="Pneus: temperatura e desgaste">
          <span className="tyre-cmp" style={{ color: tel.tyres.color }}>{tel.tyres.label}</span>
          <div className="tyre-grid">
            {tel.tyres.wheels.map((w, i) => (
              <div key={i} className={`tyre-cell${w.slide ? ' slide' : ''}`} style={{ background: w.win < -0.35 ? '#2a6fd6' : w.win > 0.6 ? '#e2352b' : w.win > 0.3 ? '#e8a11c' : '#2fb36a' }}>
                <b>{Math.round(w.t)}°</b><i>{Math.round((1 - w.wear) * 100)}%</i>
              </div>
            ))}
          </div>
          {tel.fuel && (
            <button className={`fuel-hud${tel.fuel.limp ? ' limp' : tel.fuel.forecast < 0.01 ? ' short' : ''}`} title="Combustível: toque ou tecla M troca o modo" onClick={() => raceRef.current?.cycleFuelMode()}>
              <span className="fuel-row"><b>COMB</b><em>{Math.round(tel.fuel.pct * 100)}%</em></span>
              <span className="fuel-bar"><i style={{ width: `${Math.max(0, Math.min(100, tel.fuel.pct * 100))}%` }} /></span>
              <span className="fuel-mode">{tel.fuel.limp ? 'LIMP' : tel.fuel.mode}</span>
            </button>
          )}
          {tel.parts && (
            <div className="parts-hud" title="Integridade: asa dianteira, suspensão, assoalho, unidade de potência">
              {([['ASA', tel.parts.wing], ['SUSP', tel.parts.susp], ['ASSO', tel.parts.floor], ['MOTOR', tel.parts.pu]] as [string, number][]).map(([k, v]) => (
                <span key={k} className="part-row"><b>{k}</b><span className="fuel-bar"><i style={{ width: `${Math.round(v * 100)}%`, background: v > 0.6 ? '#2fb36a' : v > 0.3 ? '#e8a11c' : '#e2352b' }} /></span></span>
              ))}
            </div>
          )}
          {tel.pit && tel.phase === 'racing' && !tel.pit.auto && (
            <button className={`pit-btn${tel.pit.req ? ' on' : ''}`} title="Pedir pit stop nesta volta (tecla B; N cancela)" onClick={() => raceRef.current?.togglePit()}>
              {tel.pit.req ? 'BOX ✓' : 'BOX'}{tel.pit.stops > 0 && <small>{tel.pit.stops}×</small>}
            </button>
          )}
        </div>
      )}
      {tel?.pit && (tel.pit.req || tel.pit.stage === 'in') && !inIntro && (
        <div className="pit-panel">
          <b>{tel.pit.req ? 'BOX NESTA VOLTA' : 'PNEU NO BOX'}</b>
          {tel.pit.req && <button className="pit-tyre" onClick={() => raceRef.current?.cancelPit()}>CANCELAR{!touch && <kbd>N</kbd>}</button>}
          <div className="pit-tyres">
            {tel.pit.options.map((c, i) => (
              <button key={c} className={`pit-tyre ${c}${tel.pit!.to === c ? ' sel' : ''}`} onClick={() => raceRef.current?.choosePitTyre(c)}>
                <i />{TYRE_NAMES[c]}{!touch && <kbd>{i + 1}</kbd>}
              </button>
            ))}
          </div>
        </div>
      )}
      {tel?.pit?.msg && !inIntro && <div className={`pit-msg${tel.pit.msg.startsWith('CONTROLE ATIVO') ? ' go' : tel.pit.msg.startsWith('PREPARE') ? ' warn' : ''}`}>{tel.pit.msg}{tel.pit.service !== null && <em>{tel.pit.service.toFixed(1)} s</em>}</div>}
      {(tel?.aero ?? 0) > 0.5 && !inIntro && <div className="aero-tag">MODO RETA · ASAS ABERTAS</div>}
      {tel?.assistToggle != null && !inIntro ? <div className={`assist-toggle ${tel.assistToggle ? 'on' : 'off'}`}>AUXÍLIO DE FRENAGEM {tel.assistToggle ? 'LIGADO' : 'DESLIGADO'} <small>tecla F</small></div>
        : tel?.assist && !inIntro && <div className="assist-tag">AUXÍLIO DE FREIO</div>}
      {(tel?.slipstream ?? 0) > 0.15 && !inIntro && <div className="slip-tag" style={{ opacity: 0.5 + 0.5 * (tel?.slipstream ?? 0) }}>VÁCUO</div>}
      {tel?.radio && !inIntro && <div className="radio-msg"><Radio size={14} /><b>RÁDIO</b><span>{tel.radio}</span></div>}
      {flash && tel?.phase !== 'finished' && <div className={`flash ${flash.ok ? 'ok' : 'bad'}`}>{flash.text}</div>}

      {/* na visão do piloto o volante já mostra velocidade, marcha e rpm (o HUD tampava a tela dele) */}
      {!inIntro && camera !== 'cockpit' && (
        <div className="race-bottom">
          <div className="speedo">
            <div className="leds">{Array.from({ length: leds }, (_, i) => <i key={i} className={(tel?.rpmFrac ?? 0) * leds > i ? (i < 5 ? 'g' : i < 10 ? 'r' : 'b') : ''} />)}</div>
            <div className="speed-row"><b>{Math.round(tel?.speed ?? 0)}</b><span>KM/H</span><strong>{tel?.gear ?? 'N'}</strong></div>
            <div className="pedal-meters">
              <Slash label="ACELERAÇÃO" v={tel?.throttle ?? 0} n={20} />
              <Slash label="FREIO" v={tel?.brake ?? 0} n={20} color="#ff2a55" tip={false} />
            </div>
          </div>
        </div>
      )}

      {touch && !inIntro && (
        <div className={`touch steer-${steerMode}`}>
          <TouchWheel onMode={setSteerMode} />
          <div className="t-pedals">
            <button className="t-brake" {...hold('brake', 1)} aria-label="Freio" />
            <button className="t-gas" {...hold('throttle', 1)} aria-label="Acelerador" />
          </div>
        </div>
      )}

      {showHelp && !paused && !inIntro && (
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
            <button className="btn-ghost wide" onClick={() => guard(onRestart, { title: 'Reiniciar a sessão?', ok: 'REINICIAR', text: `Tudo o que você fez nesta ${sessionName} é perdido e ela recomeça do início. O campeonato continua salvo.` })}><RotateCcw size={13} /> REINICIAR</button>
            {kind === 'practice' && (
              <button className="btn-ghost wide" onClick={() => { setPaused(false); raceRef.current?.finishPractice(); }}><Flag size={13} /> ENCERRAR TREINO</button>
            )}
            {kind !== 'practice' && (
              <button className="btn-ghost wide" onClick={() => guard(() => { setPaused(false); raceRef.current?.endSession(); }, kind === 'quali'
                ? { title: 'Encerrar a classificação?', ok: 'ENCERRAR', text: 'Seu melhor tempo até agora define sua posição no grid e o resto da sessão é simulado. Isso vale para o campeonato.' }
                : { title: 'Simular até o fim?', ok: 'SIMULAR', text: 'O resto da corrida é simulado sem você pilotar e o resultado conta pontos no campeonato. Não dá para voltar.' })}>
                <Flag size={13} /> {kind === 'quali' ? 'ENCERRAR CLASSIFICAÇÃO' : 'SIMULAR ATÉ O FIM'}
              </button>
            )}
            <SettingsPanel settings={settings} onChange={onSettings} />
            <button className="btn-ghost wide" onClick={() => guard(onExit, { title: 'Sair para o menu?', ok: 'SAIR', text: `Esta ${sessionName} não termina e não conta. Seu campeonato continua salvo na mesma etapa, e você volta dela depois.` })}>MENU PRINCIPAL</button>
          </div>
        </div>
      )}
    </div>
  );
}
