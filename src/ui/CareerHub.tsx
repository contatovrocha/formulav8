/**
 * Painel CARREIRA (como o modo carreira dos jogos de gerência): onde você está, dinheiro, pontos de
 * carreira e ranking geral, a temporada de todas as categorias (pilotos e equipes), o ranking somado
 * de todos os anos, a sua jornada temporada por temporada e os convites abertos.
 */
import { useState } from 'react';
import { Trophy, Wallet, TrendingUp, Flag, ChevronsUp, Mail } from 'lucide-react';
import type { DriverProfile, RacingCategory } from '../career/types';
import { TEAMS, type Team } from '../career/teams';
import { catTeam } from '../career/catTeams';
import { CardsProvider, Trophy3, useOpenCard } from './Cards';
import { Face, TeamLogo, TeamGridRow, band, splitName } from './GridBoard';
import { who } from './Results';
import { CIRCUIT_COUNTRY, Flag as FlagImg, circuitPhoto } from './media';
import { trophyImg, wonTrophies } from '../career/trophies';
import type { AwardKind } from '../career/world';
import type { RaceEvent } from '../career/calendar';
import { CAREER_AWARD, CAREER_PERF, CATS, ROUNDS, brl, catStandings, liveCareer, type CareerWorld, type Offer } from '../career/world';
import { Shell } from './Flow';
import { CAT_COLOR, Row, StarsCard, TeamRows } from './Standings';
import { ArchivedSeason, MarketPanel, NewsList, OffersBoard, YouMarket } from './Market';
import { hasMarket, latestNews, market } from '../career/market';
import { fin, hasFin } from '../career/finance';
import { asksOf } from '../career/asks';
import { SponsorPanel } from './Sponsor';
import { AskPanel } from './Asks';
import { FreeAgentPanel } from './FreeAgent';
import { RoundModal, RoundsList, roundOf } from './Rounds';

type Tab = 'eu' | 'propostas' | 'patrocinio' | 'mercado' | 'temporada' | 'geral' | 'historico' | 'calendario';

