import { describe, expect, it } from 'vitest';
import { CATS, ROUNDS, acceptOffer, advanceOthers, catDrivers, catStandings, closeSeason, createWorld, isFree, makeFree, recordPlayerRace, rng, simulateRace, type CareerWorld } from '../world';
import { acceptMidOffer, advanceFree, declineOffer, freeSeasonOver, syncFreeAfterRace } from '../free';
import { ensureMarket, market } from '../market';
import { applyRace, type Championship } from '../weekend';

const fresh = (seed = 5) => { const w = createWorld('fc', 'F4', seed); ensureMarket(w); return w; };

/** Vagas: 22 pilotos de IA por categoria (21 na sua quando você corre), no máximo 2 por equipe (1 + você na sua). */
function checkSeats(w: CareerWorld, where: string) {
  for (const c of CATS) {
    const list = catDrivers(w, c);
    const pending = w.free?.offer && w.free.offer.cat === c ? 1 : 0; // vaga segurada para a proposta
    const want = (c === w.playerCat && !w.free ? 21 : 22) - pending;
    expect(list.length, `${where} ${c} pilotos`).toBe(want);
    const counts: Record<string, number> = {};
    for (const d of list) counts[d.team] = (counts[d.team] ?? 0) + 1;
    for (const [slot, n] of Object.entries(counts)) {
      const cap = c === w.playerCat && slot === w.playerTeam && !w.free ? 1 : 2;
      expect(n, `${where} ${c}:${slot}`).toBeLessThanOrEqual(cap);
    }
    expect(new Set(list.map((d) => d.id)).size).toBe(list.length);
  }
}

/** Uma corrida sua na pista (simulada aqui): você chega em `pos`. */
function playRound(w: CareerWorld, c: Championship, pos: number): { w: CareerWorld; c: Championship } {
  const sim = simulateRace(w, w.playerCat, c.round);
  const order = [...sim.order]; order.splice(pos, 0, { id: 'player', finished: true });
  const grid = [...(sim.grid ?? [])]; grid.splice(pos, 0, 'player');
  const next = applyRace({ ...c, team: w.playerTeam }, order, grid, null);
  const rec = recordPlayerRace(w, order, grid);
  syncFreeAfterRace(rec.world, next.points, next.round);
  const adv = advanceOthers(rec.world, next.round);
  return { w: adv.world, c: next };
}

describe('sem equipe: CONTINUAR etapa por etapa', () => {
  it('ficar sem equipe põe um reserva no carro e a sua categoria passa a ser simulada', () => {
    let w = fresh(7);
    const slot = w.playerTeam;
    makeFree(w, rng(1), 0.4, { year: w.year, round: 0 });
    expect(isFree(w)).toBe(true);
    expect(catDrivers(w, 'F4').filter((d) => d.team === slot)).toHaveLength(2);
    checkSeats(w, 'início');
    let n = 0;
    while (!freeSeasonOver(w)) {
      const a = advanceFree(w);
      expect(a.fresh.F4?.length).toBe(1); // a sua categoria correu esta etapa
      w = a.world; n++;
      checkSeats(w, `etapa ${n}`);
      if (w.free?.offer) w = declineOffer(w);
      checkSeats(w, `etapa ${n} recusou`);
    }
    expect(n).toBe(ROUNDS.F4);
    expect(catStandings(w, 'F4').some((s) => s.id === 'player')).toBe(false); // sem pontos, fora da tabela
    expect(market(w).salary).toBe(0);
  });

  it('demissões abrem vagas e às vezes viram proposta; aceitar volta a correr na próxima etapa', () => {
    let accepted = 0, offers = 0, firings = 0;
    for (let seed = 1; seed <= 40 && accepted < 3; seed++) {
      let w = fresh(seed);
      makeFree(w, rng(seed), 0.75, { year: w.year, round: 0 });
      while (!freeSeasonOver(w)) {
        const before = market(w).transfers.length;
        const a = advanceFree(w);
        w = a.world;
        firings += market(w).transfers.slice(before).filter((t) => t.kind === 'dispensa').length;
        if (a.offer) {
          offers++;
          const o = a.offer;
          w = acceptMidOffer(w);
          accepted++;
          expect(isFree(w)).toBe(false);
          expect(w.playerCat).toBe(o.cat);
          expect(w.playerTeam).toBe(o.slot);
          checkSeats(w, `aceitou ${seed}`);
          break;
        }
      }
    }
    expect(firings).toBeGreaterThan(0);
    expect(offers).toBeGreaterThan(0);
    expect(accepted).toBeGreaterThan(0);
  });

  it('muitas temporadas misturando correr, ficar sem equipe, propostas e fim do ano: vagas sempre certas', () => {
    for (const seed of [3, 11, 29]) {
      let w = fresh(seed);
      let c: Championship = { team: w.playerTeam, round: 0, points: {} };
      const r = rng(seed * 7);
      for (let year = 0; year < 6; year++) {
        // às vezes você é demitido no meio do ano
        const fireAt = r() < 0.6 ? 1 + Math.floor(r() * 3) : -1;
        while (true) {
          if (isFree(w)) {
            if (freeSeasonOver(w)) break;
            const a = advanceFree(w);
            w = a.world;
            checkSeats(w, `${seed}/${year} livre`);
            if (a.offer && r() < 0.5) {
              w = acceptMidOffer(w);
              c = { team: w.playerTeam, round: w.cats[w.playerCat].done, points: { ...w.cats[w.playerCat].points } };
              checkSeats(w, `${seed}/${year} voltou`);
            }
            continue;
          }
          if (c.round >= ROUNDS[w.playerCat]) break;
          if (c.round === fireAt) {
            syncFreeAfterRace(w, c.points, c.round);
            makeFree(w, r, 0.3, { year: w.year, round: c.round });
            w.cats[w.playerCat].points = { ...c.points }; w.cats[w.playerCat].done = c.round;
            checkSeats(w, `${seed}/${year} demitido`);
            continue;
          }
          ({ w, c } = playRound(w, c, Math.floor(r() * 22)));
          checkSeats(w, `${seed}/${year} correu ${c.round}`);
        }
        const end = closeSeason(w, c.points, c.team);
        w = end.world;
        checkSeats(w, `${seed} fim ${year}`);
        expect(w.drivers.some((d) => d.bench)).toBe(false); // dispensados voltaram ao mercado
        if (w.offers?.length && (r() < 0.6 || (!isFree(w) && market(w).mustChoose))) { w = acceptOffer(w, w.offers[0]); checkSeats(w, `${seed} assinou ${year}`); }
        c = { team: w.playerTeam, round: 0, points: {} };
      }
    }
  });

  it('sem proposta nenhuma no fim do ano: começa a temporada sem equipe', () => {
    let got = false;
    for (let seed = 1; seed <= 60 && !got; seed++) {
      let w = fresh(seed);
      for (let k = 1; k <= ROUNDS.F4; k++) w = advanceOthers(w, k).world;
      // ano péssimo e diretoria/torcida contra: dispensado
      market(w).rel.player = { dir: 5, tor: 5, idol: 0 };
      const end = closeSeason(w, { player: 0 }, w.playerTeam);
      if (isFree(end.world)) {
        got = true;
        expect(end.world.offers).toHaveLength(0);
        expect(end.log.player.pos).toBeGreaterThan(0);
        checkSeats(end.world, 'ano novo sem equipe');
      }
    }
    expect(got).toBe(true);
  });
});
