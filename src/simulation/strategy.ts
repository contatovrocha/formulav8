/**
 * Estratégia de pneus de cada equipe para a corrida de 5 voltas, escolhida na largada a partir da
 * posição no grid (resultado da classificação). Nada é obrigatório: dá para não parar, parar na 2ª,
 * na 3ª ou na 4ª volta. Cada equipe calcula o tempo esperado de cada plano com a degradação medida
 * (ver WEAR_RACE_SCALE em tyres.ts) e escolhe com o seu perfil (agressiva, conservadora, aposta),
 * então a mesma pista dá estratégias diferentes a cada corrida, mas sempre com sentido.
 */
import type { Compound } from './tyres';

export type DryCompound = 'soft' | 'mid' | 'hard';
export const DRY: DryCompound[] = ['soft', 'mid', 'hard'];

/** Ritmo do pneu novo, em s/volta mais lento que o macio. */
export const PACE: Record<DryCompound, number> = { soft: 0, mid: 0.8, hard: 2.0 };

/**
 * Tempo perdido (s) na n-ésima volta do mesmo jogo (índice 0 = 1ª volta), medido com o piloto
 * virtual na escala de corrida: macio cai na 3ª, médio desaba na 4ª, duro cansa na 4ª e cai na 5ª.
 */
export const DEG: Record<DryCompound, number[]> = {
  soft: [0, 0.5, 11, 20, 40],
  mid: [0, 0, 2, 11, 22],
  hard: [0, 0, 1, 5, 19],
};

/** Tempo perdido numa parada (entrada, troca, saída e volta de pneu frio). */
export const PIT_LOSS = 22;

export interface TyrePlan {
  start: DryCompound;
  /** volta no fim da qual para (2, 3 ou 4) e o pneu que coloca; null = sem parada */
  stop: { lap: number; to: DryCompound } | null;
  /** tempo esperado (s) acima do ideal, para comparar */
  cost: number;
}

export interface TeamStyle {
  /** 0 = conservadora, 1 = agressiva (mais macio, para mais cedo) */
  aggression: number;
  /** quanto foge da escolha matemática (s de ruído na avaliação) */
  gamble: number;
}

function stintCost(c: DryCompound, laps: number): number {
  let t = 0;
  for (let i = 0; i < laps; i++) t += PACE[c] + DEG[c][Math.min(i, DEG[c].length - 1)];
  return t;
}

/** Todos os planos possíveis para `laps` voltas, com o tempo esperado. */
export function allPlans(laps: number): TyrePlan[] {
  const out: TyrePlan[] = [];
  for (const a of DRY) {
    out.push({ start: a, stop: null, cost: stintCost(a, laps) });
    for (let k = 2; k <= Math.min(4, laps - 1); k++) {
      for (const b of DRY) out.push({ start: a, stop: { lap: k, to: b }, cost: stintCost(a, k) + PIT_LOSS + stintCost(b, laps - k) });
    }
  }
  return out;
}

/**
 * Escolhe o plano de uma equipe. `gridPos` 0 = pole, `field` = número de carros. Quem larga na
 * frente protege a posição (evita apostas e prefere parar quando o carro de trás não ganha com o
 * undercut); o meio do pelotão tenta o contrário dos vizinhos; quem larga atrás arrisca mais (pista
 * livre, pneu diferente). `taken` conta os planos já escolhidos pelos vizinhos de grid, para variar.
 */
export function choosePlan(laps: number, gridPos: number, field: number, style: TeamStyle, rnd: () => number, taken: Map<string, number> = new Map(), startFixed?: DryCompound): TyrePlan {
  const rel = field > 1 ? gridPos / (field - 1) : 0; // 0 frente, 1 fundo
  const gamble = style.gamble * (0.6 + 1.2 * rel);
  let best: TyrePlan | null = null, bestScore = Infinity;
  for (const p of allPlans(laps)) {
    if (startFixed && p.start !== startFixed) continue;
    let s = p.cost;
    // pneu macio na largada ganha posições nos primeiros metros (bom para quem larga atrás e para os agressivos)
    if (p.start === 'soft') s -= 1.2 * style.aggression + 1.0 * rel;
    // quem larga na frente quer ar limpo: parar cedo devolve o carro no meio do tráfego
    if (p.stop && p.stop.lap === 2) s += 2.5 * (1 - rel) * (1 - style.aggression);
    // overcut: esticar o primeiro jogo e parar tarde, com pista livre quando os outros param
    if (p.stop && p.stop.lap >= 4) s -= 6 * (1 - style.aggression) + 2 * (1 - rel);
    // sem parada: aposta de quem larga atrás (ganha as posições de quem para); a frente evita
    if (!p.stop) s += 4 * (1 - rel) - 3 * rel * style.gamble;
    // conservadora gosta de duro; agressiva de macio no fim
    if (p.stop?.to === 'soft') s -= 1.5 * style.aggression;
    if (p.start === 'hard' || p.stop?.to === 'hard') s -= 1.5 * (1 - style.aggression);
    // variar dos vizinhos: estratégia repetida vale menos (o undercut só funciona contra quem não fez igual)
    s += 2.2 * (taken.get(planKey(p)) ?? 0);
    s += (rnd() - 0.5) * 2 * gamble;
    if (s < bestScore) { bestScore = s; best = p; }
  }
  return best!;
}

export function planKey(p: TyrePlan): string { return p.stop ? `${p.start}-${p.stop.lap}-${p.stop.to}` : `${p.start}-0`; }

/** Estilo de cada equipe a partir da posição no campeonato/ritmo (índice) e de um sorteio da corrida. */
export function teamStyle(team: number, rnd: () => number): TeamStyle {
  // fixo por equipe (personalidade) + um pouco do dia
  const base = ((team * 37) % 11) / 10; // 0..1 espalhado
  return { aggression: Math.min(1, Math.max(0, 0.7 * base + 0.3 * rnd())), gamble: 2 + 4 * rnd() };
}

/**
 * Durante a corrida: vale antecipar a parada? Para se o pneu vai entrar no fim (cliff) antes da volta
 * planejada, ou se não há plano de parada mas o pneu já acabou e ainda faltam voltas suficientes.
 */
export function shouldStopNow(o: { lapNow: number; laps: number; plannedLap: number | null; wear: number; wearPerLap: number }): 'plan' | 'early' | 'cliff' | null {
  const left = o.laps - o.lapNow; // voltas depois desta
  if (left < 1) return null;
  if (o.plannedLap !== null && o.lapNow >= o.plannedLap) return 'plan';
  const next = o.wear + o.wearPerLap; // fim da próxima volta
  // pneu passa de ~85% antes do fim da próxima volta: o carro vai "sambar"
  if (o.plannedLap !== null && next > 0.86) return 'early';
  if (o.plannedLap === null && left >= 2 && next > 0.9) return 'cliff';
  return null;
}

export function compoundLabel(c: Compound): string {
  return ({ soft: 'macio', mid: 'médio', hard: 'duro', inter: 'intermediário', wet: 'chuva' } as Record<Compound, string>)[c];
}
