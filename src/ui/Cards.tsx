/**
 * Fichas da carreira: clicar num piloto ou numa equipe (classificações, painel CARREIRA) abre o
 * histórico — corridas, vitórias, P2/P3, pódios, ultrapassagens (posições ganhas), recorde de
 * posições numa corrida, melhor volta e onde, títulos e prêmios individuais.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ShowroomScene } from '../game/ShowroomScene';
import { Face, TeamLogo, band } from './GridBoard';
import { RENEWAL_LABEL, credit, renewalOf, driverFans, fmtFans, hasMarket, isIdol, market, prestige, relOf, teamFans, teamTable } from '../career/market';
import { X, Trophy } from 'lucide-react';
import type { DriverProfile, RacingCategory } from '../career/types';
import type { Team } from '../career/teams';
import { catTeam } from '../career/catTeams';
import { CATS, catStandings, liveCareer, type AwardKind, type CareerWorld } from '../career/world';
import { loadChamp } from '../career/weekend';
import { formatLap } from '../game/format';
import { bodyFor } from '../game/carBody';
import { Flag, myPhoto, photoUrl } from './media';
import { Helmet } from './Flow';
import { who } from './Results';
import { trophyImg, wonTrophies, type CircuitTrophy } from '../career/trophies';
import { TrophyViewer } from './TrophyViewer';
import { brlShort, dealsOfTeam, fin, hasFin } from '../career/finance';
import { sponsorById } from '../career/sponsors';
import { SponsorLogo } from './Sponsor';
import { brandAt as brandKeyAt } from '../career/market';

/** Nome curto do prêmio (o nome principal do troféu). */
/** `round` só vem nos prêmios de uma etapa: sem ele, Piloto Estrela é o troféu do ano (19/12, troféu próprio). */
export function awardName(kind: AwardKind, cat: RacingCategory, round?: number | null): string {
  if (kind === 'estrela' && round == null) return 'Estrela do Ano';
  return { campeao: `Fórmula ${cat.slice(1)}`, vice: 'Vice', terceiro: '3º lugar', posicoes: 'Rei das Ultrapassagens', podios: 'Mais Pódios',
    construtores: 'Construtores', estrela: 'Piloto Estrela', pitstop: 'Pit Stop Mais Rápido', lenda: 'Prêmio Lendário' }[kind];
}
/** Foto do troféu (vista de frente, recortada da hierarquia de troféus V8 EVO-26). */
export function trophyUrl(kind: AwardKind, cat: RacingCategory, round?: number | null): string | null {
  if (kind === 'estrela' && round == null) return './media/trofeus/estrela_ano.webp';
  const f = { campeao: cat.toLowerCase(), posicoes: 'ultrapassagens', estrela: 'estrela', construtores: 'construtores', pitstop: 'pitstop', lenda: 'lenda' } as Partial<Record<AwardKind, string>>;
  return f[kind] ? `./media/trofeus/${f[kind]}.webp` : null;
}

type Open = { k: 'driver'; id: string } | { k: 'team'; cat: RacingCategory; slot: string } | { k: 'teamOf'; id: string };
const Ctx = createContext<((o: Open) => void) | null>(null);
export const useOpenCard = () => useContext(Ctx);

