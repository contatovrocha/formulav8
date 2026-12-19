import { askConfirm } from './Confirm';
/**
 * Tela inicial no estilo das referências do Victor: fundo preto, um bloco por assunto em painel
 * arredondado, títulos grandes em Archivo larga, fotos reais (pilotos, circuitos, largada) e um
 * único botão de destaque. Cada bloco é um botão inteiro: dá para ver de longe onde clicar.
 */
import type { ReactNode } from 'react';
import { ChevronRight, Settings as Gear, Play, User } from 'lucide-react';
import { RIVALS, TEAMS, type Team } from '../career/teams';
import { ALL_CIRCUITS, SEASON, type RaceEvent } from '../career/calendar';
import { type DriverProfile } from '../career/types';
import { formatLap } from '../game/format';
import { Logo } from './Brand';
import { CIRCUIT_COUNTRY, Flag, SPONSORS, countryOf, circuitPhoto, myPhoto, photoUrl, teamTone } from './media';
import type { CloudUser } from '../career/cloud';

export type HomeOpen =
  | { k: 'people'; tab: 'drivers' | 'teams' } | { k: 'circuits'; focus: number | null } | { k: 'grid' }
  | { k: 'sponsor'; id: string } | { k: 'car' } | { k: 'series' } | { k: 'speed' };

const place = (s: string) => s.replace(/^GP (do |da |das |de )?/, '');

export interface HomeAccount { user: CloudUser | null; onLogin: () => void; onLogout: () => void }

/** Entrar com Google (guarda o progresso na nuvem) ou foto do jogador com "Sair". */
function AccountButton({ a }: { a: HomeAccount }) {
  if (!a.user) return <button className="hm-acct" onClick={a.onLogin} title="Guarda seu campeonato na nuvem"><GoogleG /> <span>Entrar com Google</span></button>;
  const first = a.user.name.split(' ')[0];
  return (
    <button className="hm-acct on" onClick={() => { void askConfirm({ title: 'Sair da conta?', text: `Você sai de ${a.user!.email} neste aparelho. Seu progresso continua salvo na nuvem e volta quando entrar de novo.`, ok: 'SAIR DA CONTA' }).then((y) => { if (y) a.onLogout(); }); }} title={`Progresso salvo na nuvem · ${a.user.email}`}>
      {a.user.avatar ? <img src={a.user.avatar} alt="" referrerPolicy="no-referrer" /> : <i>{first[0]}</i>}<span>{first}</span>
    </button>
  );
}
const GoogleG = () => (
  <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
);

export function Home({ driver, team, bestLap, nextRound, nextEvent, showroom, onPlay, onDriver, onCareer, onSettings, open, account }: {
  driver: DriverProfile | null; team: Team; bestLap: number | null; nextRound: number; nextEvent?: RaceEvent; showroom: ReactNode;
  onPlay: () => void; onDriver: () => void; onCareer: () => void; onSettings: () => void; open: (o: HomeOpen) => void;
  account: HomeAccount | null;
}) {
  const ev = nextEvent ?? SEASON[Math.min(nextRound, SEASON.length - 1)];
  const order = [...TEAMS].sort((a, b) => a.gap - b.gap);
  const faces = order.slice(0, 3).map((t) => RIVALS.find((r) => r.team === t.id)!).filter(Boolean);
  const [c1, c2] = teamTone(team);
  return (
    <div className="hm">
      <nav className="hm-nav">
        <Logo size={28} sub={false} />
        <div className="hm-links">
          <button onClick={() => open({ k: 'people', tab: 'drivers' })}>Pilotos</button>
          <button onClick={() => open({ k: 'people', tab: 'teams' })}>Equipes</button>
          <button onClick={() => open({ k: 'circuits', focus: null })}>Circuitos</button>
          <button onClick={onCareer}>Carreira</button>
          <button onClick={() => open({ k: 'sponsor', id: SPONSORS[0].id })}>Patrocinadores</button>
        </div>
        {account && <AccountButton a={account} />}
        <button className="hm-icon" onClick={onSettings} aria-label="Ajustes"><Gear size={18} /></button>
      </nav>

      {/* capa: foto de largada, título grande e um só botão de destaque */}
      <header className="hm-hero">
        <i className="hm-hero-bg" aria-hidden />
        <div className="hm-hero-text">
          <span className="hm-eyebrow">TEMPORADA 2027</span>
          <h1>PURA<br />VELOCIDADE</h1>
          <p>22 pilotos, 11 equipes e {ALL_CIRCUITS.length} circuitos. Sua vaga no grid está esperando.</p>
          <div className="hm-ctas">
            <button className="hm-play" onClick={onPlay} autoFocus><Play size={18} fill="currentColor" /> JOGAR</button>
            <button className="hm-ghost" onClick={onDriver}><User size={16} /> {driver ? 'MEU PILOTO' : 'CRIAR PILOTO'}</button>
          </div>
        </div>
      </header>

      {/* atalhos: tudo na primeira tela, sem rolar */}
      <div className="hm-tiles">
        <button className="hm-tile hm-car" onClick={() => open({ k: 'car' })} style={{ ['--c1' as string]: c1, ['--c2' as string]: c2 }}>
          <span className="hm-car-3d" onClick={(e) => e.stopPropagation()}>{showroom}</span>
          {/* você, piloto da equipe atual */}
          <span className="hm-me" aria-hidden><img src={myPhoto(driver)} alt="" draggable={false} /></span>
          <span className="hm-tile-text"><small>MEU CARRO</small><b>{team.name}</b>
            <em>{driver ? <><Flag code={countryOf(driver.nationality)} /> {driver.name} · #{driver.number}{bestLap ? ` · ${formatLap(bestLap)}` : ''}</> : team.model}</em></span>
          <span className="hm-go"><ChevronRight size={18} /></span>
        </button>

        <button className="hm-tile hm-pil" onClick={() => open({ k: 'people', tab: 'drivers' })}>
          <span className="hm-faces">
            {faces.map((r) => {
              const [a, b] = teamTone(TEAMS.find((x) => x.id === r.team)!);
              return <span key={r.id} style={{ ['--c1' as string]: a, ['--c2' as string]: b }}><img src={photoUrl(r.id)} alt="" draggable={false} /></span>;
            })}
          </span>
          <span className="hm-tile-text"><small>22 PILOTOS · 11 EQUIPES</small><b>PILOTOS</b></span>
          <span className="hm-go"><ChevronRight size={18} /></span>
        </button>

        <button className="hm-tile hm-cir" onClick={() => open({ k: 'circuits', focus: nextRound })}>
          <span className="hm-cir-photo" style={{ backgroundImage: `url(${circuitPhoto(ev.layout)})` }} />
          <span className="hm-tile-text"><small>PRÓXIMA ETAPA · {String(ev.round).padStart(2, '0')}</small><b>CIRCUITOS</b>
            <em><Flag code={CIRCUIT_COUNTRY[ev.layout]} /> {place(ev.short)}</em></span>
          <span className="hm-go"><ChevronRight size={18} /></span>
        </button>
      </div>
    </div>
  );
}
