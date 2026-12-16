/**
 * Fim de sessão (classificação e corrida) no estilo pôster de grid: faixas na cor da equipe com
 * posição, foto do piloto, logo e nome da equipe e o valor da sessão (tempo ou pontos da corrida).
 * Os 3 primeiros em faixas grandes com a foto saindo por cima.
 */
import { useEffect, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Team } from '../career/teams';
import { personOf } from '../career/roster';
import type { RaceEvent } from '../career/calendar';
import type { DriverProfile } from '../career/types';
import type { SessionResult } from '../game/RaceScene';
import { formatLap } from '../game/format';
import { standings, type Championship } from '../career/weekend';
import { bonusTag, scoreRace } from '../career/scoring';
import { Logo } from './Brand';
import { CIRCUIT_COUNTRY, DRIVER_COUNTRY, Flag, countryOf } from './media';
import { BoardHead, GridRow } from './GridBoard';

interface Who { id: string; name: string; team: Team; country: string; number: number; me: boolean; photo?: boolean; helmet?: string }

export function who(id: string, driver: DriverProfile | null, playerTeam: Team): Who {
  if (id === 'player') return { id, name: driver?.name ?? 'Você', team: playerTeam, country: countryOf(driver?.nationality), number: driver?.number ?? 27, me: true };
  const p = personOf(id);
  return { id, name: p.name, team: p.team, country: p.country ?? DRIVER_COUNTRY[id] ?? 'br', number: p.number, me: false, photo: p.photo, helmet: p.helmet };
}






// ------------------------------------------------------------------ classificação
export function QualiPoster({ result, driver, playerTeam, event }: { result: SessionResult; driver: DriverProfile | null; playerTeam: Team; event: RaceEvent }) {
  const rows = result.rows.map((r) => ({ ...r, w: who(r.id, driver, playerTeam) }));
  const best = Math.min(...rows.map((r) => r.time ?? 1e9));
  const me = rows.findIndex((r) => r.w.me) + 1;
  useEffect(() => { document.querySelector('.gb-list .gb-row.me:not(.big)')?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div className="gb-poster">
      <BoardHead title="CLASSIFICAÇÃO" sub={<><Flag code={CIRCUIT_COUNTRY[event.layout]} /> ETAPA {String(event.round).padStart(2, '0')} · {event.short.toUpperCase()}</>} />
      <ol className="gb-list">
        {rows.map((r, i) => (
          <GridRow key={r.id} big={i < 3} pos={i + 1} w={r.w} driver={driver} label={i === 0 ? 'POLE POSITION' : undefined}
            value={r.time === null ? 'SEM TEMPO' : i === 0 ? formatLap(r.time) : `+${(r.gap ?? r.time - best).toFixed(3)}`} />
        ))}
      </ol>
      {me > 0 && <p className="gb-me">Você larga em <b>P{me}</b>.</p>}
      <footer className="gb-foot"><Logo size={26} sub={false} /><span className="gb-sep" /><span className="gb-tyre">PNEUS <b>VR GRIP</b></span></footer>
    </div>
  );
}

// ------------------------------------------------------------------ resultado da corrida
export function RacePodium({ result, driver, playerTeam, event, champ, grid }: { result: SessionResult; driver: DriverProfile | null; playerTeam: Team; event: RaceEvent; champ: Championship | null; grid?: string[] | null }) {
  // pontuação Formula V8: todos pontuam + bônus (posições ganhas, remontada, pole, volta mais rápida…)
  const sc = useMemo(() => {
    const fastest = result.rows.filter((x) => x.best != null).sort((a, b) => (a.best ?? 1e9) - (b.best ?? 1e9))[0]?.id ?? null;
    return scoreRace(result.rows.map((x) => ({ id: x.id, finished: x.time !== null })), grid, fastest);
  }, [result, grid]);
  const rows = useMemo(() => result.rows.map((r, i) => ({ ...r, pos: i + 1, w: who(r.id, driver, playerTeam), pts: sc[r.id].total, tag: bonusTag(sc[r.id]) })), [result, driver, playerTeam, sc]);
  const me = rows.find((r) => r.w.me);
  useEffect(() => { document.querySelector('.gb-list .gb-row.me:not(.big)')?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div className="gb-poster">
      <BoardHead title="RESULTADO DA CORRIDA" sub={<><Flag code={CIRCUIT_COUNTRY[event.layout]} /> ETAPA {String(event.round).padStart(2, '0')} · {event.short.toUpperCase()}</>} />
      <ol className="gb-list">
        {rows.map((r, i) => (
          <GridRow key={r.id} big={i < 3} pos={r.time === null ? 'AB' : r.pos} w={r.w} driver={driver} dim={r.time === null}
            extra={r.time === null ? 'ABANDONO' : r.tag ? r.tag : i > 0 && r.gap !== null ? `+${r.gap.toFixed(3)}` : i === 0 && r.time !== null ? formatLap(r.time) : undefined}
            value={r.pts} unit={r.pts === 1 ? 'PONTO' : 'PONTOS'} />
        ))}
      </ol>
      {me && <p className="gb-me">{me.time === null ? 'Você abandonou' : <>Você terminou em <b>P{me.pos}</b></>} e somou <b>{me.pts} {me.pts === 1 ? 'ponto' : 'pontos'}</b>: {sc[me.id].items.map((it) => `${it.label} +${it.pts}`).join(' · ')}.</p>}
      {champ && (
        <section className="gb-mini">
          <h3>CAMPEONATO</h3>
          <ol className="gb-list">{standings(champ).slice(0, 5).map((s, k) => <GridRow key={s.id} pos={k + 1} w={who(s.id, driver, playerTeam)} driver={driver} value={s.pts} unit="PTS" />)}</ol>
        </section>
      )}
      <footer className="gb-foot"><Logo size={26} sub={false} /><span className="gb-sep" /><span className="gb-tyre">PNEUS <b>VR GRIP</b></span></footer>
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
