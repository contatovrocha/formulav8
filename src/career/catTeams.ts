/**
 * Equipes de cada categoria da carreira. A F4 usa as 11 equipes originais (marcas do dono do jogo);
 * F3, F2 e F1 têm equipes próprias (nome, cores e logo em public/teams), geradas por
 * tools/brands/categorias.py. Por dentro a carreira guarda a "vaga" (id da equipe original): cada
 * equipe nova usa o carro 3D dessa vaga com a sua pintura.
 */
import { TEAMS, teamById, type Team } from './teams';
import type { RacingCategory } from './types';
import { CAT_TEAM_DATA } from './catTeams.gen';
import { setBrandSync, setTeamLabel } from './market';

const cache = new Map<string, Team>();
/**
 * Marcas que mudaram de categoria (sobe e desce por equipe, career/market.ts): vaga 'F3:ignis' →
 * marca 'F4:pulse'. A vaga guarda o carro 3D; a marca traz nome, cores, logo e patrocinador.
 */
let brandMap: Record<string, string> = {};
export function setBrandMap(m: Record<string, string> | null | undefined) {
  const next = m ?? {};
  if (JSON.stringify(next) !== JSON.stringify(brandMap)) { brandMap = { ...next }; cache.clear(); }
}

export function rawTeam(cat: RacingCategory, slot: string): Team {
  if (cat === 'F4') return teamById(slot);
  const k = `raw:${cat}:${slot}`;
  let t = cache.get(k);
  if (!t) {
    const base = teamById(slot);
    const d = CAT_TEAM_DATA[cat].find((x) => x.slot === slot) ?? CAT_TEAM_DATA[cat][0];
    const initials = d.name.normalize('NFD').replace(/[^A-Z]/g, '').slice(0, 2);
    t = { ...base, name: d.name, tag: d.tag, color: d.color, accent: d.accent, card: [d.color, d.color], logoTone: 'color', model: `${initials}-${cat.slice(1)}0`, logo: `./teams/${d.key}.svg` };
    cache.set(k, t);
  }
  return t;
}

export function catTeam(cat: RacingCategory, slot: string): Team {
  const key = brandMap[`${cat}:${slot}`];
  if (!key || key === `${cat}:${slot}`) return rawTeam(cat, slot);
  const k = `${cat}:${slot}>${key}`;
  let t = cache.get(k);
  if (!t) {
    const [bc, bs] = key.split(':') as [RacingCategory, string];
    const brand = rawTeam(bc, bs);
    const base = rawTeam(cat, slot);
    t = { ...base, name: brand.name, tag: brand.tag, color: brand.color, accent: brand.accent, card: brand.card, logoTone: brand.logoTone, logo: brand.logo, sponsor: brand.sponsor, model: brand.model };
    cache.set(k, t);
  }
  return t;
}

export const catTeams = (cat: RacingCategory): Team[] => TEAMS.map((t) => catTeam(cat, t.id));

setTeamLabel((cat, slot) => catTeam(cat, slot).name);
setBrandSync(setBrandMap);
