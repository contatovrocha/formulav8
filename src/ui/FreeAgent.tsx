/**
 * Sem equipe (free.ts): janela "Você recebeu uma proposta" e o cartão da proposta no painel da carreira.
 */
import { Mail, UserX } from 'lucide-react';
import { catTeam } from '../career/catTeams';
import { ROUNDS, brl, catDrivers, type CareerWorld, type MidOffer } from '../career/world';
import { carRank, expectedPos, nameOf } from '../career/market';
import { CAT_COLOR } from './Standings';
import { useOpenCard } from './Cards';

const mateOf = (w: CareerWorld, o: MidOffer) => catDrivers(w, o.cat).find((d) => d.team === o.slot);

function Details({ world, o, link }: { world: CareerWorld; o: MidOffer; link?: boolean }) {
  const openCard = useOpenCard();
  const mate = mateOf(world, o);
  const left = ROUNDS[o.cat] - world.cats[o.cat].done;
  return (
    <dl className="mk-odet">
      <div><dt>CARRO</dt><dd>{carRank(world, o.cat, o.slot)}º de 11 na {o.cat}</dd></div>
      <div><dt>META DA DIRETORIA</dt><dd>terminar perto de P{Math.round(expectedPos(world, o.cat, o.slot))}</dd></div>
      <div><dt>LUVAS (NA ASSINATURA)</dt><dd>{brl(o.salary)}</dd></div>
      <div><dt>SALÁRIO</dt><dd>{brl(o.perRace)} por etapa · faltam {left} {left === 1 ? 'etapa' : 'etapas'}</dd></div>
      <div className="wide"><dt>COMPANHEIRO</dt><dd>{mate ? (link && openCard ? <button className="mk-link" onClick={() => openCard({ k: 'driver', id: mate.id })}>{mate.name} › ver ficha</button> : mate.name) : 'a definir'}</dd></div>
      <div className="wide"><dt>A VAGA</dt><dd>era de {nameOf(world, o.fired)}, demitido depois da etapa {o.round}</dd></div>
    </dl>
  );
}

/** Abre depois do CONTINUAR quando uma equipe te chama. */
export function MidOfferModal({ world, offer, onAccept, onDecline, onLater }: { world: CareerWorld; offer: MidOffer; onAccept: () => void; onDecline: () => void; onLater: () => void }) {
  const t = catTeam(offer.cat, offer.slot);
  return (
    <div className="mk-gate fa-gate" role="dialog" aria-modal="true" aria-labelledby="fa-t">
      <div style={{ ['--tc' as string]: t.color, ['--cc' as string]: CAT_COLOR[offer.cat] }}>
        <p className="fa-kick"><Mail size={16} /> VOCÊ RECEBEU UMA PROPOSTA</p>
        <h3 id="fa-t"><span className="se-ocat">{offer.cat}</span> {t.name}</h3>
        <p>{offer.why}. Se aceitar, você volta a correr já na próxima etapa.</p>
        <Details world={world} o={offer} />
        <div className="mk-gate-a">
          <button className="btn-red" autoFocus onClick={onAccept}>ACEITAR</button>
          <button className="btn-ghost" onClick={onLater}>ANALISAR NA CARREIRA</button>
          <button className="btn-ghost" onClick={onDecline}>RECUSAR</button>
        </div>
      </div>
    </div>
  );
}

/** Topo do painel VOCÊ quando você está sem equipe: situação e a proposta aberta. */
export function FreeAgentPanel({ world, onAccept, onDecline, onContinue }: { world: CareerWorld; onAccept: () => void; onDecline: () => void; onContinue?: () => void }) {
  const f = world.free;
  if (!f) return null;
  const o = f.offer;
  const done = world.cats[world.playerCat].done, total = ROUNDS[world.playerCat];
  const t = o ? catTeam(o.cat, o.slot) : null;
  return (
    <section className="st-card fa-panel">
      <header><b><UserX size={15} /> SEM EQUIPE</b><span>{f.idle} {f.idle === 1 ? 'ETAPA' : 'ETAPAS'} FORA · {done}/{total} DA {world.playerCat}</span></header>
      {o && t ? (
        <div className="mk-offer fa-offer" style={{ ['--tc' as string]: t.color, ['--cc' as string]: CAT_COLOR[o.cat] }}>
          <div className="mk-ohead">
            <span className="se-ocat">{o.cat}</span>
            <div><b>{t.name} quer você</b><small>{o.why}</small></div>
            <button className="btn-ghost" onClick={onDecline}>RECUSAR</button>
            <button className="btn-red" onClick={onAccept}>ACEITAR</button>
          </div>
          <Details world={world} o={o} link />
        </div>
      ) : (
        <p className="st-rule">
          {done >= total ? 'A temporada acabou. Clique em FIM DA TEMPORADA: as propostas do ano novo chegam na tela do fim do ano.'
            : 'Clique em CONTINUAR para ver a próxima etapa (classificação e corrida de todas as categorias). Se uma equipe demitir alguém, ela pode te chamar. Senão, as propostas chegam só no fim do ano. Parado, você não ganha salário, e os seus fãs e o interesse das equipes caem um pouco a cada etapa.'}
        </p>
      )}
      {onContinue && <button className="btn-red fa-go" onClick={onContinue}>{done >= total ? 'FIM DA TEMPORADA' : `CONTINUAR · ETAPA ${done + 1}/${total}`}</button>}
    </section>
  );
}
