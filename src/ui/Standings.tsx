/**
 * Depois de cada corrida do campeonato: a corrida e a classificação do ano de TODAS as categorias
 * (F4, F3, F2, F1). A do jogador é a corrida de verdade; as outras foram simuladas com a força de
 * cada piloto e carro. No fim do ano: campeões, quem sobe, quem desce e para onde o jogador vai.
 */
import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Trophy } from 'lucide-react';
import type { DriverProfile, RacingCategory } from '../career/types';
import type { Team } from '../career/teams';
import { CATS, ROUNDS, brl, catStandings, seasonStars, starOf, type CareerWorld, type Offer, type SeasonLog, type SimRace } from '../career/world';
import { catTeam } from '../career/catTeams';
import { GridRow, TeamGridRow } from './GridBoard';
import { Shell } from './Flow';
import { who } from './Results';
import { CardsProvider, awardName, trophyUrl, useOpenCard } from './Cards';
import type { AwardKind } from '../career/world';
import { SCORING_RULES, bonusTag, scoreRace } from '../career/scoring';
import { TEAM_SWAP, hasMarket, latestNews, planTeamMoves, teamTable } from '../career/market';
import { NewsList, newsText } from './Market';

export const CAT_COLOR: Record<RacingCategory, string> = { F4: '#7e8a97', F3: '#1756d6', F2: '#2aa8ff', F1: '#ff3a12' };
/** Sobe e desce por EQUIPE (média dos 2 carros, os dois até o 11º). Setas nos pilotos = a equipe deles. */
const RULE: Record<RacingCategory, string> = {
  F4: `Sobem ${TEAM_SWAP.F4} equipes para a F3 (média dos 2 carros; só conta quem tem os dois pilotos até o 11º)`,
  F3: `Sobem ${TEAM_SWAP.F3} equipes (os dois pilotos até o 11º) · descem as ${TEAM_SWAP.F4} piores médias`,
  F2: `Sobe ${TEAM_SWAP.F2} equipe (os dois pilotos até o 11º) · descem as ${TEAM_SWAP.F3} piores médias`,
  F1: `Desce a ${TEAM_SWAP.F2} pior média de equipe para a F2`,
};
/** Zona de cada vaga de equipe agora ("se acabasse hoje"). */
export function teamZones(w: CareerWorld, cat: RacingCategory, playerPoints?: Record<string, number>): Record<string, 'up' | 'down'> {
  const z: Record<string, 'up' | 'down'> = {};
  for (const mv of planTeamMoves(w, playerPoints)) { if (mv.lo === cat) z[mv.up] = 'up'; if (mv.hi === cat) z[mv.down] = 'down'; }
  return z;
}
const slotOf = (w: CareerWorld, id: string) => (id === 'player' ? w.playerTeam : w.drivers.find((d) => d.id === id)?.team ?? '');

export function Row({ pos, id, right, zone, driver, playerTeam, big = false, unit, extra }: { pos: number | string; id: string; right: string; extra?: string; zone?: 'up' | 'down' | null; driver: DriverProfile | null; playerTeam: Team; big?: boolean; unit?: string }) {
  const w = who(id, driver, playerTeam);
  const open = useOpenCard();
  return <GridRow pos={pos} w={w} driver={driver} value={right} unit={unit} zone={zone} big={big} extra={extra} onClick={open ? () => open({ k: 'driver', id }) : undefined} onTeam={open ? () => open({ k: 'teamOf', id }) : undefined} />;
}


