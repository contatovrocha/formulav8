/**
 * Fichas da carreira: clicar num piloto ou numa equipe (classificações, painel CARREIRA) abre o
 * histórico — corridas, vitórias, P2/P3, pódios, ultrapassagens (posições ganhas), recorde de
 * posições numa corrida, melhor volta e onde, títulos e prêmios individuais.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { RENEWAL_LABEL, driverFans, fmtFans, hasMarket, isIdol, prestige, relOf, renewal, teamFans } from '../career/market';
import { X, Trophy } from 'lucide-react';
import type { DriverProfile, RacingCategory } from '../career/types';
import type { Team } from '../career/teams';
import { catTeam } from '../career/catTeams';
import { CATS, liveCareer, type AwardKind, type CareerWorld } from '../career/world';
import { loadChamp } from '../career/weekend';
import { formatLap } from '../game/format';
import { Flag, photoUrl } from './media';
import { Helmet } from './Flow';
import { who } from './Results';
import { trophyImg, wonTrophies, type CircuitTrophy } from '../career/trophies';
import { TrophyViewer } from './TrophyViewer';

/** Nome curto do prêmio (o nome principal do troféu). */
export function awardName(kind: AwardKind, cat: RacingCategory): string {
  return { campeao: `Fórmula ${cat.slice(1)}`, vice: 'Vice', terceiro: '3º lugar', posicoes: 'Rei das Ultrapassagens', podios: 'Mais Pódios',
    construtores: 'Construtores', estrela: 'Piloto Estrela', pitstop: 'Pit Stop Mais Rápido' }[kind];
}
/** Foto do troféu (vista de frente, recortada da hierarquia de troféus V8 EVO-26). */
export function trophyUrl(kind: AwardKind, cat: RacingCategory): string | null {
  const f = { campeao: cat.toLowerCase(), posicoes: 'ultrapassagens', estrela: 'estrela', construtores: 'construtores', pitstop: 'pitstop' } as Partial<Record<AwardKind, string>>;
  return f[kind] ? `./media/trofeus/${f[kind]}.webp` : null;
}

type Open = { k: 'driver'; id: string } | { k: 'team'; cat: RacingCategory; slot: string };
const Ctx = createContext<((o: Open) => void) | null>(null);
export const useOpenCard = () => useContext(Ctx);