export function CardsProvider({ world, driver, playerTeam, children }: { world: CareerWorld; driver: DriverProfile | null; playerTeam: Team; children: ReactNode }) {
  const [raw, setOpen] = useState<Open | null>(null);
  // equipe de um piloto (clique na logo ou no nome da equipe numa linha de piloto)
  const open: Exclude<Open, { k: 'teamOf' }> | null = raw?.k === 'teamOf'
    ? (raw.id === 'player' ? { k: 'team', cat: world.playerCat, slot: world.playerTeam } : (() => { const d = world.drivers.find((x) => x.id === raw.id); return d ? { k: 'team' as const, cat: d.cat, slot: d.team } : null; })())
    : raw;
  return (
    <Ctx.Provider value={setOpen}>
      {children}
      {open && (
        <div className="modal-bg card-bg" onClick={() => setOpen(null)}>
          <div className={`modal fcard ${open.k === 'team' ? 'fcard-team' : ''}`} onClick={(e) => e.stopPropagation()}>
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
        <span className="fc-photo">{w.me ? <img src={myPhoto(driver)} alt="" /> : w.photo === false ? <Helmet color={w.helmet ?? '#fff'} accent={w.team.accent} number={w.number} /> : <img src={photoUrl(id)} alt="" />}</span>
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
          <Stat l="RENOVAÇÃO" v={RENEWAL_LABEL[renewalOf(world, id)]} s={(() => { const c = credit(world, id); return c.v ? `diretoria + torcida + histórico (+${c.v})` : '70% diretoria + 30% torcida'; })()} />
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
          <div className="fc-trophies">{[...rc.awards].reverse().map((a, i) => <Trophy3 key={i} kind={a.kind} cat={a.cat} round={a.round} sub={a.round != null ? `Etapa ${a.round + 1}${a.where ? ` · ${a.where}` : ''} · ${a.cat} ${a.year}` : `${a.cat} · ${a.year}`} />)}</div>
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

/** Carro de perfil (3D) nas cores e patrocínios da equipe. */
function CarProfile({ team, number, body }: { team: Team; number: number; body?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true; let sc: ShowroomScene | null = null;
    void import('../game/ShowroomScene').then(({ ShowroomScene: S }) => {
      if (!alive || !ref.current) return;
      sc = new S(ref.current, { color: team.color, accent: team.accent, number, sponsor: team.sponsor, model: team.id, body }, { view: 'card' });
    });
    return () => { alive = false; sc?.dispose(); };
  }, [team, number, body]);
  return <div className="tc-car3d" ref={ref} />;
}

const ord = (n: number) => (n > 0 ? `${n}º` : '—');

interface TeamYear { year: number; cat: RacingCategory; pos: number; of: number; pts: number; avg: number; wins: number | null; podiums: number | null; drivers: { id: string; name: string; pos: number; pts: number }[] }

/** Números da equipe num ano: o atual vem da tabela ao vivo; os anteriores, do arquivo da temporada. */
function teamYears(world: CareerWorld, cat: RacingCategory, slot: string, name: string): TeamYear[] {
  const out: TeamYear[] = [];
  const pp = loadChamp()?.points;
  const ptsOf = cat === world.playerCat ? pp : undefined;
  const rows = teamTable(world, cat, ptsOf);
  const r = rows.find((x) => x.slot === slot);
  const table = catStandings(world, cat, ptsOf);
  if (r) out.push({ year: world.year, cat, pos: rows.indexOf(r) + 1, of: rows.length, pts: r.sum, avg: r.avg, wins: r.wins, podiums: r.podiums,
    drivers: r.drivers.map((id) => ({ id, name: id === 'player' ? 'player' : (world.drivers.find((d) => d.id === id)?.name ?? id), pos: table.findIndex((s) => s.id === id) + 1, pts: table.find((s) => s.id === id)?.pts ?? 0 })) });
  if (hasMarket(world)) {
    for (const a of [...market(world).seasons].sort((x, y) => y.year - x.year)) {
      if (a.year === world.year) continue;
      for (const c of CATS) {
        const k = a.cats[c].teams.findIndex((t) => t.name === name);
        if (k < 0) continue;
        const t = a.cats[c].teams[k];
        const ds = a.cats[c].drivers.map((d, i) => ({ ...d, pos: i + 1 })).filter((d) => (t.drivers ? t.drivers.includes(d.id) : d.team === name));
        out.push({ year: a.year, cat: c, pos: k + 1, of: a.cats[c].teams.length, pts: t.pts, avg: t.avg, wins: t.wins ?? null, podiums: t.podiums ?? null, drivers: ds.map((d) => ({ id: d.id, name: d.name, pos: d.pos, pts: d.pts })) });
        break;
      }
    }
  }
  return out;
}

function TeamCard({ world, cat, slot, driver, playerTeam, onDriver }: { world: CareerWorld; cat: RacingCategory; slot: string; driver: DriverProfile | null; playerTeam: Team; onDriver: (id: string) => void }) {
  const t = catTeam(cat, slot);
  const tr = world.teamRec?.[`${cat}:${slot}`];
  const years = teamYears(world, cat, slot, t.name);
  const [year, setYear] = useState(years[0]?.year ?? world.year);
  const y = years.find((x) => x.year === year) ?? years[0];
  const car = world.cats[cat].cars[slot];
  const rank = [...Object.values(world.cats[cat].cars)].sort((a, b) => b - a).indexOf(car) + 1;
  const tAwards: { kind: AwardKind; cat: RacingCategory }[] = [
    ...(tr?.constructors.includes(year) && !tr.awards.some((a) => a.year === year && a.kind === 'construtores') ? [{ kind: 'construtores' as AwardKind, cat: y?.cat ?? cat }] : []),
    ...(tr?.awards ?? []).filter((a) => a.year === year).map((a) => ({ kind: a.kind, cat: y?.cat ?? cat })),
  ];
  const b = band(t);
  const num = (id: string) => (id === 'player' ? driver?.number ?? 27 : world.drivers.find((d) => d.id === id)?.number ?? 0);
  return (
    <div className="tc">
      <header className={`tc-head ${b.dark ? 'ink' : ''}`} style={{ ['--c1' as string]: b.c1, ['--c2' as string]: b.c2 }}>
        <span className="tc-logo"><TeamLogo team={t} size={40} /></span>
        <h2>{t.name.toUpperCase()}</h2>
      </header>
      <nav className="tc-years" aria-label="Temporada">
        {years.map((x) => <button key={x.year} className={x.year === year ? 'on' : ''} onClick={() => setYear(x.year)}>{x.year}{x.year === world.year ? <small>ATUAL</small> : <small>{x.cat}</small>}</button>)}
      </nav>
      <section className="tc-sec">
        <h3>INFORMAÇÕES DA EQUIPE</h3>
        <dl className="tc-info">
          <div><dt>CATEGORIA</dt><dd>{y?.cat ?? cat}</dd></div>
          <div><dt>CHASSI</dt><dd>{t.model} · {t.tag}</dd></div>
          <div><dt>CARRO HOJE</dt><dd>{rank}º da {cat}</dd></div>
          {hasMarket(world) && <div><dt>PRESTÍGIO · FÃS</dt><dd>{'★'.repeat(prestige(world, cat, slot))} · {fmtFans(teamFans(world, cat, slot))}</dd></div>}
          {hasFin(world) && <div><dt>CAIXA · ESTRUTURA</dt><dd>{brlShort(fin(world).cash[brandKeyAt(world, cat, slot)] ?? 0)} · {Math.round(fin(world).struct[brandKeyAt(world, cat, slot)] ?? 0)}/100</dd></div>}
        </dl>
        {hasFin(world) && dealsOfTeam(world, brandKeyAt(world, cat, slot)).length > 0 && (
          <div className="tc-sponsors" aria-label="Patrocinadores">{dealsOfTeam(world, brandKeyAt(world, cat, slot)).map((d) => { const sp = sponsorById(d.sp); return sp ? <span key={d.id} title={`${sp.name} · ${brlShort(d.perYear)} por ano`}><SponsorLogo sp={sp} size={34} /><small>{sp.name}</small></span> : null; })}</div>
        )}
        <div className="tc-car"><CarProfile key={`${slot}:${year}`} team={t} number={y?.drivers[0] ? num(y.drivers[0].id) : 1} body={bodyFor(y?.cat ?? cat)} /><span className="tc-car-logo"><TeamLogo team={t} size={56} /></span></div>
      </section>
      {y && (
        <section className="tc-sec">
          <h3>ESTATÍSTICAS {y.year}</h3>
          <dl className="tc-stats">
            <div><dt>CLASSIFICAÇÃO</dt><dd>{ord(y.pos)}<small> de {y.of}</small></dd></div>
            <div><dt>PONTOS</dt><dd>{y.pts}</dd></div>
            <div><dt>MÉDIA</dt><dd>{String(y.avg).replace('.', ',')}</dd></div>
            <div><dt>VITÓRIAS</dt><dd>{y.wins ?? '—'}</dd></div>
            <div><dt>PÓDIOS</dt><dd>{y.podiums ?? '—'}</dd></div>
            <div><dt>PRÊMIOS</dt><dd>{tAwards.length + y.drivers.reduce((n, d) => n + (world.rec?.[d.id]?.awards.filter((a) => a.year === y.year).length ?? 0), 0)}</dd></div>
          </dl>
        </section>
      )}
      {y && (
        <section className="tc-sec">
          <h3>PILOTOS {y.year}</h3>
          <div className="tc-drivers">
            {y.drivers.map((d) => {
              const w = who(d.id, driver, playerTeam);
              const rc = world.rec?.[d.id];
              const aw = (rc?.awards ?? []).filter((a) => a.year === y.year);
              const titles = rc?.titles.length ?? 0;
              return (
                <article key={d.id} className="tc-drv">
                  <button className="tc-dname" onClick={() => onDriver(d.id)}><Flag code={w.country} /> {num(d.id) || w.number} · {(w.me ? (driver?.name ?? 'Você') : d.name ?? w.name).toUpperCase()} ›</button>
                  {titles > 0 && <span className="tc-laurels" aria-label={`${titles} títulos`}>{Array.from({ length: Math.min(titles, 8) }, (_, k) => <Trophy key={k} size={14} />)}</span>}
                  <div className="tc-dbody">
                    <span className="tc-dphoto" style={{ ['--c1' as string]: b.c1 }}><Face w={{ ...w, team: t }} driver={driver} /></span>
                    <dl>
                      <div><dt>CORRIDAS</dt><dd>{rc?.starts ?? 0}</dd></div>
                      <div><dt>VITÓRIAS</dt><dd>{rc?.wins ?? 0}</dd></div>
                      <div><dt>PÓDIOS</dt><dd>{rc ? rc.wins + rc.p2 + rc.p3 : 0}</dd></div>
                      <div><dt>PONTOS {y.year}</dt><dd>{d.pts}</dd></div>
                      <div><dt>CLASSIFICAÇÃO {y.year}</dt><dd>{ord(d.pos)}</dd></div>
                    </dl>
                  </div>
                  <div className="tc-daw">
                    <small>PRÊMIOS EM {y.year}</small>
                    {aw.length ? <div className="fc-trophies">{aw.map((a, i) => <Trophy3 key={i} kind={a.kind} cat={a.cat} round={a.round} sub={a.round != null ? `Etapa ${a.round + 1}` : String(a.year)} />)}</div> : <p className="dim">Nenhum prêmio neste ano.</p>}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      <section className="tc-sec">
        <h3><Trophy size={15} /> PRÊMIOS DA EQUIPE {year}</h3>
        {tAwards.length ? <div className="fc-trophies">{tAwards.map((a, i) => <Trophy3 key={i} kind={a.kind} cat={a.cat} sub={String(year)} />)}</div> : <p className="dim">Nenhum prêmio de equipe em {year}.</p>}
        <p className="tc-all">Na história: <b>{tr?.wins ?? 0}</b> vitórias · <b>{tr?.podiums ?? 0}</b> pódios · <b>{tr?.constructors.length ?? 0}</b> títulos de construtores{tr?.driverTitles.length ? ` · títulos de piloto: ${tr.driverTitles.map((x) => `${x.who} ${x.year}`).join(', ')}` : ''}</p>
      </section>
    </div>
  );
}

/** Troféu (foto de frente) com o nome curto embaixo; prêmios sem troféu próprio viram uma medalha simples. */
export function Trophy3({ kind, cat, sub, round }: { kind: AwardKind; cat: RacingCategory; sub?: string; round?: number | null }) {
  const src = trophyUrl(kind, cat, round);
  return (
    <figure className={`trophy ${src ? '' : 'plain'}`}>
      {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <span className="trophy-medal"><Trophy size={22} /></span>}
      <figcaption><b>{awardName(kind, cat, round)}</b>{sub && <small>{sub}</small>}</figcaption>
    </figure>
  );
}
