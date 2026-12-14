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
import type { CloudUser } from '../career/cloud';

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

export interface HomeAccount { user: CloudUser | null; onLogin: () => void; onLogout: () => void }

/** Entrar com Google (guarda o progresso na nuvem) ou foto do jogador com "Sair". */
function AccountButton({ a }: { a: HomeAccount }) {
  if (!a.user) return <button className="hm-acct" onClick={a.onLogin} title="Guarda seu campeonato na nuvem"><GoogleG /> <span>Entrar com Google</span></button>;
  const first = a.user.name.split(' ')[0];
  return (
    <button className="hm-acct on" onClick={() => { if (window.confirm(`Sair da conta ${a.user!.email}? O progresso continua salvo na nuvem.`)) a.onLogout(); }} title={`Progresso salvo na nuvem · ${a.user.email}`}>
      {a.user.avatar ? <img src={a.user.avatar} alt="" referrerPolicy="no-referrer" /> : <i>{first[0]}</i>}<span>{first}</span>
    </button>
  );
}
const GoogleG = () => (
  <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
);

export function Home({ driver, team, bestLap, nextRound, showroom, onPlay, onDriver, onCareer, onSettings, open, account }: {
  driver: DriverProfile | null; team: Team; bestLap: number | null; nextRound: number; showroom: ReactNode;
  onPlay: () => void; onDriver: () => void; onCareer: () => void; onSettings: () => void; open: (o: HomeOpen) => void;
  account: HomeAccount | null;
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
        {account && <AccountButton a={account} />}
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
