/**
 * Avisos de conquistas (pedido do Victor, 17/12): depois de cada corrida, ao clicar CONTINUAR, aparece em
 * cartões tudo o que aconteceu de diferente — prêmios da etapa, recordes, olheiros/propostas, diretoria,
 * torcida, patrocínio. Os avisos ficam numa fila de "não vistos" no navegador (e na nuvem: prefixo
 * 'formula-career-'), então atualizar a página mostra de novo o que ainda não foi visto.
 *
 * Reutilizável: qualquer tela pode chamar pushNotices([...]) (ex.: prêmios do fim do ano) e o NoticeHost
 * (src/ui/Notices.tsx) mostra a fila; ou desenhar <NoticeQueue items onDone/> com uma lista própria.
 */
import { markChanged } from './cloud';
import { ROUNDS, starOf, type CareerWorld, type SimRace } from './world';
import { calendarFor } from './calendar';
import { brandName, confOf, hasMarket, isIdol, market, relOf, RENEWAL_LABEL, renewalOf } from './market';
import { hasFin, fin, brlShort } from './finance';
import { trophyImg } from './trophies';
import { askNotices } from './asks';
import { formatLap } from '../game/format';
import { injuredFor } from './setbacks';
import type { RacingCategory } from './types';

export type NoticeKind = 'win' | 'podium' | 'result' | 'pole' | 'star' | 'fastest' | 'trophy' | 'record' | 'lead'
  | 'scout' | 'offer' | 'board' | 'fans' | 'sponsor' | 'money' | 'injury' | 'news' | 'award';

export interface Notice {
  id: string;
  kind: NoticeKind;
  /** linha pequena acima do título (ex.: "GP do Vale Rubro · F4") */
  tag?: string;
  title: string;
  text: string;
  /** número/valor grande no cartão (ex.: "P1", "+12", "R$ 1,2 mi") */
  big?: string;
  /** imagem de troféu (vista de frente) */
  img?: string;
  /** faíscas + "PARABÉNS" */
  celebrate?: boolean;
  /** notícia ruim (borda vermelha) */
  bad?: boolean;
  at: number;
}

const KEY = 'formula-career-notices-v1';
const MAX = 80;

export function loadNotices(): Notice[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((n) => n && typeof n.id === 'string' && typeof n.title === 'string') : [];
  } catch { return []; }
}
function save(list: Notice[]) {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
    else localStorage.removeItem(KEY);
    markChanged();
  } catch { /* navegador cheio/privado: segue sem fila */ }
  listeners.forEach((f) => f());
}
const listeners = new Set<() => void>();
/** Avisa quando a fila muda (o NoticeHost se redesenha). */
export function onNotices(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }

/** Põe avisos na fila de não vistos (ids repetidos são ignorados). */
export function pushNotices(list: Omit<Notice, 'at'>[]): void {
  if (!list.length) return;
  const cur = loadNotices();
  const have = new Set(cur.map((n) => n.id));
  const now = Date.now();
  for (const n of list) if (!have.has(n.id)) { cur.push({ ...n, at: now }); have.add(n.id); }
  save(cur);
}
/** Tira da fila os avisos já vistos. */
export function markSeen(ids: string[]): void {
  if (!ids.length) return;
  const s = new Set(ids);
  save(loadNotices().filter((n) => !s.has(n.id)));
}
export function clearNotices(): void { save([]); }

const posOf = (pts: Record<string, number> | undefined, id = 'player') => {
  if (!pts || pts[id] === undefined) return 0;
  const me = pts[id];
  return 1 + Object.entries(pts).filter(([k, v]) => k !== id && v > me).length;
};
const ord = (n: number) => `${n}º`;

/**
 * O que mudou com a corrida do jogador: compara o mundo antes e depois da etapa.
 * before/after = mundo da carreira; ptsBefore/ptsAfter = pontos do campeonato do jogador.
 */
