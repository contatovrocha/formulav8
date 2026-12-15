/**
 * Depois de cada corrida do campeonato: a corrida e a classificação do ano de TODAS as categorias
 * (F4, F3, F2, F1). A do jogador é a corrida de verdade; as outras foram simuladas com a força de
 * cada piloto e carro. No fim do ano: campeões, quem sobe, quem desce e para onde o jogador vai.
 */
import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Trophy } from 'lucide-react';
import type { DriverProfile, RacingCategory } from '../career/types';
import type { Team } from '../career/teams';
import { CATS, ROUNDS, SWAP, brl, catStandings, seasonStars, starOf, teamStandings, zoneOf, type CareerWorld, type Offer, type SeasonLog, type SimRace } from '../career/world';
import { catTeam } from '../career/catTeams';
import { Flag } from './media';
import { Shell } from './Flow';
import { who } from './Results';
import { CardsProvider, awardName, trophyUrl, useOpenCard } from './Cards';
import type { AwardKind } from '../career/world';
import { SCORING_RULES, bonusTag, scoreRace } from '../career/scoring';

export const CAT_COLOR: Record<RacingCategory, string> = { F4: '#7e8a97', F3: '#1756d6', F2: '#2aa8ff', F1: '#ff3a12' };
const RULE: Record<RacingCategory, string> = {
  F4: `${SWAP.F4} primeiros sobem para a F3`,
  F3: `${SWAP.F3} primeiros sobem · ${SWAP.F4} últimos descem`,
  F2: `${SWAP.F2} primeiros sobem · ${SWAP.F3} últimos descem`,
  F1: `${SWAP.F2} últimos descem para a F2`,
};

