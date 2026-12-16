/**
 * Equipe de pit stop (puro, sem Three.js): quanto tempo o carro fica PARADO na baia e a coreografia
 * de cada mecânico, quadro a quadro.
 *
 * Referência (F1 2024–2026, tempo parado medido pela própria F1): as melhores equipes fazem média de
 * ~2,3–2,5 s, as do fundo ~3,0–3,4 s; recorde 1,80 s. Uma parada limpa segue sempre a mesma ordem:
 *
 *   0,00  o carro para em cima do macaco dianteiro (o mecânico da frente já está encaixado)
 *   0,10  sobe a frente; o macaco traseiro entra por trás e sobe a traseira (~0,25)
 *   0,15  as 4 pistolas encaixam na porca central e soltam (~0,25 s de pistola)
 *   0,40  quem tira puxa o pneu velho; quem põe encaixa o novo (~0,35 s cada)
 *   1,05  a pistola aperta (~0,25 s) e o mecânico da pistola levanta o braço: roda pronta
 *   ...   última roda pronta → macacos descem (~0,15 s) → luz verde → o carro sai
 *
 * Os erros que existem de verdade: roda que não sai/não entra (pneu preso no cubo), pistola que
 * falha e é trocada pela reserva, porca espanada (rosca cruzada, a pior), macaco que escorrega.
 * Equipe em boa fase erra menos e é mais rápida; em má fase, o contrário.
 */

export type PitIssueKind = 'wheel' | 'gun' | 'crossthread' | 'jack' | 'nose' | 'susp';

export interface PitIssue { kind: PitIssueKind; wheel: number; extra: number; text: string }

/** Tempos (s desde a parada) de uma roda: 0 = dianteira esq., 1 = dianteira dir., 2 = traseira esq., 3 = traseira dir. */
export interface WheelPlan {
  gunOn: number;   // pistola encaixa na porca
  nutOff: number;  // porca solta (pistola recua)
  off: number;     // pneu velho fora do cubo
  on: number;      // pneu novo encaixado
  nutOn: number;   // porca apertada
  done: number;    // braço levantado: roda pronta
}

export interface PitStopPlan {
  /** tempo parado total (s), do carro parar à luz verde */
  total: number;
  /** só a troca de pneus, sem reparos */
  tyres: number;
  frontUp: number;
  rearIn: number;
  rearUp: number;
  wheels: WheelPlan[];
  /** começo e fim da troca de bico/asa dianteira (null = sem troca) */
  nose: { start: number; end: number } | null;
  /** começo da descida dos macacos e da luz verde */
  jackDown: number;
  go: number;
  issues: PitIssue[];
}

export interface CrewForm {
  /** média da equipe numa parada limpa (s), já com a fase da temporada */
  avg: number;
  /** 0 (desastrosa) … 1 (perfeita): erra menos e varia menos */
  sharp: number;
}

const WHEEL_NAME = ['dianteira esquerda', 'dianteira direita', 'traseira esquerda', 'traseira direita'];

const gauss = (r: () => number) => { const u = Math.max(1e-9, r()); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };

/** Forma da equipe a partir da média (s): quem para em 2,3 s é afiada; em 3,4 s, desorganizada. */
export function crewFrom(avg: number): CrewForm {
  return { avg, sharp: Math.max(0.05, Math.min(1, 1 - (avg - 2.25) / 1.4)) };
}

/**
 * Sorteia uma parada inteira. `nose` = troca de bico/asa dianteira; `susp` = segundos de reparo de
 * suspensão (0 = nada). Determinística para o mesmo `r`.
 */
