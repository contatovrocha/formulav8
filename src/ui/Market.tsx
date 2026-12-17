/**
 * Telas do mercado (career/market.ts): sua relação com a equipe (Diretoria e Torcida), propostas com
 * ANALISAR/ACEITAR, Mercado de transferências (projeção "se a temporada acabasse hoje", renovações,
 * pedidos das torcidas, transferências por ano), notícias da rodada e as temporadas guardadas.
 */
import { useState } from 'react';
import { ArrowDown, ArrowUp, Heart, Megaphone, Newspaper, Star, TriangleAlert, Trophy } from 'lucide-react';
import type { DriverProfile, RacingCategory } from '../career/types';
import type { Team } from '../career/teams';
import { catTeam } from '../career/catTeams';
import { CATS, ROUNDS, brl, catDrivers, catStandings, type CareerWorld, type Offer } from '../career/world';
import {
  RENEWAL_LABEL, CREDIT_MAX, INTEREST_LABEL, brandName, champMeta, interestsNow, seasonTable, seasonTarget, teamClimbs, carRank, confOf, confidence, credit, renewalOf, driverFans, expectedPos, fanRequests, fmtFans, hasMarket, isIdol, market, planTeamMoves,
  prestige, relOf, renewal, teamFans, VOCE, type NewsItem, type SeasonArchive, type Transfer,
} from '../career/market';
import { useOpenCard } from './Cards';
import { sponsorById } from '../career/sponsors';
import { personOf } from '../career/roster';
import { myPhoto, photoUrl } from './media';
import { who } from './Results';
import { CAT_COLOR, Row } from './Standings';
import { Slash } from './Slash';

const pct = (v: number) => `${Math.round(v)}%`;

export function Meter({ label, v, hint }: { label: string; v: number; hint?: string }) {
  const tone = v < 30 ? 'bad' : v < 50 ? 'mid' : v >= 80 ? 'top' : 'ok';
  return (
    <div className={`mk-meter ${tone}`}>
      <Slash v={v / 100} n={20} label={label} value={pct(v)} />
      {hint && <small>{hint}</small>}
    </div>
  );
}

export const Stars = ({ n }: { n: number }) => <span className="mk-stars" aria-label={`${n} de 5 estrelas`}>{[1, 2, 3, 4, 5].map((k) => <Star key={k} size={12} className={k <= n ? 'on' : ''} />)}</span>;

const STATUS_CLASS = { renova: 'ok', talvez: 'mid', dispensa: 'bad' } as const;