export function Row({ pos, id, right, zone, driver, playerTeam }: { pos: number | string; id: string; right: string; zone?: 'up' | 'down' | null; driver: DriverProfile | null; playerTeam: Team }) {
  const w = who(id, driver, playerTeam);
  const open = useOpenCard();
  return (
    <li className={`st-row ${w.me ? 'me' : ''} ${zone ?? ''} ${open ? 'click' : ''}`} onClick={open ? () => open({ k: 'driver', id }) : undefined}>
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


export function TeamRows({ world, cat, playerPoints }: { world: CareerWorld; cat: RacingCategory; playerPoints?: Record<string, number> }) {
  const open = useOpenCard();
  return (
    <ol className="st-list">
      {teamStandings(world, cat, playerPoints).map((t, i) => {
        const tm = catTeam(cat, t.id);
        return (
          <li key={t.id} className={`st-row st-trow click ${cat === world.playerCat && t.id === world.playerTeam ? 'me' : ''}`} onClick={() => open?.({ k: 'team', cat, slot: t.id })}>
            <span className="st-pos">{i + 1}</span>
            <i className="st-team" style={{ background: tm.color, boxShadow: `inset 0 0 0 2px ${tm.accent}` }} />
            <b>{tm.name}</b>
            <small>{t.podiums} {t.podiums === 1 ? 'pódio' : 'pódios'}</small>
            <em>{t.pts}</em>
          </li>
        );
      })}
    </ol>
  );
}

/** Piloto Estrela de cada etapa do ano numa categoria + quem lidera a disputa do troféu do ano. */
export function StarsCard({ world, cat, driver, playerTeam }: { world: CareerWorld; cat: RacingCategory; driver: DriverProfile | null; playerTeam: Team }) {
  const list = (world.stars ?? []).filter((s) => s.year === world.year && s.cat === cat).sort((a, b) => a.round - b.round);
  const rank = seasonStars(world, cat);
  return (
    <section className="st-card st-stars">
      <header><b>★ PILOTO ESTRELA</b><span>{cat} · {list.length}/{ROUNDS[cat]} ETAPAS</span></header>
      <p className="st-rule">Destaque de cada etapa: pontos + posições ganhas + desempenho acima do carro + estratégia (volta mais rápida, pneus). Quem for Piloto Estrela mais vezes leva o troféu do ano.</p>
      {list.length ? <ol className="st-list">{list.map((s) => <Row key={s.round} pos={s.round + 1} id={s.id} right={`${s.where}${s.est ? ' · estimado' : ''}`} driver={driver} playerTeam={playerTeam} />)}</ol> : <p className="st-empty">Nenhuma etapa corrida ainda.</p>}
      {rank.length > 0 && <><header><b>DISPUTA DO TROFÉU</b><span>VEZES</span></header>
        <ol className="st-list">{rank.slice(0, 5).map((r, i) => <Row key={r.id} pos={i + 1} id={r.id} right={`★ ${r.n}`} driver={driver} playerTeam={playerTeam} />)}</ol></>}
    </section>
  );
}

export function CareerTables({ world, playerPoints, races, driver, playerTeam, onNext, nextLabel, onMenu, prize }: {
  world: CareerWorld; playerPoints: Record<string, number>; races: Partial<Record<RacingCategory, SimRace[]>>;
  driver: DriverProfile | null; playerTeam: Team; onNext: () => void; nextLabel: string; onMenu: () => void; prize?: number | null;
}) {
  const [cat, setCat] = useState<RacingCategory>(world.playerCat);
  const [teams, setTeams] = useState(false);
  const table = catStandings(world, cat, playerPoints);
  const list = races[cat] ?? [];
  const race = list[list.length - 1];
  const done = world.cats[cat].done;
  const star = race ? starOf(world, cat, race.round) : undefined;
  const starWho = star ? who(star.id, driver, playerTeam) : null;
  return (
    <CardsProvider world={world} driver={driver} playerTeam={playerTeam}>
    <Shell title={`CLASSIFICAÇÕES ${world.year}`} className="standings"
      action={<><button className="btn-red btn-next" onClick={onNext} autoFocus>{nextLabel} <ChevronRight size={18} /></button><button className="btn-ghost" onClick={onMenu}>MENU</button></>}>
      {prize != null && <p className="st-money">Prêmio desta corrida <b>+{brl(prize)}</b> · na sua conta <b>{brl(world.money ?? 0)}</b></p>}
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
          {race && star && starWho && <p className="st-star">★ PILOTO ESTRELA DA ETAPA: <b>{starWho.me ? (driver?.name ?? 'Você') : starWho.name}</b> <small>{star.note} · nota {star.score.toLocaleString('pt-BR')}</small></p>}
          {race ? (
            <ol className="st-list">
              {(() => { const sc = scoreRace(race.order, race.grid, race.fastest); return race.order.map((o, i) => { const t = bonusTag(sc[o.id]); return <Row key={o.id} pos={o.finished ? i + 1 : 'AB'} id={o.id} right={`${t ? `${t} · ` : o.finished ? '' : 'ABANDONO · '}+${sc[o.id].total}`} driver={driver} playerTeam={playerTeam} />; }); })()}
            </ol>
          ) : null}
          {race ? null : <p className="st-empty">A {cat} não correu nesta rodada ({done} de {ROUNDS[cat]} etapas feitas). Ela corre {ROUNDS[cat]} etapas no ano, a sua corre {ROUNDS[world.playerCat]}.</p>}
        </section>
        <section className="st-card">
          <header><b>CAMPEONATO</b><span className="seg-mini"><button className={!teams ? 'on' : ''} onClick={() => setTeams(false)}>PILOTOS</button><button className={teams ? 'on' : ''} onClick={() => setTeams(true)}>EQUIPES</button></span></header>
          <p className="st-rule">{teams ? `Equipes: soma dos pontos dos 2 pilotos · ${done}/${ROUNDS[cat]} etapas` : RULE[cat]}</p>
          <details className="st-scoring"><summary>COMO PONTUA</summary><ul>{SCORING_RULES.map((r) => <li key={r}>{r}</li>)}</ul></details>
          {teams ? <TeamRows world={world} cat={cat} playerPoints={playerPoints} /> : (
            <ol className="st-list">
              {table.map((s, i) => <Row key={s.id} pos={i + 1} id={s.id} right={`${s.pts}`} zone={zoneOf(cat, i + 1, table.length)} driver={driver} playerTeam={playerTeam} />)}
            </ol>
          )}
        </section>
        <StarsCard world={world} cat={cat} driver={driver} playerTeam={playerTeam} />
      </div>
    </Shell>
    </CardsProvider>
  );
}

const ORDER: AwardKind[] = ['campeao', 'estrela', 'posicoes', 'construtores', 'pitstop', 'vice', 'terceiro', 'podios'];

export function OfferList({ offers, onAccept, signed }: { offers: Offer[]; onAccept: (o: Offer) => void; signed?: Offer | null }) {
  if (signed) { const t = catTeam(signed.cat, signed.team); return <p className="se-signed">Você assinou com a <b>{t.name}</b> na <b>{signed.cat}</b> e recebeu {brl(signed.salary)} de luvas.</p>; }
  if (!offers.length) return <p className="st-rule">Nenhum convite neste fim de ano. Vá bem na pista (pontos e posições ganhas) para ser chamado.</p>;
  return (
    <ul className="se-offers">
      {offers.map((o) => {
        const t = catTeam(o.cat, o.team);
        return (
          <li key={o.cat + o.team} style={{ ['--tc' as string]: t.color, ['--cc' as string]: CAT_COLOR[o.cat] }}>
            <span className="se-ocat">{o.cat}</span>
            <div><b>{t.name}</b><small>{o.why} · luvas {brl(o.salary)}</small></div>
            <button className="btn-red" onClick={() => onAccept(o)}>ACEITAR</button>
          </li>
        );
      })}
    </ul>
  );
}

export function SeasonSummary({ log, driver, onNext, onMenu, offers = [], onAccept, money }: { log: SeasonLog; driver: DriverProfile | null; onNext: () => void; onMenu: () => void; offers?: Offer[]; onAccept?: (o: Offer) => void; money?: number }) {
  const [signed, setSigned] = useState<Offer | null>(null);
  const p = signed ? { ...log.player, to: signed.cat } : log.player;
  const mine = (log.awards ?? []).filter((a) => a.mine);
  const up = CATS.indexOf(p.to) > CATS.indexOf(p.cat), down = CATS.indexOf(p.to) < CATS.indexOf(p.cat);
  return (
    <Shell title={`FIM DA TEMPORADA ${log.year}`} className="standings season-end"
      action={<><button className="btn-red btn-next" onClick={onNext} autoFocus>TEMPORADA {log.year + 1} <ChevronRight size={18} /></button><button className="btn-ghost" onClick={onMenu}>MENU</button></>}>
      <div className={`se-me ${up ? 'up' : down ? 'down' : ''}`}>
        <span>{driver?.name ?? 'Você'} · {p.cat}</span>
        <b>P{p.pos}</b>
        <em>{up ? `${signed ? 'CONVIDADO PARA A' : 'SOBE PARA A'} ${p.to}!` : down ? `CAI PARA A ${p.to}` : p.cat === 'F1' ? 'SEGUE NA F1' : `FICA NA ${p.cat}`}</em>
        {money !== undefined && <small>Na sua conta: {brl(money + (signed?.salary ?? 0))}{mine.length ? ` · prêmios do ano: ${mine.map((a) => awardName(a.kind, a.cat)).join(', ')}` : ''}</small>}
      </div>
      {onAccept && (
        <section className="st-card se-inv">
          <header><b>CONVITES</b><span>VALEM ATÉ A 1ª CORRIDA DO ANO</span></header>
          <OfferList offers={offers} signed={signed} onAccept={(o) => { setSigned(o); onAccept(o); }} />
        </section>
      )}
      {log.awards && (
        <section className="st-card se-awards">
          <header><b>PREMIAÇÃO {log.year}</b><span>EQUIPES CAMPEÃS: {CATS.map((c) => `${c} ${log.teamChamp?.[c] ?? '—'}`).join(' · ')}</span></header>
          <ul className="se-trophies">
            {[...log.awards].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || CATS.indexOf(b.cat) - CATS.indexOf(a.cat)).map((a, i) => {
              const src = trophyUrl(a.kind, a.cat);
              return (
                <li key={i} className={`${a.mine ? 'me' : ''} ${src ? '' : 'plain'}`} style={{ ['--cc' as string]: CAT_COLOR[a.cat] }}>
                  {src && <img src={src} alt="" loading="lazy" draggable={false} />}
                  <span className="se-ocat">{a.cat}</span>
                  <small>{awardName(a.kind, a.cat)}</small>
                  <b>{a.mine && a.id === 'player' ? 'Você' : a.who}</b>
                  <em>{brl(a.value)}</em>
                  {a.note && <i>{a.note}</i>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <div className="se-champs">
        {CATS.map((c) => (
          <div key={c} style={{ ['--cc' as string]: CAT_COLOR[c] }}><Trophy size={18} /><small>CAMPEÃO {c}</small><b>{log.champions[c] ?? '—'}</b></div>
        ))}
      </div>
      <div className="se-moves">
        {(['F4', 'F3', 'F2'] as const).map((lo) => {
          const hi = CATS[CATS.indexOf(lo) + 1];
          const ups = log.moves.filter((m) => m.from === lo && m.to === hi), downs = log.moves.filter((m) => m.from === hi && m.to === lo && !m.via);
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
      {log.moves.some((m) => m.via) && <p className="st-rule">Convites: {log.moves.filter((m) => m.via).map((m) => `${m.name} (${m.from} → ${m.to})`).join(', ')}.</p>}
      {log.retired.length > 0 && <p className="st-rule">Aposentados: {log.retired.join(', ')}. Entram estreantes no lugar.</p>}
    </Shell>
  );
}