export function CareerHub({ world, playerPoints, driver, playerTeam, season, round, canSign, onAccept, onBack, onPlay, onWorld, onContinue, onAcceptMid, onDeclineMid }: {
  world: CareerWorld; playerPoints: Record<string, number>; driver: DriverProfile | null; playerTeam: Team; season: RaceEvent[]; round: number;
  canSign: boolean; onAccept: (o: Offer) => void; onBack: () => void; onPlay: () => void; onWorld: (w: CareerWorld) => void;
  /** sem equipe: avança uma etapa (simulada) */
  onContinue?: () => void; onAcceptMid?: () => void; onDeclineMid?: () => void;
}) {
  const free = !!world.free;
  const seasonDone = !free && round >= season.length; // todas as etapas corridas: o botão abre o fim de ano
  const freeDone = world.cats[world.playerCat].done;
  const freeOver = free && freeDone >= ROUNDS[world.playerCat];
  const spN = hasFin(world) ? fin(world).offers.length + asksOf(world).filter((a) => a.status === 'contraproposta').length : 0;
  const offersOpen = canSign && (world.offers?.length ?? 0) > 0;
  const must = hasMarket(world) && !!market(world).mustChoose && offersOpen;
  const [tab, setTab] = useState<Tab>(offersOpen ? 'propostas' : 'eu');
  const [gate, setGate] = useState(false);
  const [year, setYear] = useState<number>(world.year);
  const [cat, setCat] = useState<RacingCategory>(world.playerCat);
  const [calOpen, setCalOpen] = useState<number | null>(null);
  /** abre uma temporada inteira (histórico, campeões) */
  const openYear = (y: number, c?: RacingCategory) => { setYear(y); if (c) setCat(c); setTab('temporada'); window.scrollTo({ top: 0 }); };
  const st = world.stats;
  const table = catStandings(world, world.playerCat, playerPoints);
  const myPos = table.findIndex((s) => s.id === 'player') + 1;
  const myPts = table.find((s) => s.id === 'player')?.pts ?? 0;
  const live = liveCareer(world, playerPoints);
  const cp = live.drivers;
  // ranking geral: pontos de carreira somados + os do ano em curso (pesados)
  const all = [...world.drivers.map((d) => d.id), 'player'].map((id) => ({ id, pts: cp[id] ?? 0 })).sort((a, b) => b.pts - a.pts);
  const myRank = all.findIndex((x) => x.id === 'player') + 1;
  const hist = world.history ?? [];
  const titles = hist.filter((h) => h.pos === 1).length;
  const raced = [...new Set([...hist.map((h) => h.cat), world.playerCat])];
  const tabs: [Tab, string][] = [['eu', 'VOCÊ'], ['propostas', `PROPOSTAS${offersOpen ? ` (${world.offers!.length})` : ''}`], [ 'patrocinio', `PATROCÍNIO${spN ? ` (${spN})` : ''}`], ['mercado', 'MERCADO'], ['temporada', 'TEMPORADA'], ['geral', 'RANKING GERAL'], ['historico', 'HISTÓRICO'], ['calendario', 'CALENDÁRIO']];
  const archive = hasMarket(world) ? market(world).seasons : [];
  const years = [...new Set([world.year, ...archive.map((s) => s.year), ...world.log.map((l) => l.year)])].sort((a, b) => b - a);
  const arch = archive.find((s) => s.year === year);
  const oldLog = world.log.find((l) => l.year === year);
  // CORRER na 1ª etapa com propostas abertas: confirma antes (ou obriga a escolher, se não renovaram)
  const play = () => { if (offersOpen && !gate) { setGate(true); return; } onPlay(); };
  return (
    <CardsProvider world={world} driver={driver} playerTeam={playerTeam}>
    <Shell title="CARREIRA" onBack={onBack} className="standings hub"
      action={<>{free && onContinue ? <button className="btn-red btn-next" onClick={onContinue}>{freeOver ? 'FIM DA TEMPORADA' : 'CONTINUAR'}</button> : <button className="btn-red btn-next" onClick={play}>{seasonDone ? 'INICIAR NOVA TEMPORADA' : 'CORRER'}</button>}<button className="btn-ghost" onClick={onBack}>MENU</button></>}>
      <nav className="hub-tabs">{tabs.map(([k, l]) => <button key={k} className={`${tab === k ? 'on' : ''} ${k === 'propostas' && offersOpen ? 'hot' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</nav>
      {gate && (
        <div className="mk-gate" role="dialog" aria-modal="true" aria-labelledby="mk-gate-t">
          <div>
            <h3 id="mk-gate-t">{must ? 'Escolha uma equipe antes de correr' : 'Você tem propostas abertas'}</h3>
            <p>{must ? 'A sua equipe não renovou com você. Aceite uma das propostas para disputar a temporada.' : `Elas valem só até a 1ª etapa. Depois de correr, você fica na ${catTeam(world.playerCat, world.playerTeam).name} até o fim do ano.`}</p>
            <div className="mk-gate-a">
              <button className="btn-red" autoFocus onClick={() => { setGate(false); setTab('propostas'); }}>VER PROPOSTAS</button>
              {!must && <button className="btn-ghost" onClick={() => { setGate(false); onPlay(); }}>CORRER ASSIM MESMO</button>}
            </div>
          </div>
        </div>
      )}

      {tab === 'eu' && (() => {
        const b = free ? { c1: "#2b3038", c2: "#171a20", dark: false } : band(playerTeam);
        const [first, lastN] = splitName(driver?.name ?? 'Você');
        const meW = who('player', driver, playerTeam);
        const top = table.slice(0, 5);
        const showMe = myPos > 5;
        const news = hasMarket(world) ? (world.cats[world.playerCat].done === 0 && latestNews(world).length ? latestNews(world) : [...market(world).news].reverse()).slice(0, 6) : [];
        return (
        <>
          <section className={`ch-hero ${b.dark ? 'ink' : ''}`} style={{ ['--c1' as string]: b.c1, ['--c2' as string]: b.c2, ['--cc' as string]: CAT_COLOR[world.playerCat] }}>
            <span className="ch-face"><Face w={meW} driver={driver} /></span>
            <div className="ch-id">
              <span className="ch-kick"><b>{world.playerCat}</b> TEMPORADA {world.year} · ETAPA {Math.min((free ? freeDone : round) + 1, ROUNDS[world.playerCat])}/{ROUNDS[world.playerCat]}</span>
              <h2>{first && <small>{first}</small>}{lastN}</h2>
              {free ? <span className="ch-team fa-none">SEM EQUIPE<i>#{driver?.number ?? 27}</i></span>
                : <span className="ch-team"><TeamLogo team={playerTeam} size={26} />{playerTeam.name}<i>#{driver?.number ?? 27}</i></span>}
            </div>
            <div className="ch-pos">
              <small>NO CAMPEONATO</small>
              <b>{world.cats[world.playerCat].done && myPos ? `P${myPos}` : '—'}</b>
              <span>{myPts} PONTOS</span>
            </div>
          </section>

          <div className="ch-tiles">
            <div><Wallet size={18} /><b>{brl(world.money ?? 0)}</b><small>NA SUA CONTA</small><span>no ano {brl(st?.earned ?? 0)}</span></div>
            <div><TrendingUp size={18} /><b>{cp.player ?? 0}</b><small>PONTOS DE CARREIRA</small><span>{myRank}º de {all.length} no ranking geral</span></div>
            <div><Trophy size={18} /><b>{titles}</b><small>{titles === 1 ? 'TÍTULO' : 'TÍTULOS'}</small><span>já correu {raced.join(' · ')}</span></div>
            <div><Flag size={18} /><b>{st?.wins.player ?? 0}</b><small>VITÓRIAS NO ANO</small><span>{st?.podiums.player ?? 0} pódios</span></div>
            <div><ChevronsUp size={18} /><b>{st?.gained.player ?? 0}</b><small>POSIÇÕES GANHAS</small><span>largada → chegada</span></div>
          </div>

          {free && <FreeAgentPanel world={world} onAccept={() => onAcceptMid?.()} onDecline={() => onDeclineMid?.()} onContinue={onContinue} />}

          {offersOpen && <button className="ch-alert" onClick={() => setTab('propostas')}><Mail size={18} /><span className="ch-alert-t">Você tem <b>{world.offers!.length} {world.offers!.length === 1 ? 'proposta aberta' : 'propostas abertas'}</b> até a 1ª etapa</span><span>VER ›</span></button>}

          <div className="ch-cols">
            <section className="ch-panel">
              <header><h3>CLASSIFICAÇÃO <em>{world.playerCat}</em></h3><button className="mk-link" onClick={() => setTab('temporada')}>VER TUDO ›</button></header>
              <ol className="gb-list">
                {top.map((s, i) => <Row key={s.id} big={i === 0} pos={i + 1} id={s.id} right={`${s.pts}`} unit="PTS" driver={driver} playerTeam={playerTeam} />)}
                {showMe && myPos > 0 && <Row pos={myPos} id="player" right={`${myPts}`} unit="PTS" driver={driver} playerTeam={playerTeam} />}
              </ol>
            </section>
            <section className="ch-panel">
              <header><h3>MANCHETES</h3>{hasMarket(world) && <button className="mk-link" onClick={() => setTab('mercado')}>MERCADO ›</button>}</header>
              {news.length ? <NewsList items={news} driver={driver} /> : <p className="st-empty">As manchetes aparecem depois da primeira corrida.</p>}
            </section>
          </div>

          <TrophyRoom world={world} />

          <YouMarket world={world} />
          <details className="ch-how"><summary>COMO FUNCIONA A CARREIRA</summary>
            <p>Cada corrida paga um prêmio (F4 até {brl(350_000)}, F1 até {brl(9_200_000)}). No fim do ano há prêmio para o campeão, para quem mais ganhou posições e para a equipe com mais pódios. Ranking geral (pontos de carreira, conta a cada corrida) = pontos das temporadas + desempenho + troféus (tabela na aba Ranking geral) + bônus por subir (F3 +50, F2 +100, F1 +200). Quem vai bem recebe convites de equipes no fim do ano, e o campeão pode pular uma categoria.</p>
          </details>
        </>
        );
      })()}

      {tab === 'propostas' && <div className="sp-wrap"><AskPanel world={world} onWorld={onWorld} compact /><OffersBoard world={world} canSign={canSign} onAccept={onAccept} driver={driver} playerTeam={playerTeam} /></div>}

      {tab === 'patrocinio' && <div className="sp-wrap"><AskPanel world={world} onWorld={onWorld} /><SponsorPanel world={world} onWorld={onWorld} /></div>}
      {tab === 'mercado' && <MarketPanel world={world} playerPoints={playerPoints} driver={driver} playerTeam={playerTeam} />}

      {tab === 'temporada' && (
        <>
          <div className="mk-season">
            <label htmlFor="mk-season-y">TEMPORADA</label>
            <select id="mk-season-y" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y} value={y}>{y}{y === world.year ? ' · em andamento' : ''}</option>)}</select>
          </div>
          <nav className="st-tabs">
            {CATS.map((c) => <button key={c} className={c === cat ? 'on' : ''} style={{ ['--cc' as string]: CAT_COLOR[c] }} onClick={() => setCat(c)}><b>{c}</b><small>{c === world.playerCat ? 'VOCÊ' : 'SIMULADA'} · {world.cats[c].done}/{ROUNDS[c]}</small></button>)}
          </nav>
          <RoundsList key={`${year}${cat}`} world={world} year={year} cat={cat} driver={driver} />
          {year !== world.year ? (arch ? <ArchivedSeason s={arch} cat={cat} driver={driver} playerTeam={playerTeam} /> : (
            <section className="st-card"><header><b>TEMPORADA {year}</b><span>RESUMO</span></header>
              <p className="st-rule">Esta temporada é de antes do arquivo completo: ficaram guardados os campeões{oldLog?.teamChamp ? ' e as equipes campeãs' : ''}. Do fim de 2027 em diante, cada ano guarda pilotos, equipes, ranking geral e quem subiu e caiu.</p>
              <ol className="st-list">{CATS.map((c) => <li key={c} className="st-row hub-crow"><span className="st-pos" style={{ color: CAT_COLOR[c] }}>{c}</span><small>Campeão: {oldLog?.champions[c] ?? '—'} · Equipe: {oldLog?.teamChamp?.[c] ?? '—'}</small></li>)}</ol>
            </section>)) : (
          <div className="st-grid" style={{ ['--cc' as string]: CAT_COLOR[cat] }}>
            <section className="st-card"><header><b>PILOTOS</b><span>{cat}</span></header>
              <ol className="gb-list">{catStandings(world, cat, playerPoints).map((s, i) => <Row key={s.id} big={i < 3} pos={i + 1} id={s.id} right={`${s.pts}`} unit="PTS" driver={driver} playerTeam={playerTeam} />)}</ol></section>
            <section className="st-card"><header><b>EQUIPES</b><span>{cat}</span></header><TeamRows world={world} cat={cat} playerPoints={playerPoints} /></section>
            <StarsCard world={world} cat={cat} driver={driver} playerTeam={playerTeam} />
          </div>)}
        </>
      )}

      {tab === 'geral' && (
        <div className="st-grid">
          <section className="st-card"><header><b>PILOTOS · TODOS OS ANOS</b><span>PONTOS DE CARREIRA</span></header>
            <ol className="gb-list">{all.slice(0, 40).concat(myRank > 40 ? [all[myRank - 1]] : []).map((s) => {
              const p = all.indexOf(s) + 1;
              return <Row key={s.id} big={p <= 3} pos={p} id={s.id} right={`${s.pts}`} unit="PTS" driver={driver} playerTeam={playerTeam} />;
            })}</ol></section>
          <section className="st-card"><header><b>EQUIPES · TODOS OS ANOS</b><span>PONTOS DE CARREIRA</span></header>
            <ol className="gb-list">{CATS.flatMap((c) => TEAMS.map((t) => ({ c, slot: t.id, pts: live.teams[`${c}:${t.id}`] ?? 0 }))).sort((a, b) => b.pts - a.pts).map((x, i) => {
              const t = catTeam(x.c, x.slot);
              return <TeamAll key={x.c + x.slot} big={i < 3} pos={i + 1} t={t} cat={x.c} slot={x.slot} pts={x.pts} me={x.c === world.playerCat && x.slot === world.playerTeam} />;
            })}</ol></section>
          <details className="ch-how st-howrank"><summary>COMO O RANKING GERAL PONTUA</summary>
            <p>Pontos de cada temporada (os mesmos da tabela do ano) + desempenho: Piloto Estrela da etapa +{CAREER_PERF.estrela} · vitória +{CAREER_PERF.vitoria} · pódio +{CAREER_PERF.podio} · cada ultrapassagem +{String(CAREER_PERF.posicao).replace('.', ',')}. Conta a cada corrida. No fim do ano, cada troféu soma pelo nível:</p>
            <table className="st-awardpts"><thead><tr><th>Prêmio do ano</th>{[...CATS].reverse().map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{([['campeao', 'Campeão'], ['vice', 'Vice'], ['terceiro', '3º lugar'], ['estrela', 'Estrela do Ano'], ['posicoes', 'Rei das Ultrapassagens'], ['construtores', 'Construtores (equipe)'], ['podios', 'Mais Pódios (equipe)'], ['pitstop', 'Pit Stop Mais Rápido (equipe)']] as const).map(([k, l]) => (
                <tr key={k}><td>{l}</td>{[...CATS].reverse().map((c) => <td key={c}>+{CAREER_AWARD[k][c]}</td>)}</tr>))}
                <tr><td>Subir de categoria</td><td>+200</td><td>+100</td><td>+50</td><td>—</td></tr>
              </tbody></table>
          </details>
        </div>
      )}

      {tab === 'historico' && (
        <>
          <h3 className="ch-h">SUA JORNADA <em>{hist.length} {hist.length === 1 ? 'TEMPORADA' : 'TEMPORADAS'}</em></h3>
          {hist.length ? (
            <div className="ch-seasons">{[...hist].reverse().map((h) => {
              const t = catTeam(h.cat, h.team); const b2 = band(t);
              const moved = h.to === h.cat ? 'FICOU' : `${h.via === 'convite' ? 'CONVITE' : CATS.indexOf(h.to) > CATS.indexOf(h.cat) ? 'SUBIU' : 'CAIU'} → ${h.to}`;
              return (
                <article key={h.year} role="button" tabIndex={0} title={`Abrir a temporada ${h.year}`} onClick={() => openYear(h.year, h.cat)} onKeyDown={(e) => { if (e.key === 'Enter') openYear(h.year, h.cat); }} className={`ch-season ch-click ${b2.dark ? 'ink' : ''} ${h.pos === 1 ? 'champ' : ''}`} style={{ ['--c1' as string]: b2.c1, ['--c2' as string]: b2.c2, ['--cc' as string]: CAT_COLOR[h.cat] }}>
                  <header><b>{h.year}</b><span className="ch-cat">{h.cat}</span><TeamLogo team={t} size={22} /><em>{t.name}</em></header>
                  <div className="ch-sbig"><b>P{h.pos}</b><span>{h.pts} PTS</span>{h.pos === 1 && <Trophy size={22} />}</div>
                  <ul><li><b>{h.wins}</b>vitórias</li><li><b>{h.podiums}</b>pódios</li><li><b>+{h.gained}</b>posições</li><li><b>{brl(h.earned)}</b>ganhos</li></ul>
                  <footer>{moved}</footer>
                </article>
              );
            })}</div>
          ) : <p className="st-empty ch-emptybox">Sua primeira temporada ainda está em andamento. Cada ano terminado fica guardado aqui para sempre.</p>}
          <h3 className="ch-h">CAMPEÕES <em>POR ANO</em></h3>
          {world.log.length ? (
            <div className="ch-champs">{[...world.log].reverse().map((l) => (
              <article key={l.year} className="ch-click" role="button" tabIndex={0} title={`Abrir a temporada ${l.year}`} onClick={() => openYear(l.year)} onKeyDown={(e) => { if (e.key === 'Enter') openYear(l.year); }}><b>{l.year}</b><ul>{[...CATS].reverse().map((c) => <li key={c} style={{ ['--cc' as string]: CAT_COLOR[c] }} onClick={(e) => { e.stopPropagation(); openYear(l.year, c); }}><span>{c}</span>{l.champions[c] ?? '—'}</li>)}</ul></article>
            ))}</div>
          ) : <p className="st-empty ch-emptybox">Nenhuma temporada terminada ainda.</p>}
        </>
      )}

      {tab === 'calendario' && (
        <>
          <h3 className="ch-h">CALENDÁRIO {world.playerCat} <em>{season.length} ETAPAS · {world.year}</em></h3>
          <div className="ch-cal">{season.map((e, i) => (
            <article key={e.round} className={`${i < world.cats[world.playerCat].done ? 'done' : i === world.cats[world.playerCat].done ? 'next' : ''} ${roundOf(world, world.year, world.playerCat, i) ? 'ch-click' : ''}`} onClick={() => { if (roundOf(world, world.year, world.playerCat, i)) setCalOpen(i); }}>
              <span className="ch-calph" style={{ backgroundImage: `url(${circuitPhoto(e.layout)})` }} />
              <span className="ch-calr">ETAPA {String(e.round).padStart(2, '0')}</span>
              <b><FlagImg code={CIRCUIT_COUNTRY[e.layout]} /> {e.short}</b>
              <small>{e.date}{e.night ? ' · noite' : ''}</small>
              <em>{roundOf(world, world.year, world.playerCat, i) ? 'VER RESULTADO ›' : i < world.cats[world.playerCat].done ? 'FEITA' : i === world.cats[world.playerCat].done ? 'PRÓXIMA' : ''}</em>
            </article>
          ))}</div>
          {calOpen != null && <RoundModal world={world} year={world.year} cat={world.playerCat} round={calOpen} driver={driver} onClose={() => setCalOpen(null)} />}
        </>
      )}
    </Shell>
    </CardsProvider>
  );
}

/** Sala de troféus do jogador: prêmios do ano e troféus de circuito; os que faltam aparecem apagados. */
function TrophyRoom({ world }: { world: CareerWorld }) {
  const rc = world.rec?.player;
  const awards = [...(rc?.awards ?? [])].reverse();
  const circ = wonTrophies(rc?.circuits);
  const goals: { kind: AwardKind; cat: RacingCategory }[] = [...CATS].map((c) => ({ kind: 'campeao' as AwardKind, cat: c })).concat([{ kind: 'estrela', cat: world.playerCat }, { kind: 'posicoes', cat: world.playerCat }])
    .filter((g) => !awards.some((a) => a.kind === g.kind && a.cat === g.cat));
  return (
    <section className="ch-panel ch-trophies">
      <header><h3>SALA DE TROFÉUS</h3>{(() => { const n = awards.length + circ.reduce((k, c) => k + c.n, 0); return <span>{n} {n === 1 ? 'CONQUISTA' : 'CONQUISTAS'}</span>; })()}</header>
      {awards.length > 0 && <><h4>PRÊMIOS</h4><div className="ch-shelf">{awards.map((a, i) => <Trophy3 key={i} kind={a.kind} cat={a.cat} sub={a.round != null ? `Etapa ${a.round + 1} · ${a.cat} ${a.year}` : `${a.cat} · ${a.year}`} />)}</div></>}
      {circ.length > 0 && <><h4>TROFÉUS DE CIRCUITO</h4><div className="ch-shelf">{circ.map(({ t, n }) => (
        <figure key={t.id} className="trophy"><img src={trophyImg(t.id)} alt="" loading="lazy" draggable={false} /><figcaption><b>{t.circuit}</b><small>{n}x vencedor</small></figcaption></figure>
      ))}</div></>}
      <h4>PARA CONQUISTAR</h4>
      <div className="ch-shelf locked">{goals.map((g) => <Trophy3 key={g.kind + g.cat} kind={g.kind} cat={g.cat} sub="a conquistar" />)}</div>
    </section>
  );
}

function TeamAll({ pos, t, cat, slot, pts, me, big }: { pos: number; t: Team; cat: RacingCategory; slot: string; pts: number; me: boolean; big: boolean }) {
  const open = useOpenCard();
  return <TeamGridRow big={big} pos={pos} team={t} value={pts} unit="PTS" sub={`${cat} · ${t.tag}`} me={me} onClick={() => open?.({ k: 'team', cat, slot })} />;
}
