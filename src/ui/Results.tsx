/**
 * Fim de sessão:
 * - Classificação: pôster claro com "CLASSIFICAÇÃO" gigante, lista de carros com barra de tempo e o
 *   pole position em pé ao lado do carro (3D) embaixo.
 * - Corrida: pódio com os três primeiros em cartões (2º, 1º maior, 3º), a lista do 4º em diante com
 *   bandeira e logo da equipe, e a marca Formula V8 no rodapé.
 */
import { useEffect, useMemo, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Team } from '../career/teams';
import { personOf } from '../career/roster';
import type { RaceEvent } from '../career/calendar';
import type { DriverProfile } from '../career/types';
import type { SessionResult } from '../game/RaceScene';
import type { ShowroomScene } from '../game/ShowroomScene';
import { formatLap } from '../game/format';
import { standings, type Championship } from '../career/weekend';
import { bonusTag, scoreRace } from '../career/scoring';
import { Logo, V8Mark } from './Brand';
import { Helmet } from './Flow';
import { CIRCUIT_COUNTRY, DRIVER_COUNTRY, Flag, countryOf, photoUrl, teamTone } from './media';

interface Who { id: string; name: string; team: Team; country: string; number: number; me: boolean; photo?: boolean; helmet?: string }

export function who(id: string, driver: DriverProfile | null, playerTeam: Team): Who {
  if (id === 'player') return { id, name: driver?.name ?? 'Você', team: playerTeam, country: countryOf(driver?.nationality), number: driver?.number ?? 27, me: true };
  const p = personOf(id);
  return { id, name: p.name, team: p.team, country: p.country ?? DRIVER_COUNTRY[id] ?? 'br', number: p.number, me: false, photo: p.photo, helmet: p.helmet };
}

const last = (n: string) => n.trim().split(/\s+/).slice(-1)[0].toUpperCase();

/** Monoposto de perfil nas cores da equipe (ícone da lista). */
export function CarSide({ color, accent }: { color: string; accent: string }) {
  return (
    <svg viewBox="0 0 200 46" className="car-side" aria-hidden>
      <path d="M4 33h22l6-6h40l14-9h10l6-7h12l4 7 30 4 34 5c6 1 9 4 9 8v3H4z" fill={color} />
      <path d="M86 18h10l6-7h12l4 7-6 4H92z" fill="#0d0f13" />
      <path d="M40 29h60l20-7 52 6" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" />
      <path d="M2 12h20v4H6v15H2z" fill="#14161b" /><path d="M2 10h22v4H2z" fill={accent} />
      <path d="M176 34h22v5h-22z" fill="#14161b" />
      <circle cx="40" cy="34" r="10.5" fill="#0b0c0f" /><circle cx="40" cy="34" r="5" fill="#2b2f37" />
      <circle cx="158" cy="34" r="10.5" fill="#0b0c0f" /><circle cx="158" cy="34" r="5" fill="#2b2f37" />
    </svg>
  );
}

function TeamLogo({ team, tone = 'auto' }: { team: Team; tone?: 'auto' | 'white' }) {
  if (team.logo) return <img className="tlogo" src={team.logo} alt="" draggable={false} />;
  if (team.id === 'fc') return <V8Mark size={22} />;
  const cls = tone === 'white' || team.logoTone !== 'color' ? 'white' : '';
  return <img className={`tlogo ${cls}`} src={`./brands/${team.sponsor}.png`} alt="" draggable={false} />;
}

function Portrait({ w, driver }: { w: Who; driver: DriverProfile | null }) {
  if (w.me && driver?.photo) return <img src={driver.photo} alt={driver.name} draggable={false} />;
  if (w.me) return <span className="pd-helmet"><Helmet color={driver?.color ?? '#f4f4f2'} accent={w.team.color} number={w.number} /></span>;
  if (w.photo === false) return <span className="pd-helmet"><Helmet color={w.helmet ?? '#f4f4f2'} accent={w.team.accent} number={w.number} /></span>;
  return <img src={photoUrl(w.id)} alt={w.name} draggable={false} />;
}