export function CardsProvider({ world, driver, playerTeam, children }: { world: CareerWorld; driver: DriverProfile | null; playerTeam: Team; children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  return (
    <Ctx.Provider value={setOpen}>
      {children}
      {open && (
        <div className="modal-bg card-bg" onClick={() => setOpen(null)}>
          <div className="modal fcard" onClick={(e) => e.stopPropagation()}>
            <button className="icon fcard-x" onClick={() => setOpen(null)} aria-label="Fechar"><X size={18} /></button>
            {open.k === 'driver' ? <DriverCard world={world} id={open.id} driver={driver} playerTeam={playerTeam} onTeam={(cat, slot) => setOpen({ k: 'team', cat, slot })} />
              : <TeamCard world={world} cat={open.cat} slot={open.slot} driver={driver} playerTeam={playerTeam} onDriver={(id) => setOpen({ k: 'driver', id })} />}
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

const Stat = ({ l, v, s }: { l: string; v: ReactNode; s?: ReactNode }) => <div className="fc-stat"><small>{l}</small><b>{v}</b>{s && <span>{s}</span>}</div>;

function DriverCard({ world, id, driver, playerTeam, onTeam }: { world: CareerWorld; id: string; driver: DriverProfile | null; playerTeam: Team; onTeam: (c: RacingCategory, s: string) => void }) {
  const w = who(id, driver, playerTeam);
  const d = world.drivers.find((x) => x.id === id);
  const cat = d?.cat ?? world.playerCat;
  const slot = d?.team ?? world.playerTeam;
  const rc = world.rec?.[id];
  const pod = rc ? rc.wins + rc.p2 + rc.p3 : 0;
  const won = wonTrophies(rc?.circuits);
  const [view, setView] = useState<{ t: CircuitTrophy; n: number } | null>(null);
  if (view) return <TrophyView t={view.t} n={view.n} pilot={w.me ? (driver?.name ?? 'Você') : w.name} onBack={() => setView(null)} />;
  return (
    <>
      <header className="fc-head" style={{ ['--tc' as string]: w.team.color }}>
        <span className="fc-photo">{w.me && driver?.photo ? <img src={driver.photo} alt="" /> : w.me ? <Helmet color={driver?.color ?? '#f4f4f2'} accent={w.team.color} number={w.number} /> : w.photo === false ? <Helmet color={w.helmet ?? '#fff'} accent={w.team.accent} number={w.number} /> : <img src={photoUrl(id)} alt="" />}</span>
        <div>
          <small><Flag code={w.country} /> #{w.number}{d ? ` · ${d.age} anos · força ${Math.round(d.rating)}` : ''}</small>
          <h2>{w.me ? (driver?.name ?? 'Você') : w.name}</h2>
          <button className="fc-team" onClick={() => onTeam(cat, slot)}>{cat} · {w.team.name} ›</button>
        </div>
      </header>
      <div className="fc-grid">
        <Stat l="CORRIDAS" v={rc?.starts ?? 0} />
        <Stat l="VITÓRIAS (P1)" v={rc?.wins ?? 0} />
        <Stat l="P2" v={rc?.p2 ?? 0} />
        <Stat l="P3" v={rc?.p3 ?? 0} />
        <Stat l="PÓDIOS" v={pod} />
        <Stat l="ULTRAPASSAGENS" v={rc?.gained ?? 0} s="posições ganhas" />
        <Stat l="RECORDE NUMA CORRIDA" v={rc?.bestGain ? `+${rc.bestGain.n}` : '—'} s={rc?.bestGain ? `${rc.bestGain.where} · ${rc.bestGain.cat} ${rc.bestGain.year}` : undefined} />
        <Stat l="MELHOR VOLTA" v={rc?.bestLap ? formatLap(rc.bestLap.t) : '—'} s={rc?.bestLap ? `${rc.bestLap.where} · ${rc.bestLap.cat} ${rc.bestLap.year}` : 'só em corridas na pista'} />
        <Stat l="PONTOS DE CARREIRA" v={liveCareer(world, loadChamp()?.points).drivers[id] ?? 0} />
        <Stat l="CATEGORIAS" v={(rc?.cats.length ? CATS.filter((c) => rc.cats.includes(c)) : [cat]).join(' · ')} />
        {hasMarket(world) && (() => { const r = relOf(world, id); return <>
          <Stat l="FÃS" v={fmtFans(driverFans(world, id))} s="30% seguem o piloto quando ele troca de equipe" />
          <Stat l="DIRETORIA" v={`${Math.round(r.dir)}%`} s="lenta: a temporada inteira" />
          <Stat l="TORCIDA" v={`${Math.round(r.tor)}%`} s={isIdol(r) ? 'ÍDOLO DA EQUIPE' : 'rápida e emocional'} />
          <Stat l="RENOVAÇÃO" v={RENEWAL_LABEL[renewal(r)]} s="70% diretoria + 30% torcida" />
        </>; })()}
      </div>
      {won.length > 0 && (
        <section className="fc-awards fc-tro">
          <h3><Trophy size={15} /> TROFÉUS DE CIRCUITO</h3>
          <div className="tro-grid">
            {won.map(({ t, n }) => (
              <button key={t.id} className="tro-item" onClick={() => setView({ t, n })} aria-label={`${t.circuit}: ${n}x`}>
                <img src={trophyImg(t.id)} alt="" loading="lazy" />
                <b>{n}x</b>
                <span>{t.circuit}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="fc-awards">
        <h3><Trophy size={15} /> TÍTULOS E PRÊMIOS</h3>
        {rc && (rc.titles.length || rc.awards.length) ? (
          <div className="fc-trophies">{[...rc.awards].reverse().map((a, i) => <Trophy3 key={i} kind={a.kind} cat={a.cat} sub={a.round != null ? `Etapa ${a.round + 1}${a.where ? ` · ${a.where}` : ''} · ${a.cat} ${a.year}` : `${a.cat} · ${a.year}`} />)}</div>
        ) : <p className="dim">Ainda sem prêmios. Vitórias e pódios contam acima.</p>}
      </section>
    </>
  );
}

function TrophyView({ t, n, pilot, onBack }: { t: CircuitTrophy; n: number; pilot: string; onBack: () => void }) {
  return (
    <div className="tro-view">
      <TrophyViewer id={t.id} />
      <div className="tro-info">
        <small>TROFÉU DO CIRCUITO</small>
        <h2>{t.circuit}</h2>
        <p>{pilot} venceu aqui <b>{n}x</b></p>
        <button className="tro-back" onClick={onBack}>‹ Voltar à ficha</button>
      </div>
    </div>
  );
}

function TeamCard({ world, cat, slot, driver, playerTeam, onDriver }: { world: CareerWorld; cat: RacingCategory; slot: string; driver: DriverProfile | null; playerTeam: Team; onDriver: (id: string) => void }) {
  const t = catTeam(cat, slot);
  const tr = world.teamRec?.[`${cat}:${slot}`];
  const ds = world.drivers.filter((d) => d.cat === cat && d.team === slot).map((d) => d.id);
  if (cat === world.playerCat && slot === world.playerTeam) ds.push('player');
  const car = world.cats[cat].cars[slot];
  const rank = [...Object.values(world.cats[cat].cars)].sort((a, b) => b - a).indexOf(car) + 1;
  return (
    <>
      <header className="fc-head" style={{ ['--tc' as string]: t.color }}>
        <span className="fc-photo fc-logo">{t.logo ? <img src={t.logo} alt="" /> : <img src={`./brands/${t.sponsor}.png`} alt="" />}</span>
        <div><small>{cat} · CARRO {rank}º DA CATEGORIA</small><h2>{t.name}</h2><span className="fc-tag">{t.tag}</span></div>
      </header>
      <div className="fc-grid">
        <Stat l="VITÓRIAS" v={tr?.wins ?? 0} />
        <Stat l="PÓDIOS" v={tr?.podiums ?? 0} />
        <Stat l="CONSTRUTORES" v={tr?.constructors.length ?? 0} s={tr?.constructors.length ? tr.constructors.join(', ') : 'títulos'} />
        <Stat l="TÍTULOS DE PILOTO" v={tr?.driverTitles.length ?? 0} s={tr?.driverTitles.map((x) => `${x.who} ${x.year}`).join(' · ') || undefined} />
        <Stat l="PONTOS DE CARREIRA" v={liveCareer(world, loadChamp()?.points).teams[`${cat}:${slot}`] ?? 0} />
        {hasMarket(world) && <><Stat l="PRESTÍGIO" v={'★'.repeat(prestige(world, cat, slot))} s="fãs + títulos de construtores" /><Stat l="FÃS" v={fmtFans(teamFans(world, cat, slot))} s="a torcida viaja com a marca entre categorias" /></>}
      </div>
      <section className="fc-awards">
        <h3>PILOTOS ATUAIS</h3>
        <ul>{ds.map((id) => { const w = who(id, driver, playerTeam); return <li key={id}><button onClick={() => onDriver(id)}><Flag code={w.country} /> {w.me ? (driver?.name ?? 'Você') : w.name} ›</button></li>; })}</ul>
        <h3><Trophy size={15} /> PRÊMIOS</h3>
        {tr?.awards.length ? <div className="fc-trophies">{[...tr.awards].reverse().map((a, i) => <Trophy3 key={i} kind={a.kind} cat={cat} sub={String(a.year)} />)}</div> : <p className="dim">Ainda sem prêmios.</p>}
      </section>
    </>
  );
}

/** Troféu (foto de frente) com o nome curto embaixo; prêmios sem troféu próprio viram uma medalha simples. */
export function Trophy3({ kind, cat, sub }: { kind: AwardKind; cat: RacingCategory; sub?: string }) {
  const src = trophyUrl(kind, cat);
  return (
    <figure className={`trophy ${src ? '' : 'plain'}`}>
      {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <span className="trophy-medal"><Trophy size={22} /></span>}
      <figcaption><b>{awardName(kind, cat)}</b>{sub && <small>{sub}</small>}</figcaption>
    </figure>
  );
}