/** VOCÊ: Diretoria, Torcida, confiança de renovação, fãs, prestígio da equipe, aviso de cobrança. */
export function YouMarket({ world }: { world: CareerWorld }) {
  if (!hasMarket(world)) return null;
  const rel = relOf(world, 'player');
  const cr = credit(world, 'player');
  const st = renewal(rel, cr.v);
  const conf = confidence(rel, cr.v);
  const t = catTeam(world.playerCat, world.playerTeam);
  const m = market(world);
  return (
    <section className="st-card mk-you">
      <header><b>SUA RELAÇÃO COM A {t.name.toUpperCase()}</b><span className={`mk-badge ${STATUS_CLASS[st]}`}>{RENEWAL_LABEL[st].toUpperCase()}{isIdol(rel) ? ' · ÍDOLO' : ''}</span></header>
      {rel.dir < 30 && <p className="mk-warn"><TriangleAlert size={15} /> A diretoria cobra resultado nas próximas 2 etapas. A demissão só acontece no fim do ano, mas a confiança está baixa.</p>}
      {m.mustChoose && <p className="mk-warn"><TriangleAlert size={15} /> A equipe não renovou com você. Escolha uma proposta na aba PROPOSTAS antes da 1ª etapa.</p>}
      <div className="mk-meters">
        <Meter label="DIRETORIA" v={rel.dir} hint="Lenta: olha a temporada inteira (posição esperada pelo carro, colega de equipe)." />
        <Meter label="TORCIDA" v={rel.tor} hint="Rápida e emocional: vitórias, remontadas, pódios. Acima de 80% por 2 anos = ídolo." />
        <Meter label="CONFIANÇA" v={Math.min(100, conf)} hint={`70% diretoria + 30% torcida (+10 se ídolo) + crédito pelo histórico (até +${CREDIT_MAX}). 60+ renova; 50 a 59 só se não acharem alguém melhor; abaixo de 50 não renova.`} />
      </div>
      <p className="st-rule mk-credit">{cr.v ? <>Crédito pelo histórico <b>+{cr.v}</b> na confiança: {cr.parts.join(' · ')}.</> : 'Crédito pelo histórico: ainda nenhum. Ficar no top 25 do ranking geral, subir de categoria com a equipe, levá-la ao top 10 das equipes ou ganhar títulos aumenta a confiança da diretoria.'}</p>
      {(() => {
        const done = world.cats[world.playerCat].done;
        const tg = !world.free && done ? seasonTarget(world, world.playerCat, 'player', seasonTable(world, world.playerCat), done, teamClimbs(world, seasonTable(world, world.playerCat))) : null;
        return tg ? <p className="st-rule mk-credit">A diretoria olha o ano: <b>{tg.parts.join(' · ')}</b>. A cada etapa ela caminha para {Math.round(tg.v)}%.</p> : null;
      })()}
      <div className="mk-facts">
        <span><Heart size={14} /> Seus fãs <b>{fmtFans(driverFans(world, 'player'))}</b></span>
        <span>Equipe <Stars n={prestige(world, world.playerCat, world.playerTeam)} /> · <b>{fmtFans(teamFans(world, world.playerCat, world.playerTeam))}</b> fãs</span>
        <span>Carro <b>{carRank(world, world.playerCat, world.playerTeam)}º</b> da {world.playerCat} · meta no campeonato <b>P{Math.round(champMeta(world, world.playerCat, world.playerTeam))}</b> · chegada média P{Math.round(expectedPos(world, world.playerCat, world.playerTeam))}</span>
        {m.salary ? <span>Salário <b>{brl(m.salary)}</b> por etapa</span> : null}
      </div>
    </section>
  );
}

/** Uma proposta: ANALISAR abre os detalhes; ACEITAR assina. A da sua equipe pergunta se quer continuar. */
function OfferItem({ world, o, canSign, onAccept, driver, playerTeam }: { world: CareerWorld; o: Offer; canSign: boolean; onAccept: (o: Offer) => void; driver: DriverProfile | null; playerTeam: Team }) {
  const [open, setOpen] = useState(false);
  const openCard = useOpenCard();
  const t = catTeam(o.cat, o.team);
  const rank = carRank(world, o.cat, o.team);
  const mate = o.mate ? who(o.mate, driver, playerTeam) : null;
  const label = o.own ? 'RENOVAÇÃO' : (o.label ?? 'Possível').toUpperCase();
  return (
    <li className={`mk-offer ${o.own ? 'own' : ''}`} style={{ ['--tc' as string]: t.color, ['--cc' as string]: CAT_COLOR[o.cat] }}>
      <div className="mk-ohead">
        <span className="se-ocat">{o.cat}</span>
        <div>
          <b>{o.own ? (o.extra ? `PROPOSTA EXTRAORDINÁRIA: fique na ${t.name}` : `Quer continuar na ${t.name}?`) : t.name}</b>
          <small>{o.why}{o.requested ? ' · a torcida pediu você' : ''}</small>
          {o.sponsors?.length ? <span className="se-extra">{o.sponsors.map((id) => <span key={id}>{sponsorById(id)?.name ?? id}</span>)}<span>patrocinadores que chegam com a subida</span></span> : null}
        </div>
        <span className={`mk-badge ${o.own || o.label === 'Possível' ? 'ok' : o.label === 'Difícil' ? 'mid' : 'bad'}`}>{label}</span>
        <button className="btn-ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'FECHAR' : 'ANALISAR'}</button>
        <button className="btn-red" disabled={!canSign} onClick={() => onAccept(o)}>{o.own ? 'RENOVAR' : 'ACEITAR'}</button>
      </div>
      {open && (
        <dl className="mk-odet">
          <div><dt>CARRO</dt><dd>{rank}º de 11 na {o.cat}</dd></div>
          <div><dt>META DA DIRETORIA</dt><dd>terminar perto de P{Math.round(expectedPos(world, o.cat, o.team))}</dd></div>
          <div><dt>LUVAS (NA ASSINATURA)</dt><dd>{brl(o.salary)}</dd></div>
          <div><dt>SALÁRIO</dt><dd>{o.perRace ? `${brl(o.perRace)} por etapa · ${brl(o.perRace * ROUNDS[o.cat])} no ano` : '—'}</dd></div>
          <div><dt>PRESTÍGIO</dt><dd><Stars n={prestige(world, o.cat, o.team)} /> · {fmtFans(teamFans(world, o.cat, o.team))} fãs</dd></div>
          <div><dt>INTERESSE DA DIRETORIA</dt><dd>{o.interest ?? '—'}{o.interest != null ? '/100' : ''}</dd></div>
          <div className="wide"><dt>COMPANHEIRO</dt><dd>{mate ? <button className="mk-link" onClick={() => openCard?.({ k: 'driver', id: o.mate! })}>{mate.name} › ver ficha</button> : 'a definir'}</dd></div>
        </dl>
      )}
    </li>
  );
}

