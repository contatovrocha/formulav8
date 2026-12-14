/**
 * Depois de cada corrida do campeonato: a corrida e a classificação do ano de TODAS as categorias
 * (F4, F3, F2, F1). A do jogador é a corrida de verdade; as outras foram simuladas com a força de
 * cada piloto e carro. No fim do ano: campeões, quem sobe, quem desce e para onde o jogador vai.
 */
import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Trophy } from 'lucide-react';
import type { DriverProfile, RacingCategory } from '../career/types';
import type { Team } from '../career/teams';
import { CATS, ROUNDS, SWAP, catStandings, zoneOf, type CareerWorld, type SeasonLog, type SimRace } from '../career/world';
import { Flag } from './media';
import { Shell } from './Flow';
import { who } from './Results';

const CAT_COLOR: Record<RacingCategory, string> = { F4: '#7e8a97', F3: '#1756d6', F2: '#2aa8ff', F1: '#ff3a12' };
const RULE: Record<RacingCategory, string> = {
  F4: `${SWAP.F4} primeiros sobem para a F3`,
  F3: `${SWAP.F3} primeiros sobem · ${SWAP.F4} últimos descem`,
  F2: `${SWAP.F2} primeiros sobem · ${SWAP.F3} últimos descem`,
  F1: `${SWAP.F2} últimos descem para a F2`,
};

function Row({ pos, id, right, zone, driver, playerTeam }: { pos: number | string; id: string; right: string; zone?: 'up' | 'down' | null; driver: DriverProfile | null; playerTeam: Team }) {
  const w = who(id, driver, playerTeam);
  return (
    <li className={`st-row ${w.me ? 'me' : ''} ${zone ?? ''}`}>
      <span className="st-pos">{pos}</span>
      <i className="st-team" style={{ background: w.team.color, boxShadow: `inset 0 0 0 2px ${w.team.accent}` }} />
      <Flag code={w.country} />
      <b>{w.me ? (driver?.name ?? 'Você') : w.name}</b>
      <small>{w.team.name}</small>
      <em>{right}</em>
      {zone === 'up' ? <ArrowUp size={13} className="st-z" /> : zone === 'down' ? <ArrowDown size={13} className="st-z" /> : <span />}
    </li>
  );
}

const PTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export function CareerTables({ world, playerPoints, races, driver, playerTeam, onNext, nextLabel, onMenu }: {
  world: CareerWorld; playerPoints: Record<string, number>; races: Partial<Record<RacingCategory, SimRace[]>>;
  driver: DriverProfile | null; playerTeam: Team; onNext: () => void; nextLabel: string; onMenu: () => void;
}) {
  const [cat, setCat] = useState<RacingCategory>(world.playerCat);
  const table = catStandings(world, cat, playerPoints);
  const list = races[cat] ?? [];
  const race = list[list.length - 1];
  const done = world.cats[cat].done;
  return (
    <Shell title={`CLASSIFICAÇÕES ${world.year}`} className="standings"
      action={<><button className="btn-red btn-next" onClick={onNext} autoFocus>{nextLabel} <ChevronRight size={18} /></button><button className="btn-ghost" onClick={onMenu}>MENU</button></>}>
      <nav className="st-tabs">
        {CATS.map((c) => {
          const lead = catStandings(world, c, playerPoints)[0];
          return (
            <button key={c} className={c === cat ? 'on' : ''} style={{ ['--cc' as string]: CAT_COLOR[c] }} onClick={() => setCat(c)}>
              <b>{c}</b>
              <small>{c === world.playerCat ? 'VOCÊ' : 'SIMULADA'} · {world.cats[c].done}/{ROUNDS[c]}</small>
              <span>{lead && lead.pts ? <>{who(lead.id, driver, playerTeam).me ? 'Você' : who(lead.id, driver, playerTeam).name.split(' ').slice(-1)[0]} {lead.pts}</> : '—'}</span>
            </button>
          );
        })}
      </nav>
      <div className="st-grid" style={{ ['--cc' as string]: CAT_COLOR[cat] }}>
        <section className="st-card">
          <header><b>CORRIDA</b><span>{race ? `ETAPA ${race.round + 1} · ${cat}${list.length > 1 ? ` · TAMBÉM CORREU A ${list.slice(0, -1).map((r) => r.round + 1).join(', ')}` : ''}` : `${cat} · SEM CORRIDA AGORA`}</span></header>
          {race ? (
            <ol className="st-list">
              {race.order.map((o, i) => <Row key={o.id} pos={o.finished ? i + 1 : 'AB'} id={o.id} right={o.finished ? (PTS[i] ? `+${PTS[i]}` : '') : 'ABANDONO'} driver={driver} playerTeam={playerTeam} />)}
            </ol>
          ) : <p className="st-empty">A {cat} não correu nesta rodada ({done} de {ROUNDS[cat]} etapas feitas). Ela corre {ROUNDS[cat]} etapas no ano, a sua corre {ROUNDS[world.playerCat]}.</p>}
        </section>
        <section className="st-card">
          <header><b>CAMPEONATO</b><span>{cat} · {done}/{ROUNDS[cat]} ETAPAS</span></header>
          <p className="st-rule">{RULE[cat]}</p>
          <ol className="st-list">
            {table.map((s, i) => <Row key={s.id} pos={i + 1} id={s.id} right={`${s.pts}`} zone={zoneOf(cat, i + 1, table.length)} driver={driver} playerTeam={playerTeam} />)}
          </ol>
        </section>
      </div>
    </Shell>
  );
}

