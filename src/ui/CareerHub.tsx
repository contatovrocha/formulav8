/**
 * Painel CARREIRA (como o modo carreira dos jogos de gerência): onde você está, dinheiro, pontos de
 * carreira e ranking geral, a temporada de todas as categorias (pilotos e equipes), o ranking somado
 * de todos os anos, a sua jornada temporada por temporada e os convites abertos.
 */
import { useState } from 'react';
import { Trophy, Wallet, Medal, TrendingUp } from 'lucide-react';
import type { DriverProfile, RacingCategory } from '../career/types';
import { TEAMS, type Team } from '../career/teams';
import { catTeam } from '../career/catTeams';
import { CardsProvider, useOpenCard } from './Cards';
import type { RaceEvent } from '../career/calendar';
import { CAREER_AWARD, CAREER_PERF, CATS, ROUNDS, brl, catStandings, liveCareer, type CareerWorld, type Offer } from '../career/world';
import { Shell } from './Flow';
import { CAT_COLOR, OfferList, Row, StarsCard, TeamRows } from './Standings';

type Tab = 'eu' | 'temporada' | 'geral' | 'historico' | 'calendario';

export function CareerHub({ world, playerPoints, driver, playerTeam, season, round, canSign, onAccept, onBack, onPlay }: {
  world: CareerWorld; playerPoints: Record<string, number>; driver: DriverProfile | null; playerTeam: Team; season: RaceEvent[]; round: number;
  canSign: boolean; onAccept: (o: Offer) => void; onBack: () => void; onPlay: () => void;
}) {
  const [tab, setTab] = useState<Tab>('eu');
  const [cat, setCat] = useState<RacingCategory>(world.playerCat);
  const st = world.stats;
  const table = catStandings(world, world.playerCat, playerPoints);
  const myPos = table.findIndex((s) => s.id === 'player') + 1;
  const live = liveCareer(world, playerPoints);
  const cp = live.drivers;
  // ranking geral: pontos de carreira somados + os do ano em curso (pesados)
  const all = [...world.drivers.map((d) => d.id), 'player'].map((id) => ({ id, pts: cp[id] ?? 0 })).sort((a, b) => b.pts - a.pts);
  const myRank = all.findIndex((x) => x.id === 'player') + 1;
  const hist = world.history ?? [];
  const titles = hist.filter((h) => h.pos === 1).length;
  const raced = [...new Set([...hist.map((h) => h.cat), world.playerCat])];
  const tabs: [Tab, string][] = [['eu', 'VOCÊ'], ['temporada', `TEMPORADA ${world.year}`], ['geral', 'RANKING GERAL'], ['historico', 'HISTÓRICO'], ['calendario', 'CALENDÁRIO']];
  return (
    <CardsProvider world={world} driver={driver} playerTeam={playerTeam}>
    <Shell title="CARREIRA" onBack={onBack} className="standings hub"
      action={<><button className="btn-red btn-next" onClick={onPlay}>CORRER</button><button className="btn-ghost" onClick={onBack}>MENU</button></>}>
      <nav className="hub-tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>

      {tab === 'eu' && (
        <>
          <div className="hub-cards">
            <div style={{ ['--cc' as string]: CAT_COLOR[world.playerCat] }}><small>CATEGORIA</small><b className="hub-cat">{world.playerCat}</b><span>{catTeam(world.playerCat, world.playerTeam).name} · etapa {Math.min(round + 1, ROUNDS[world.playerCat])}/{ROUNDS[world.playerCat]}</span></div>
            <div><Wallet size={18} /><small>NA SUA CONTA</small><b>{brl(world.money ?? 0)}</b><span>no ano: {brl(st?.earned ?? 0)}</span></div>
            <div><TrendingUp size={18} /><small>PONTOS DE CARREIRA</small><b>{cp.player ?? 0}</b><span>{myRank}º no ranking geral de {all.length}</span></div>
            <div><Trophy size={18} /><small>TÍTULOS</small><b>{titles}</b><span>já correu: {raced.join(', ')}</span></div>
          </div>
          <div className="hub-cards hub-season">
            <div><small>POSIÇÃO NO ANO</small><b>{world.cats[world.playerCat].done ? `P${myPos}` : '—'}</b><span>{playerPoints.player ?? 0} pts</span></div>
            <div><Medal size={18} /><small>VITÓRIAS · PÓDIOS</small><b>{st?.wins.player ?? 0} · {st?.podiums.player ?? 0}</b><span>no ano</span></div>
            <div><small>POSIÇÕES GANHAS</small><b>{st?.gained.player ?? 0}</b><span>largada → chegada, no ano</span></div>
          </div>
          {(world.offers?.length ?? 0) > 0 && (
            <section className="st-card se-inv">
              <header><b>CONVITES ABERTOS</b><span>{canSign ? 'VALEM ATÉ A 1ª CORRIDA DO ANO' : 'EXPIRADOS'}</span></header>
              {canSign ? <OfferList offers={world.offers!} onAccept={onAccept} /> : <p className="st-rule">A temporada já começou.</p>}
            </section>
          )}
          <p className="st-rule">Como funciona: cada corrida paga um prêmio (F4 até {brl(350_000)}, F1 até {brl(9_200_000)}). No fim do ano há prêmio para o campeão, para quem mais ganhou posições e para a equipe com mais pódios. Ranking geral (pontos de carreira, conta a cada corrida) = pontos das temporadas + desempenho + troféus (tabela na aba Ranking geral) + bônus por subir (F3 +50, F2 +100, F1 +200). Quem vai bem recebe convites de equipes no fim do ano, e o campeão pode pular uma categoria.</p>
        </>
      )}

      {tab === 'temporada' && (
        <>
          <nav className="st-tabs">
            {CATS.map((c) => <button key={c} className={c === cat ? 'on' : ''} style={{ ['--cc' as string]: CAT_COLOR[c] }} onClick={() => setCat(c)}><b>{c}</b><small>{c === world.playerCat ? 'VOCÊ' : 'SIMULADA'} · {world.cats[c].done}/{ROUNDS[c]}</small></button>)}
          </nav>
          <div className="st-grid" style={{ ['--cc' as string]: CAT_COLOR[cat] }}>
            <section className="st-card"><header><b>PILOTOS</b><span>{cat}</span></header>
              <ol className="st-list">{catStandings(world, cat, playerPoints).map((s, i) => <Row key={s.id} pos={i + 1} id={s.id} right={`${s.pts}`} driver={driver} playerTeam={playerTeam} />)}</ol></section>
            <section className="st-card"><header><b>EQUIPES</b><span>{cat}</span></header><TeamRows world={world} cat={cat} playerPoints={playerPoints} /></section>
            <StarsCard world={world} cat={cat} driver={driver} playerTeam={playerTeam} />
          </div>
        </>
      )}

      {tab === 'geral' && (
        <div className="st-grid">
          <section className="st-card st-howrank"><header><b>COMO O RANKING GERAL PONTUA</b><span>SÓ O QUE FOI CONQUISTADO NA CARREIRA</span></header>
            <p className="st-rule">Pontos de cada temporada (os mesmos da tabela do ano) + desempenho: Piloto Estrela da etapa +{CAREER_PERF.estrela} · vitória +{CAREER_PERF.vitoria} · pódio +{CAREER_PERF.podio} · cada ultrapassagem +{String(CAREER_PERF.posicao).replace('.', ',')}. Conta a cada corrida. No fim do ano, cada troféu soma pelo nível:</p>
            <table className="st-awardpts"><thead><tr><th>Prêmio do ano</th>{[...CATS].reverse().map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{([['campeao', 'Campeão'], ['vice', 'Vice'], ['terceiro', '3º lugar'], ['estrela', 'Piloto Estrela'], ['posicoes', 'Rei das Ultrapassagens'], ['construtores', 'Construtores (equipe)'], ['podios', 'Mais Pódios (equipe)'], ['pitstop', 'Pit Stop Mais Rápido (equipe)']] as const).map(([k, l]) => (
                <tr key={k}><td>{l}</td>{[...CATS].reverse().map((c) => <td key={c}>+{CAREER_AWARD[k][c]}</td>)}</tr>))}
                <tr><td>Subir de categoria</td><td>+200</td><td>+100</td><td>+50</td><td>—</td></tr>
              </tbody></table>
          </section>
          <section className="st-card"><header><b>PILOTOS · TODOS OS ANOS</b><span>PONTOS DE CARREIRA</span></header>
            <ol className="st-list">{all.slice(0, 40).concat(myRank > 40 ? [all[myRank - 1]] : []).map((s) => (
              <Row key={s.id} pos={all.indexOf(s) + 1} id={s.id} right={`${s.pts}`} driver={driver} playerTeam={playerTeam} />
            ))}</ol></section>
          <section className="st-card"><header><b>EQUIPES · TODOS OS ANOS</b><span>PONTOS DE CARREIRA</span></header>
            <ol className="st-list">{CATS.flatMap((c) => TEAMS.map((t) => ({ c, slot: t.id, pts: live.teams[`${c}:${t.id}`] ?? 0 }))).sort((a, b) => b.pts - a.pts).map((x, i) => {
              const t = catTeam(x.c, x.slot);
              return <TeamAll key={x.c + x.slot} pos={i + 1} t={t} cat={x.c} slot={x.slot} pts={x.pts} me={x.c === world.playerCat && x.slot === world.playerTeam} />;
            })}</ol></section>
        </div>
      )}

      {tab === 'historico' && (
        <div className="st-grid">
          <section className="st-card"><header><b>SUA JORNADA</b><span>{hist.length} {hist.length === 1 ? 'TEMPORADA' : 'TEMPORADAS'}</span></header>
            {hist.length ? (
              <ol className="st-list">{[...hist].reverse().map((h) => (
                <li key={h.year} className="st-row hub-hrow"><span className="st-pos">{h.year}</span><b style={{ color: CAT_COLOR[h.cat] }}>{h.cat}</b><small>{catTeam(h.cat, h.team).name} · P{h.pos} · {h.pts} pts · {h.wins}V {h.podiums}P · +{h.gained} pos</small><em>{brl(h.earned)}</em><span className="hub-to">{h.to === h.cat ? 'fica' : `${h.via === 'convite' ? 'convite' : CATS.indexOf(h.to) > CATS.indexOf(h.cat) ? 'subiu' : 'desceu'} → ${h.to}`}</span></li>
              ))}</ol>
            ) : <p className="st-empty">Sua primeira temporada ainda está em andamento. Cada ano terminado fica guardado aqui para sempre.</p>}
          </section>
          <section className="st-card"><header><b>CAMPEÕES</b><span>POR ANO</span></header>
            {world.log.length ? (
              <ol className="st-list">{[...world.log].reverse().map((l) => (
                <li key={l.year} className="st-row hub-crow"><span className="st-pos">{l.year}</span><small>{CATS.map((c) => `${c}: ${l.champions[c] ?? '—'}`).join(' · ')}</small></li>
              ))}</ol>
            ) : <p className="st-empty">Nenhuma temporada terminada ainda.</p>}
          </section>
        </div>
      )}

      {tab === 'calendario' && (
        <section className="st-card"><header><b>CALENDÁRIO {world.playerCat}</b><span>{season.length} ETAPAS · {world.year}</span></header>
          <ol className="st-list">{season.map((e, i) => (
            <li key={e.round} className={`st-row hub-hrow ${i === round ? 'me' : ''}`}><span className="st-pos">{e.round}</span><b>{e.short}</b><small>{e.date}{e.night ? ' · noite' : ''}</small><em>{i < round ? 'feita' : i === round ? 'próxima' : ''}</em></li>
          ))}</ol></section>
      )}
    </Shell>
    </CardsProvider>
  );
}

function TeamAll({ pos, t, cat, slot, pts, me }: { pos: number; t: Team; cat: RacingCategory; slot: string; pts: number; me: boolean }) {
  const open = useOpenCard();
  return (
    <li className={`st-row st-trow click ${me ? 'me' : ''}`} onClick={() => open?.({ k: 'team', cat, slot })}>
      <span className="st-pos">{pos}</span><i className="st-team" style={{ background: t.color, boxShadow: `inset 0 0 0 2px ${t.accent}` }} /><b>{t.name}</b><small style={{ color: CAT_COLOR[cat] }}>{cat}</small><em>{pts}</em>
    </li>
  );
}