export function OffersBoard({ world, canSign, onAccept, driver, playerTeam }: { world: CareerWorld; canSign: boolean; onAccept: (o: Offer) => void; driver: DriverProfile | null; playerTeam: Team }) {
  const offers = world.offers ?? [];
  const must = hasMarket(world) && market(world).mustChoose;
  return (
    <section className="st-card mk-offers">
      <header><b>{!offers.length && interestsNow(world).length ? `EQUIPES DE OLHO EM VOCÊ PARA ${world.year + 1}` : `PROPOSTAS PARA ${world.year}`}</b><span>{canSign ? 'ABERTAS ATÉ A 1ª ETAPA' : offers.length ? 'FECHADAS' : interestsNow(world).length ? `${interestsNow(world).length} INTERESSADA${interestsNow(world).length > 1 ? 'S' : ''}` : 'NENHUMA AGORA'}</span></header>
      {must && <p className="mk-warn"><TriangleAlert size={15} /> A sua equipe não renovou. Você precisa escolher uma destas propostas antes de correr.</p>}
      {!offers.length && interestsNow(world).length ? (
        <ul className="mk-olist">{interestsNow(world).map((i) => { const t = catTeam(i.cat, i.slot); return (
          <li key={`${i.cat}:${i.slot}`} className="mk-offer" style={{ ['--tc' as string]: t.color, ['--cc' as string]: CAT_COLOR[i.cat] }}>
            <div className="mk-ohead">
              <span className="se-ocat">{i.cat}</span>
              <div><b>{brandName(world, i.cat, i.slot)}</b><small>desde a etapa {i.round + 1} · {i.why} · a proposta chega no fim do ano</small></div>
              <span className={`mk-badge ${i.level === 2 ? 'ok' : 'mid'}`}>{INTEREST_LABEL[i.level].toUpperCase()}</span>
            </div>
          </li>); })}</ul>
      ) : null}
      {offers.length ? (
        <ul className="mk-olist">{offers.map((o) => <OfferItem key={`${o.cat}:${o.team}:${o.own ? 'own' : ''}`} world={world} o={o} canSign={canSign} onAccept={onAccept} driver={driver} playerTeam={playerTeam} />)}</ul>
      ) : <p className="st-rule">As propostas chegam no fim da temporada e ficam aqui até a 1ª etapa do ano seguinte. Rótulos: Possível (interesse 70+), Difícil (50 a 69, metade não se concretiza), Quase impossível (pular 2 categorias, só o campeão). Interesse = 50% desempenho + 20% fãs + 15% pedido da torcida + 15% encaixe de prestígio. O top 3 de cada categoria sempre recebe ao menos uma proposta da categoria de cima. Durante o ano, quem supera a meta do campeonato atrai olheiros: as equipes interessadas aparecem aqui e viram proposta no fim do ano.</p>}
    </section>
  );
}

