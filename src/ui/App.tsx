import { askConfirm } from './Confirm';
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Flag, RotateCcw } from 'lucide-react';
import type { ShowroomScene } from '../game/ShowroomScene';
import type { SessionConfig, SessionKind, SessionResult } from '../game/RaceScene';
import { formatLap } from '../game/format';
import { unlockAudio } from '../game/audio/EngineAudio';
import { loadSettings, saveSettings, type Settings } from '../settings';
import { clearCareer, loadBestLap, loadCareer, saveBestLap, saveCareer } from '../career/localSave';
import { CATEGORY_LABEL, type DriverProfile, type RacingCategory } from '../career/types';
import { ALL_CIRCUITS, SEASON, calendarFor } from '../career/calendar';
import { acceptOffer, recordPlayerRace, teamPitAvg, type Offer } from '../career/world';
import { CareerHub } from './CareerHub';
import { ROUNDS, backfillStars, restarPlayerRaces, fillTieData, rescoreSeason, advanceOthers, catDrivers, closeSeason, createWorld, loadWorld, migrateLegacyChamp, movePlayerTeam, paceGaps, saveWorld, type CareerWorld, type SeasonLog, type SimRace } from '../career/world';
import { setRosterWorld } from '../career/roster';
import { catTeam, setBrandMap } from '../career/catTeams';
import { ensureMarket, hasMarket, reanchorMarket } from '../career/market';
import { ensureFinance, trackSponsorList } from '../career/finance';
import { askEstimate, makeAsk } from '../career/asks';
import { setTrackSponsors } from '../game/brands';
import { bodyFor } from '../game/carBody';
import { injuredFor, injuredRaceOrder } from '../career/setbacks';
import { simulateRace, isFree, makeFree, rng, backfillResults } from '../career/world';
import { acceptMidOffer, advanceFree, declineOffer, freeSeasonOver, syncFreeAfterRace } from '../career/free';
import { MidOfferModal } from './FreeAgent';
import { setNoticeGate, showNotices } from './Notices';
import { pushNotices, raceNotices } from '../career/notices';
import { DEMO_NOTICES } from './noticesDemo';
import { PhotoPick } from './PhotoPick';
import { CareerTables, SeasonSummary } from './Standings';
import { TEAMS, DIFFICULTY_OFFSET, botPace, codeOf, rivalsFor, teamById } from '../career/teams';
import { needsRedoFirstRace, redoFirstRace, retroLegend } from '../career/fixes';
import { applyRace, keepStorage, loadChamp, loadSetup, loadTeam, saveChamp, saveSetup, saveTeam, type Championship } from '../career/weekend';
import { SettingsPanel } from './SettingsPanel';
import { cloudEnabled, signInGoogle, signOut, watchCloud, type CloudUser } from '../career/cloud';
import { Home } from './Home';
import { CarModal, CircuitsModal, GridModal, PeopleModal, SeriesModal, SponsorModal, StatModal } from './Info';
import { setMusicAllowed } from './MusicPlayer';
import { RaceView, type IntroCard } from './RaceView';
import { ResultsScreen2 } from './Results';
import { CarSelect, DriverSelect, ModesScreen, RoundIntro, SetupScreen, Shell, StartTyreScreen, type Mode } from './Flow';

type Step = 'menu' | 'modes' | 'car' | 'driver' | 'setup' | 'intro' | 'session' | 'results' | 'tables' | 'season' | 'career' | 'tyre';
type Modal = null | 'driver' | 'calendar' | 'settings';
type Info = null | { k: 'people'; tab: 'drivers' | 'teams' } | { k: 'circuits'; focus: number | null } | { k: 'grid' } | { k: 'sponsor'; id: string } | { k: 'car' } | { k: 'series' } | { k: 'speed' };

const COLORS = ['#c8102e', '#0b2a6f', '#f4f4f2', '#ff7a00', '#0f8f6f', '#141414'];
const RACE_LAPS = 5; // corrida de 5 voltas = GP de 71 (pneu e combustível na escala 14,2×)
// classificação: 4 min 30 s saindo da garagem. Com ~80–100 s por volta dá a volta de saída e 2 voltas
// lançadas para qualquer um, e 3 para quem anda forte; a volta em andamento quando zera o relógio vale
const QUALI_TIME = 270;