export function rollPitStop(crew: CrewForm, opts: { nose?: boolean; susp?: number; r?: () => number } = {}): PitStopPlan {
  const r = opts.r ?? Math.random;
  const sh = crew.sharp;
  // a parada limpa de hoje: média da equipe ± o dia (equipe afiada varia menos)
  const today = Math.max(1.82, crew.avg * (1 + gauss(r) * (0.025 + 0.035 * (1 - sh))));
  // a coreografia padrão (k = 1) dura ~1,7 s; escala para a parada de hoje
  const k = Math.max(1, (today - 0.66) / 1.08);
  const issues: PitIssue[] = [];
  const frontUp = 0.12 * Math.min(1.3, k), rearIn = 0.06, rearUp = 0.24 * Math.min(1.3, k);
  // chance de cada tipo de erro por parada (equipe afiada erra ~3x menos)
  const err = 0.45 + 1.1 * (1 - sh);
  const wheels: WheelPlan[] = [0, 1, 2, 3].map((i) => {
    const rear = i >= 2;
    const j = () => gauss(r) * 0.03 * k;
    const gunOn = (rear ? rearUp - 0.06 : frontUp + 0.03) + Math.abs(j());
    const nutOff = gunOn + 0.22 * k + j();
    const off = nutOff + 0.3 * k + j();
    const on = off + 0.32 * k + j();
    const nutOn = on + 0.24 * k + j();
    return { gunOn, nutOff, off, on, nutOn, done: nutOn + 0.08 };
  });
  const delay = (w: WheelPlan, from: keyof WheelPlan, s: number) => {
    const keys: (keyof WheelPlan)[] = ['gunOn', 'nutOff', 'off', 'on', 'nutOn', 'done'];
    for (const key of keys.slice(keys.indexOf(from))) w[key] += s;
  };
  // roda presa no cubo (o pneu velho não sai ou o novo não encaixa): a mais comum
  if (r() < 0.06 * err) {
    const i = Math.floor(r() * 4); const s = 0.4 + r() * r() * 2.4;
    delay(wheels[i], r() < 0.5 ? 'off' : 'on', s);
    issues.push({ kind: 'wheel', wheel: i, extra: s, text: `Roda ${WHEEL_NAME[i]} presa` });
  }
  // pistola falhou: o mecânico pega a reserva
  if (r() < 0.025 * err) {
    const i = Math.floor(r() * 4); const s = 1.0 + r() * 1.6;
    delay(wheels[i], r() < 0.5 ? 'nutOff' : 'nutOn', s);
    issues.push({ kind: 'gun', wheel: i, extra: s, text: `Pistola da ${WHEEL_NAME[i]} falhou, pegaram a reserva` });
  }
  // porca espanada (rosca cruzada): a pior, segura o carro vários segundos
  if (r() < 0.008 * err) {
    const i = Math.floor(r() * 4); const s = 3 + r() * 5;
    delay(wheels[i], 'nutOn', s);
    issues.push({ kind: 'crossthread', wheel: i, extra: s, text: `Porca da ${WHEEL_NAME[i]} espanou` });
  }
  // macaco escorregou: a traseira desce e sobe de novo
  let rearUpT = rearUp;
  if (r() < 0.015 * err) {
    const s = 0.4 + r() * 0.6; rearUpT += s;
    for (const i of [2, 3]) delay(wheels[i], 'gunOn', s);
    issues.push({ kind: 'jack', wheel: 2, extra: s, text: 'Macaco traseiro escorregou' });
  }
  let ready = Math.max(...wheels.map((w) => w.done));
  const tyres = ready + 0.3;
  // troca de bico/asa dianteira: dois mecânicos soltam o bico velho e encaixam o novo (~5–8 s a mais)
  let nose: PitStopPlan['nose'] = null;
  if (opts.nose) {
    const len = 5.2 + 1.6 * (1 - sh) + Math.abs(gauss(r)) * 0.8;
    nose = { start: frontUp + 0.1, end: frontUp + 0.1 + len };
    ready = Math.max(ready, nose.end);
    issues.push({ kind: 'nose', wheel: -1, extra: len, text: 'Troca do bico e da asa dianteira' });
  }
  if (opts.susp && opts.susp > 0) {
    ready += opts.susp;
    issues.push({ kind: 'susp', wheel: -1, extra: opts.susp, text: 'Reparo de suspensão' });
  }
  const jackDown = ready + 0.04;
  const go = jackDown + 0.26;
  return { total: go, tyres, frontUp, rearIn, rearUp: rearUpT, wheels, nose, jackDown, go, issues };
}

// --------------------------------------------------------------------------- temporada
/** Média de pit da equipe pela força do carro (rating 0–100 da categoria): 2,35 s (melhor) a 3,3 s. */
export function basePitAvg(carRating: number, bestRating = 100): number {
  return 2.35 + 0.95 * Math.min(1, Math.max(0, (bestRating - carRating) / 8 / 4.1));
}

export interface CrewSeason { form: number; n: number; sum: number; best: number; errors: number }

/**
 * Depois de cada etapa a fase muda: puxa de volta para a média da equipe (treino) com um passo
 * aleatório; erro na parada abala (fica mais lenta por um tempo), parada boa dá confiança.
 */
export function evolveForm(s: CrewSeason, r: () => number, hadError: boolean, beatAvg: boolean): void {
  let f = s.form * 0.72 + gauss(r) * 0.07;
  if (hadError) f += 0.06;
  if (beatAvg) f -= 0.02;
  s.form = Math.max(-0.28, Math.min(0.4, f));
}

/** Soma uma parada ao ano da equipe. */
export function recordStop(s: CrewSeason, plan: Pick<PitStopPlan, 'tyres' | 'issues'>): void {
  // a estatística é do tempo de pneus (troca de bico/reparo não entra na média, como na F1)
  s.n++; s.sum += plan.tyres; s.best = Math.min(s.best, plan.tyres);
  if (plan.issues.some((i) => i.kind === 'wheel' || i.kind === 'gun' || i.kind === 'crossthread' || i.kind === 'jack')) s.errors++;
}

export const newCrewSeason = (): CrewSeason => ({ form: 0, n: 0, sum: 0, best: 99, errors: 0 });
