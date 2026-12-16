/**
 * Arquivo de etapas (pedido do Victor, 16/12): cada temporada abre com todas as etapas de cada categoria;
 * clicar num circuito abre a classificação (grid) e a corrida daquela etapa.
 */
import { useEffect, useState } from 'react';
import type { DriverProfile, RacingCategory } from '../career/types';
import { calendarFor } from '../career/calendar';
import { ROUNDS, resKey, type CareerWorld, type RoundRes } from '../career/world';
import { scoreRace } from '../career/scoring';
import { CIRCUIT_COUNTRY, Flag as FlagImg, circuitPhoto } from './media';
import { CAT_COLOR } from './Standings';

/** Nome e equipe de quem correu (guardados no ano; quem ainda está na carreira cai no mundo atual). */
function nameOf(w: CareerWorld, year: number, cat: RacingCategory, id: string, driver: DriverProfile | null): [string, string] {
  const saved = w.resNames?.[`${year}|${cat}`]?.[id];
  if (id === 'player') return [driver?.name ?? 'Você', saved?.[1] ?? ''];
  if (saved) return saved;
  const d = w.drivers.find((x) => x.id === id);
  return [d?.name ?? id, ''];
}

export const roundOf = (w: CareerWorld, year: number, cat: RacingCategory, round: number): RoundRes | undefined => w.results?.[resKey(year, cat, round)];

/** Lista de etapas de um ano e categoria; as corridas guardadas abrem a etapa. */
export function RoundsList({ world, year, cat, driver }: { world: CareerWorld; year: number; cat: RacingCategory; driver: DriverProfile | null }) {
  const [open, setOpen] = useState<number | null>(null);
  const cal = calendarFor(ROUNDS[cat]);
  const any = cal.some((_, i) => roundOf(world, year, cat, i));
  return (
    <section className="st-card rd-card" style={{ ['--cc' as string]: CAT_COLOR[cat] }}>
      <header><b>ETAPAS</b><span>{cat} · {year} · CLIQUE NO CIRCUITO</span></header>
      {!any && <p className="st-rule">{year < world.year ? 'As etapas deste ano são de antes do arquivo de corridas (começou em 16/12/2026): ficaram só as tabelas finais.' : 'Nenhuma etapa corrida ainda nesta categoria.'}</p>}
      <ol className="rd-list">
        {cal.map((e, i) => {
          const r = roundOf(world, year, cat, i);
          const win = r ? nameOf(world, year, cat, r.o[0], driver)[0] : null;
          const pole = r?.g?.[0] ? nameOf(world, year, cat, r.g[0], driver)[0] : null;
          return (
            <li key={i}>
              <button disabled={!r} onClick={() => setOpen(i)}>
                <span className="rd-ph" style={{ backgroundImage: `url(${circuitPhoto(e.layout)})` }} />
                <span className="rd-n">ETAPA {String(i + 1).padStart(2, '0')}</span>
                <b><FlagImg code={CIRCUIT_COUNTRY[e.layout]} /> {e.short}</b>
                <small>{r ? <>Vitória: <em>{win}</em>{pole ? <> · Pole: {pole}</> : null}</> : year < world.year || (year === world.year && i < world.cats[cat].done) ? 'não guardada' : 'a correr'}</small>
              </button>
            </li>
          );
        })}
      </ol>
      {open != null && <RoundModal world={world} year={year} cat={cat} round={open} driver={driver} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Janela de uma etapa: CLASSIFICAÇÃO (grid) e CORRIDA (chegada com pontos). */
export function RoundModal({ world, year, cat, round, driver, onClose }: { world: CareerWorld; year: number; cat: RacingCategory; round: number; driver: DriverProfile | null; onClose: () => void }) {
  const r = roundOf(world, year, cat, round);
  const e = calendarFor(ROUNDS[cat])[round];
  const [tab, setTab] = useState<'q' | 'r'>(r?.g ? 'q' : 'r');
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  if (!r || !e) return null;
  const dnf = new Set(r.dnf ?? []);
  const order = r.o.map((id) => ({ id, finished: !dnf.has(id) }));
  const sc = scoreRace(order, r.g, r.f);
  const row = (id: string, i: number, right: string, note?: string) => {
    const [name, team] = nameOf(world, year, cat, id, driver);
    return <li key={id} className={`st-row mk-arow ${id === 'player' ? 'me' : ''}`}><span className="st-pos">{right === 'AB' ? 'AB' : i + 1}</span><b>{name}</b><small>{team}{note ? ` · ${note}` : ''}</small><em>{right === 'AB' ? '—' : right}</em></li>;
  };
  return (
    <div className="mk-gate rd-gate" role="dialog" aria-modal="true" aria-labelledby="rd-t" onClick={onClose}>
      <div onClick={(ev) => ev.stopPropagation()} style={{ ['--cc' as string]: CAT_COLOR[cat] }}>
        <span className="rd-top" style={{ backgroundImage: `url(${circuitPhoto(e.layout)})` }} />
        <p className="rd-kick"><span className="se-ocat">{cat}</span> {year} · ETAPA {round + 1}/{ROUNDS[cat]}</p>
        <h3 id="rd-t"><FlagImg code={CIRCUIT_COUNTRY[e.layout]} /> {e.short}</h3>
        <p className="seg-mini rd-tabs">
          {r.g && <button className={tab === 'q' ? 'on' : ''} onClick={() => setTab('q')}>CLASSIFICAÇÃO</button>}
          <button className={tab === 'r' ? 'on' : ''} onClick={() => setTab('r')}>CORRIDA</button>
        </p>
        <ol className="st-list rd-rows">
          {tab === 'q' && r.g ? r.g.map((id, i) => row(id, i, i === 0 ? 'POLE' : `P${i + 1}`))
            : order.map((o, i) => row(o.id, i, o.finished ? `${sc[o.id]?.total ?? 0} pts` : 'AB', [r.g && o.finished ? (() => { const g = r.g!.indexOf(o.id) - i; return g > 0 ? `+${g}` : g < 0 ? `${g}` : ''; })() : '', r.f === o.id ? 'volta mais rápida' : '', o.finished ? '' : 'abandono'].filter(Boolean).join(' · ') || undefined))}
        </ol>
        <div className="mk-gate-a"><button className="btn-red" autoFocus onClick={onClose}>FECHAR</button></div>
      </div>
    </div>
  );
}
