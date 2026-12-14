/**
 * Tela inicial no estilo das referências do Victor: fundo preto, um bloco por assunto em painel
 * arredondado, títulos grandes em Archivo larga, fotos reais (pilotos, circuitos, largada) e um
 * único botão de destaque. Cada bloco é um botão inteiro: dá para ver de longe onde clicar.
 */
import type { ReactNode } from 'react';
import { ChevronRight, Settings as Gear, Play, User } from 'lucide-react';
import { RIVALS, TEAMS, type Team } from '../career/teams';
import { SEASON, type RaceEvent } from '../career/calendar';
import { type DriverProfile } from '../career/types';
import { formatLap } from '../game/format';
import { Logo } from './Brand';
import { CIRCUIT_COUNTRY, Flag, SPONSORS, countryOf, circuitPhoto, photoUrl, teamTone } from './media';

export type HomeOpen =
  | { k: 'people'; tab: 'drivers' | 'teams' } | { k: 'circuits'; focus: number | null } | { k: 'grid' }
  | { k: 'sponsor'; id: string } | { k: 'car' } | { k: 'series' } | { k: 'speed' };

const place = (s: string) => s.replace(/^GP (do |da |das |de )?/, '');

export function Home({ driver, team, bestLap, nextRound, nextEvent, showroom, onPlay, onDriver, onCareer, onSettings, open }: {
  driver: DriverProfile | null; team: Team; bestLap: number | null; nextRound: number; nextEvent?: RaceEvent; showroom: ReactNode;
  onPlay: () => void; onDriver: () => void; onCareer: () => void; onSettings: () => void; open: (o: HomeOpen) => void;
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
        <button className="hm-icon" onClick={onSettings} aria-label="Ajustes"><Gear size={18} /></button>
      </nav>

      {/* capa: foto de largada, título grande e um só botão de destaque */}
      <header className="hm-hero">
        <i className="hm-hero-bg" aria-hidden />
        <div className="hm-hero-text">
          <span className="hm-eyebrow">TEMPORADA 2027</span>
          <h1>PURA<br />VELOCIDADE</h1>
          <p>22 pilotos, 11 equipes e {SEASON.length} circuitos. Sua vaga no grid está esperando.</p>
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
