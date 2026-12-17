/**
 * Fim de temporada (pedido do Victor, 17/12): antes do resumo, uma caixa por prêmio do ano. Tocar abre a
 * caixa com faíscas e o troféu. Depois de abrir todas, CONTINUAR. Se houver Lenda da Casa, ela vem por
 * último numa tela especial: troféu 3D girando com o seu nome na placa, faíscas douradas e o que muda.
 */
import { useMemo, useState } from 'react';
import { Gift, Sparkles } from 'lucide-react';
import type { Award } from '../career/world';
import { brl } from '../career/world';
import { awardName, trophyUrl } from './Cards';
import { TrophyViewer } from './TrophyViewer';

/** Faíscas de comemoração (CSS puro; somem com "reduzir movimento"). */
export function AwardSparks({ n = 28, gold = false }: { n?: number; gold?: boolean }) {
  const list = useMemo(() => Array.from({ length: n }, (_, i) => ({
    l: (i * 37) % 100, d: ((i * 53) % 100) / 60, s: 3 + ((i * 7) % 5), x: ((i * 29) % 60) - 30,
    c: gold ? ['#ffd27a', '#ffb547', '#fff1c9'][i % 3] : ['#ffd27a', '#ff5a1f', '#ffb547', '#ffffff'][i % 4],
  })), [n, gold]);
  return (
    <div className="aw-sparks" aria-hidden="true">
      {list.map((p, i) => <i key={i} style={{ left: `${p.l}%`, width: p.s, height: p.s, background: p.c, animationDelay: `${p.d}s`, ['--dx' as string]: `${p.x}px` }} />)}
    </div>
  );
}

const LEGEND_PERKS = [
  'Ídolo da equipe na hora: torcida em 95%, seus fãs +50% e os fãs da equipe +25%.',
  'Renovação garantida enquanto você quiser: a diretoria nunca fica abaixo de 60% nessa equipe.',
  'Se um dia ficar sem equipe, ela abre uma vaga e te chama de volta, em qualquer categoria.',
  'Proposta extraordinária para ficar: luvas 4x e salário por etapa 2,2x, com patrocinadores grandes.',
  'Crédito +10 na confiança e +80 a +250 pontos no ranking geral (pela categoria).',
];

export function AwardBoxes({ awards, name, team, year, onDone }: { awards: Award[]; name: string; team: string; year: number; onDone: () => void }) {
  // a Lenda abre por último
  const list = useMemo(() => [...awards].sort((a, b) => Number(a.kind === 'lenda') - Number(b.kind === 'lenda')), [awards]);
  const [open, setOpen] = useState<number[]>([]);
  const [legend, setLegend] = useState(false);
  const all = open.length >= list.length;
  const lenda = list.find((a) => a.kind === 'lenda');
  const total = list.reduce((s, a) => s + (['podios', 'construtores', 'pitstop'].includes(a.kind) ? a.value * 0.1 : a.value), 0);
  if (legend && lenda) {
    return (
      <div className="aw-screen aw-legend">
        <AwardSparks n={44} gold />
        <div className="aw-l-trophy"><TrophyViewer id="lenda" plate={[name.toUpperCase(), `LENDA DA CASA · ${team.toUpperCase()}`, `Pelo ano ${year} em que levou a ${team} para cima`]} /></div>
        <div className="aw-l-text">
          <span className="aw-kicker">PRÊMIO RARO · {lenda.cat}</span>
          <h1>Lenda da Casa</h1>
          <p className="aw-l-why">Você levou a <b>{team}</b> para a categoria de cima praticamente sozinho: {lenda.note}.</p>
          <ul>{LEGEND_PERKS.map((t) => <li key={t}><Sparkles size={15} /> {t}</li>)}</ul>
          <p className="aw-l-money">Prêmio: <b>{brl(lenda.value)}</b></p>
          <button className="btn-red btn-next" onClick={onDone} autoFocus>CONTINUAR</button>
        </div>
      </div>
    );
  }
  return (
    <div className="aw-screen">
      {open.length > 0 && <AwardSparks key={open.length} n={22} />}
      <header><span className="aw-kicker">TEMPORADA {year} ENCERRADA</span><h1>Parabéns! Seus prêmios do ano</h1><p>{all ? `Total: ${brl(total)}` : 'Toque em cada caixa para abrir'}</p></header>
      <ul className="aw-boxes">
        {list.map((a, i) => {
          const isOpen = open.includes(i);
          const src = trophyUrl(a.kind, a.cat);
          return (
            <li key={i} className={`${isOpen ? 'open' : ''} ${a.kind === 'lenda' ? 'rare' : ''}`}>
              <button onClick={() => !isOpen && setOpen([...open, i])} aria-label={isOpen ? awardName(a.kind, a.cat) : 'Abrir caixa de prêmio'}>
                {isOpen ? (src ? <img src={src} alt="" draggable={false} /> : <Gift size={56} />) : <span className="aw-lid"><Gift size={48} /><em>{a.kind === 'lenda' ? 'CAIXA RARA' : 'ABRIR'}</em></span>}
              </button>
              {isOpen && <><b>{awardName(a.kind, a.cat)}</b><small>{a.cat}{a.note ? ` · ${a.note}` : ''}</small><em>{brl(a.value)}</em></>}
            </li>
          );
        })}
      </ul>
      <footer>
        {!all && <button className="btn-ghost" onClick={() => setOpen(list.map((_, i) => i))}>ABRIR TODAS</button>}
        <button className="btn-red btn-next" disabled={!all} onClick={() => (lenda ? setLegend(true) : onDone())}>CONTINUAR</button>
      </footer>
    </div>
  );
}