export default function App() {
  const [step, setStep] = useState<Step>('menu');
  const [modal, setModal] = useState<Modal>(null);
  const [info, setInfo] = useState<Info>(null);
  useEffect(() => setMusicAllowed(step !== 'session'), [step]); // na pista, só motores
  const [driver, setDriver] = useState<DriverProfile | null>(() => loadCareer()?.driver ?? null);
  const [bestLap, setBestLap] = useState<number | null>(() => loadBestLap());
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const [mode, setMode] = useState<Mode>('quick');
  const [team, setTeamState] = useState(() => loadTeam());
  const [setup, setSetupState] = useState(() => loadSetup());
  const [champ, setChamp] = useState<Championship | null>(() => loadChamp());
  // carreira de 4 categorias (F4 → F1): pilotos, equipes e categorias simuladas, salvos no navegador
  const [world, setWorldState] = useState<CareerWorld | null>(() => loadWorld());
  const setWorld = (w: CareerWorld | null) => { setWorldState(w); if (!new URLSearchParams(location.search).get('previa')) saveWorld(w); }; // prévia nunca grava
  const [fresh, setFresh] = useState<Partial<Record<RacingCategory, SimRace[]>>>({});
  const [seasonLog, setSeasonLog] = useState<SeasonLog | null>(null);
  const [lastPrize, setLastPrize] = useState<number | null>(null);
  /** proposta do meio do ano já vista (a janela não abre de novo até o próximo CONTINUAR) */
  const [offerSeen, setOfferSeen] = useState(false);
  useEffect(() => { keepStorage(); }, []);
  // correção pontual: refazer a corrida da etapa 1 feita com o pneu que acabava em 2 voltas (fixes.ts)
  useEffect(() => {
    if (!needsRedoFirstRace(champ)) return;
    const r = redoFirstRace(champ!, world);
    setChamp(r.champ); saveChamp(r.champ);
    if (r.world && r.world !== world) setWorld(r.world);
  }, [champ, world]);
  // pontuação nova (todos pontuam + bônus): converte uma vez as etapas já corridas do save
  useEffect(() => {
    if (!world || (world.scoring === 3 && world.starsV === 1 && world.starsR === 2 && world.stats?.bestGain)) return;
    let w = world, ch = champ;
    if (w.scoring !== 3) { const m = rescoreSeason(w, ch); w = m.world; ch = m.champ; }
    if (w.starsV !== 1) w = backfillStars(w, ch); // Piloto Estrela das etapas já corridas
    if (w.starsR !== 2) w = restarPlayerRaces(w, ch); // regra da corrida perfeita nas etapas já corridas
    if (!w.stats?.bestGain) w = fillTieData(w, ch); // dados do desempate do ano
    setWorld(w);
    if (ch && ch !== champ) { setChamp(ch); saveChamp(ch); }
  }, [world, champ]);
  // login com Google (opcional): o save do navegador vai junto para a nuvem e volta em qualquer aparelho
  const [user, setUser] = useState<CloudUser | null>(null);
  useEffect(() => watchCloud(setUser, () => {
    setDriver(loadCareer()?.driver ?? null); setChamp(loadChamp()); setWorldState(loadWorld()); setTeamState(loadTeam()); setSetupState(loadSetup()); setBestLap(loadBestLap());
  }), []);
  // ?pista=<traçado> abre a corrida rápida/treino direto naquele circuito (conferência)
  const [quickEvent, setQuickEvent] = useState(() => Math.max(0, ALL_CIRCUITS.findIndex((e) => e.layout === new URLSearchParams(location.search).get('pista'))));
  const [quickNight, setQuickNight] = useState(() => new URLSearchParams(location.search).has('noite'));
  const [quickWet, setQuickWet] = useState(false);
  const [kind, setKind] = useState<SessionKind>('race');
  const [grid, setGrid] = useState<string[]>([]);
  const [quali, setQuali] = useState<SessionResult | null>(null);
  const [result, setResult] = useState<SessionResult | null>(null);
  const [runKey, setRunKey] = useState(0);
  // prévia das telas de fim de sessão sem correr: ?previa=classificacao | ?previa=corrida
  useEffect(() => {
    const pv = new URLSearchParams(location.search).get('previa');
    if (pv === 'semequipe') { // sem equipe, com uma proposta aberta (só na memória)
      for (let seed = 1; seed < 80; seed++) {
        let w = createWorld('fc', 'F4', seed);
        ensureMarket(w);
        makeFree(w, rng(seed), 0.8, { year: w.year, round: 0 });
        let fr: Partial<Record<RacingCategory, SimRace[]>> = {};
        while (!freeSeasonOver(w) && !w.free?.offer) { const a = advanceFree(w); w = a.world; fr = a.fresh; }
        if (!w.free?.offer) continue;
        setWorldState(w); setFresh(fr); setChamp({ team: w.playerTeam, round: w.cats.F4.done, points: {} }); setMode('champ'); setStep('tables');
        return;
      }
    }
    if (pv === 'tabelas' || pv === 'temporada' || pv === 'carreira' || pv === 'lenda') { // carreira de mentira, só na memória (não grava)
      let w = createWorld('fc', 'F4', 2027);
      ensureMarket(w);
      const pts: Record<string, number> = {};
      for (let k = 1; k <= 3; k++) w = advanceOthers(w, k).world;
      catDrivers(w, 'F4').forEach((d, i) => { pts[d.id] = Math.max(0, 70 - i * 4); }); pts.player = 58;
      const adv = advanceOthers(w, 4);
      setWorldState(adv.world);
      setChamp({ team: 'fc', round: 4, points: pts });
      setMode('champ');
      if (pv === 'temporada' || pv === 'carreira' || pv === 'lenda') {
        pts.player = 140;
        const end = closeSeason(adv.world, pts, 'fc');
        if (pv === 'lenda') { // prévia da Lenda da Casa: o prêmio raro e a proposta extraordinária (só na memória)
          const tn = catTeam('F4', 'fc').name;
          end.log.awards = [...(end.log.awards ?? []).filter((a) => !a.mine), { cat: 'F4', kind: 'vice', who: 'Você', id: 'player', value: 800_000, mine: true, note: '140 pts' },
            { cat: 'F4', kind: 'posicoes', who: 'Você', id: 'player', value: 500_000, mine: true, note: '41 posições' },
            { cat: 'F4', kind: 'lenda', who: 'Você', id: 'player', value: 1_500_000, mine: true, note: `78% dos pontos da ${tn} · P2 com meta P4` }];
          const own = end.log.offers?.find((o) => o.own);
          if (own) { own.extra = 'lenda'; own.sponsors = ['meridia', 'voltara', 'nexo']; own.why = 'renovação extraordinária do Prêmio Lendário'; }
        }
        setSeasonLog(end.log); setWorldState(end.world); setChamp({ team: 'fc', round: 0, points: {} });
        setStep(pv === 'carreira' ? 'career' : 'season'); return;
      }
      const order = catDrivers(adv.world, 'F4').map((d) => ({ id: d.id, finished: true }));
      order.splice(2, 0, { id: 'player', finished: true });
      setFresh({ ...adv.fresh, F4: [{ round: 3, order }] });
      setStep('tables');
      return;
    }
    if (pv === 'pedidos') { // pedidos de patrocínio em vários estados (só na memória)
      let w = createWorld('fc', 'F4', 2027);
      ensureMarket(w); ensureFinance(w, () => 0.5);
      const est = (d: Parameters<typeof askEstimate>[1]) => askEstimate(w, d).ref;
      w = makeAsk(w, { to: 'mercado', for: 'piloto', scope: 'temporada', amount: Math.round(est({ to: 'mercado', for: 'piloto', scope: 'temporada' }) * 0.8) });
      w = makeAsk(w, { to: 'mercado', for: 'equipe', scope: 'corrida', round: 2, amount: Math.round(est({ to: 'mercado', for: 'equipe', scope: 'corrida' }) * 1.9) });
      w = makeAsk(w, { to: 'equipe', for: 'piloto', scope: 'temporada', amount: est({ to: 'equipe', for: 'piloto', scope: 'temporada' }) * 4 });
      const order = catDrivers(w, 'F4').map((d) => ({ id: d.id, finished: true }));
      order.splice(1, 0, { id: 'player', finished: true });
      w = recordPlayerRace(w, order, order.map((o) => o.id)).world;
      w = advanceOthers(w, 1).world;
      w = makeAsk(w, { to: 'equipe', for: 'equipe', scope: 'corrida', round: 3, amount: est({ to: 'equipe', for: 'equipe', scope: 'corrida' }) });
      setWorldState(w); setChamp({ team: 'fc', round: 1, points: { player: 18 } }); setMode('champ'); setStep('career');
      return;
    }
    if (pv === 'avisos') { showNotices(DEMO_NOTICES); return; }
    if (pv === 'pneu') { setKind('race'); setStep('tyre'); return; }
    if (pv === 'acerto') { setStep('setup'); return; }
    if (pv !== 'classificacao' && pv !== 'corrida') return;
    const ids = [...rivalsFor(team).map((r) => r.id)];
    ids.splice(4, 0, 'player');
    let t = 81.2;
    const rows = ids.map((id, k) => { const time = k === ids.length - 1 && pv === 'corrida' ? null : (t += 0.05 + Math.random() * 0.35); return { id, time, gap: time === null ? null : time - 81.25, laps: 5, best: time }; });
    if (pv === 'corrida') rows.forEach((r) => { if (r.time !== null) { r.time *= 5; r.gap = r.gap! * 9; } });
    setResult({ kind: pv === 'corrida' ? 'race' : 'quali', rows });
    setStep('results');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // avisos de conquistas: abrem só nas telas calmas (classificações, carreira, fim de temporada, menu), nunca com janela aberta
  const midOfferOpen = step === 'tables' && !!world?.free?.offer && !offerSeen;
  useEffect(() => { setNoticeGate((step === 'tables' || step === 'career' || step === 'season' || step === 'menu') && !modal && !info && !midOfferOpen); }, [step, modal, info, midOfferOpen]);
  const updateSettings = (s: Settings) => { setSettings(s); saveSettings(s); };
  const setTeam = (t: string) => { setTeamState(t); saveTeam(t); };
  const setSetup = (s: typeof setup) => { setSetupState(s); saveSetup(s); };

  // carreira: a equipe aparece com o nome/cores da categoria do jogador (F3/F2/F1 têm equipes próprias)
  const teamObj = mode === 'champ' && world ? catTeam(world.playerCat, team) : teamById(team);
  const bodyCat = mode === 'champ' && world ? world.playerCat : undefined;
  const look = useMemo(() => ({ color: teamObj.color, accent: teamObj.accent, number: driver?.number ?? 27, sponsor: teamObj.sponsor, model: teamObj.id, body: bodyFor(bodyCat) }), [teamObj, driver, bodyCat]);
  const rounds = ROUNDS[world?.playerCat ?? 'F4'];
  const year = world?.year ?? 2027;
  const champSeason = useMemo(() => calendarFor(rounds).map((e) => ({ ...e, date: e.date.replace('2027', String(year)) })), [rounds, year]);
  const nextRound = Math.min(champ?.round ?? 0, champSeason.length - 1);
  const event = mode === 'champ' ? champSeason[nextRound] : ALL_CIRCUITS[quickEvent];
  // telas do campeonato usam os pilotos da carreira (equipe e categoria atuais); os outros modos, o grid fixo
  setRosterWorld(mode === 'champ' || step === 'modes' || step === 'career' ? world : null);
  // marcas que subiram/caíram ocupam vagas de outra categoria: nomes, cores e logos seguem a marca
  setBrandMap(world?.market?.brands);
  // placas da pista: patrocinadoras da sua categoria (carreira); fora dela, só as marcas do dono
  setTrackSponsors(mode === 'champ' && world ? trackSponsorList(world) : []);
  // mercado (fãs, diretoria, torcida): carreiras antigas ganham o mercado deduzido da temporada atual, uma vez
  useEffect(() => {
    if (!world || (hasMarket(world) && world.market?.fin)) return;
    const w = structuredClone(world);
    const a = ensureMarket(w, champ?.points);
    const b = ensureFinance(w);
    if (a || b) { if (new URLSearchParams(location.search).get('previa')) setWorldState(w); else setWorld(w); }
  }, [world]); // eslint-disable-line react-hooks/exhaustive-deps
  // diretoria pela tabela do ano + olheiros (16/12): saves antigos recalculam uma vez (depois do arquivo de etapas)
  useEffect(() => {
    if (!world || !world.resV || !hasMarket(world) || world.market?.relV === 2) return;
    const w = structuredClone(world);
    if (reanchorMarket(w)) { if (new URLSearchParams(location.search).get('previa')) setWorldState(w); else setWorld(w); }
  }, [world]); // eslint-disable-line react-hooks/exhaustive-deps
  // Prêmio Lendário retroativo (17/12): temporadas fechadas antes do prêmio existir, conferidas uma vez
  useEffect(() => {
    if (!world || !hasMarket(world) || world.market?.legendR) return;
    const w = structuredClone(world);
    const res = retroLegend(w);
    if (!res) return;
    for (const r of res) pushNotices([{
      id: `retro-lenda-${r.year}-${r.cat}`, kind: 'award', tag: `Temporada ${r.year} · ${r.cat}`,
      title: r.won ? 'Prêmio Lendário' : 'Prêmio Lendário: conferido',
      text: r.won
        ? `Você levou a ${r.team} praticamente sozinho: ${r.pts} de ${r.teamPts} pontos (${Math.round(r.share * 100)}%), P${r.pos}. O prêmio foi entregue agora, com o dinheiro e os pontos de carreira.`
        : `${r.pts} de ${r.teamPts} pontos da ${r.team} (${Math.round(r.share * 100)}%), P${r.pos}. Não bateu os critérios do prêmio.`,
      big: r.won ? 'LENDÁRIO' : `${Math.round(r.share * 100)}%`, img: r.won ? './media/trofeus/lenda.webp' : undefined, celebrate: r.won || undefined,
    }]);
    if (new URLSearchParams(location.search).get('previa')) setWorldState(w); else setWorld(w);
  }, [world]); // eslint-disable-line react-hooks/exhaustive-deps
  // arquivo de etapas (16/12): carreiras antigas recuperam as etapas do ano em curso que ainda existem, uma vez
  useEffect(() => {
    if (!world || world.resV) return;
    const w = backfillResults(world, champ?.races);
    if (w) { if (new URLSearchParams(location.search).get('previa')) setWorldState(w); else setWorld(w); }
  }, [world]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Aceitar convite: só antes da 1ª corrida do ano (a equipe e a categoria mudam já). */
  const canSign = !!world && (world.offers?.length ?? 0) > 0 && (!champ || (champ.round === 0 && !champ.quali));
  function signOffer(o: Offer) {
    if (!world) return;
    const w = acceptOffer(world, o);
    setWorld(w); setTeam(o.team);
    const c: Championship = { ...(champ ?? { round: 0, points: {} }), team: o.team, round: 0, points: {}, quali: null, races: [] };
    setChamp(c); saveChamp(c);
    if (driver) { const d = { ...driver, category: w.playerCat }; saveCareer(d); setDriver(d); }
  }
  const night = mode === 'champ' ? event.night : quickNight;
  const wet = mode === 'champ' ? event.layout === 'lago' : quickWet; // Lago Frio: chuva no fim de semana

  useEffect(() => {
    if (step !== 'menu' || modal || info) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) play(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function play() {
    if (settings.sound && !audio) setAudio(unlockAudio());
    setStep('modes');
  }

  const opponents = () => (mode === 'champ' && world ? catDrivers(world, world.playerCat).map((d) => {
    const t = catTeam(world.playerCat, d.team);
    const g = paceGaps(world, d);
    return { id: d.id, code: d.code, look: { color: t.color, accent: t.accent, number: d.number, sponsor: t.sponsor, model: t.id, body: bodyFor(world.playerCat) }, pace: 0.958 - 0.013 * (g.teamGap + g.driverGap) + DIFFICULTY_OFFSET[settings.difficulty], spread: t.spread, teamGap: g.teamGap, driverGap: g.driverGap, difficulty: DIFFICULTY_OFFSET[settings.difficulty], team: TEAMS.findIndex((x) => x.id === t.id), age: d.age, rating: d.rating, pitAvg: teamPitAvg(world, world.playerCat, d.team) };
  }) : rivalsFor(team).map((r) => {
    const t = teamById(r.team);
    return { id: r.id, code: r.code, look: { color: t.color, accent: t.accent, number: r.number, sponsor: t.sponsor, model: t.id }, pace: botPace(r, settings.difficulty), spread: t.spread, teamGap: t.gap, driverGap: r.gap, difficulty: DIFFICULTY_OFFSET[settings.difficulty], team: TEAMS.findIndex((x) => x.id === t.id) };
  }));

  // sem equipe não há fim de semana: qualquer caminho para a etapa cai no painel da carreira (botão CONTINUAR)
  useEffect(() => { if (world?.free && mode === 'champ' && (step === 'intro' || step === 'car' || step === 'tyre')) setStep('career'); }, [step, mode, world]);

  /** Mundo da carreira: cria na 1ª vez (com a equipe escolhida) e converte um campeonato antigo sem perder pontos. */
  function ensureWorld(t: string): { w: CareerWorld; c: Championship | null } {
    if (world) return { w: world, c: champ };
    let w = createWorld(t, driver?.category ?? 'F4');
    let c = champ;
    if (c) { const m = migrateLegacyChamp(w, c); w = m.world; c = m.champ; setChamp(c); saveChamp(c); }
    setWorld(w);
    return { w, c };
  }

  /** Fecha o ano: acesso/rebaixamento, pilotos evoluem, carros mudam; começa a próxima temporada. */
  function endSeason(w: CareerWorld, c: Championship) {
    const { world: nw, log } = closeSeason(w, c.points, c.team);
    setWorld(nw);
    const nc: Championship = { team: nw.playerTeam, round: 0, points: {}, quali: null, history: [], races: [], redo1: true };
    setChamp(nc); saveChamp(nc); setTeam(nw.playerTeam); // a equipe pode ter subido/caído (vaga nova)
    if (driver) { const d = { ...driver, category: nw.playerCat }; saveCareer(d); setDriver(d); }
    setSeasonLog(log); setMode('champ'); setStep('season');
  }

  function quickGrid(): string[] {
    const ops = opponents().sort((a, b) => b.pace - a.pace + (Math.random() - 0.5) * 0.02).map((o) => o.id);
    ops.splice(Math.floor(ops.length / 2), 0, 'player'); // larga no meio do grid
    return ops;
  }

  /** Campeonato é da equipe escolhida: só trocar de equipe (confirmado) recomeça do zero. Sair no meio de uma sessão mantém tudo. */
  function resetChamp() { saveChamp(null); setChamp(null); }
  /** Classificação da etapa atual do campeonato que já foi feita (fica salva no navegador). */
  const champQuali = mode === 'champ' && champ?.quali && champ.quali.round === champ.round ? champ.quali.result : null;

  function startWeekend() {
    setResult(null);
    if (mode === 'champ' && !world) ensureWorld(team);
    if (champQuali) { setQuali(champQuali); setGrid(champQuali.rows.map((x) => x.id)); setKind('race'); setStep('tyre'); return; }
    setQuali(null);
    if (mode === 'practice') setKind('practice');
    else if (mode === 'quick') { setKind('race'); setGrid(quickGrid()); }
    else setKind('quali');
    setStep('tyre'); // toda classificação e corrida começa escolhendo o pneu
  }

  function onFinish(r: SessionResult) {
    setResult(r);
    if (r.kind === 'quali') {
      setQuali(r); setGrid(r.rows.map((x) => x.id));
      if (mode === 'champ') { // grava na hora: voltar ao menu ou fechar o site não perde a classificação
        const base = champ ?? { team, round: 0, points: {} };
        const next = { ...base, team, quali: { round: base.round, result: r } };
        setChamp(next); saveChamp(next);
      }
    }
    if (r.kind === 'race' && mode === 'champ') {
      const base = champ ?? { team, round: 0, points: {} };
      const order = r.rows.map((x) => ({ id: x.id, finished: x.time !== null }));
      const raceGrid = base.quali?.round === base.round ? base.quali.result.rows.map((x) => x.id) : grid;
      const fastestId = r.rows.filter((x) => x.best != null).sort((a, b) => (a.best ?? 1e9) - (b.best ?? 1e9))[0]?.id ?? null;
      const next = applyRace({ ...base, team }, order, raceGrid, fastestId);
      setChamp(next); saveChamp(next);
      if (world) { // prêmio em dinheiro e números do ano; as outras categorias correm (simuladas) na mesma proporção
        const rec = recordPlayerRace(world, order, raceGrid, Object.fromEntries(r.rows.map((x) => [x.id, x.best])), (r.stops ?? []).map((x) => ({ slot: TEAMS[x.team]?.id ?? '', tyres: x.tyres, issues: x.issues })));
        setLastPrize(rec.prize);
        syncFreeAfterRace(rec.world, next.points, next.round); // demitido sem equipe: a categoria passa a ser simulada
        const adv = advanceOthers(rec.world, next.round);
        if (!rec.world.free && rec.world.playerTeam !== world.playerTeam) { next.team = rec.world.playerTeam; setChamp(next); saveChamp(next); setTeam(rec.world.playerTeam); }
        setWorld(adv.world);
        setFresh({ ...adv.fresh, [world.playerCat]: [{ round: base.round, order, grid: raceGrid, fastest: fastestId }] });
        // avisos do que mudou (aparecem depois de CLASSIFICAÇÕES e de novo ao recarregar, até serem vistos)
        try {
          pushNotices(raceNotices({ before: world, after: adv.world, cat: world.playerCat, round: base.round, race: { order, grid: raceGrid, fastest: fastestId },
            best: Object.fromEntries(r.rows.map((x) => [x.id, x.best])), ptsBefore: base.points, ptsAfter: next.points, prize: rec.prize }));
        } catch (e) { console.warn('avisos', e); }
      }
    }
    setStep('results');
  }

  /** Lesionado: a etapa acontece sem você (o reserva corre) e vai direto para as tabelas. */
  function skipInjured() {
    if (!world) return;
    const base = champ ?? { team: world.playerTeam, round: 0, points: {} };
    const sim = simulateRace(world, world.playerCat, base.round);
    const { order, grid: g } = injuredRaceOrder(sim);
    const next = applyRace({ ...base, team: world.playerTeam }, order, g, null);
    const rec = recordPlayerRace(world, order, g, undefined, [], true);
    setLastPrize(rec.prize);
    syncFreeAfterRace(rec.world, next.points, next.round);
    const adv = advanceOthers(rec.world, next.round);
    setChamp(next); saveChamp(next);
    setWorld(adv.world);
    setFresh({ ...adv.fresh, [world.playerCat]: [{ round: base.round, order, grid: g, fastest: null }] });
    try {
      pushNotices(raceNotices({ before: world, after: adv.world, cat: world.playerCat, round: base.round, race: { order, grid: g, fastest: null },
        ptsBefore: base.points, ptsAfter: next.points, prize: rec.prize, injured: true }));
    } catch (e) { console.warn('avisos', e); }
    setMode('champ'); setStep('tables');
  }

  /** Sem equipe: CONTINUAR avança uma etapa (todas as categorias simuladas) e mostra as classificações. */
  function continueFree() {
    if (!world?.free) return;
    const base: Championship = champ ?? { team: world.playerTeam, round: 0, points: {} };
    if (freeSeasonOver(world)) { endSeason(world, { ...base, round: ROUNDS[world.playerCat] }); return; }
    const go = () => {
      const a = advanceFree(world);
      const c: Championship = { ...base, round: a.world.cats[a.world.playerCat].done, quali: null };
      setWorld(a.world); setFresh(a.fresh); setLastPrize(null);
      setChamp(c); saveChamp(c);
      setOfferSeen(false);
      setMode('champ'); setStep('tables');
    };
    const o = world.free.offer;
    if (o) {
      void askConfirm({ title: 'Recusar a proposta?', ok: 'RECUSAR E CONTINUAR', cancel: 'VOLTAR',
        text: `Continuar agora recusa a proposta da ${catTeam(o.cat, o.slot).name} (${o.cat}). A vaga vai para outro piloto e pode demorar para aparecer outra.` }).then((y) => { if (y) go(); });
    } else if ((world.offers?.length ?? 0) > 0) {
      void askConfirm({ title: 'Deixar as propostas expirarem?', ok: 'CONTINUAR SEM EQUIPE', cancel: 'VOLTAR',
        text: 'As propostas do fim do ano valem só até a 1ª etapa. Continuando sem aceitar nenhuma, você passa a temporada sem equipe até alguém te chamar.' }).then((y) => { if (y) go(); });
    } else go();
  }
  /** Aceitar a proposta do meio do ano: volta a correr pela equipe na próxima etapa. */
  function acceptMid() {
    if (!world?.free?.offer) return;
    const w = acceptMidOffer(world);
    const c: Championship = { team: w.playerTeam, round: w.cats[w.playerCat].done, points: { ...w.cats[w.playerCat].points }, quali: null, history: [], races: [] };
    setWorld(w); setChamp(c); saveChamp(c); setTeam(w.playerTeam); setTeamState(w.playerTeam);
    if (driver) { const d = { ...driver, category: w.playerCat }; saveCareer(d); setDriver(d); }
    setOfferSeen(true); setMode('champ'); setStep('career');
  }
  function declineMid() { if (world?.free?.offer) { setWorld(declineOffer(world)); setOfferSeen(true); } }

  function afterResults() {
    if (result?.kind === 'quali') { setKind('race'); setStep('tyre'); return; } // antes: escolher o pneu da largada
    if (mode === 'champ' && result?.kind === 'race' && world) { setStep('tables'); return; }
    setStep('intro');
  }

  const session: SessionConfig = {
    kind, layout: event.layout, night, wet, laps: RACE_LAPS, duration: QUALI_TIME, grid, opponents: kind === 'practice' ? [] : opponents(),
    setup, brakeArrows: settings.brakeArrows, brakeAssist: settings.brakeAssist, gravity: settings.gravity, playerCode: codeOf(driver?.name ?? 'Você'), playerTeam: TEAMS.findIndex((x) => x.id === teamObj.id), playerPitTime: mode === 'champ' && world ? teamPitAvg(world, world.playerCat, world.playerTeam) : 2.4 + 0.9 * Math.min(1, teamObj.gap / 4.1),
  };

  const introCard: IntroCard | null = kind === 'race' ? {
    position: grid.indexOf('player') + 1, name: driver?.name ?? 'Você', team: `${teamObj.name} ${teamObj.tag}`,
    time: quali ? formatLap(quali.rows.find((x) => x.id === 'player')?.time ?? null) : '—', color: teamObj.color, number: driver?.number ?? 27,
  } : null;

  if (step === 'modes') return <ModesScreen champ={champ} rounds={rounds} cat={world?.playerCat ?? driver?.category ?? 'F4'} year={year} onBack={() => setStep('menu')} onPick={(m) => {
    if (m === 'champ' && world?.free) { setMode('champ'); setStep('career'); return; }
    if (m === 'champ' && champ) {
      const { w, c } = ensureWorld(champ.team);
      if (c && c.round >= ROUNDS[w.playerCat]) { setTeamState(c.team); endSeason(w, c); return; }
      setTeamState(champ.team); setMode(m); setStep('intro'); return;
    }
    if (m === 'champ') ensureWorld(team);
    setMode(m); setStep('car'); }} />;
  if (step === 'car') return <CarSelect team={team} mapTeam={mode === 'champ' && world ? (id) => catTeam(world.playerCat, id) : undefined} number={driver?.number ?? 27} driver={driver} onChange={setTeam} onBack={() => setStep('modes')} onNext={() => {
      if (mode === 'champ' && champ && team !== champ.team) {
        if (champ.round === 0 && !champ.quali && world) { // antes da 1ª etapa do ano: troca de equipe sem perder a carreira
          setWorld(movePlayerTeam(world, champ.team, team));
          const c = { ...champ, team }; setChamp(c); saveChamp(c);
        } else {
          const from = teamById(champ.team).name; const to = teamObj.name; const etapa = Math.min(champ.round + 1, rounds);
          void askConfirm({ danger: true, title: 'Abandonar a temporada?', ok: 'ABANDONAR E TROCAR',
            text: `Trocar da ${from} para a ${to} agora (etapa ${etapa}/${rounds}) registra sua participação nesta temporada como ABANDONADA. Pontos, posição e categoria são apagados e a carreira recomeça do zero, na F4. Para trocar sem perder nada, espere o fim do ano.` })
            .then((y) => { if (!y) { setTeam(champ.team); return; } resetChamp(); setWorld(null); setStep('driver'); });
          return;
        }
      } else if (mode === 'champ' && !champ && world && world.playerTeam !== team) setWorld(movePlayerTeam(world, world.playerTeam, team));
      setStep('driver'); }} audio={settings.sound ? audio : null} volume={settings.volume} />;
  if (step === 'driver') return <DriverSelect driver={driver} team={teamObj} onBack={() => setStep('car')} onSave={(d) => { saveCareer(d); setDriver(d); setStep('setup'); }} />;
  if (step === 'setup') return <SetupScreen setup={setup} event={event} night={night} onChange={setSetup} onBack={() => setStep('driver')} onNext={() => setStep('intro')} />;
  if (step === 'intro' && mode === 'champ' && world && injuredFor(world) > 0) {
    return (
      <Shell title="LESIONADO" onBack={() => setStep('menu')}>
        <div className="inj-box">
          <p>Você está se recuperando da batida e fica fora de <b>{injuredFor(world)} {injuredFor(world) > 1 ? 'etapas' : 'etapa'}</b>.</p>
          <p>Um reserva corre pela sua equipe. Você não marca pontos nesta etapa e recebe só o salário. Se o reserva for bem, a diretoria vai notar.</p>
          <button className="btn-red" onClick={skipInjured}>VER A ETAPA SEM VOCÊ</button>
        </div>
      </Shell>
    );
  }
  if (step === 'intro') {
    return (
      <RoundIntro event={event} mode={mode} night={night} wet={wet} onWet={mode === 'champ' ? undefined : setQuickWet} onBack={() => setStep('setup')} onStart={startWeekend}
        nextKind={mode === 'practice' ? 'practice' : mode === 'quick' || champQuali ? 'race' : 'quali'}
        onChangeEvent={mode === 'champ' ? undefined : (d) => setQuickEvent((i) => (i + d + ALL_CIRCUITS.length) % ALL_CIRCUITS.length)}
        onNight={mode === 'champ' ? undefined : setQuickNight} />
    );
  }
  if (step === 'tyre') {
    return <StartTyreScreen kind={kind} quali={kind === 'race' ? quali?.tyre ?? null : null} current={setup.tyre} wet={wet} event={event} night={night} onBack={() => setStep('menu')}
      onPick={(t) => { setSetup({ ...setup, tyre: t }); setRunKey((k) => k + 1); setStep('session'); }} />;
  }
  if (step === 'session') {
    return (
      <RaceView key={runKey} session={session} look={look} bestLap={bestLap} intro={introCard} title={event.place.toUpperCase()}
        onBest={(t) => { setBestLap(t); saveBestLap(t); }} onExit={() => setStep('menu')} onFinish={onFinish}
        onRestart={() => setRunKey((k) => k + 1)} champ={mode === 'champ'} settings={settings} onSettings={updateSettings} audio={settings.sound ? audio : null} />
    );
  }
  if (step === 'results' && result) {
    const seasonOver = mode === 'champ' && (champ?.round ?? 0) >= rounds && result.kind === 'race';
    return (
      <ResultsScreen2 result={result} driver={driver} playerTeam={teamObj} event={event} champ={mode === 'champ' ? champ : null} grid={grid} onMenu={() => setStep('menu')}
        onNext={afterResults}
        nextLabel={result.kind === 'quali' ? (mode === 'quali' ? 'CORRER DESSE GRID' : 'CORRIDA') : mode === 'champ' ? 'CLASSIFICAÇÕES' : seasonOver ? 'INICIAR NOVA TEMPORADA' : 'CORRER DE NOVO'} />
    );
  }
  if (step === 'tables' && world && champ && world.free) {
    const over = freeSeasonOver(world);
    return <>
      <CareerTables world={world} playerPoints={champ.points} races={fresh} driver={driver} playerTeam={teamObj} onMenu={() => setStep('menu')} free
        nextLabel={over ? 'FIM DA TEMPORADA' : 'CONTINUAR'} onNext={continueFree} onCareer={() => setStep('career')} prize={null} />
      {world.free.offer && !offerSeen && <MidOfferModal world={world} offer={world.free.offer} onAccept={acceptMid} onDecline={declineMid} onLater={() => { setOfferSeen(true); setStep('career'); }} />}
    </>;
  }
  if (step === 'tables' && world && champ) {
    const over = champ.round >= rounds;
    return <CareerTables world={world} playerPoints={champ.points} races={fresh} driver={driver} playerTeam={teamObj} onMenu={() => setStep('menu')}
      nextLabel={over ? 'INICIAR NOVA TEMPORADA' : 'PRÓXIMA ETAPA'} onNext={() => (over ? endSeason(world, champ) : setStep('intro'))} prize={lastPrize} />;
  }
  if (step === 'season' && seasonLog) return <SeasonSummary log={seasonLog} driver={driver} onMenu={() => setStep('menu')} onNext={() => { setMode('champ'); setStep(isFree(world) ? 'career' : 'intro'); }} free={isFree(world)}
    offers={seasonLog.offers ?? []} onAccept={seasonLog.offers?.length ? signOffer : undefined} money={world?.money} />;
  if (step === 'career' && world) return <CareerHub world={world} playerPoints={champ?.points ?? {}} driver={driver} playerTeam={catTeam(world.playerCat, world.playerTeam)} season={champSeason} round={champ?.round ?? 0}
    onContinue={world.free ? continueFree : undefined} onAcceptMid={acceptMid} onDeclineMid={declineMid}
    canSign={canSign} onAccept={signOffer} onWorld={setWorld} onBack={() => setStep('menu')} onPlay={() => { if (champ && world && !world.free && champ.round >= ROUNDS[world.playerCat]) { endSeason(world, champ); return; } if (settings.sound && !audio) setAudio(unlockAudio()); setMode('champ'); setTeamState(champ?.team ?? world.playerTeam); setStep(champ ? 'intro' : 'car'); }} />;

  return (
    <div className="stage stage-home">
      <Home driver={driver} team={teamObj} bestLap={bestLap} nextRound={nextRound} nextEvent={champSeason[nextRound]}
        showroom={<Showroom look={look} view="card" onClick={() => setInfo({ k: 'car' })} />}
        onPlay={play} onDriver={() => setModal('driver')} onCareer={() => (world ? setStep('career') : setModal('calendar'))} onSettings={() => setModal('settings')} open={setInfo}
        account={cloudEnabled() ? { user, onLogin: () => void signInGoogle(), onLogout: () => void signOut().then(() => { setDriver(null); setChamp(null); setWorldState(null); setTeamState(loadTeam()); setSetupState(loadSetup()); setBestLap(null); }) } : null} />

      {modal === 'driver' && (
        <DriverModal driver={driver} onClose={() => setModal(null)}
          onSave={(d) => { saveCareer(d); setDriver(d); setModal(null); }}
          onReset={() => { void askConfirm({ danger: true, title: 'Começar nova carreira?', ok: 'APAGAR E RECOMEÇAR', text: 'Isso apaga seu piloto, a temporada em andamento, os pontos, a categoria e a melhor volta. Não dá para desfazer.' }).then((y) => { if (y) { clearCareer(); setDriver(null); setBestLap(null); setModal(null); resetChamp(); setWorld(null); } }); }} />
      )}
      {modal === 'calendar' && <CalendarModal onClose={() => setModal(null)} cat={world?.playerCat ?? driver?.category ?? 'F4'} season={champSeason} year={year} onOpen={(i) => { setModal(null); setInfo({ k: 'circuits', focus: i }); }} />}
      {info?.k === 'people' && <PeopleModal tab={info.tab} driver={driver} team={teamObj} onClose={() => setInfo(null)} />}
      {info?.k === 'circuits' && <CircuitsModal focus={info.focus} onClose={() => setInfo(null)} />}
      {info?.k === 'grid' && <GridModal team={team} onClose={() => setInfo(null)} />}
      {info?.k === 'sponsor' && <SponsorModal id={info.id} onClose={() => setInfo(null)} />}
      {info?.k === 'car' && <CarModal team={teamObj} onClose={() => setInfo(null)} onTeams={() => setInfo({ k: 'people', tab: 'teams' })} />}
      {info?.k === 'series' && <SeriesModal current={world?.playerCat ?? driver?.category ?? 'F4'} onClose={() => setInfo(null)} />}
      {info?.k === 'speed' && <StatModal kind="speed" onClose={() => setInfo(null)} onOpen={() => setInfo({ k: 'circuits', focus: null })} />}
      {modal === 'settings' && <SettingsModal settings={settings} onChange={updateSettings} onClose={() => setModal(null)} />}
    </div>
  );
}

function Showroom({ look, onClick, view = 'hero' }: { look: { color: string; number: number }; onClick?: () => void; view?: 'hero' | 'card' }) {
  const ref = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ShowroomScene | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  useEffect(() => {
    let alive = true;
    void import('../game/ShowroomScene').then(({ ShowroomScene: Scene }) => {
      if (!alive || !ref.current) return;
      sceneRef.current = new Scene(ref.current, lookRef.current, { view });
    });
    return () => { alive = false; sceneRef.current?.dispose(); sceneRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { sceneRef.current?.setLook(look); }, [look]);
  return <div className="showroom" ref={ref} onClick={onClick} role="button" aria-label="Ficha do carro" />;
}

function DriverModal({ driver, onClose, onSave, onReset }: {
  driver: DriverProfile | null; onClose: () => void; onSave: (d: DriverProfile) => void; onReset: () => void;
}) {
  const [name, setName] = useState(driver?.name ?? 'Novo Piloto');
  const nationality = driver?.nationality ?? 'Brasil';
  const [number, setNumber] = useState(driver?.number ?? 27);
  const [color, setColor] = useState(driver?.color ?? COLORS[0]);
  const [photo, setPhoto] = useState<string | undefined>(driver?.photo);
  const category: RacingCategory = driver?.category ?? 'F4';

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => {
        e.preventDefault();
        onSave({
          name: name.trim() || 'Novo Piloto', nationality: nationality.trim() || 'Brasil', number: Math.min(99, Math.max(1, number || 1)),
          category, color, reputation: driver?.reputation ?? 10, points: driver?.points ?? 0, createdAt: driver?.createdAt ?? new Date().toISOString(), photo,
        });
      }}>
        <div className="modal-head"><span className="tag">PILOTO</span><button type="button" className="icon" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
        <h2>Piloto</h2>
        <label>Nome<input autoFocus value={name} maxLength={28} onChange={(e) => setName(e.target.value)} /></label>
        <label>Número<input type="number" min={1} max={99} value={number} onChange={(e) => setNumber(Number(e.target.value))} /></label>
        <span className="lbl">Foto</span>
        <PhotoPick photo={photo} onChange={setPhoto} />
        <span className="lbl">Cor</span>
        <div className="swatches">
          {COLORS.map((c) => <button type="button" key={c} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Cor ${c}`} />)}
        </div>
        <button className="btn-red wide" type="submit"><Flag size={14} /> {driver ? 'SALVAR' : 'PRONTO'}</button>
        {driver && <button type="button" className="btn-ghost wide" onClick={onReset}><RotateCcw size={13} /> NOVA CARREIRA</button>}
      </form>
    </div>
  );
}

function CalendarModal({ onClose, cat, season, year, onOpen }: { onClose: () => void; cat: RacingCategory; season: typeof SEASON; year: number; onOpen: (i: number) => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal cal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><span className="tag">TEMPORADA {year}</span><button className="icon" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
        <h2>Carreira {CATEGORY_LABEL[cat]}</h2>
        <ol>
          {season.map((e) => (
            <li key={e.round} role="button" tabIndex={0} onClick={() => onOpen(ALL_CIRCUITS.findIndex((x) => x.layout === e.layout))}><span className="rd">{String(e.round).padStart(2, '0')}</span><span><b>{e.short}</b><small>{e.date}</small></span></li>
          ))}
        </ol>
        <p className="note">{cat === 'F4' ? '6 primeiros sobem para a F3' : cat === 'F3' ? '4 primeiros sobem · 6 últimos descem' : cat === 'F2' ? '2 primeiros sobem · 4 últimos descem' : '2 últimos descem para a F2'}</p>
      </div>
    </div>
  );
}



function SettingsModal({ settings, onChange, onClose }: { settings: Settings; onChange: (s: Settings) => void; onClose: () => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Ajustes</h2><button className="icon" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
        <SettingsPanel settings={settings} onChange={onChange} />
      </div>
    </div>
  );
}

