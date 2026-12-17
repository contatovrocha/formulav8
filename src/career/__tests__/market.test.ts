import { describe, expect, it } from 'vitest';
import { CATS, acceptOffer, advanceOthers, catDrivers, catStandings, closeSeason, createWorld, recordPlayerRace } from '../world';
import { catTeam } from '../catTeams';
import { confidence, ensureMarket, hasMarket, latestNews, market, planTeamMoves, relOf, renewal, teamTable } from '../market';

const fresh = (seed = 5) => { const w = createWorld('fc', 'F4', seed); ensureMarket(w); return w; };

describe('mercado: diretoria, torcida, renovação', () => {
  it('nasce deduzido: todos os pilotos (e você) com diretoria, torcida e fãs; equipes com fãs', () => {
    const w = fresh();
    expect(hasMarket(w)).toBe(true);
    for (const d of w.drivers) { expect(relOf(w, d.id).dir).toBeGreaterThan(0); expect(market(w).fans[d.id]).toBeGreaterThan(0); }
    expect(market(w).rel.player).toBeTruthy();
    expect(Object.keys(market(w).teamFans)).toHaveLength(44);
    expect(market(w).news.length).toBeGreaterThan(0);
  });

  it('renovação: 70% diretoria + 30% torcida; 60+ renova, 50–59 em risco, abaixo de 50 ou torcida < 25 sai', () => {
    expect(confidence({ dir: 60, tor: 60, idol: 0 })).toBeCloseTo(60);
    expect(renewal({ dir: 70, tor: 40, idol: 0 })).toBe('renova'); // 61
    expect(renewal({ dir: 55, tor: 55, idol: 0 })).toBe('talvez');
    expect(renewal({ dir: 45, tor: 40, idol: 0 })).toBe('dispensa');
    expect(renewal({ dir: 95, tor: 20, idol: 0 })).toBe('dispensa'); // torcida contra
    expect(renewal({ dir: 50, tor: 50, idol: 2 })).toBe('renova'); // ídolo +10
  });

  it('a cada corrida: o vencedor ganha torcida e há destaques da rodada', () => {
    const w = fresh(9);
    const ids = catDrivers(w, 'F4').map((d) => d.id);
    const order = [ids[20], ...ids.slice(0, 20), 'player'].map((id) => ({ id, finished: true }));
    const grid = [...ids.slice(0, 20), 'player', ids[20]];
    const before = relOf(w, ids[20]).tor;
    const { world } = recordPlayerRace(w, order, grid);
    expect(relOf(world, ids[20]).tor).toBeGreaterThan(before);
    expect(latestNews(world).some((n) => n.kind === 'vitoria' || n.kind === 'remontada')).toBe(true);
  });
});

describe('sobe e desce por equipe', () => {
  it('3 da F4, 2 da F3, 1 da F2; os dois carros precisam estar no top 11', () => {
    let w = fresh(13);
    for (let k = 1; k <= 6; k++) w = advanceOthers(w, k).world;
    const moves = planTeamMoves(w);
    expect(moves.filter((m) => m.lo === 'F4')).toHaveLength(3);
    expect(moves.filter((m) => m.lo === 'F3')).toHaveLength(2);
    expect(moves.filter((m) => m.lo === 'F2')).toHaveLength(1);
    const t = teamTable(w, 'F3');
    for (const m of moves.filter((x) => x.lo === 'F3' && !x.filled)) expect(t.find((r) => r.slot === m.up)!.ok).toBe(true);
    // a melhor média que não tem os dois no top 11 não sobe (se houver equipes aptas suficientes)
    const okCount = t.filter((r) => r.ok).length;
    if (okCount >= 2) expect(moves.filter((x) => x.lo === 'F3').every((x) => !x.filled)).toBe(true);
  });

  it('fim do ano: a marca sobe com nome e carro fraco, a que cai leva carro forte; temporada guardada', () => {
    let w = fresh(21);
    for (let k = 1; k <= 3; k++) w = advanceOthers(w, k).world;
    const pts = Object.fromEntries(catStandings(w, 'F4').map((s, i) => [s.id, Math.max(0, 60 - i * 3)]));
    const { world, log } = closeSeason(w, pts, w.playerTeam);
    // a equipe que subiu da F2 está na F1 com o mesmo nome e um dos carros mais fracos
    // (o plano sai do fim do ano inteiro: as etapas restantes correm dentro do closeSeason)
    const up = log.teamMoves!.find((m) => m.from === 'F2' && m.to === 'F1')!;
    const slot = Object.keys(world.cats.F1.cars).find((k) => catTeam('F1', k).name === up.team)!;
    expect(slot).toBeTruthy();
    const cars = Object.values(world.cats.F1.cars).sort((a, b) => a - b);
    expect(world.cats.F1.cars[slot]).toBeLessThanOrEqual(cars[2]);
    expect(log.teamMoves).toHaveLength(12);
    expect(market(world).seasons.map((s) => s.year)).toContain(2027);
    expect(market(world).seasons[0].cats.F1.drivers).toHaveLength(22);
    expect(market(world).transfers.some((t) => t.kind === 'equipe-sobe')).toBe(true);
    // grid fechado
    for (const c of CATS) expect(catDrivers(world, c).length).toBe(c === world.playerCat && !world.free ? 21 : 22);
  });

  it('propostas: a sua equipe pergunta se quer continuar (se renovou); aceitar a própria mantém a vaga e define salário', () => {
    let hit = false;
    for (let seed = 1; seed <= 6 && !hit; seed++) {
      const w = fresh(seed * 31);
      market(w).rel.player = { dir: 90, tor: 90, idol: 0 };
      const { world } = closeSeason(w, { player: 120 }, w.playerTeam);
      const own = world.offers!.find((o) => o.own);
      if (!own) continue;
      hit = true;
      expect(own.perRace).toBeGreaterThan(0);
      const after = acceptOffer(world, own);
      expect(after.playerTeam).toBe(world.playerTeam);
      expect(market(after).salary).toBe(own.perRace);
      expect(after.offers).toHaveLength(0);
    }
    expect(hit).toBe(true);
  });

  it('não renovado: sem renovação; com propostas precisa escolher, sem nenhuma começa sem equipe (16/12)', () => {
    const w = fresh(77);
    market(w).rel.player = { dir: 10, tor: 10, idol: 0 };
    const { world } = closeSeason(w, { player: 0 }, w.playerTeam);
    expect(world.offers!.some((o) => o.own)).toBe(false);
    if (world.offers!.length) expect(market(world).mustChoose).toBe(true);
    else expect(world.free).toBeTruthy();
  });
});

describe('garantia do top 3', () => {
  it('top 3 sempre recebe proposta da categoria de cima (se a equipe não subiu junto)', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const w = fresh(seed * 53);
      const { world, log } = closeSeason(w, { player: 400 }, w.playerTeam);
      if (world.playerCat !== 'F4') continue; // a equipe subiu junto
      expect(log.player.pos).toBeLessThanOrEqual(3);
      expect(world.offers!.some((o) => o.cat === 'F3' && !o.own)).toBe(true);
    }
  });
});
