/**
 * Jeito de pilotar de cada piloto (14/12, pedido do Victor: "cada um com o seu estilo, nada robotizado").
 * Puro (sem Three.js): o mesmo perfil vale na pista (AIDriver) e nas corridas simuladas das outras
 * categorias (career/world.ts), então o estilo pesa no resultado mesmo quando o jogador não está lá.
 *
 * O perfil sai do id do piloto (sempre o mesmo para o mesmo piloto) temperado pela idade e pela força:
 * jovem arrisca mais e erra mais; veterano é mais constante e cuida melhor do pneu; piloto forte erra menos.
 */
export type StartPlan = 'inside' | 'outside' | 'hold';
export type AttackSide = 'inside' | 'outside' | 'any';

export interface Persona {
  /** largada: lado que procura até a 1ª curva, quanto arrisca (0..1) e reação média (s) */
  start: StartPlan;
  startAggr: number;
  reaction: number;
  /** curva: ápice cedo (−) ou tarde (+) em metros; quanto usa da largura (0,8..1); zebra (0..1) */
  apex: number;
  width: number;
  kerb: number;
  /** freada: −1 freia cedo … +1 freia tarde */
  brake: number;
  /** ataque: lado preferido, distância em que começa a tentar (m), agressividade (0..1) */
  attackSide: AttackSide;
  attackGap: number;
  aggression: number;
  /** defesa por dentro (0..1) */
  defend: number;
  /** constância (multiplica a variação de volta) e erros por minuto de pista */
  consistency: number;
  errorRate: number;
  /** cuidado com o pneu (0,9 gasta menos … 1,1 gasta mais) */
  tyreWear: number;
}

/** Gerador determinístico a partir de um texto (FNV-1a + mulberry32). */
export function seeded(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  // mulberry32: ids parecidos ("r3", "r4") dão sequências independentes
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/**
 * Perfil de um piloto. `age` (anos) e `rating` (0..100) vêm da carreira; sem eles (corrida rápida),
 * idade e força saem do próprio id.
 */
export function personaFor(id: string, age?: number, rating?: number): Persona {
  const r = seeded(`persona:${id}`);
  const a = age ?? 19 + Math.floor(r() * 16);
  const k = rating ?? 80 + r() * 14;
  const youth = clamp((28 - a) / 10, 0, 1);       // 1 = 18 anos, 0 = 28+
  const vet = clamp((a - 27) / 8, 0, 1);          // 1 = 35+
  const skill = clamp((k - 70) / 25, 0, 1);       // 0 = fraco, 1 = estrela
  const aggression = clamp(0.25 + 0.5 * r() + 0.3 * youth - 0.15 * vet, 0, 1);
  const u = r();
  const start: StartPlan = u < 0.38 + 0.15 * aggression ? 'inside' : u < 0.72 ? 'outside' : 'hold';
  const v = r();
  const attackSide: AttackSide = v < 0.45 ? 'inside' : v < 0.7 ? 'outside' : 'any';
  return {
    start,
    startAggr: clamp(aggression + (r() - 0.5) * 0.3, 0, 1),
    reaction: 0.17 + 0.12 * r() + 0.04 * (1 - skill),
    // veterano espera o ápice (tarde), jovem ataca cedo; o piloto forte fica perto da linha ideal
    apex: ((r() * 2 - 1) * 3 + 2 * vet - 1.5 * youth) * (1.2 - 0.6 * skill),
    width: 0.8 + 0.2 * r(),
    kerb: clamp(r() * 0.8 + 0.3 * aggression, 0, 1),
    brake: clamp((r() * 2 - 1) * 0.8 + 0.5 * (aggression - 0.5), -1, 1),
    attackSide,
    attackGap: 24 + 22 * aggression + 6 * r(),
    aggression,
    defend: clamp(r() * 0.8 + 0.3 * vet, 0, 1),
    consistency: clamp(1.35 - 0.5 * skill - 0.25 * vet + 0.2 * youth, 0.6, 1.6),
    errorRate: (0.002 + 0.006 * (1 - skill) + 0.004 * youth) * (0.7 + 0.6 * aggression),
    tyreWear: clamp(1.04 - 0.1 * vet + 0.06 * aggression - 0.04 * skill + (r() - 0.5) * 0.06, 0.88, 1.12),
  };
}
