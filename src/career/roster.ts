/**
 * Quem é quem nas telas: no campeonato os pilotos vêm do mundo da carreira (podem ter trocado de
 * equipe ou de categoria); fora dele, do grid fixo de 22 (RIVALS).
 */
import { RIVALS, teamById, type Team } from './teams';
import { catTeam } from './catTeams';
import type { CareerWorld } from './world';

let world: CareerWorld | null = null;
/** App chama com o mundo no modo campeonato e com null nos outros modos. */
export function setRosterWorld(w: CareerWorld | null) { world = w; }
export const rosterWorld = () => world;

export interface Person { id: string; name: string; team: Team; number: number; country: string | null; helmet: string; photo: boolean }

export function personOf(id: string): Person {
  const d = world?.drivers.find((x) => x.id === id);
  if (d) return { id, name: d.name, team: catTeam(d.cat, d.team), number: d.number, country: d.country, helmet: d.helmet, photo: !!d.photo };
  const r = RIVALS.find((x) => x.id === id);
  if (r) return { id, name: r.name, team: teamById(r.team), number: r.number, country: null, helmet: r.helmet, photo: true };
  return { id, name: id, team: teamById('fc'), number: 0, country: 'br', helmet: '#f4f4f2', photo: false };
}