export function SeasonSummary({ log, driver, onNext, onMenu }: { log: SeasonLog; driver: DriverProfile | null; onNext: () => void; onMenu: () => void }) {
  const p = log.player;
  const up = CATS.indexOf(p.to) > CATS.indexOf(p.cat), down = CATS.indexOf(p.to) < CATS.indexOf(p.cat);
  return (
    <Shell title={`FIM DA TEMPORADA ${log.year}`} className="standings season-end"
      action={<><button className="btn-red btn-next" onClick={onNext} autoFocus>TEMPORADA {log.year + 1} <ChevronRight size={18} /></button><button className="btn-ghost" onClick={onMenu}>MENU</button></>}>
      <div className={`se-me ${up ? 'up' : down ? 'down' : ''}`}>
        <span>{driver?.name ?? 'Você'} · {p.cat}</span>
        <b>P{p.pos}</b>
        <em>{up ? `SOBE PARA A ${p.to}!` : down ? `CAI PARA A ${p.to}` : p.cat === 'F1' ? 'SEGUE NA F1' : `FICA NA ${p.cat}`}</em>
      </div>
      <div className="se-champs">
        {CATS.map((c) => (
          <div key={c} style={{ ['--cc' as string]: CAT_COLOR[c] }}><Trophy size={18} /><small>CAMPEÃO {c}</small><b>{log.champions[c] ?? '—'}</b></div>
        ))}
      </div>
      <div className="se-moves">
        {(['F4', 'F3', 'F2'] as const).map((lo) => {
          const hi = CATS[CATS.indexOf(lo) + 1];
          const ups = log.moves.filter((m) => m.from === lo && m.to === hi), downs = log.moves.filter((m) => m.from === hi && m.to === lo);
          return (
            <section key={lo} className="st-card">
              <header><b>{lo} ⇄ {hi}</b><span>SOBEM {SWAP[lo]} · DESCEM {SWAP[lo]}</span></header>
              <ul>
                {ups.map((m) => <li key={m.id} className={`up ${m.id === 'player' ? 'me' : ''}`}><ArrowUp size={13} /> {m.name}</li>)}
                {downs.map((m) => <li key={m.id} className={`down ${m.id === 'player' ? 'me' : ''}`}><ArrowDown size={13} /> {m.name}</li>)}
              </ul>
            </section>
          );
        })}
      </div>
      {log.retired.length > 0 && <p className="st-rule">Aposentados: {log.retired.join(', ')}. Entram estreantes no lugar.</p>}
    </Shell>
  );
}