function PoleCar({ look }: { look: { color: string; accent: string; number: number; sponsor?: Team['sponsor']; model: string } }) {
  const ref = useRef<HTMLDivElement>(null);
  const init = useRef(look);
  useEffect(() => {
    let alive = true; let sc: ShowroomScene | null = null;
    void import('../game/ShowroomScene').then(({ ShowroomScene: S }) => {
      if (!alive || !ref.current) return;
      sc = new S(ref.current, init.current, { view: 'card' });
    });
    return () => { alive = false; sc?.dispose(); };
  }, []);
  return <div className="pole-car" ref={ref} />;
}

// ------------------------------------------------------------------ classificação
export function QualiPoster({ result, driver, playerTeam, event }: { result: SessionResult; driver: DriverProfile | null; playerTeam: Team; event: RaceEvent }) {
  const rows = result.rows.map((r) => ({ ...r, w: who(r.id, driver, playerTeam) }));
  const pole = rows[0];
  const times = rows.map((r) => r.time).filter((t): t is number => t !== null);
  const best = Math.min(...times), worst = Math.max(...times, best + 0.001);
  const look = { color: pole.w.team.color, accent: pole.w.team.accent, number: pole.w.number, sponsor: pole.w.team.sponsor, model: pole.w.team.id };
  useEffect(() => { document.querySelector('.qp-list li.me')?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div className="qp">
      <header className="qp-title">
        <span>{event.short.toUpperCase()} · RESULTADO DA</span>
        <h2>CLASSIFICAÇÃO</h2>
      </header>
      <ol className="qp-list">
        {rows.map((r, i) => {
          const frac = r.time === null ? 0.18 : 1 - 0.62 * ((r.time - best) / (worst - best || 1));
          return (
            <li key={r.id} className={r.w.me ? 'me' : ''} style={{ ['--w' as string]: `${Math.round(frac * 100)}%`, ['--tc' as string]: teamTone(r.w.team)[0] }}>
              <CarSide color={r.w.team.color} accent={r.w.team.accent} />
              <span className="qp-bar">
                <span className="qp-pos">{i + 1}</span>
                <Flag code={r.w.country} />
                <b>{last(r.w.name)}</b>
                <small>{r.w.team.name}</small>
                <em>{r.time === null ? 'SEM TEMPO' : i === 0 ? formatLap(r.time) : `+${(r.gap ?? r.time - best).toFixed(3)}`}</em>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="qp-pole">
        <div className="qp-driver" style={{ ['--c1' as string]: teamTone(pole.w.team)[0] }}>
          <Portrait w={pole.w} driver={driver} />
          <span className="qp-pole-tag">POLE POSITION</span>
        </div>
        <PoleCar look={look} />
        <div className="qp-pole-name"><Flag code={pole.w.country} /><b>{pole.w.name.toUpperCase()}</b><small>{pole.w.team.name} · {pole.time !== null ? formatLap(pole.time) : ''}</small></div>
      </div>
      <footer className="qp-foot"><Logo size={26} sub={false} /></footer>
    </div>
  );
}

// ------------------------------------------------------------------ pódio da corrida
export function RacePodium({ result, driver, playerTeam, event, champ, grid }: { result: SessionResult; driver: DriverProfile | null; playerTeam: Team; event: RaceEvent; champ: Championship | null; grid?: string[] | null }) {
  // pontuação Formula V8: todos pontuam + bônus (posições ganhas, remontada, pole, volta mais rápida…)
  const sc = useMemo(() => {
    const fastest = result.rows.filter((x) => x.best != null).sort((a, b) => (a.best ?? 1e9) - (b.best ?? 1e9))[0]?.id ?? null;
    return scoreRace(result.rows.map((x) => ({ id: x.id, finished: x.time !== null })), grid, fastest);
  }, [result, grid]);
  const rows = useMemo(() => result.rows.map((r, i) => ({ ...r, pos: i + 1, w: who(r.id, driver, playerTeam), pts: sc[r.id].total, tag: bonusTag(sc[r.id]) })), [result, driver, playerTeam, sc]);
  const top = [rows[1], rows[0], rows[2]].filter(Boolean);
  const me = rows.find((r) => r.w.me);
  useEffect(() => { document.querySelector('.pd-list li.me')?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div className="pd">
      <header className="pd-head">
        <i className="pd-stripe" /><span className="pd-brand"><V8Mark size={40} /><b>CORRIDA</b></span><i className="pd-stripe" />
      </header>
      <p className="pd-round"><span>ETAPA {String(event.round).padStart(2, '0')}</span> / <Flag code={CIRCUIT_COUNTRY[event.layout]} /> {event.short.replace(/^GP (do |da |das |de )?/, '').toUpperCase()}</p>
      <div className="pd-top">
        {top.map((r) => (
          <div key={r.id} className={`pd-card p${r.pos} ${r.w.me ? 'me' : ''}`} style={{ ['--c1' as string]: teamTone(r.w.team)[0], ['--c2' as string]: teamTone(r.w.team)[1] }}>
            <span className="pd-num">{r.pos}</span>
            <div className="pd-photo"><Portrait w={r.w} driver={driver} /></div>
            <span className="pd-pts"><b>{r.pts}</b>PTS</span>
            <span className="pd-name"><Flag code={r.w.country} /> {last(r.w.name)}</span>
          </div>
        ))}
      </div>
      <ol className="pd-list" start={4}>
        {rows.slice(3).map((r) => (
          <li key={r.id} className={r.w.me ? 'me' : ''}>
            <span className="pd-pos">{r.time === null ? 'AB' : r.pos}</span>
            <Flag code={r.w.country} />
            <b>{r.w.name.toUpperCase()}</b>
            <span className="pd-team"><TeamLogo team={r.w.team} tone="white" /><em>{r.w.team.name}</em></span>
            <span className="pd-gap">{r.time === null ? 'ABANDONO' : r.tag ? <i className="pd-tag">{r.tag}</i> : r.gap !== null ? `+${r.gap.toFixed(3)}` : ''}</span>
            <span className="pd-p">{r.pts ? <><b>{r.pts}</b>{r.pts === 1 ? 'PT' : 'PTS'}</> : ''}</span>
          </li>
        ))}
      </ol>
      {me && <p className="pd-me">{me.time === null ? 'Você abandonou' : <>Você terminou em <b>P{me.pos}</b></>} e somou <b>{me.pts} {me.pts === 1 ? 'ponto' : 'pontos'}</b>: {sc[me.id].items.map((it) => `${it.label} +${it.pts}`).join(' · ')}.</p>}
      {champ && (
        <div className="pd-champ">
          <b>CAMPEONATO</b>
          <ol>{standings(champ).slice(0, 5).map((s, k) => { const w = who(s.id, driver, playerTeam); return <li key={s.id} className={w.me ? 'me' : ''}><span>{k + 1}</span><Flag code={w.country} /><em>{last(w.name)}</em><b>{s.pts}</b></li>; })}</ol>
        </div>
      )}
      <footer className="pd-foot"><Logo size={30} sub={false} /><span className="pd-sep" /><span className="pd-tyre">PNEUS <b>VR GRIP</b></span></footer>
    </div>
  );
}

export function ResultsNext({ onNext, label, onMenu }: { onNext?: () => void; label?: string; onMenu: () => void }) {
  return (
    <>
      {onNext && <button className="btn-red btn-next" onClick={onNext} autoFocus>{label} <ChevronRight size={18} /></button>}
      <button className="btn-ghost" onClick={onMenu}>MENU</button>
    </>
  );
}

export function ResultsScreen2({ result, driver, playerTeam, event, champ, onNext, nextLabel, onMenu, grid }: {
  result: SessionResult; driver: DriverProfile | null; playerTeam: Team; event: RaceEvent; champ: Championship | null; grid?: string[] | null;
  onNext?: () => void; nextLabel?: string; onMenu: () => void;
}) {
  const race = result.kind === 'race';
  return (
    <div className={`flow results2 ${race ? 'is-race' : 'is-quali'}`}>
      <div className="flow-body r2-body">
        {race ? <RacePodium result={result} driver={driver} playerTeam={playerTeam} event={event} champ={champ} grid={grid} />
          : <QualiPoster result={result} driver={driver} playerTeam={playerTeam} event={event} />}
      </div>
      <footer className="flow-foot r2-foot"><ResultsNext onNext={onNext} label={nextLabel} onMenu={onMenu} /></footer>
    </div>
  );
}