export function TeamRows({ world, cat, playerPoints }: { world: CareerWorld; cat: RacingCategory; playerPoints?: Record<string, number> }) {
  const open = useOpenCard();
  const pp = cat === world.playerCat ? playerPoints : undefined;
  const zones = teamZones(world, cat, playerPoints);
  return (
    <ol className="gb-list">
      {(() => { const all = teamTable(world, cat, pp); return cat === 'F1' ? all : [...all.filter((t) => t.ok), ...all.filter((t) => !t.ok)]; })().map((t, i) => {
        const tm = catTeam(cat, t.slot);
        const z = zones[t.slot];
        const tbl = catStandings(world, cat, pp);
        const out = t.drivers.map((id) => ({ id, p: tbl.findIndex((s) => s.id === id) + 1 })).filter((x) => x.p > Math.ceil(tbl.length / 2));
        const why = t.ok || cat === 'F1' ? '' : t.drivers.length < 2 ? ' · NÃO SOBE: equipe sem 2 pilotos' : ` · NÃO SOBE: ${out.map((x) => `${x.id === 'player' ? 'você' : t.drivers.includes('player') ? 'seu companheiro' : 'um piloto'} em P${x.p}`).join(' e ')} (os 2 precisam estar no top ${Math.ceil(tbl.length / 2)})`;
        return (
          <TeamGridRow key={t.slot} pos={i + 1} team={tm} big={i < 3} zone={z ?? null} me={cat === world.playerCat && t.slot === world.playerTeam} onClick={() => open?.({ k: 'team', cat, slot: t.slot })}
            sub={`soma ${t.sum} · ${t.podiums} ${t.podiums === 1 ? 'pódio' : 'pódios'}${why}`} value={String(t.avg).replace('.', ',')} unit="MÉDIA" />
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
      <p className="st-rule">Destaque de cada etapa: pontos + posições ganhas + desempenho acima do carro + estratégia (volta mais rápida, pneus). Pole + vitória + volta mais rápida (corrida perfeita) é sempre o destaque. Pole + vitória (ponta a ponta) também, a não ser que alguém faça um feito histórico: pódio largando de P12 ou pior, ou ganhar 15 posições ou mais. Quem for Piloto Estrela mais vezes leva o troféu do ano.</p>
      {list.length ? <ol className="gb-list">{list.map((s) => <Row key={s.round} pos={s.round + 1} id={s.id} right={`${s.where}${s.est ? ' · estimado' : ''}`} driver={driver} playerTeam={playerTeam} />)}</ol> : <p className="st-empty">Nenhuma etapa corrida ainda.</p>}
      {rank.length > 0 && <><header><b>DISPUTA DO TROFÉU</b><span>VEZES</span></header>
        <ol className="gb-list">{rank.slice(0, 5).map((r, i) => <Row key={r.id} pos={i + 1} id={r.id} right={`★ ${r.n}`} driver={driver} playerTeam={playerTeam} />)}</ol></>}
    </section>
  );
}

export function CareerTables({ world, playerPoints, races, driver, playerTeam, onNext, nextLabel, onMenu, prize, free, onCareer }: {
  world: CareerWorld; playerPoints: Record<string, number>; races: Partial<Record<RacingCategory, SimRace[]>>;
  driver: DriverProfile | null; playerTeam: Team; onNext: () => void; nextLabel: string; onMenu: () => void; prize?: number | null;
  /** sem equipe: a sua categoria também foi simulada; CONTINUAR avança a próxima etapa */
  free?: boolean; onCareer?: () => void;
}) {
  const [cat, setCat] = useState<RacingCategory>(world.playerCat);
  const [teams, setTeams] = useState(false);
  const [grid, setGrid] = useState(false);
  const table = catStandings(world, cat, playerPoints);
  const list = races[cat] ?? [];
  const race = list[list.length - 1];
  const done = world.cats[cat].done;
  const star = race ? starOf(world, cat, race.round) : undefined;
  const starWho = star ? who(star.id, driver, playerTeam) : null;
  return (
    <CardsProvider world={world} driver={driver} playerTeam={playerTeam}>
    <Shell title={`CLASSIFICAÇÕES ${world.year}`} className="standings"
      action={<><button className="btn-red btn-next" onClick={onNext} autoFocus>{nextLabel} <ChevronRight size={18} /></button>{onCareer && <button className="btn-ghost" onClick={onCareer}>CARREIRA</button>}<button className="btn-ghost" onClick={onMenu}>MENU</button></>}>
      {free && <p className="st-money fa-strip">Você está <b>sem equipe</b>. Cada CONTINUAR mostra a próxima etapa de todas as categorias{world.free?.offer ? '. Você tem uma proposta aberta: veja em CARREIRA.' : ', e uma equipe pode te chamar se demitir alguém.'}</p>}
      {prize != null && <p className="st-money">Prêmio desta corrida <b>+{brl(prize)}</b> · na sua conta <b>{brl(world.money ?? 0)}</b></p>}
      <nav className="st-tabs">
        {CATS.map((c) => {
          const lead = catStandings(world, c, playerPoints)[0];
          return (
            <button key={c} className={c === cat ? 'on' : ''} style={{ ['--cc' as string]: CAT_COLOR[c] }} onClick={() => setCat(c)}>
              <b>{c}</b>
              <small>{c === world.playerCat && !free ? 'VOCÊ' : 'SIMULADA'} · {world.cats[c].done}/{ROUNDS[c]}</small>
              <span>{lead && lead.pts ? <>{who(lead.id, driver, playerTeam).me ? 'Você' : who(lead.id, driver, playerTeam).name.split(' ').slice(-1)[0]} {lead.pts}</> : '—'}</span>
            </button>
          );
        })}
      </nav>
      {hasMarket(world) && latestNews(world).length > 0 && (
        <section className="st-card mk-headlines">
          <header><b>DESTAQUES DA RODADA</b><span>NOTÍCIAS · DIRETORIAS E TORCIDAS</span></header>
          <NewsList items={latestNews(world).slice(0, 8)} driver={driver} />
        </section>
      )}
      <div className="st-grid" style={{ ['--cc' as string]: CAT_COLOR[cat] }}>
        <section className="st-card">
          <header><b>{grid ? 'CLASSIFICAÇÃO' : 'CORRIDA'}</b><span>{race ? `ETAPA ${race.round + 1} · ${cat}${list.length > 1 ? ` · TAMBÉM CORREU A ${list.slice(0, -1).map((r) => r.round + 1).join(', ')}` : ''}` : `${cat} · SEM CORRIDA AGORA`}</span></header>
          {race?.grid && <p className="seg-mini st-seg"><button className={!grid ? 'on' : ''} onClick={() => setGrid(false)}>CORRIDA</button><button className={grid ? 'on' : ''} onClick={() => setGrid(true)}>CLASSIFICAÇÃO (GRID)</button></p>}
          {race && grid && race.grid ? (
            <ol className="gb-list">{race.grid.map((id, i) => <Row key={id} pos={i + 1} id={id} big={i < 3} right={i === 0 ? 'POLE' : ''} driver={driver} playerTeam={playerTeam} />)}</ol>
          ) : null}
          {race && star && starWho && !grid && <p className="st-star">★ PILOTO ESTRELA DA ETAPA: <b>{starWho.me ? (driver?.name ?? 'Você') : starWho.name}</b> <small>{star.note} · nota {star.score.toLocaleString('pt-BR')}</small></p>}
          {race && !grid ? (
            <ol className="gb-list">
              {(() => { const sc = scoreRace(race.order, race.grid, race.fastest); return race.order.map((o, i) => { const t = bonusTag(sc[o.id]); return <Row key={o.id} pos={o.finished ? i + 1 : 'AB'} id={o.id} big={i < 3} unit="PTS" extra={o.finished ? t || undefined : 'ABANDONO'} right={`${sc[o.id].total}`} driver={driver} playerTeam={playerTeam} />; }); })()}
            </ol>
          ) : null}
          {race ? null : <p className="st-empty">A {cat} não correu nesta rodada ({done} de {ROUNDS[cat]} etapas feitas). Ela corre {ROUNDS[cat]} etapas no ano, a sua corre {ROUNDS[world.playerCat]}.</p>}
        </section>
        <section className="st-card">
          <header><b>CAMPEONATO</b><span className="seg-mini"><button className={!teams ? 'on' : ''} onClick={() => setTeams(false)}>PILOTOS</button><button className={teams ? 'on' : ''} onClick={() => setTeams(true)}>EQUIPES</button></span></header>
          <p className="st-rule">{teams ? `Equipes pela média (pontos dos 2 pilotos ÷ 2) · ${done}/${ROUNDS[cat]} etapas · ${RULE[cat]}` : `${RULE[cat]} · setas = zona da equipe do piloto`}</p>
          <details className="st-scoring"><summary>COMO PONTUA</summary><ul>{SCORING_RULES.map((r) => <li key={r}>{r}</li>)}</ul></details>
          {teams ? <TeamRows world={world} cat={cat} playerPoints={playerPoints} /> : (
            <ol className="gb-list">
              {(() => { const z = teamZones(world, cat, playerPoints); return table.map((s, i) => <Row key={s.id} big={i < 3} unit="PTS" pos={i + 1} id={s.id} right={`${s.pts}`} zone={z[slotOf(world, s.id)] ?? null} driver={driver} playerTeam={playerTeam} />); })()}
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
          <li key={o.cat + o.team + (o.own ? 'own' : '')} style={{ ['--tc' as string]: t.color, ['--cc' as string]: CAT_COLOR[o.cat] }}>
            <span className="se-ocat">{o.cat}</span>
            <div><b>{o.own ? `Quer continuar na ${t.name}?` : t.name}</b><small>{o.label && !o.own ? `${o.label} · ` : ''}{o.why} · luvas {brl(o.salary)}{o.perRace ? ` · ${brl(o.perRace)}/etapa` : ''}{o.requested ? ' · a torcida pediu você' : ''}</small></div>
            <button className="btn-red" onClick={() => onAccept(o)}>{o.own ? 'RENOVAR' : 'ACEITAR'}</button>
          </li>
        );
      })}
    </ul>
  );
}

export function SeasonSummary({ log, driver, onNext, onMenu, offers = [], onAccept, money, free }: { log: SeasonLog; driver: DriverProfile | null; onNext: () => void; onMenu: () => void; offers?: Offer[]; onAccept?: (o: Offer) => void; money?: number; free?: boolean }) {
  const [signed, setSigned] = useState<Offer | null>(null);
  const p = signed ? { ...log.player, to: signed.cat } : log.player;
  const mine = (log.awards ?? []).filter((a) => a.mine);
  const up = CATS.indexOf(p.to) > CATS.indexOf(p.cat), down = CATS.indexOf(p.to) < CATS.indexOf(p.cat);
  return (
    <Shell title={`FIM DA TEMPORADA ${log.year}`} className="standings season-end"
      action={<><button className="btn-red btn-next" onClick={onNext} autoFocus>TEMPORADA {log.year + 1} <ChevronRight size={18} /></button><button className="btn-ghost" onClick={onMenu}>MENU</button></>}>
      <div className={`se-me ${up ? 'up' : down ? 'down' : ''}`}>
        <span>{driver?.name ?? 'Você'} · {p.cat}</span>
        <b>{p.pos ? `P${p.pos}` : 'SEM EQUIPE'}</b>
        <em>{free && !signed ? (offers.length ? 'ACEITE UMA PROPOSTA PARA VOLTAR' : 'COMEÇA O ANO SEM EQUIPE') : up ? `${signed ? 'CONVIDADO PARA A' : 'SOBE PARA A'} ${p.to}!` : down ? `CAI PARA A ${p.to}` : p.cat === 'F1' ? 'SEGUE NA F1' : `FICA NA ${p.cat}`}</em>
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
          const ups = log.moves.filter((m) => m.from === lo && m.to === hi && !m.via), downs = log.moves.filter((m) => m.from === hi && m.to === lo && !m.via);
          const tUp = (log.teamMoves ?? []).filter((m) => m.from === lo && m.to === hi), tDown = (log.teamMoves ?? []).filter((m) => m.from === hi && m.to === lo);
          return (
            <section key={lo} className="st-card">
              <header><b>{lo} ⇄ {hi}</b><span>EQUIPES: SOBEM {TEAM_SWAP[lo]} · DESCEM {TEAM_SWAP[lo]}</span></header>
              <ul>
                {tUp.map((m) => <li key={m.team} className="up"><ArrowUp size={13} /> <b>{m.team}</b>{m.filled ? ' (vaga herdada)' : ''}</li>)}
                {tDown.map((m) => <li key={m.team} className="down"><ArrowDown size={13} /> <b>{m.team}</b></li>)}
                {(tUp.length ? [] : ups).map((m) => <li key={m.id} className={`up ${m.id === 'player' ? 'me' : ''}`}><ArrowUp size={13} /> {m.name}</li>)}
                {(tDown.length ? [] : downs).map((m) => <li key={m.id} className={`down ${m.id === 'player' ? 'me' : ''}`}><ArrowDown size={13} /> {m.name}</li>)}
              </ul>
              {tUp.length > 0 && <p className="st-rule">Pilotos: {[...ups, ...downs].map((m) => m.name).join(', ')}.</p>}
            </section>
          );
        })}
      </div>
      {log.news && log.news.length > 0 && (
        <section className="st-card mk-headlines">
          <header><b>MERCADO · FIM DE {log.year}</b><span>NOTÍCIAS</span></header>
          <ul className="mk-news">{log.news.slice(0, 14).map((t, i) => <li key={i}><p>{newsText(t, driver)}</p></li>)}</ul>
        </section>
      )}
      {log.moves.some((m) => m.via) && <p className="st-rule">Convites: {log.moves.filter((m) => m.via).map((m) => `${m.name} (${m.from} → ${m.to})`).join(', ')}.</p>}
      {log.retired.length > 0 && <p className="st-rule">Aposentados: {log.retired.join(', ')}. Entram estreantes no lugar.</p>}
    </Shell>
  );
}
