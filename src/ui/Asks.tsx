/**
 * PEDIR PATROCÍNIO (career/asks.ts): o piloto monta um pedido (para onde vai, quem recebe, uma corrida
 * ou a temporada, o valor) e acompanha as respostas, que chegam depois da próxima corrida.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Briefcase, Building2, Calendar, Flag, Send, Store, User, X } from 'lucide-react';
import { ROUNDS, brl, type CareerWorld } from '../career/world';
import { calendarFor } from '../career/calendar';
import { brandName, interestsNow } from '../career/market';
import { brlShort } from '../career/finance';
import {
  COMMISSION, EXCL_DRIVER, askBlock, askChance, askDealsOf, askEstimate, asksOf, acceptCounter, cancelAsk, draftClash, makeAsk, raceTargets, seasonSpan,
  type Ask, type AskDraft, type AskFor, type AskScope, type AskTo,
} from '../career/asks';
import { sponsorById } from '../career/sponsors';
import { SponsorLogo } from './Sponsor';
import { Slash } from './Slash';

const STATUS: Record<Ask['status'], [string, 'ok' | 'mid' | 'bad' | '']> = {
  aguardando: ['AGUARDANDO', ''], fechado: ['FECHADO', 'ok'], contraproposta: ['CONTRAPROPOSTA', 'mid'], recusado: ['RECUSADO', 'bad'], expirado: ['EXPIROU', 'bad'], cancelado: ['CANCELADO', ''],
};
const evName = (w: CareerWorld, k: number) => calendarFor(ROUNDS[w.playerCat])[k]?.short ?? `Etapa ${k + 1}`;
const digits = (s: string) => Number(s.replace(/\D/g, '').slice(0, 12)) || 0;
const fmt = (v: number) => (v ? v.toLocaleString('pt-BR') : '');

/** Cartão com o botão FAZER PEDIDO e a lista dos pedidos do ano. */
export function AskPanel({ world, onWorld, compact = false }: { world: CareerWorld; onWorld: (w: CareerWorld) => void; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const block = askBlock(world);
  const list = asksOf(world).filter((a) => a.year === world.year).slice().reverse();
  const shown = compact ? list.filter((a) => a.status === 'aguardando' || a.status === 'contraproposta') : list;
  const deals = askDealsOf(world);
  return (
    <section className="sp-card ak-card">
      <header>
        <h3>PEDIR PATROCÍNIO</h3>
        <button className="btn-red" disabled={!!block} onClick={() => setOpen(true)}><Send size={14} /> FAZER PEDIDO</button>
      </header>
      <p className="sp-note">{block ?? 'Você diz quanto quer, para a sua equipe ou para o mercado, para uma corrida ou para a temporada. As empresas olham a sua próxima corrida e respondem logo depois dela.'}</p>
      {shown.length > 0 && <ul className="ak-list">{shown.map((a) => <AskRow key={a.id} world={world} a={a} onWorld={onWorld} />)}</ul>}
      {!compact && deals.length > 0 && (
        <p className="sp-note">Fechados por você em {world.year}: {deals.map((d) => `${sponsorById(d.sp)?.name} ${brlShort(d.total)}`).join(' · ')}.</p>
      )}
      {open && <AskForm world={world} onClose={() => setOpen(false)} onSend={(d) => { onWorld(makeAsk(world, d)); setOpen(false); }} />}
    </section>
  );
}

function Chips({ a, w }: { a: Ask; w: CareerWorld }) {
  return (
    <span className="ak-chips">
      <i>{a.to === 'equipe' ? 'MINHA EQUIPE' : 'MERCADO'}</i>
      <i>{a.for === 'piloto' ? 'PARA MIM' : 'PARA A EQUIPE'}</i>
      <i>{a.scope === 'corrida' ? `EXCLUSIVO · ${evName(w, a.round!).toUpperCase()}` : 'TEMPORADA'}</i>
    </span>
  );
}

function AskRow({ world, a, onWorld }: { world: CareerWorld; a: Ask; onWorld: (w: CareerWorld) => void }) {
  const [label, tone] = STATUS[a.status];
  const deal = askDealsOf(world).find((d) => d.id === a.deal);
  return (
    <li className={`ak-row ${a.status}`}>
      <div className="ak-top">
        <div><b>{brl(a.amount)}</b><Chips a={a} w={world} /></div>
        <span className={`mk-badge ${tone}`}>{label}</span>
      </div>
      {a.status === 'aguardando' && (
        <div className="ak-wait">
          <small>Resposta depois da corrida da etapa {a.answerAt + 1} ({evName(world, a.answerAt)}).</small>
          <button className="btn-ghost" onClick={() => onWorld(cancelAsk(world, a.id))}>CANCELAR</button>
        </div>
      )}
      {deal && <small className="ak-ok">{sponsorById(deal.sp)?.name} paga {brl(deal.perRace)} por etapa{deal.exclusive ? ' (exclusiva)' : ` da etapa ${deal.from + 1} à ${deal.to + 1}`}{deal.for === 'equipe' ? ` · ${Math.round(COMMISSION * 100)}% para você` : ''}.</small>}
      {a.answers.length > 0 && (
        <ul className="ak-ans">{a.answers.map((x, i) => { const sp = sponsorById(x.sp); return (
          <li key={i} className={x.kind}>
            {sp ? <SponsorLogo sp={sp} size={30} /> : <span className="ak-dir"><Building2 size={16} /></span>}
            <div><strong>{sp?.name ?? 'Diretoria'}</strong><small>{x.note}{x.via && a.to === 'equipe' && sp ? ` · via ${x.via}` : ''}</small></div>
            <em>{x.kind === 'recusa' ? 'NÃO' : brlShort(x.value)}</em>
            {x.kind === 'contra' && a.status === 'contraproposta' && <button className="btn-red" onClick={() => onWorld(acceptCounter(world, a.id, i))}>ACEITAR</button>}
          </li>); })}</ul>
      )}
      {a.status === 'contraproposta' && (
        <div className="ak-wait"><small>A contraproposta vale até a próxima corrida.</small><button className="btn-ghost" onClick={() => onWorld(cancelAsk(world, a.id))}>RECUSAR TODAS</button></div>
      )}
    </li>
  );
}

function Opt({ on, icon, title, text, onClick, disabled }: { on: boolean; icon: React.ReactNode; title: string; text: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={`ak-opt ${on ? 'on' : ''}`} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <span className="ak-ico">{icon}</span><b>{title}</b><small>{text}</small>
    </button>
  );
}

/** A janela do pedido: 4 escolhas, valor de mercado e chance, resumo e ENVIAR. */
export function AskForm({ world, onClose, onSend }: { world: CareerWorld; onClose: () => void; onSend: (d: AskDraft) => void }) {
  const targets = raceTargets(world);
  const span = seasonSpan(world);
  const [to, setTo] = useState<AskTo>('mercado');
  const [forWho, setFor] = useState<AskFor>('piloto');
  const [scope, setScope] = useState<AskScope>(span ? 'temporada' : 'corrida');
  const [round, setRound] = useState<number>(targets[0] ?? 0);
  const est = useMemo(() => askEstimate(world, { to, for: forWho, scope }), [world, to, forWho, scope]);
  const [amount, setAmount] = useState<number>(0);
  const value = amount || est.ref;
  const ch = askChance(value, est.ref);
  const clash = draftClash(world, { to, for: forWho, scope, round });
  const team = brandName(world, world.playerCat, world.playerTeam);
  const eyes = interestsNow(world).length;
  const nextR = world.cats[world.playerCat].done;
  const races = scope === 'corrida' ? 1 : span ? span[1] - span[0] + 1 : 0;
  const ok = !clash && value > 0 && (scope === 'corrida' ? targets.includes(round) : !!span);
  const quick: [string, number][] = est.ref ? [['MERCADO', est.ref], ['+25%', est.ref * 1.25], ['+50%', est.ref * 1.5], ['2×', est.ref * 2]] : [];
  return createPortal(
    <div className="mk-gate ak-gate" role="dialog" aria-modal="true" aria-labelledby="ak-t" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="ak-modal">
        <header><h3 id="ak-t">NOVO PEDIDO DE PATROCÍNIO</h3><button className="ak-x" aria-label="Fechar" onClick={onClose}><X size={18} /></button></header>

        <h4><span>1</span> PARA ONDE VAI O PEDIDO</h4>
        <div className="ak-opts">
          <Opt on={to === 'equipe'} icon={<Building2 size={20} />} title="MINHA EQUIPE" text={`O comercial da ${team} avalia. A diretoria pesa na resposta.`} onClick={() => setTo('equipe')} />
          <Opt on={to === 'mercado'} icon={<Store size={20} />} title="MERCADO" text={eyes ? `Patrocinadoras com espaço e as parceiras das ${eyes} equipes de olho em você.` : 'Patrocinadoras com espaço livre que acompanham a categoria.'} onClick={() => setTo('mercado')} />
        </div>

        <h4><span>2</span> QUEM RECEBE O DINHEIRO</h4>
        <div className="ak-opts">
          <Opt on={forWho === 'piloto'} icon={<User size={20} />} title="PARA MIM" text="Patrocínio pessoal: cai na sua conta a cada etapa." onClick={() => setFor('piloto')} />
          <Opt on={forWho === 'equipe'} icon={<Briefcase size={20} />} title="PARA A EQUIPE" text={`Entra no caixa da ${team}. Você leva ${Math.round(COMMISSION * 100)}% e a diretoria gosta.`} onClick={() => setFor('equipe')} />
        </div>

        <h4><span>3</span> DURAÇÃO</h4>
        <div className="ak-opts">
          <Opt on={scope === 'corrida'} disabled={!targets.length} icon={<Flag size={20} />} title="UMA CORRIDA" text={`Patrocínio exclusivo de uma etapa: logo principal no carro (vale ~${EXCL_DRIVER}× uma etapa normal).`} onClick={() => setScope('corrida')} />
          <Opt on={scope === 'temporada'} disabled={!span} icon={<Calendar size={20} />} title="TEMPORADA" text={span ? `Da etapa ${span[0] + 1} à ${span[1] + 1}: ${span[1] - span[0] + 1} etapas, pago a cada corrida.` : 'Não sobram etapas depois da próxima.'} onClick={() => setScope('temporada')} />
        </div>
        {scope === 'corrida' && targets.length > 0 && (
          <div className="ak-rounds" role="radiogroup" aria-label="Etapa do patrocínio exclusivo">
            {targets.map((k) => <button key={k} role="radio" aria-checked={round === k} className={round === k ? 'on' : ''} onClick={() => setRound(k)}><b>ETAPA {k + 1}</b><small>{evName(world, k)}</small></button>)}
          </div>
        )}

        <h4><span>4</span> QUANTO VOCÊ QUER {scope === 'corrida' ? 'PELA CORRIDA' : 'PELA TEMPORADA'}</h4>
        <div className="ak-value">
          <label className="ak-in"><span>R$</span><input inputMode="numeric" aria-label="Valor pedido em reais" value={fmt(value)} onChange={(e) => setAmount(digits(e.target.value))} /></label>
          <div className="ak-quick">{quick.map(([l, v]) => <button key={l} className={Math.abs(value - Math.round(v / 1e4) * 1e4) < 5e3 ? 'on' : ''} onClick={() => setAmount(Math.round(v / 1e4) * 1e4)}>{l}<small>{brlShort(v)}</small></button>)}</div>
          <p className="ak-ref">Valor de mercado agora: <b>{brlShort(est.lo)} a {brlShort(est.hi)}</b>{races > 1 ? ` · ${brl(Math.round(value / races))} por etapa` : ''} · {est.who} {est.who === 1 ? 'empresa avalia' : 'empresas avaliam'}</p>
          <Slash v={ch.p} n={20} label="CHANCE DE ACEITAREM" value={ch.label} className={`ak-chance ${ch.tone}`} />
        </div>

        <div className="ak-sum">
          <p>{to === 'equipe' ? `Para a ${team}` : 'Para o mercado'} · {forWho === 'piloto' ? 'dinheiro para você' : 'dinheiro para a equipe'} · {scope === 'corrida' ? `exclusivo na etapa ${round + 1} (${evName(world, round)})` : 'resto da temporada'} · <b>{brl(value)}</b></p>
          <small>A resposta chega depois da corrida da etapa {nextR + 1} ({evName(world, nextR)}): quem aceitar fecha e o dinheiro entra. Se ninguém aceitar, pode vir contraproposta.{to === 'equipe' ? ' Pedir mais que o dobro do valor de mercado à sua equipe irrita a diretoria.' : ''}</small>
          {clash && <small className="ak-warn">{clash}</small>}
        </div>
        <div className="mk-gate-a">
          <button className="btn-red" disabled={!ok} onClick={() => onSend({ to, for: forWho, scope, round: scope === 'corrida' ? round : undefined, amount: value })}><Send size={14} /> ENVIAR PEDIDO</button>
          <button className="btn-ghost" onClick={onClose}>VOLTAR</button>
        </div>
      </div>
    </div>, document.body,
  );
}
