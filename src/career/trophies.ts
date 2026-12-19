/**
 * Troféus de circuito: cada traçado tem o seu (tools/blender/trophies.py → public/models/trofeus/<id>.glb
 * e a prévia public/media/trofeus/<id>.webp). O vencedor da corrida leva o troféu daquele circuito;
 * a ficha do piloto mostra só os que ele ganhou, com quantas vezes.
 */
import type { LayoutId } from '../game/Track';
import { ALL_CIRCUITS } from './calendar';

export interface CircuitTrophy { id: LayoutId; circuit: string; gp: string }

export const CIRCUIT_TROPHIES: CircuitTrophy[] = ALL_CIRCUITS.map((e) => ({ id: e.layout, circuit: e.place, gp: e.name }));

export const trophyOf = (id: string): CircuitTrophy | undefined => CIRCUIT_TROPHIES.find((t) => t.id === id);
export const trophyImg = (id: string) => `./media/trofeus/${id}.webp`;
export const trophyGlb = (id: string) => `./models/trofeus/${id}.glb`;

/** Troféus ganhos, na ordem do calendário, só os que têm pelo menos uma vitória. */
export function wonTrophies(circuits: Record<string, number> | undefined): { t: CircuitTrophy; n: number }[] {
  if (!circuits) return [];
  return CIRCUIT_TROPHIES.filter((t) => (circuits[t.id] ?? 0) > 0).map((t) => ({ t, n: circuits[t.id] }));
}