const NEWS_ICON: Partial<Record<NewsItem['kind'], typeof Newspaper>> = { torcida: Megaphone, idolo: Heart, cobranca: TriangleAlert };

/** Foto de quem é notícia: a sua (perfil) ou a do piloto; sem foto, nada. */
function newsPhoto(id: string | undefined, driver: DriverProfile | null): string | null {
  if (!id) return null;
  if (id === 'player') return myPhoto(driver);
  return personOf(id).photo ? photoUrl(id) : null;
}
export const newsText = (t: string, driver: DriverProfile | null) => t.split(VOCE).join(driver?.name ?? 'Você');

/** Notícias: manchetes de campeão no topo, grandes e com foto; as outras com a foto de quem é destaque. */
export function NewsList({ items, empty, driver = null }: { items: NewsItem[]; empty?: string; driver?: DriverProfile | null }) {
  if (!items.length) return <p className="st-empty">{empty ?? 'Sem notícias ainda.'}</p>;
  // manchetes: a sua primeiro, depois F1 → F4; o resto na ordem recebida
  const champ = items.filter((n) => n.kind === 'campeao').sort((a, b) => Number(!!b.me) - Number(!!a.me) || CATS.indexOf(b.cat ?? 'F4') - CATS.indexOf(a.cat ?? 'F4'));
  const list = [...champ, ...items.filter((n) => n.kind !== 'campeao')];
  return (
    <ul className="mk-news">
      {list.map((n, i) => {
        const I = NEWS_ICON[n.kind] ?? Newspaper;
        const ph = newsPhoto(n.id, driver);
        const big = n.kind === 'campeao';
        return (
          <li key={i} className={`k-${n.kind} ${n.me ? 'me' : ''} ${big ? 'big' : ''} ${ph ? 'ph' : ''}`} style={n.cat ? { ['--cc' as string]: CAT_COLOR[n.cat] } : undefined}>
            {ph ? <img className="mk-nph" src={ph} alt="" loading="lazy" draggable={false} /> : <I size={14} />}
            <div>
              {big && <span className="mk-kicker"><Trophy size={13} /> CAMPEÃO {n.cat} · {n.year}</span>}
              <p>{n.cat && !big && <span className="mk-ncat">{n.cat}</span>}{newsText(n.text, driver)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const TKIND: Record<Transfer['kind'], string> = {
  'equipe-sobe': 'SUBIU COM A EQUIPE', 'equipe-cai': 'CAIU COM A EQUIPE', reforco: 'REFORÇO', dispensa: 'NÃO RENOVADO', convite: 'CONVITE',
  troca: 'TROCA', torcida: 'PEDIDO DA TORCIDA', estreia: 'ESTREIA', aposentou: 'APOSENTOU', voce: 'VOCÊ',
};

/** MERCADO DE TRANSFERÊNCIAS: projeção, renovações, pedidos das torcidas, transferências e notícias. */
export function MarketPanel({ world, playerPoints, driver, playerTeam }: { world: CareerWorld; playerPoints: Record<string, number>; driver: DriverProfile | null; playerTeam: Team }) {
  const [cat, setCat] = useState<RacingCategory>(world.playerCat);
  const m = hasMarket(world) ? market(world) : null;
  const years = m ? [...new Set(m.transfers.map((t) => t.year))].sort((a, b) => b - a) : [];
  const [year, setYear] = useState<number | null>(years[0] ?? null);
  const openCard = useOpenCard();
  if (!m) return <p className="st-empty">O mercado abre assim que a carreira carregar.</p>;
  const moves = planTeamMoves(world, playerPoints);
  const requests = fanRequests(world, playerPoints).filter((q) => q.cat === cat);
  const table = catStandings(world, cat, cat === world.playerCat ? playerPoints : undefined);
  const ids = [...catDrivers(world, cat).map((d) => d.id), ...(cat === world.playerCat ? ['player'] : [])];
  const rows = ids.map((id) => ({ id, rel: relOf(world, id), pos: table.findIndex((s) => s.id === id) + 1 })).sort((a, b) => confOf(world, b.id) - confOf(world, a.id));
  const transfers = m.transfers.filter((t) => t.year === year && t.kind !== 'estreia');
  const done = world.cats[world.playerCat].done;
  return (
    <>
      <nav className="st-tabs">
        {CATS.map((c) => <button key={c} className={c === cat ? 'on' : ''} style={{ ['--cc' as string]: CAT_COLOR[c] }} onClick={() => setCat(c)}><b>{c}</b><small>{c === world.playerCat ? 'VOCÊ' : 'SIMULADA'} · {world.cats[c].done}/{ROUNDS[c]}</small></button>)}
      </nav>
      <div className="st-grid mk-grid" style={{ ['--cc' as string]: CAT_COLOR[cat] }}>
        <section className="st-card">
          <header><b>SE A TEMPORADA ACABASSE HOJE</b><span>SOBE E DESCE POR EQUIPE</span></header>
          <p className="st-rule">Média da equipe = pontos dos 2 pilotos ÷ 2: só a média decide. Sobem 3 da F4, 2 da F3 e 1 da F2; descem as piores médias. Desempate: média, soma, prêmios do ano, pit stop médio, vitórias, pódios. Quem sobe começa com um dos 3 carros mais fracos; quem cai, com um dos 3 mais fortes.</p>
          <ul className="mk-moves">
            {moves.filter((mv) => mv.lo === cat || mv.hi === cat).map((mv, i) => (
              <li key={i}>
                {mv.lo === cat ? <><ArrowUp size={14} className="up" /><b>{mv.upName}</b><small>{mv.lo} → {mv.hi}{mv.filled ? ' · vaga herdada (sem equipes aptas suficientes)' : ''}</small></>
                  : <><ArrowDown size={14} className="down" /><b>{mv.downName}</b><small>{mv.hi} → {mv.lo}</small></>}
              </li>
            ))}
          </ul>
          <header><b>TORCIDA PEDE</b><span>{cat}</span></header>
          {requests.length ? (
            <ul className="mk-req">{requests.map((q) => { const w = who(q.id, driver, playerTeam); return <li key={q.slot}><Megaphone size={13} /> Torcida da <b>{catTeam(q.cat, q.slot).name}</b> pede <button className="mk-link" onClick={() => openCard?.({ k: 'driver', id: q.id })}>{w.me ? (driver?.name ?? 'Você') : w.name}</button></li>; })}</ul>
          ) : <p className="st-empty">Nenhuma torcida da {cat} pedindo piloto agora.</p>}
          <p className="st-rule">As torcidas pedem quem tem fãs e boa temporada, respeitando a meritocracia: da mesma categoria, do top 3 da categoria de baixo ou o campeão de 2 abaixo.</p>
        </section>
        <section className="st-card">
          <header><b>RENOVAÇÕES · {cat}</b><span>DIRETORIA · TORCIDA · STATUS</span></header>
          {done === 0 && world.year > 2027 ? <p className="st-rule">Começo de ano: a diretoria parte de 60% e ajusta a cada corrida.</p> : null}
          <ol className="st-list mk-rel">
            {rows.map((r) => {
              const w = who(r.id, driver, playerTeam); const s = renewalOf(world, r.id);
              return (
                <li key={r.id} className={`st-row click ${w.me ? 'me' : ''}`} onClick={() => openCard?.({ k: 'driver', id: r.id })}>
                  <span className="st-pos">{r.pos || '—'}</span>
                  <i className="st-team" style={{ background: w.team.color, boxShadow: `inset 0 0 0 2px ${w.team.accent}` }} />
                  <b>{w.me ? (driver?.name ?? 'Você') : w.name}{isIdol(r.rel) ? ' ★' : ''}</b>
                  <small>{w.team.name}</small>
                  <em>{pct(r.rel.dir)} · {pct(r.rel.tor)}</em>
                  <span className={`mk-badge ${STATUS_CLASS[s]}`}>{RENEWAL_LABEL[s]}</span>
                </li>
              );
            })}
          </ol>
        </section>
        <section className="st-card">
          <header><b>TRANSFERÊNCIAS</b>
            {years.length > 0 && <select className="mk-year" value={year ?? ''} onChange={(e) => setYear(Number(e.target.value))} aria-label="Temporada das transferências">{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>}
          </header>
          {transfers.length ? (
            <ul className="mk-tr">{transfers.map((t, i) => (
              <li key={i} className={t.id === 'player' ? 'me' : ''}>
                <span className={`mk-tk k-${t.kind}`}>{TKIND[t.kind]}</span>
                {t.kind === 'aposentou' ? <b>{t.name}</b> : <button className="mk-link" onClick={() => openCard?.({ k: 'driver', id: t.id })}>{t.id === 'player' ? (driver?.name ?? 'Você') : t.name}</button>}
                {t.from && t.to && <small>{t.from.team} ({t.from.cat}) → {t.to.team} ({t.to.cat})</small>}
              </li>
            ))}</ul>
          ) : <p className="st-empty">As transferências acontecem no fim de cada temporada. A primeira janela abre no fim de {world.year}.</p>}
        </section>
        <section className="st-card">
          <header><b>NOTÍCIAS</b><span>MAIS RECENTES</span></header>
          <NewsList items={[...m.news].reverse().slice(0, 30)} driver={driver} />
        </section>
      </div>
    </>
  );
}

/** Temporada guardada (arquivo do fim do ano): pilotos e equipes das 4 categorias, ranking geral, quem subiu e caiu. */
export function ArchivedSeason({ s, cat, driver, playerTeam }: { s: SeasonArchive; cat: RacingCategory; driver: DriverProfile | null; playerTeam: Team }) {
  const c = s.cats[cat];
  return (
    <div className="st-grid" style={{ ['--cc' as string]: CAT_COLOR[cat] }}>
      <section className="st-card"><header><b>PILOTOS</b><span>{cat} · {s.year}</span></header>
        <ol className="st-list">{c.drivers.map((d, i) => <li key={d.id} className={`st-row mk-arow ${d.id === 'player' ? 'me' : ''}`}><span className="st-pos">{i + 1}</span><b>{d.id === 'player' ? (driver?.name ?? 'Você') : d.name}</b><small>{d.team}</small><em>{d.pts}</em></li>)}</ol></section>
      <section className="st-card"><header><b>EQUIPES</b><span>MÉDIA · SOMA</span></header>
        <ol className="st-list">{c.teams.map((t, i) => <li key={t.name} className="st-row mk-arow"><span className="st-pos">{i + 1}</span><b>{t.name}</b><small>soma {t.pts}</small><em>{String(t.avg).replace('.', ',')}</em></li>)}</ol>
        <header><b>SOBE E DESCE</b><span>EQUIPES</span></header>
        <ul className="mk-moves">{s.moves.filter((mv) => mv.from === cat).map((mv, i) => <li key={i}>{CATS.indexOf(mv.to) > CATS.indexOf(mv.from) ? <ArrowUp size={14} className="up" /> : <ArrowDown size={14} className="down" />}<b>{mv.team}</b><small>{mv.from} → {mv.to}</small></li>)}</ul>
      </section>
      <section className="st-card"><header><b>RANKING GERAL</b><span>FIM DE {s.year}</span></header>
        <ol className="gb-list">{s.geral.map((g, i) => <Row key={g.id} big={i < 3} unit="PTS" pos={i + 1} id={g.id} right={`${g.pts}`} driver={driver} playerTeam={playerTeam} />)}</ol></section>
    </div>
  );
}
