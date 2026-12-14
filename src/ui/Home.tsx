/**
 * Tela inicial no estilo das referências do Victor: fundo preto, um bloco por assunto em painel
 * arredondado, títulos grandes em Archivo larga, fotos reais (pilotos, circuitos, largada) e um
 * único botão de destaque. Cada bloco é um botão inteiro: dá para ver de longe onde clicar.
 */
import type { ReactNode } from 'react';
import { ChevronRight, Settings as Gear, Play, User } from 'lucide-react';
import { RIVALS, TEAMS, type Team } from '../career/teams';
import { SEASON } from '../career/calendar';
import { CATEGORY_NAME, type DriverProfile } from '../career/types';
import { formatLap } from '../game/format';
import { Logo, V8Mark } from './Brand';
import { CIRCUIT_COUNTRY, DRIVER_COUNTRY, Flag, SPONSORS, countryOf, circuitPhoto, photoUrl, teamTone } from './media';

export type HomeOpen =
  | { k: 'people'; tab: 'drivers' | 'teams' } | { k: 'circuits'; focus: number | null } | { k: 'grid' }
  | { k: 'sponsor'; id: string } | { k: 'car' } | { k: 'series' } | { k: 'speed' };

const ink = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.62 ? '#111' : '#fff'; };
const last = (n: string) => n.split(' ').slice(-1)[0];
const first = (n: string) => n.split(' ').slice(0, -1).join(' ');
const place = (s: string) => s.replace(/^GP (do |da |das |de )?/, '');

function Section({ title, action, onAction, children, className = '' }: { title: string; action?: string; onAction?: () => void; children: ReactNode; className?: string }) {
  return (
    <section className={`hm-sec ${className}`}>
      <header className="hm-sec-head">
        <h2>{title}</h2>
        {action && <button className="hm-more" onClick={onAction}>{action} <ChevronRight size={16} /></button>}
      </header>
      {children}
    </section>
  );
}

export function Home({ driver, team, bestLap, nextRound, showroom, onPlay, onDriver, onCareer, onSettings, open }: {
  driver: DriverProfile | null; team: Team; bestLap: number | null; nextRound: number; showroom: ReactNode;
  onPlay: () => void; onDriver: () => void; onCareer: () => void; onSettings: () => void; open: (o: HomeOpen) => void;
}) {
  const ev = SEASON[nextRound];
  const order = [...TEAMS].sort((a, b) => a.gap - b.gap);
  const drivers = order.flatMap((t) => RIVALS.filter((r) => r.team === t.id)).slice(0, 8);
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

      <div className="hm-grid">
        {/* próxima etapa */}
        <button className="hm-card hm-next" onClick={() => open({ k: 'circuits', focus: nextRound })}>
          <span className="hm-next-photo" style={{ backgroundImage: `url(${circuitPhoto(ev.layout)})` }} />
          <span className="hm-next-text">
            <small>PRÓXIMA ETAPA · {String(ev.round).padStart(2, '0')}</small>
            <Flag code={CIRCUIT_COUNTRY[ev.layout]} />
            <b>{place(ev.short).toUpperCase()}</b>
            <em>{ev.date}</em>
          </span>
          <span className="hm-go"><ChevronRight size={20} /></span>
        </button>

        {/* seu carro */}
        <button className="hm-card hm-car" onClick={() => open({ k: 'car' })} style={{ ['--c1' as string]: c1, ['--c2' as string]: c2 }}>
          <span className="hm-car-head"><small>SEU CARRO</small><b>{team.name}</b><em>{team.model}</em></span>
          <span className="hm-car-3d" onClick={(e) => e.stopPropagation()}>{showroom}</span>
          <span className="hm-car-foot">
            {driver ? <><Flag code={countryOf(driver.nationality)} /> {driver.name.toUpperCase()} · #{driver.number} · {CATEGORY_NAME[driver.category]}{bestLap ? ` · ${formatLap(bestLap)}` : ''}</> : 'Toque para ver a ficha do carro'}
          </span>
        </button>
      </div>

      <Section title="Pilotos" action="Ver todos" onAction={() => open({ k: 'people', tab: 'drivers' })} className="hm-drivers">
        <div className="hm-row">
          {drivers.map((r) => {
            const t = TEAMS.find((x) => x.id === r.team)!;
            const [a, b] = teamTone(t);
            return (
              <button key={r.id} className="hm-dcard" style={{ ['--c1' as string]: a, ['--c2' as string]: b }} onClick={() => open({ k: 'people', tab: 'drivers' })}>
                <span className="hm-dname"><small>{first(r.name)}</small><b>{last(r.name)}</b></span>
                <img src={photoUrl(r.id)} alt={r.name} loading="lazy" draggable={false} />
                <span className="hm-dflag"><Flag code={DRIVER_COUNTRY[r.id]} /></span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Equipes" action="Ver ritmo do grid" onAction={() => open({ k: 'grid' })} className="hm-teams">
        <div className="hm-row">
          {order.map((t, k) => (
            <button key={t.id} className={`hm-tcard ${t.id === team.id ? 'me' : ''}`} style={{ ['--c1' as string]: t.card[0], ['--c2' as string]: t.card[1], color: ink(t.card[0]) }} onClick={() => open({ k: 'people', tab: 'teams' })}>
              <span className="hm-tpos">{k + 1}</span>
              <span className="hm-tlogo">{t.id === 'fc' ? <V8Mark size={30} /> : <img src={`./brands/${t.sponsor}.png`} alt="" className={t.logoTone === 'color' ? '' : t.logoTone} />}</span>
              <b>{t.name}</b><small>{t.model}</small>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Circuitos" action="Calendário" onAction={() => open({ k: 'circuits', focus: null })} className="hm-circuits">
        <div className="hm-row">
          {SEASON.map((e, i) => (
            <button key={e.round} className="hm-ccard" onClick={() => open({ k: 'circuits', focus: i })}>
              <span className="hm-cphoto" style={{ backgroundImage: `url(${circuitPhoto(e.layout)})` }} />
              <span className="hm-ctext"><Flag code={CIRCUIT_COUNTRY[e.layout]} /><small>ETAPA {e.round}</small><b>{place(e.short).toUpperCase()}</b></span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Patrocinadores" className="hm-sponsors">
        <div className="hm-logos">
          {SPONSORS.map((s) => (
            <button key={s.id} onClick={() => open({ k: 'sponsor', id: s.id })} aria-label={`Sobre ${s.name}`}>
              <img src={`./brands/${s.id}.png`} alt={s.name} />
            </button>
          ))}
        </div>
      </Section>

      <footer className="hm-foot"><Logo size={22} sub={false} /><span>Jogo de corrida de monopostos · Temporada 2027 · Pneus VR GRIP</span></footer>
    </div>
  );
}