export function raceNotices(ctx: {
  before: CareerWorld; after: CareerWorld; cat: RacingCategory; round: number;
  race: Pick<SimRace, 'order' | 'grid' | 'fastest'>; best?: Record<string, number | null>;
  ptsBefore?: Record<string, number>; ptsAfter: Record<string, number>; prize: number | null; injured?: boolean;
}): Omit<Notice, 'at'>[] {
  const { before: b, after: a, cat, round, race } = ctx;
  const ev = calendarFor(ROUNDS[cat])[round];
  const where = ev?.short ?? `Etapa ${round + 1}`;
  const tag = `${where} · ${cat} · Etapa ${round + 1}/${ROUNDS[cat]}`;
  const id = (k: string) => `${a.year}|${cat}|${round}|${k}`;
  const out: Omit<Notice, 'at'>[] = [];
  const add = (k: string, n: Omit<Notice, 'id' | 'at' | 'tag'> & { tag?: string }) => out.push({ id: id(k), tag, ...n });

  const i = race.order.findIndex((o) => o.id === 'player');
  const fin_ = i >= 0 && race.order[i].finished;
  const pos = i + 1;
  const g = race.grid?.indexOf('player') ?? -1;
  const recB = b.rec?.player;
  const recA = a.rec?.player;

  // 1) o resultado
  if (ctx.injured) {
    add('inj', { kind: 'injury', bad: true, title: 'Etapa sem você', text: 'Você ficou fora por lesão: o reserva correu e você recebeu só o salário.' });
  } else if (i >= 0 && !fin_) {
    add('dnf', { kind: 'result', bad: true, big: 'DNF', title: 'Abandono', text: 'Não foi desta vez: você não completou a corrida. A próxima etapa é a chance de voltar.' });
  } else if (pos === 1) {
    const firstWin = (recB?.wins ?? 0) === 0;
    const poleWin = g === 0;
    add('win', { kind: 'win', celebrate: true, big: 'P1', title: firstWin ? 'Primeira vitória da carreira!' : poleWin ? 'Vitória de ponta a ponta!' : 'Vitória!',
      text: firstWin ? `Você venceu pela primeira vez, no ${where}. Ninguém esquece a primeira.` : `Você venceu o ${where}${g > 0 ? ` largando em ${ord(g + 1)}` : ' saindo da pole'}. Vitórias na carreira: ${recA?.wins ?? 1}.` });
  } else if (pos <= 3) {
    const firstPod = ((recB?.wins ?? 0) + (recB?.p2 ?? 0) + (recB?.p3 ?? 0)) === 0;
    add('podium', { kind: 'podium', celebrate: true, big: `P${pos}`, title: firstPod ? 'Primeiro pódio da carreira!' : 'Pódio!',
      text: `${ord(pos)} lugar no ${where}${g >= 0 && g + 1 > pos ? `, largando em ${ord(g + 1)}` : ''}.` });
  } else if (i >= 0) {
    const gain = g >= 0 ? g - i : 0;
    if (gain >= 5) add('gain', { kind: 'result', celebrate: gain >= 8, big: `+${gain}`, title: 'Corrida de recuperação', text: `Você largou em ${ord(g + 1)} e terminou em ${ord(pos)}: ${gain} posições ganhas.` });
  }
  if (!ctx.injured && g === 0) {
    const firstPole = !Object.values(b.results ?? {}).some((r) => r.g?.[0] === 'player');
    add('pole', { kind: 'pole', celebrate: pos !== 1, big: 'POLE', title: firstPole ? 'Primeira pole position!' : 'Pole position', text: `Você largou na frente de todo mundo no ${where}.` });
  }

  // 2) prêmios da etapa
  const star = starOf(a, cat, round);
  if (star?.id === 'player' && starOf(b, cat, round)?.id !== 'player') {
    add('star', { kind: 'star', celebrate: true, img: './media/trofeus/estrela.webp', title: 'Piloto Estrela da etapa', text: star.note ? `Você foi o destaque do ${where}: ${star.note}.` : `Você foi o destaque do ${where}.` });
  }
  if (race.fastest === 'player') {
    const t = ctx.best?.player;
    add('fast', { kind: 'fastest', celebrate: true, big: t ? formatLap(t) : undefined, title: 'Volta mais rápida', text: `A volta mais rápida do ${where} foi sua.` });
  }
  if (pos === 1 && fin_ && ev) {
    const n = recA?.circuits?.[ev.layout] ?? 1;
    add('trophy', { kind: 'trophy', celebrate: true, img: trophyImg(ev.layout), title: n > 1 ? `Troféu ${ev.place} · ${n}×` : `Troféu novo: ${ev.place}`,
      text: n > 1 ? `Mais um troféu deste circuito para a sua estante (${n} no total). Está na sua ficha.` : 'O troféu deste circuito agora é seu. Ele fica na sua ficha de piloto.' });
  }

  // 3) recordes pessoais
  if (recA?.bestGain && recA.bestGain.n > (recB?.bestGain?.n ?? 0) && recA.bestGain.year === a.year && (recB?.starts ?? 0) > 0 && recA.bestGain.n >= 3) {
    add('rgain', { kind: 'record', celebrate: true, big: `+${recA.bestGain.n}`, title: 'Recorde pessoal: posições ganhas', text: `Nunca você tinha ganhado tantas posições numa corrida. Antes: ${recB?.bestGain?.n ?? 0}.` });
  }
  if (recA?.bestLap && recB?.bestLap && recA.bestLap.t < recB.bestLap.t - 1e-6) {
    add('rlap', { kind: 'record', celebrate: true, big: formatLap(recA.bestLap.t), title: 'Recorde pessoal de volta', text: `Sua volta mais rápida da carreira, no ${where}. Antes: ${formatLap(recB.bestLap.t)}.` });
  }

  // 4) campeonato
  const pb = posOf(ctx.ptsBefore), pa = posOf(ctx.ptsAfter);
  if (pa === 1 && pb !== 1 && round > 0) add('lead', { kind: 'lead', celebrate: true, big: 'P1', title: 'Líder do campeonato!', text: `Você assumiu a ponta da ${cat} com ${ctx.ptsAfter.player} pontos.` });
  else if (pa && pb && pa < pb && pb - pa >= 2) add('climb', { kind: 'lead', big: `P${pa}`, title: 'Subiu na tabela', text: `Você passou de ${ord(pb)} para ${ord(pa)} no campeonato da ${cat}.` });
  else if (pa && pb === 1 && pa > 1) add('lostlead', { kind: 'lead', bad: true, big: `P${pa}`, title: 'Perdeu a liderança', text: `Você caiu para ${ord(pa)} no campeonato. Hora de reagir.` });

  // 5) mercado: olheiros, diretoria, torcida, patrocínio
  if (hasMarket(a)) {
    const old = new Set((hasMarket(b) ? market(b).interest ?? [] : []).map((x) => `${x.year}|${x.cat}|${x.slot}|${x.level}`));
    for (const it of (market(a).interest ?? []).filter((x) => x.year === a.year && !old.has(`${x.year}|${x.cat}|${x.slot}|${x.level}`))) {
      const team = brandName(a, it.cat, it.slot);
      add(`scout-${it.cat}-${it.slot}-${it.level}`, it.level === 2
        ? { kind: 'offer', celebrate: true, title: `A ${team} quer você`, text: `A ${team} (${it.cat}) quer você para ${a.year + 1}. A proposta chega com certeza no fim da temporada.` }
        : { kind: 'scout', title: `Olheiros da ${team}`, text: `A ${team} (${it.cat}) está de olho em você (${it.why}).${it.cat !== cat ? ' Pode virar proposta no fim do ano.' : ''}` });
    }
    if (hasMarket(b) && !a.free && b.playerTeam === a.playerTeam && b.playerCat === a.playerCat) {
      const rb = relOf(b, 'player'), ra = relOf(a, 'player');
      const cb = Math.round(confOf(b, 'player')), ca = Math.round(confOf(a, 'player'));
      const lb = renewalOf(b, 'player'), la = renewalOf(a, 'player');
      const team = brandName(a, cat, a.playerTeam);
      if (la !== lb) {
        const up = la === 'renova' || (la === 'talvez' && lb === 'dispensa');
        add('board', { kind: 'board', bad: !up, celebrate: la === 'renova', big: `${ca}%`, title: up ? 'Diretoria mais confiante' : 'Diretoria preocupada',
          text: `Contrato com a ${team}: ${RENEWAL_LABEL[lb]} → ${RENEWAL_LABEL[la]} (confiança ${cb}% → ${ca}%).` });
      } else if (Math.abs(ra.dir - rb.dir) >= 4) {
        const up = ra.dir > rb.dir;
        add('board', { kind: 'board', bad: !up, big: `${up ? '+' : ''}${Math.round(ra.dir - rb.dir)}`, title: up ? 'A diretoria gostou' : 'A diretoria cobrou',
          text: `Diretoria da ${team}: ${Math.round(rb.dir)}% → ${Math.round(ra.dir)}%. Confiança geral ${ca}% (${RENEWAL_LABEL[la]}).` });
      }
      if (isIdol(ra) && !isIdol(rb)) add('idol', { kind: 'fans', celebrate: true, title: 'Ídolo da torcida!', text: `A torcida da ${team} te adotou como ídolo (aprovação ${Math.round(ra.tor)}%). A diretoria pesa isso na renovação.` });
      else if (ra.tor - rb.tor >= 8) add('fans', { kind: 'fans', big: `${Math.round(ra.tor)}%`, title: 'Torcida em festa', text: `A aprovação da torcida da ${team} subiu de ${Math.round(rb.tor)}% para ${Math.round(ra.tor)}%.` });
    }
    if (hasFin(a)) {
      const seen = new Set((hasFin(b) ? fin(b).offers : []).map((o) => `${o.sp}|${o.year}`));
      const nw = fin(a).offers.filter((o) => !seen.has(`${o.sp}|${o.year}`));
      if (nw.length) add('sponsor', { kind: 'sponsor', celebrate: true, title: nw.length > 1 ? `${nw.length} propostas de patrocínio` : 'Proposta de patrocínio',
        text: `${nw.map((o) => `${o.sp}: ${brlShort(o.perYear)}/ano`).join(' · ')}. Veja em Carreira → Patrocínio.` });
    }
    for (const { id: k, ...n } of askNotices(b, a, (x) => x)) add(k, n);
    if (injuredFor(a) > 0 && injuredFor(b) === 0) add('hurt', { kind: 'injury', bad: true, title: 'Lesionado', text: `A batida te tirou de ${injuredFor(a)} ${injuredFor(a) > 1 ? 'etapas' : 'etapa'}. Um reserva corre no seu lugar.` });
  }

  // 6) dinheiro da etapa (sempre por último, só como resumo)
  if (ctx.prize && ctx.prize > 0 && out.length) add('money', { kind: 'money', big: brlShort(ctx.prize), title: 'Ganhos da etapa', text: 'Prêmio, salário e patrocínios desta etapa já estão na sua conta.' });
  return out;
}
