/**
 * Pontos negativos da carreira (validados pelo Victor): o jogo também tira.
 *  1. Patrocinador rompe antes do fim do contrato (sequência ruim).
 *  2. Demissão no meio do ano: diretoria abaixo de 15% por 3 etapas seguidas → a equipe te troca;
 *     60% das vezes ninguém te quer e você fica sem equipe (free.ts); senão vai para a equipe mais pobre.
 *  3. Lesão depois de abandono: fica 1 ou 2 etapas fora; o reserva corre (você não pontua).
 *  7. Fãs caem em sequência ruim (3 etapas fora dos pontos).
 * 11. Novato promissor chega à sua categoria e disputa vaga e patrocinadores.
 */
import type { RacingCategory } from './types';
import { ROUNDS, catDrivers, makeFree, movePlayerTeam, type CareerWorld, type SimRace } from './world';
import { hasMarket, market, nameOf, pushNews, relOf, VOCE } from './market';
import { brlShort, dealsOfDriver, hasFin, fin, wealth } from './finance';
import { sponsorById } from './sponsors';
import { catTeam } from './catTeams';

export interface Setbacks { injury: number; lowDir: number; badRun: number; rookie?: string }

export function setbacks(w: CareerWorld): Setbacks {
  const m = market(w) as { neg?: Setbacks };
  return (m.neg ??= { injury: 0, lowDir: 0, badRun: 0 });
}
export const injuredFor = (w: CareerWorld | null) => (w && hasMarket(w) ? (market(w) as { neg?: Setbacks }).neg?.injury ?? 0 : 0);

/** Etapa em que o jogador está lesionado: a corrida acontece sem ele (o reserva não pontua para você). */
export function injuredRaceOrder(sim: Pick<SimRace, 'order' | 'grid'>): { order: SimRace['order']; grid: string[] } {
  return { order: [...sim.order, { id: 'player', finished: false }], grid: [...(sim.grid ?? []), 'player'] };
}

/**
 * Depois de cada corrida do jogador (já registrada). Pode devolver outro mundo (demissão muda a equipe).
 * `wasInjured`: a etapa foi corrida pelo reserva.
 */
export function afterPlayerRace(w: CareerWorld, order: SimRace['order'], r: () => number, wasInjured: boolean): CareerWorld {
  if (!hasMarket(w)) return w;
  const s = setbacks(w);
  const cat = w.playerCat;
  const done = w.cats[cat].done;
  const left = ROUNDS[cat] - done;
  const i = order.findIndex((o) => o.id === 'player');
  const finished = i >= 0 && order[i].finished;
  const team = catTeam(cat, w.playerTeam).name;

  if (wasInjured) {
    s.injury = Math.max(0, s.injury - 1);
    pushNews(w, { cat, round: done, kind: 'voce', me: true, text: s.injury ? `O reserva corre no lugar de ${VOCE} na ${team}. Ainda falta ${s.injury} etapa de recuperação.` : `${VOCE} está liberado pelos médicos e volta na próxima etapa.` });
    return w;
  }
  // 3. lesão: abandono pode machucar
  if (!finished && left > 0 && r() < 0.18) {
    s.injury = r() < 0.35 && left > 1 ? 2 : 1;
    const rel = market(w).rel.player; if (rel) rel.dir = Math.max(5, rel.dir - 3);
    pushNews(w, { cat, round: done, kind: 'voce', me: true, text: `Batida forte: ${VOCE} se machucou e fica fora de ${s.injury} ${s.injury > 1 ? 'etapas' : 'etapa'}. Um reserva corre pela ${team}.` });
  }
  // 7. sequência ruim: torcida perde paciência
  s.badRun = !finished || i >= 10 ? s.badRun + 1 : 0;
  const m = market(w);
  if (s.badRun >= 3 && m.fans.player) {
    m.fans.player = Math.round(m.fans.player * 0.96);
    if (s.badRun === 3) pushNews(w, { cat, round: done, kind: 'voce', me: true, text: `Três etapas sem pontos: a torcida perde a paciência e ${VOCE} perde fãs.` });
  }
  // 1. patrocinador rompe numa sequência ruim
  if (s.badRun >= 3 && hasFin(w)) {
    for (const d of dealsOfDriver(w, 'player')) {
      const sp = sponsorById(d.sp);
      if (!sp || r() > 0.35 / (sp.loyalty + 1)) continue;
      d.until = w.year - 1;
      pushNews(w, { cat, round: done, kind: 'patrocinio', id: 'player', me: true, text: `${sp.name} rompe o contrato com ${VOCE} depois da sequência ruim: menos ${brlShort(d.perYear)} por ano.` });
    }
  }
  // 2. demissão: diretoria abaixo de 15% por 3 etapas seguidas (e ainda há corridas no ano)
  s.lowDir = relOf(w, 'player').dir < 15 ? s.lowDir + 1 : 0;
  if (s.lowDir >= 3 && left >= 2) {
    const slots = Object.keys(w.cats[cat].cars).filter((x) => x !== w.playerTeam);
    const to = slots.sort((a, b) => wealth(w, cat, a) - wealth(w, cat, b))[0];
    // 16/12: nem sempre alguém te contrata na hora; sem equipe, a temporada segue no CONTINUAR
    if (r() < 0.6) {
      s.lowDir = 0;
      pushNews(w, { cat, round: done, kind: 'voce', me: true, text: `Demitido: a ${team} dispensou ${VOCE} no meio do ano e nenhuma equipe quis te contratar. Você está sem equipe: clique em CONTINUAR etapa por etapa e espere uma proposta.` });
      makeFree(w, r, Math.max(0.1, Math.min(0.6, 1 - (i < 0 ? 22 : i) / 22)), { year: w.year, round: done + 1 });
      return w;
    }
    if (to) {
      const w2 = movePlayerTeam(w, w.playerTeam, to);
      const s2 = setbacks(w2); s2.lowDir = 0;
      const m2 = market(w2);
      m2.salary = Math.round((m2.salary ?? 0) * 0.6 / 1000) * 1000;
      if (m2.rel.player) m2.rel.player.dir = 45;
      pushNews(w2, { cat, round: done, kind: 'voce', me: true, text: `Demitido: a ${team} dispensou ${VOCE} no meio do ano. A ${catTeam(cat, to).name} te contratou às pressas, com salário menor.` });
      return w2;
    }
  }
  return w;
}

/** 11. No fim do ano, um novato promissor chega à categoria do jogador. */
export function rookieArrives(w: CareerWorld, cat: RacingCategory): void {
  if (!hasMarket(w)) return;
  const young = catDrivers(w, cat).filter((d) => d.age <= 20).sort((a, b) => a.age - b.age || b.rating - a.rating)[0];
  if (!young) return;
  young.rating = Math.min(95, young.rating + 5);
  const m = market(w);
  m.fans[young.id] = Math.round((m.fans[young.id] ?? 1000) * 2);
  if (hasFin(w)) fin(w).lastDriver[young.id] = Math.max(fin(w).lastDriver[young.id] ?? 0, 0.75);
  setbacks(w).rookie = young.id;
  pushNews(w, { cat, round: null, kind: 'mercado', id: young.id, text: `Novato ${nameOf(w, young.id)}, ${young.age} anos, chega à ${cat} como a nova promessa: equipes e patrocinadores já disputam o garoto com ${VOCE}.` });
}
