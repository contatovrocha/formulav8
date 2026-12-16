/**
 * Quadro de classificação no estilo pôster de grid: cada linha é uma faixa na cor da equipe com a
 * posição, a foto do piloto, a logo e o nome da equipe, o nome (sobrenome em negrito) e, à direita,
 * o valor do contexto (pontos da corrida, do campeonato, da carreira, tempo...). Os 3 primeiros são
 * faixas grandes com a foto saindo por cima; o resto, faixas finas com o valor numa aba branca.
 */
import type React from 'react';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { Team } from '../career/teams';
import type { DriverProfile } from '../career/types';
import { Helmet } from './Flow';
import { V8Mark, Logo } from './Brand';
import { photoUrl, teamTone } from './media';

const lum = (hex: string) => { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

/** Cor da faixa da equipe e se o texto vai escuro (faixa clara). */
export function band(team: Team): { c1: string; c2: string; dark: boolean } {
  const c1 = teamTone(team)[0];
  const c2 = lum(team.card[1]) > 0.75 && lum(c1) < 0.5 ? c1 : team.card[1];
  return { c1, c2, dark: lum(c1) > 0.62 };
}

export function TeamLogo({ team, size = 22 }: { team: Team; size?: number }) {
  if (team.id === 'fc' && !team.logo) return <V8Mark size={size} />;
  return <img className="tlogo" src={team.logo ?? `./brands/${team.sponsor}.png`} alt="" draggable={false} style={{ height: size }} />;
}

export interface Person { id: string; name: string; team: Team; number: number; me: boolean; photo?: boolean; helmet?: string }

/** Foto do piloto (a sua de perfil, a dele, ou capacete quando não tem foto). */
export function Face({ w, driver }: { w: Person; driver: DriverProfile | null }) {
  if (w.me && driver?.photo) return <img src={driver.photo} alt="" draggable={false} loading="lazy" />;
  if (w.me) return <span className="gb-helmet"><Helmet color={driver?.color ?? '#f4f4f2'} accent={w.team.color} number={w.number} /></span>;
  if (w.photo === false) return <span className="gb-helmet"><Helmet color={w.helmet ?? '#f4f4f2'} accent={w.team.accent} number={w.number} /></span>;
  return <img src={photoUrl(w.id)} alt="" draggable={false} loading="lazy" />;
}

export function splitName(n: string): [string, string] {
  const p = n.trim().split(/\s+/);
  if (p.length < 2) return ['', n.toUpperCase()];
  return [p.slice(0, -1).join(' '), p[p.length - 1].toUpperCase()];
}

export function GridRow({ pos, w, driver, value, unit, extra, big = false, zone, onClick, onTeam, dim = false, label }: {
  pos: ReactNode; w: Person; driver: DriverProfile | null; value: ReactNode; unit?: string; extra?: ReactNode;
  big?: boolean; zone?: 'up' | 'down' | null; onClick?: () => void; onTeam?: () => void; dim?: boolean; label?: string;
}) {
  const b = band(w.team);
  const team = onTeam ? { role: 'button', tabIndex: 0, title: `Ficha da ${w.team.name}`, onClick: (e: React.MouseEvent) => { e.stopPropagation(); onTeam(); }, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.stopPropagation(); onTeam(); } } } : {};
  const name = w.me ? (driver?.name ?? 'Você') : w.name;
  const [first, lastN] = splitName(name);
  return (
    <li className={`gb-row ${big ? 'big' : ''} ${b.dark ? 'ink' : ''} ${w.me ? 'me' : ''} ${zone ?? ''} ${onClick ? 'click' : ''} ${dim ? 'dim' : ''}`}
      style={{ ['--c1' as string]: b.c1, ['--c2' as string]: b.c2 }} onClick={onClick}>
      <span className="gb-face"><Face w={w} driver={driver} /></span>
      <span className="gb-pos">{pos}</span>
      <span className={`gb-logo ${onTeam ? 'tap' : ''}`} {...team}><TeamLogo team={w.team} size={big ? 34 : 20} /></span>
      <span className="gb-name">
        {label && <i className="gb-label">{label}</i>}
        <span className="gb-nm">{first && <small>{first} </small>}<b>{lastN}</b></span>
        <em className={`gb-team ${onTeam ? 'tap' : ''}`} {...team}>{w.team.name}</em>
      </span>
      {extra !== undefined && <span className="gb-extra">{extra}</span>}
      <span className="gb-val"><b>{value}</b>{unit && <small>{unit}</small>}</span>
      {zone === 'up' ? <ArrowUp size={14} className="gb-z" aria-label="zona de subida" /> : zone === 'down' ? <ArrowDown size={14} className="gb-z" aria-label="zona de descida" /> : null}
    </li>
  );
}

/** Faixa de equipe (classificação de construtores). */
export function TeamGridRow({ pos, team, value, unit, sub, big = false, me = false, zone, onClick, tag }: {
  pos: ReactNode; team: Team; value: ReactNode; unit?: string; sub?: ReactNode; big?: boolean; me?: boolean; zone?: 'up' | 'down' | null; onClick?: () => void; tag?: ReactNode;
}) {
  const b = band(team);
  return (
    <li className={`gb-row gb-team-row ${big ? 'big' : ''} ${b.dark ? 'ink' : ''} ${me ? 'me' : ''} ${zone ?? ''} ${onClick ? 'click' : ''}`}
      style={{ ['--c1' as string]: b.c1, ['--c2' as string]: b.c2 }} onClick={onClick}>
      <span className="gb-pos">{pos}</span>
      <span className="gb-logo"><TeamLogo team={team} size={big ? 34 : 22} /></span>
      <span className="gb-name"><span className="gb-nm"><b>{team.name.toUpperCase()}</b>{tag}</span>{sub && <em className="gb-team">{sub}</em>}</span>
      <span className="gb-val"><b>{value}</b>{unit && <small>{unit}</small>}</span>
      {zone === 'up' ? <ArrowUp size={14} className="gb-z" /> : zone === 'down' ? <ArrowDown size={14} className="gb-z" /> : null}
    </li>
  );
}

/** Cabeçalho do pôster: marca do jogo, título grande e subtítulo espaçado. */
export function BoardHead({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <header className="gb-head">
      <span className="gb-brand"><Logo size={30} sub={false} /></span>
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
      {right}
    </header>
  );
}
