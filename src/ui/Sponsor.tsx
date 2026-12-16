/** Aba PATROCÍNIO: seus patrocinadores, propostas (aceita/recusa), os 5% da equipe e o caixa das equipes. */
import type { RacingCategory } from '../career/types';
import { CATS, ROUNDS, brl, type CareerWorld } from '../career/world';
import { brandAt } from '../career/market';
import { rawTeam } from '../career/catTeams';
import { DRIVER_SHARE, acceptSponsor, brlShort, dealsOfDriver, dealsOfTeam, declineSponsor, fin, hasFin, isOwnerBrand } from '../career/finance';
import { TIER_LABEL, sponsorById, type Sponsor } from '../career/sponsors';

/** Logo desenhado em SVG (marca fictícia): forma + sigla nas cores da empresa. */
export function SponsorLogo({ sp, size = 44 }: { sp: Sponsor; size?: number }) {
  const [a, b] = sp.colors;
  const shape = {
    circle: <circle cx="24" cy="24" r="22" fill={a} />,
    hex: <polygon points="24,2 44,13 44,35 24,46 4,35 4,13" fill={a} />,
    slash: <polygon points="12,4 46,4 36,44 2,44" fill={a} />,
    square: <rect x="3" y="3" width="42" height="42" rx="8" fill={a} />,
    wave: <path d="M2 14 Q14 4 24 14 T46 14 V44 H2Z" fill={a} />,
    star: <polygon points="24,2 30,17 46,18 33,28 38,45 24,35 10,45 15,28 2,18 18,17" fill={a} />,
  }[sp.shape];
  return (
    <svg className="sp-logo" width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={sp.name}>
      {shape}
      <text x="24" y="29.5" textAnchor="middle" fontFamily="'Barlow Condensed',sans-serif" fontWeight="800" fontSize={sp.mark.length > 2 ? 13 : 16} fill={b}>{sp.mark}</text>
    </svg>
  );
}

const teamName = (w: CareerWorld, cat: RacingCategory, slot: string) => { const [c, s] = brandAt(w, cat, slot).split(':') as [RacingCategory, string]; return rawTeam(c, s).name; };

export function SponsorPanel({ world, onWorld }: { world: CareerWorld; onWorld: (w: CareerWorld) => void }) {
  if (!hasFin(world)) return <p className="st-empty">Os patrocínios abrem assim que a carreira carregar.</p>;
  const f = fin(world);
  const n = ROUNDS[world.playerCat];
  const mine = dealsOfDriver(world, 'player');
  const key = brandAt(world, world.playerCat, world.playerTeam);
  const team = dealsOfTeam(world, key);
  const perRace = Math.round(mine.reduce((a, d) => a + d.perYear, 0) / n);
  const share = Math.round(team.reduce((a, d) => a + d.perYear * DRIVER_SHARE, 0) / n);
  const inc = f.income;
  return (
    <div className="sp-wrap">
      <section className="sp-card">
        <header><h3>SEUS GANHOS POR ETAPA</h3></header>
        <div className="sp-sum">
          <div><b>PATROCÍNIO PESSOAL</b><em>{brl(perRace)}</em></div>
          <div><b>5% DA EQUIPE</b><em>{brl(share)}</em></div>
          <div><b>TOTAL POR ETAPA</b><em>{brl(perRace + share)}</em></div>
        </div>
        {inc && <p className="sp-note">Última etapa: prêmio {brl(inc.prize)} · salário {brl(inc.salary)} · patrocínio pessoal {brl(inc.personal)} · equipe {brl(inc.team)}{inc.bonus ? ` · bônus de vitória ${brl(inc.bonus)}` : ''}</p>}
      </section>

      <section className="sp-card">
        <header><h3>PROPOSTAS DE PATROCÍNIO {f.offers.length ? `(${f.offers.length})` : ''}</h3></header>
        {!f.offers.length && <p className="sp-note">Nenhuma proposta aberta. As empresas olham fãs (40%), desempenho (40%) e projeção (20%). Novas janelas: meio do ano e pré-temporada.</p>}
        {f.offers.map((o, i) => { const sp = sponsorById(o.sp)!; return (
          <div className="sp-row offer" key={o.sp}>
            <SponsorLogo sp={sp} />
            <div className="sp-info"><strong>{sp.name}</strong><small>{sp.sector} · {TIER_LABEL[sp.tier]} · {o.why}</small>
              <small>{brlShort(o.perYear)} por ano por {o.years} {o.years > 1 ? 'anos' : 'ano'} · {brl(Math.round(o.perYear / n))} por etapa{o.bonusWin ? ` · bônus por vitória ${brl(o.bonusWin)}` : ""}</small></div>
            <div className="sp-act">
              <button className="btn-red" disabled={mine.length >= 3} onClick={() => onWorld(acceptSponsor(world, i))}>ACEITAR</button>
              <button className="btn-ghost" onClick={() => onWorld(declineSponsor(world, i))}>RECUSAR</button>
            </div>
          </div>); })}
        {mine.length >= 3 && f.offers.length > 0 && <p className="sp-note">Limite de 3 patrocinadores pessoais atingido.</p>}
      </section>

      <section className="sp-card">
        <header><h3>SEUS PATROCINADORES ({mine.length}/3)</h3></header>
        {!mine.length && <p className="sp-note">Você ainda não tem patrocinador pessoal.</p>}
        {mine.map((d) => { const sp = sponsorById(d.sp)!; return (
          <div className="sp-row" key={d.id}><SponsorLogo sp={sp} /><div className="sp-info"><strong>{sp.name}</strong><small>{sp.sector} · {brlShort(d.perYear)} por ano · até {d.until}</small></div></div>); })}
      </section>

      <section className="sp-card">
        <header><h3>PATROCINADORES DA {teamName(world, world.playerCat, world.playerTeam).toUpperCase()}</h3><span className="sp-cash">CAIXA {brlShort(f.cash[key] ?? 0)} · ESTRUTURA {Math.round(f.struct[key] ?? 0)}</span></header>
        {isOwnerBrand(key) && <p className="sp-note">Equipe de marca dona: a patrocinadora master nunca sai.</p>}
        {!team.length && <p className="sp-note">Sem patrocinador de equipe neste ano.</p>}
        {team.map((d) => { const sp = sponsorById(d.sp)!; return (
          <div className="sp-row" key={d.id}><SponsorLogo sp={sp} /><div className="sp-info"><strong>{sp.name}</strong><small>{sp.sector} · {brlShort(d.perYear)} por ano · até {d.until} · você recebe {brl(Math.round(d.perYear * DRIVER_SHARE / n))} por etapa</small></div></div>); })}
      </section>

      <section className="sp-card">
        <header><h3>CAIXA DAS EQUIPES</h3></header>
        {CATS.slice().reverse().map((c) => {
          const rows = Object.keys(world.cats[c].cars).map((s) => { const k = brandAt(world, c, s); return { s, k, cash: f.cash[k] ?? 0, st: f.struct[k] ?? 0, n: dealsOfTeam(world, k).length }; }).sort((a, b) => b.cash - a.cash);
          return (
            <div key={c} className="sp-cat"><h4>{c}</h4>
              {rows.map((r, i) => (
                <div className={`sp-trow ${c === world.playerCat && r.s === world.playerTeam ? 'me' : ''}`} key={r.s}>
                  <span>{i + 1}</span><strong>{teamName(world, c, r.s)}</strong><em>{brlShort(r.cash)}</em><small>estrutura {Math.round(r.st)} · {r.n} patroc.</small>
                </div>))}
            </div>);
        })}
      </section>
    </div>
  );
}
