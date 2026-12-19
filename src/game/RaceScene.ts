import * as THREE from 'three';
import { contactShadow } from './contactShadow';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { CloudDome, cloudLookFor } from './sky';
import { InputController, cornerSteerNeed } from './InputController';
import { DEFAULT_SETUP, FormulaVehicle, setupCoefficients, type CarSetup } from '../simulation/FormulaVehicle';
import type { SurfaceEnv, VehicleState } from '../simulation/types';
import { GRAVEL_FROM, GRAVEL_TO, HALF_WIDTH, KERB_WIDTH, Track, type LayoutId } from './Track';
import { CarModel, bakedCar, SHADOW_PROXY_LAYER, type CarLook } from './CarModel';
import { makeFigure } from './Figure';
import { makeDriver, peopleReady } from './people';
import { humansReady } from './humans';
import { buildGarages, PitBox } from './pitBoxes';
import { rollPitStop, crewFrom, type PitStopPlan } from '../simulation/pitCrew';
import { TEAMS } from '../career/teams';
import { GridCrew, GRID_INTRO_TIME } from './gridCrew';
import { LapTimer, type LapEvent } from '../simulation/track/LapTimer';
import { Field, makeCar, type FieldCar } from '../simulation/ai/field';
import { personaFor } from '../simulation/ai/persona';
import { AIDriver, carProfile, driverMargin, laneChoice, lineCurvature, makePath, optimalLine, teamCar, type PathData } from '../simulation/ai/driver';
import { edgeSteer, facingTrack, straightCalm, trackGuard } from '../simulation/trackGuard';
import { brakeAssist, followLine } from '../simulation/brakeAssist';
import { brakeZones, cornerSpeed, racingLine, speedProfile, DEFAULT_LINE, type LineParams } from '../simulation/ai/racingLine';
import { BotAudio, EngineAudio } from './audio/EngineAudio';
import { FxAudio } from './audio/FxAudio';
import { loadCockpit, loadPhotoCockpit } from './cockpit';
import { RearMirrors } from './mirrors';
import { PhotoCockpit } from './photoCockpit';
import { LOOK, PostFX, setupRenderer, socket } from './visual';
import { ThermalModel } from '../simulation/thermal';
import { ChassisIntegrity, impactEvent, impactFromContact, type ImpactEvent, type ImpactKind } from '../simulation/impacts';
import {
  carContact, collisionImpulse, lightTouch, wallG, damagedOutline, dot, scaleImpulse, type Contact, forwardOf, leftOf, pairMaterial, peakG, plankScrape, separation, toLocal, tyreLaunch, wallContact, wallImpulse,
  wheelInterlock, zoneAt, type Body2D, type ImpulseResult, type Vec2, type Zone,
} from '../simulation/contact';
import { CarDamage, PART_LIMITS, type Corner } from '../simulation/damage';
import type { BakedDamageLook, VisualPart } from './damageVisual';
import { Debris } from './debris';
import { TyreSet, WEAR_RACE_SCALE, type Compound } from '../simulation/tyres';
import { choosePlan, compoundLabel, planKey, shouldStopNow, teamStyle, type TyrePlan } from '../simulation/strategy';
import { FuelTank, FUEL_MODES, type FuelMode } from '../simulation/fuel';
import { SkidMarks } from './skidMarks';
import type { TyreSkin } from './tyreVisual';
import { SkyBlend, rotY } from './goldenHour';
import { HDRI_FOR, loadHdriSky, type HdriSky } from './realAssets';
import { Scenery, THEMES } from './Scenery';
import { collapseMaterialGroups } from './drawCalls';
import { Birds, Helicopter, Leaves, Particles, Rain, Sparks } from './Ambience';
import { engineRpm } from '../simulation/FormulaVehicle';
import { EVO26, surfaceDrag } from '../simulation/params';
import { gravity3D } from '../simulation/gravity3d';
import { PIT, boxS, inPitRange, pitRel } from '../simulation/pitLane';
import { hapticImpact, hapticPulse } from './haptics';
import type { Quality } from '../settings';
import { formatLap } from './format';
import { Fireworks, PodiumStage, WinnerOnCar } from './Celebration';

export { formatLap };

/** Volante na visão do piloto: no lugar do volante da foto de referência (a ~0,47 m do olho, de frente). */
const PHOTO_WHEEL = new THREE.Vector3(0, 0.701, 0.501);
const PHOTO_WHEEL_TILT = -24 * Math.PI / 180;
/** Brilho da foto depois do tone mapping AgX (1 = valor da foto dividido pela exposição). */
const PHOTO_GAIN = 1.9;

export type CameraMode = 'onboard' | 'tcam' | 'chase' | 'cockpit' | 'tv';
export type RacePhase = 'intro' | 'grid' | 'lights' | 'racing' | 'finished';
export type SessionKind = 'practice' | 'quali' | 'race';
/** Depois da bandeirada: volta de desaceleração → replay → (corrida) vencedor no carro → pódio. */
export type PostStage = 'flag' | 'replay' | 'car' | 'podium';

export interface Opponent {
  id: string;
  code: string;
  look: CarLook;
  pace: number;
  /** Constância (± por volta); padrão 0,01. */
  spread?: number;
  /** Déficit da equipe e do piloto (% da volta) e deslocamento da dificuldade: viram carro e piloto físicos. */
  teamGap?: number;
  driverGap?: number;
  difficulty?: number;
  /** equipe (índice em TEAMS): baia no pit lane e tempo médio de pit stop */
  team?: number;
  /** média de pit stop da equipe (s), com a fase da temporada na carreira */
  pitAvg?: number;
  /** idade e força do piloto (carreira): temperam o estilo dele (simulation/ai/persona.ts) */
  age?: number;
  rating?: number;
}

export interface SessionConfig {
  kind: SessionKind;
  layout: LayoutId;
  night: boolean;
  wet?: boolean;         // pista molhada (chuva fraca)
  gravity?: number;      // m/s² (ajustes: Terra, Marte, Lua, Júpiter)
  laps: number;          // corrida
  duration: number;      // classificação (s)
  grid: string[];        // ordem de largada (ids, 'player' incluso)
  opponents: Opponent[];
  setup: CarSetup;
  brakeArrows: boolean;
  /** auxílio de frenagem (Ajustes): freia sozinho antes da curva quando o carro chega rápido demais */
  brakeAssist?: boolean;
  playerCode: string;
  /** equipe do jogador (índice em TEAMS) e seu tempo médio de troca de pneus (s) */
  playerTeam?: number;
  playerPitTime?: number;
}

export interface TowerRow {
  id: string;
  code: string;
  color: string;
  isPlayer: boolean;
  gap: number | null;   // corrida: s para o líder; classificação: s para a pole
  best: number | null;
  out: boolean;         // sem volta cronometrada ainda
  finished: boolean;
  /** corrida: pneu no carro, paradas feitas e se está no pit lane agora */
  tyre?: Compound;
  stops?: number;
  inPit?: boolean;
}

export interface SessionResult {
  kind: SessionKind;
  /** classificação: pneu no carro no fim da sessão (para oferecer na largada) */
  tyre?: Compound;
  rows: { id: string; time: number | null; gap: number | null; laps: number; best: number | null }[];
  /** corrida: todas as paradas (equipe = índice em TEAMS, tempo de pneus, erros) */
  stops?: { team: number; who: string; tyres: number; total: number; issues: string[] }[];
}

export interface Telemetry {
  speed: number;
  gear: string;
  rpm: number;
  rpmFrac: number;
  /** pedais do jogador 0..1 (medidor de tracinhos do HUD) */
  throttle: number;
  brake: number;
  lap: number;
  totalLaps: number;
  lapTime: number | null;
  lastLap: number | null;
  bestLap: number | null;
  offTrack: boolean;
  lapValid: boolean;
  sectors: (number | null)[];
  bestSectors: (number | null)[];
  phase: RacePhase;
  lightsOn: number;
  jumpStart: boolean;
  paused: boolean;
  x: number;
  z: number;
  heading: number;
  position: number;
  tower: TowerRow[];
  timeLeft: number | null;
  /** classificação: tempo zerado, terminando a última volta */
  flag: boolean;
  cars: { x: number; z: number; color: string }[];
  radio: string | null;  // mensagem do engenheiro (legenda)
  slipstream: number;    // 0..1 no vácuo do carro da frente
  aero: number;          // 0..1 aerodinâmica ativa aberta (modo reta)
  /** auxílio de frenagem agindo agora (freando ou tirando o pé) */
  assist?: boolean;
  /** depois da tecla F: true = auxílio ligado, false = desligado, null = sem aviso */
  assistToggle?: boolean | null;
  /** pneus: composto e, por roda (FL, FR, RL, RR), °C, desgaste 0..1, quão longe da janela (−1 frio … +1 quente) e travada/patinando */
  tyres: { label: string; color: string; wheels: { t: number; wear: number; win: number; slide: boolean }[] };
  /** combustível (só na corrida): fração do tanque, modo de mistura, previsão no fim (fração; <0 não termina) e limp mode */
  fuel: { pct: number; mode: string; forecast: number; limp: boolean } | null;
  /** integridade (1 = inteira) da asa dianteira, suspensão, assoalho e unidade de potência */
  parts: { wing: number; susp: number; floor: number; pu: number } | null;
  /** pit stop (só corrida): pedido, piloto automático, composto escolhido e opções, aviso e serviço restante */
  pit: { req: boolean; auto: boolean; to: Compound | null; options: Compound[]; stops: number; msg: string | null; service: number | null; stage: 'in' | 'service' | 'out' | null; state: PitState } | null;
  post: PostStage | null;
  postLabel: string | null;
  podium: { code: string; color: string; isPlayer: boolean }[] | null;
}

export interface RaceSceneOptions {
  look: CarLook;
  bestLap: number | null;
  session: SessionConfig;
  onTelemetry: (t: Telemetry) => void;
  onLap: (lap: LapEvent) => void;
  onToggleCamera: () => void;
  /** tecla F: auxílio de frenagem ligado/desligado (salvo nos Ajustes) */
  onBrakeAssist?: (on: boolean) => void;
  onPause: () => void;
  onFinish: (r: SessionResult) => void;
  quality: Quality;
  audio: AudioContext | null;
  volume: number;
  /** Nome do evento (painel do pódio). */
  title?: string;
}

const INTRO_TIME_OLD = 5.5;
const CAR_LEN = EVO26.geometry.collisionLength;
/** Vácuo (doc EVO-26, Bloco 3): até 28 m atrás de outro carro na reta o arrasto cai até 18%. */
const SLIP_DIST = 28;
const SLIP_DRAG = 0.18;
/** Troca para o carro reserva (eixo quebrado): piloto sai, mecânicos empurram o reserva, ajustam o banco (s). */
const SPARE_CAR_TIME = 24;

/** Perfil de estratégia do rival: para cedo (undercut), no meio (padrão) ou estica (overcut). */
type PitProfile = 'undercut' | 'standard' | 'overcut';
const NO_WHEELS_OFF = [false, false, false, false] as const;
export type PitState = 'ON_TRACK' | 'PIT_AUTO_ENTRY' | 'PIT_BOX_SERVICE' | 'PIT_AUTO_EXIT_WIDE' | 'PIT_MERGE_HANDOFF';

interface BotView { tyres: TyreSkin[]; compound: Compound; car: FieldCar; group: THREE.Group; dispose: () => void; label: THREE.Sprite; color: string; look: CarLook; code: string; prevLat: number; pDist: number; pLat: number; latVel: number; shadow: boolean; knock: number; yaw: number; yawV: number; dmg: CarDamage; looks: BakedDamageLook[]; basePace: number; airY: number; airVy: number; ai: AIDriver | null; aAlong: number; team: number; pitTime: number; plan: { lap: number; to: Compound }[]; pitTo: Compound | null; pitCheck: number; servicing: boolean; stops: number; profile: PitProfile; lastU: number; stintLap: number; why: string }
/** Carro no resolvedor de contato: corpo rígido + base para devolver a velocidade (frente/lado). */
interface CarRef { body: Body2D; fwd: Vec2; left: Vec2; tan: Vec2; bot: BotView | null; dmg: CarDamage }
/** Último impacto (painel de conferência com ?debug). */
export interface CrashInfo { kind: ImpactKind; zone: Zone; jn: number; dv: number; energy: number; peakG: number; parts: string[]; puncture: Corner | null; t: number }
const CORNER_NAME: Record<Corner, string> = { FL: 'dianteiro esquerdo', FR: 'dianteiro direito', RL: 'traseiro esquerdo', RR: 'traseiro direito' };

export class RaceScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(62, 1, 0.12, 4000);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly input = new InputController();
  private readonly vehicle: FormulaVehicle;
  private readonly track: Track;
  private readonly timer = new LapTimer(24, 1.0);
  private readonly field: Field;
  /** pista para a física dos rivais (linha de curvatura mínima) e perfis por carro */
  private readonly path: PathData;
  private readonly lineCurv: number[];
  /** aderência e pressão do carro do jogador (acerto dele) para o auxílio de frenagem */
  private readonly assistLine: LineParams;
  /** quanto o jogador vem seguindo a linha de corrida (brakeAssist.followLine) */
  private assistFollow = 0;
  private readonly profiles = new Map<string, number[]>();
  private readonly player: FieldCar;
  private readonly bots: BotView[] = [];
  private readonly extras: { dispose: () => void }[] = [];
  private readonly mechanics = new THREE.Group();
  private crew: GridCrew | null = null;
  /** baias do pit lane (equipe, macacos, pneus) — índice = equipe */
  private pitBoxes: PitBox[] = [];
  private readonly pitFrustum = new THREE.Frustum();
  private readonly tmpM = new THREE.Matrix4();
  private introTime = INTRO_TIME_OLD;
  private readonly session: SessionConfig;
  private engine: EngineAudio | null = null;
  private mirrors: RearMirrors | null = null;
  /** Moldura fotográfica antiga da visão do piloto: só com ?cockpitfoto na URL (o padrão é o cockpit 3D). */
  private readonly photo = location.search.includes('cockpitfoto') ? new PhotoCockpit() : null;
  private cockpitOn = false;
  private maxPixelRatio = 1;
  private minPixelRatio = 1;
  private slowWindows = 0;
  private fastWindows = 0;
  private resCeiling = 9;
  /** Degraus de economia longe da câmera (0 = completo). */
  private detailCut = 0;
  private pixelRatio = 1;
  private fpsTime = 0;
  private fpsFrames = 0;
  private botAudio: BotAudio | null = null;
  private prevX = 0;
  private prevZ = 0;
  private prevHeading2 = 0;
  private fx: FxAudio | null = null;
  private readonly wet: boolean;
  // efeitos visuais
  private sparks!: Sparks;
  private smoke!: Particles;
  private skid: SkidMarks | null = null;
  private wheelObjs: THREE.Object3D[] = [];
  private spray: Particles | null = null;
  private rain: Rain | null = null;
  private leaves: Leaves | null = null;
  private heli: Helicopter | null = null;
  private birds: Birds | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private steerIn = 0;       // comando do volante (-1..1), suavizado para o visual
  private bodySlip = 0;      // ângulo de deriva visível da carroceria (bico apontando para dentro)
  private camHeading = 0;    // direção da câmera onboard (segue a guinada com leve atraso)
  private readonly tmpV = new THREE.Vector3();
  // dinâmica para efeitos
  private onKerb = false;
  private scrape = 0;
  private impactQueued = 0;
  private brakeHeat = 0;
  readonly thermal = new ThermalModel();
  readonly tyres: TyreSet;
  /** tanque (corrida): sem reabastecimento, o carro fica mais leve a cada volta */
  readonly fuel: FuelTank | null;
  private readonly gravity: number;
  /** Integridade do chassi e última batida (Etapa 6). */
  chassis = new ChassisIntegrity();
  /** carro abandonado na garagem depois de trocar pelo reserva (eixo quebrado) */
  private wreck: { group: THREE.Group; dispose: () => void } | null = null;
  /** Dano por peça do carro do jogador (asas, suspensão, pneus...). */
  readonly damage = new CarDamage();
  lastCrash: CrashInfo | null = null;
  /** Último impacto perto da câmera (jogador ou rivais), para o painel de conferência. */
  lastCrashAny: CrashInfo | null = null;
  private readonly debris = new Debris();
  private leakTimer = 0;
  private airY = 0; private airVy = 0; private airPeak = 0;
  private wallTouch = 0; private wallTan = 0; private wallNx = 0; private wallNz = 0;
  private impactAt: Vec2 | null = null;
  private crashHud: HTMLDivElement | null = null;
  lastImpact: ImpactEvent | null = null;
  private impactKind: ImpactKind = 'BARRIER_WALL_HIT';
  private prevSpeed = 0;
  private prevHeading = 0;
  private pitch = 0;
  private roll = 0;
  private camShake = 0;
  /** "Tum" de cada degrau da zebra na câmera (0..1), some em ~60 ms. */
  private kerbBump = 0;
  private kerbBumpSign = 1; // tranco da câmera do piloto (só em pancada grande)
  private excite = 0;
  private lastStand = -1;
  private arenaGoals = -1;
  private readonly standCool: number[] = [];
  private lastPhase: RacePhase = 'grid';
  private kerbHits = 0;
  /** compressão vertical do relevo neste passo (vale +, crista −), para o visual e as faíscas */
  private vComp = 0;
  /** balanço do chassi como mola-amortecedor (roll/pitch), em rad e rad/s */
  private rollV = 0; private pitchV = 0;
  /** 0..1 quanto está no vácuo do carro da frente. */
  private slip = 0;
  /** Impulsos de batida no jogador: velocidade lateral (m/s, + = esquerda da pista) e guinada (rad/s). */
  private knockLat = 0;
  private knockYaw = 0;
  /** segundos sem assistência de estabilidade depois de uma batida (o carro roda de verdade) */
  private assistOff = 0;
  /** linha invisível da borda agindo agora (0..1), para conferência */
  guardOn = 0;
  /** auxílio de frenagem agindo (0..1, para o HUD) */
  assistOn = 0;
  /** aviso na tela depois da tecla F (até este instante de simTime) */
  private assistMsgUntil = -1;
  private kerbGripPhase = 0;
  private contactCool = 0;
  /** Suspensão (mola + amortecedor) da carroceria: altura e rolagem extras vindas da zebra/batidas. */
  private heave = 0; private heaveV = 0;
  private kRoll = 0; private kRollV = 0;
  private kPitch = 0; private kPitchV = 0;
  private kerbSide = 0;
  private onGravel = false;
  private aeroOpen = 0;
  private scenery: Scenery | null = null;
  private kerbPhase = 0;
  private kerbWas = false;
  // rádio
  private radioText = '';
  private radioUntil = 0;
  private readonly said = new Map<string, number>();
  // ---- pit stop do jogador (pitLane.ts): pedido (tecla B / botão), piloto automático no pit lane,
  // serviço na baia e devolução do controle no fim da blend line
  private pitReq = false;
  /** testes (?debug): piloto virtual no carro do jogador */
  debugAutoDrive = false;
  private debugDriver: AIDriver | null = null;
  private pitTo: Compound | null = null;
  private pitPilot: AIDriver | null = null;
  private pitServicing = false;
  private pitStops = 0;
  /** roteiro da parada do jogador em andamento (pitCrew.ts) e quando o carro parou (simTime) */
  private pitPlan: PitStopPlan | null = null;
  private pitT0 = 0;
  private pitIssueSaid = 0;
  /** todas as paradas da corrida (jogador e rivais): tempo de pneus por equipe, para a carreira */
  readonly stopLog: { team: number; who: string; tyres: number; total: number; issues: string[] }[] = [];
  private pitMsg: { text: string; until: number } | null = null;
  private handoffWarned = false;
  /** classificação: saída da garagem já começou */
  private garageStart = false;
  /** temperatura da água/óleo da unidade de potência (°C) */
  private puTemp = 95;
  private puWarned = false;
  private readonly usedCompounds = new Set<Compound>();
  /** estratégias já escolhidas nesta corrida (para as equipes não fazerem todas igual) */
  private readonly stratTaken = new Map<string, number>();
  /** plano do engenheiro do jogador (pneu da largada é o do acerto) */
  private playerPlan: TyrePlan | null = null;
  private playerStintLap = 0;
  private lastPos = 0;
  private radioCheck = 0;
  private phase: RacePhase = 'grid';
  private phaseTime = 0;
  private lightsOn = 0;
  private lightsOutAt = 0;
  private jumpStart = false;
  private gridPos = new THREE.Vector3();
  private paused = false;
  private throttle = 0;
  private brakeIn = 0;
  private readonly car: CarModel;
  private readonly postfx: PostFX;
  private readonly sun = new THREE.DirectionalLight(0xffc28a, 3.4);
  private clouds: CloudDome | null = null;
  private hdri: HdriSky | null = null;
  private disposed = false;
  private readonly sunDir = new THREE.Vector3();
  private readonly clock = new THREE.Clock();
  private state!: VehicleState;
  private trackIndex = -1;
  private along = 0;
  private accumulator = 0;
  private cameraMode: CameraMode = 'onboard';
  private readonly fixedDt = 1 / 120;
  private simTime = 0;
  private sessionStart = 0;
  private finishedAt: number | null = null;
  private qualiFlagLap: number | null = null;
  private qualiFlagAt = 0;
  private resultSent = false;
  private offTrack = false;
  private telemetryTimer = 0;
  private displayTimer = 0;
  private braking = false;
  private camInit = false;
  private readonly n: number;
  private mobile = false;
  private readonly step: number;

  constructor(private readonly mount: HTMLElement, private readonly opts: RaceSceneOptions) {
    const lite = opts.quality === 'leve';
    this.session = opts.session;
    this.wet = !!this.session.wet;
    // PC: o pós-processamento já desenha numa tela com MSAA; a tela final só recebe a imagem pronta,
    // então o antialias dela era uma segunda tela cheia multiamostrada à toa (pesava em retina)
    const mobileUA = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || window.innerWidth < 900;
    this.renderer = new THREE.WebGLRenderer({ antialias: !lite && mobileUA, powerPreference: 'high-performance', stencil: false });
    // no site, sem conferir o log de cada shader: essa conferência obriga a página a esperar a placa
    // terminar de compilar (travada na entrada da pista); no desenvolvimento continua ligada
    this.renderer.debug.checkShaderErrors = !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
    this.track = new Track(lite, this.session.layout, this.wet);
    this.n = this.track.samples.length;
    this.step = this.track.length / this.n;
    // pneus por roda (carga, Pacejka, temperatura, desgaste) com o composto escolhido no acerto
    this.tyres = new TyreSet((this.session.setup ?? DEFAULT_SETUP).tyre, this.wet);
    this.thermal.tyres = this.tyres;
    // corrida de 5 voltas = GP de 71: cada volta gasta pneu como ~14 voltas reais; larga com o tanque cheio
    if (this.session.kind === 'race') this.tyres.wearScale = WEAR_RACE_SCALE;
    this.usedCompounds.add(this.tyres.compound);
    this.makePlayerPlan();
    this.fuel = this.session.kind === 'race' ? new FuelTank(this.track.length, this.session.laps) : null;
    this.gravity = this.session.gravity ?? 9.81;
    this.vehicle = new FormulaVehicle(this.session.setup ?? DEFAULT_SETUP, this.tyres);
    this.timer.bestLap = this.session.kind === 'practice' ? opts.bestLap : null;
    const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || window.innerWidth < 900;
    this.mobile = mobile;
    // teto 2× (telas retina/celular ficam nítidas) e piso 1,25×: abaixo disso a imagem esticada
    // ficava serrilhada, com cara de jogo antigo
    this.maxPixelRatio = lite ? 1 : Math.min(window.devicePixelRatio, 2);
    this.minPixelRatio = lite ? 1 : Math.min(this.maxPixelRatio, 1.25);
    // celular começa em 1,5× e sobe sozinho até 2× se sobrar folga (começar no máximo engasgava a largada)
    this.pixelRatio = mobile ? Math.min(this.maxPixelRatio, 1.5) : this.maxPixelRatio;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(mount.clientWidth, mount.clientHeight);
    this.renderer.shadowMap.enabled = true;
    // celular: PCF simples (o suave faz várias amostras extras por pixel; na tela pequena não se vê a diferença)
    this.renderer.shadowMap.type = mobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    setupRenderer(this.renderer, this.session.night ? 0.9 : this.wet ? 0.8 : 0.62);
    mount.appendChild(this.renderer.domElement);
    if (location.search.includes('debug')) { const w = window as unknown as { __fcTrack?: unknown; __fcRace?: unknown }; w.__fcTrack = { bounds: () => this.track.bounds(), samples: this.track.samples }; w.__fcRace = this; this.buildCrashHud(); }

    // perfil/linha a partir da linha de chegada (índice 0 = largada)
    const curv = this.track.samples.map((_, i) => this.track.samples[(i + this.track.startIndex) % this.n].curv);
    const coef = setupCoefficients(DEFAULT_SETUP);
    const lineParams = { ...DEFAULT_LINE, mu: coef.mu * (this.wet ? 0.86 : 1), downforceK: coef.downforceK };
    const profile = speedProfile(curv, this.step, lineParams);
    const line = racingLine(curv, lineParams);
    this.field = new Field({ length: this.track.length, step: this.step, profile, line, laps: this.session.kind === 'race' ? this.session.laps : null });
    this.path = makePath(this.track.samples.map((s) => ({ x: s.pos.x, z: s.pos.z, tan: s.tan, left: s.left, curv: s.curv, corner: s.corner, wallL: s.wallL, wallR: s.wallR, hw: s.hw })),
      this.track.startIndex, this.track.length, line, { halfWidth: HALF_WIDTH, kerbWidth: KERB_WIDTH, gravelFrom: GRAVEL_FROM, gravelTo: GRAVEL_TO });
    this.path.line = optimalLine(this.path);
    this.lineCurv = lineCurvature(this.path);
    { const pc = setupCoefficients(this.session.setup ?? DEFAULT_SETUP); this.assistLine = { ...DEFAULT_LINE, mu: pc.mu, downforceK: pc.downforceK }; }

    this.car = new CarModel(opts.look, { tyre: (this.session.setup ?? DEFAULT_SETUP).tyre, perWheel: true });
    this.mirrors = new RearMirrors(this.car, mobile);
    if (this.photo) { this.photo.setMirrors(this.mirrors.texture(1), this.mirrors.texture(-1)); this.scene.add(this.photo.mesh); }
    void Promise.all([loadCockpit(), loadPhotoCockpit()]).then(([g, p]) => { if (g && !this.disposed) { this.car.attachCockpit(g, p); this.warmUp(this.car.group); } });
    this.player = makeCar('player', true, 0, 0);
    this.field.cars.push(this.player);
    this.buildWorld(lite);
    collapseMaterialGroups(this.scene);
    this.car.setEnvironment(this.scene.environment);
    this.car.addContactShadow();
    // celular: sem pós-processamento (bloom/gradação custam vários passes de tela cheia e derrubavam o fps,
    // o que engasgava aceleração e som); só o tone mapping AgX, que é de graça
    // MSAA 4× numa tela retina 2× eram 16 amostras por ponto da tela: 2× já some com o serrilhado
    this.postfx = new PostFX(this.renderer, this.scene, this.camera, !lite && !mobile, this.pixelRatio >= 1.5 ? 2 : 4);
    if (this.session.night) this.postfx.setBloom(LOOK.render.bloom.strength * 1.8); // refletores e discos brilham mais no escuro
    this.pending = { lite, profile }; // rivais, mecânicos e shaders entram em ready(), em etapas
    if (this.session.brakeArrows) this.buildArrows(profile, line);
    this.placePlayer();

    if (this.session.kind === 'race') this.phase = 'intro';
    else this.phase = 'racing'; // classificação e treino livre: sem procedimento de largada

    this.input.onKey = (key) => {
      if (key === 'c') opts.onToggleCamera();
      if (key === 'm') this.cycleFuelMode();
      if (key === 'f') this.toggleBrakeAssist();
      if (key === 'b') this.togglePit();
      if (key === 'n') this.cancelPit();
      if (this.pitReq && (key === '1' || key === '2' || key === '3' || key === '4')) { const o = this.pitOptions()[+key - 1]; if (o) this.choosePitTyre(o); }
      if (key === 'r' && !this.paused && this.phase === 'racing') this.resetCar();
      if (key === 'escape' || key === 'p') opts.onPause();
      if (key === 'enter' || key === ' ') this.skipIntro();
    };
    if (opts.audio) { this.engine = new EngineAudio(opts.audio, opts.volume); this.botAudio = new BotAudio(opts.audio, opts.volume, this.mobile ? 4 : 6); this.fx = new FxAudio(opts.audio, opts.volume); }
    this.input.attach();
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  private pending: { lite: boolean; profile: number[] } | null = null;

  /**
   * Segunda metade da montagem, fatiada: entre uma etapa e outra devolve a vez ao navegador
   * (a tela de carregamento segue animada e a barra anda), em vez de travar tudo de uma vez.
   * `onProgress` recebe de 0 a 1.
   */
  async ready(onProgress: (k: number) => void = () => undefined): Promise<void> {
    const tick = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
    const p = this.pending; this.pending = null;
    if (!p) return;
    const ops = this.session.kind !== 'practice' ? this.session.opponents.length : 0;
    // rivais: dois por vez
    if (ops) for (let i = 0; i < ops; i += 2) {
      if (this.disposed) return;
      this.spawnBots(p.lite, p.profile, i, Math.min(ops, i + 2));
      onProgress(0.6 * (i + 2) / ops);
      await tick();
    }
    if (this.disposed) return;
    if (this.session.kind === 'race') this.buildCrew();
    this.buildPitBoxes(p.lite);
    onProgress(0.65); await tick();
    // shaders, texturas e malhas na placa de vídeo: um pedaço da cena por vez (desenhado numa
    // textura minúscula, com os outros pedaços escondidos), para o 1º quadro da corrida não travar
    // grupos grandes (cenário com ~150 peças) entram peça por peça, senão viravam um pedaço de vários segundos
    // 1º: todos os shaders compilam em paralelo na placa (KHR_parallel_shader_compile), sem
    // congelar a página; antes cada um era compilado e conferido na hora, e a entrada na pista
    // travava ~10 s esperando a placa
    await this.compileAll(this.scene);
    if (this.disposed) return;
    onProgress(0.7);
    const parts: THREE.Object3D[] = [];
    for (const c of this.scene.children) { if (c.children.length > 12 && !(c as THREE.Mesh).isMesh) parts.push(...c.children); else parts.push(c); }
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    const vis = parts.map((o) => o.visible);
    const autoShadow = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    for (let i = 0; i < parts.length; i++) {
      if (this.disposed) break;
      this.uploadTextures(parts[i]);
      const culled: THREE.Object3D[] = [];
      parts[i].traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
      parts.forEach((o, j) => { o.visible = j === i ? true : (o as THREE.Light).isLight === true && vis[j]; });
      try { this.renderer.setRenderTarget(rt); this.renderer.render(this.scene, this.camera); } catch { /* segue */ }
      this.renderer.setRenderTarget(null);
      for (const o of culled) o.frustumCulled = true;
      if (i % 8 === 7) { parts.forEach((o, j) => { o.visible = vis[j]; }); onProgress(0.7 + 0.3 * (i + 1) / parts.length); await tick(); }
    }
    parts.forEach((o, j) => { o.visible = vis[j]; });
    this.renderer.shadowMap.autoUpdate = autoShadow;
    rt.dispose();
    // um quadro completo (sombra do sol, bloom, gradação) ainda atrás da tela de carregamento:
    // esses shaders só nascem no 1º quadro de verdade e davam a travada no começo da intro
    try { this.renderer.shadowMap.needsUpdate = true; this.postfx.render(); } catch { /* segue */ }
    await tick();
    onProgress(1);
    if (this.disposed) return;
    this.renderer.setAnimationLoop(this.render);
  }

  /**
   * Compila os shaders e sobe as texturas de tudo agora, ainda na tela de carregamento: antes
   * cada coisa nova que entrava na tela (rivais, cockpit, peças) compilava na hora e o jogo dava
   * aquelas travadas de meio segundo.
   */
  private warmUp(root: THREE.Object3D = this.scene): void {
    void this.compileAll(root).then(() => { if (!this.disposed) this.uploadTextures(root); });
  }

  /**
   * Compila os shaders de `root` (visíveis ou não) sem bloquear: a placa compila em paralelo e a
   * promessa resolve quando todos estão prontos. A cena é desenhada numa textura intermediária
   * (pós-processamento e retrovisores), cuja variante de shader é outra: compila essa e, no
   * celular (tela direta), a da tela também.
   */
  private async compileAll(root: THREE.Object3D): Promise<void> {
    try {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
      const prev = this.renderer.getRenderTarget();
      const jobs: Promise<unknown>[] = [];
      this.renderer.setRenderTarget(rt); jobs.push(this.renderer.compileAsync(root, this.camera, this.scene));
      if (this.mobile) { this.renderer.setRenderTarget(null); jobs.push(this.renderer.compileAsync(root, this.camera, this.scene)); }
      this.renderer.setRenderTarget(prev);
      await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 20000))]);
      rt.dispose();
    } catch (e) { console.warn('pré-compilação falhou', e); }
  }

  /** Sobe para a placa as texturas de `root` (antes de aparecerem na tela). */
  private uploadTextures(root: THREE.Object3D): void {
    const seen = new Set<THREE.Texture>();
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material; if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) for (const v of Object.values(mat)) {
        if (v instanceof THREE.Texture && !seen.has(v) && v.image && !(v as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) { seen.add(v); try { this.renderer.initTexture(v); } catch { /* segue */ } }
      }
    });
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.car.setCockpit(mode === 'cockpit' && this.phase !== 'intro');
    this.engine?.setInterior(mode === 'cockpit' && this.phase !== 'intro');
    this.botAudio?.setInterior(mode === 'cockpit' && this.phase !== 'intro');
    this.camInit = false;
  }

  setPaused(p: boolean): void {
    this.paused = p;
    if (p) this.engine?.update(4000, 0, 0, 0);
  }

  setVolume(v: number): void {
    this.engine?.setVolume(v);
    this.botAudio?.setVolume(v);
    this.fx?.setVolume(v);
  }

  /** Encerra a sessão agora: os bots completam o restante sem renderizar. */
  endSession(): void {
    if (this.resultSent) return;
    this.resolve();
    if (this.session.kind !== 'practice') this.finish();
  }

  /** Os rivais completam o restante da sessão sem renderizar (uma vez só). */
  private resolved = false;
  private resolve(): void {
    if (this.resolved) return;
    this.resolved = true;
    if (this.session.kind === 'quali') this.field.fastForward(this.simTime, this.sessionStart + this.session.duration);
    else if (this.session.kind === 'race') this.field.fastForward(this.simTime, this.simTime + 3600);
  }

  // ------------------------------------------------------------------ pós-bandeirada
  private post: PostStage | null = null;
  private postT = 0;
  /** Gravação para o replay: transformações renderizadas a cada 0,1 s. */
  private readonly rec: { t: number; p: number[]; b: Float32Array }[] = [];
  private lastRec = -1;
  private readonly marks: { t: number; kind: string; w: number }[] = [];
  private replay: { segs: { a: number; b: number; label: string }[]; seg: number; t: number; cam: THREE.Vector3 | null; mode: number } | null = null;
  private fireworks: Fireworks | null = null;
  private winner: WinnerOnCar | null = null;
  private winnerGroup: THREE.Object3D | null = null;
  private podium: PodiumStage | null = null;
  private podiumRows: Telemetry['podium'] = null;
  private stageFrame = new THREE.Matrix4();
  private lastTel: Telemetry | null = null;

  private mark(kind: string, t = this.simTime, w = 1): void {
    const last = this.marks[this.marks.length - 1];
    if (last && t - last.t < 4) { if (w > last.w) Object.assign(last, { kind, t, w }); return; }
    this.marks.push({ t, kind, w });
  }

  /** Treino livre: o jogador encerra pelo menu e entra no mesmo fluxo (volta de desaceleração + replay). */
  finishPractice(): void {
    if (this.finishedAt !== null) return;
    this.finishedAt = this.simTime; this.phase = 'finished'; this.post = 'flag'; this.mark('finish', this.simTime, 9);
  }

  /** Botão CONTINUAR: avança para a próxima etapa da festa; no fim manda o resultado. Retorna false quando acabou. */
  advance(): boolean {
    if (this.post === 'flag') { if (this.startReplay()) return true; }
    if (this.post === 'flag' || this.post === 'replay') {
      this.replay = null;
      if (this.session.kind === 'race' && peopleReady() && this.startWinnerCar()) return true;
      this.endSession(); return false;
    }
    if (this.post === 'car') { this.startPodium(); return true; }
    this.endSession(); return false;
  }

  private startReplay(): boolean {
    if (this.rec.length < 30) return false;
    const t0 = this.rec[0].t; const t1 = this.rec[this.rec.length - 1].t;
    const names: Record<string, string> = { finish: 'BANDEIRADA', gain: 'ULTRAPASSAGEM', contact: 'TOQUE', duel: 'DISPUTA', fast: 'VOLTA RÁPIDA' };
    const picked = [...this.marks].sort((a, b) => b.w - a.w || b.t - a.t).slice(0, 5).sort((a, b) => a.t - b.t);
    const segs = picked.map((m) => ({ a: Math.max(t0, m.t - (m.kind === 'finish' ? 6 : 5)), b: Math.min(t1, m.t + 2.5), label: names[m.kind] ?? 'DESTAQUE' }))
      .filter((sg) => sg.b - sg.a > 2);
    if (!segs.length) segs.push({ a: Math.max(t0, t1 - 9), b: t1, label: 'DESTAQUE' });
    this.replay = { segs, seg: 0, t: segs[0].a, cam: null, mode: 0 };
    this.post = 'replay'; this.postT = 0;
    this.sparks.ground = -999; // sem faíscas antigas no replay
    return true;
  }

  private poseAt(t: number): { p: number[]; b: Float32Array } {
    const r = this.rec; let lo = 0; let hi = r.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r[m].t <= t) lo = m; else hi = m; }
    const A = r[lo]; const B = r[hi]; const f = THREE.MathUtils.clamp((t - A.t) / Math.max(1e-6, B.t - A.t), 0, 1);
    const ang = (x: number, y: number) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * f;
    const p = A.p.map((v, i) => (i >= 3 && i <= 5 ? ang(v, B.p[i]) : v + (B.p[i] - v) * f));
    const b = new Float32Array(A.b.length);
    for (let i = 0; i < b.length; i++) b[i] = i % 5 >= 3 ? ang(A.b[i], B.b[i]) : A.b[i] + (B.b[i] - A.b[i]) * f;
    return { p, b };
  }

  private recordFrame(): void {
    if (this.post !== null && this.post !== 'flag') return;
    if (this.simTime - this.lastRec < 0.1 || this.paused || this.phase === 'intro') return;
    this.lastRec = this.simTime;
    const g = this.car.group;
    const b = new Float32Array(this.bots.length * 5);
    this.bots.forEach((bt, i) => { b.set([bt.group.position.x, bt.group.position.y, bt.group.position.z, bt.group.rotation.x, bt.group.rotation.y], i * 5); });
    this.rec.push({ t: this.simTime, p: [g.position.x, g.position.y, g.position.z, g.rotation.x, g.rotation.y, g.rotation.z, this.state.steer, this.state.distance, this.state.speed], b });
    if (this.rec.length > 9000) this.rec.splice(0, 1000);
    // disputas do jogador com rivais colados viram destaque
    if (this.phase === 'racing' && this.state.speed > 30) {
      for (const bt of this.bots) {
        const d = Math.abs(bt.car.dist - this.player.dist);
        if (d < 9 && Math.abs(bt.car.lateral - this.player.lateral) < 4) { this.mark('duel', this.simTime, 2); break; }
      }
    }
  }

  private winnerSpot(): { pos: THREE.Vector3; heading: number; left: THREE.Vector3; wallL: number } {
    const sm = this.track.samples[(this.track.startIndex + Math.round(60 / this.step)) % this.n];
    const y = this.track.elevAt(sm.dist - this.track.samples[this.track.startIndex].dist).y;
    return { pos: new THREE.Vector3(sm.pos.x, y, sm.pos.z), heading: Math.atan2(sm.tan.x, sm.tan.z), left: new THREE.Vector3(sm.left.x, 0, sm.left.z), wallL: sm.wallL };
  }

  private startWinnerCar(): boolean {
    this.resolve();
    const order = this.field.order();
    this.podiumRows = order.slice(0, 3).map((c) => {
      const b = this.bots.find((x) => x.car === c);
      return { code: c.isPlayer ? this.session.playerCode : b?.code ?? c.id, color: c.isPlayer ? hudColor(this.opts.look) : b ? hudColor(b.look) : '#888', isPlayer: c.isPlayer };
    });
    const win = order[0];
    const wb = this.bots.find((x) => x.car === win);
    const look = win.isPlayer ? this.opts.look : wb!.look;
    this.winner = new WinnerOnCar({ suit: look.color, accent: look.accent ?? '#ffffff', helmet: look.accent ?? '#ffffff', sponsor: look.sponsor }, win.isPlayer ? this.session.playerCode : wb?.code ?? win.id);
    if (!this.winner.ok) { this.winner = null; return false; }
    const spot = this.winnerSpot();
    this.winnerGroup = win.isPlayer ? this.car.group : wb!.group;
    this.winnerGroup.position.copy(spot.pos); this.winnerGroup.rotation.set(0, spot.heading, 0);
    this.winnerGroup.updateMatrixWorld(true);
    // de pé sobre o chassi, logo atrás do bico, à frente do cockpit
    this.winner.group.position.set(0, 0.56, 0.55);
    this.winnerGroup.add(this.winner.group);
    this.car.setCockpit(false);
    if (win.isPlayer) this.car.setDriverVisible(false); // o piloto saiu do carro e está de pé em cima dele
    if (wb) {
      wb.label.visible = false;
      // carro do rival sem o piloto sentado (o boneco mesclado sai junto)
      const empty = bakedCar(wb.look, true, this.mobile, wb.compound, true); // celular: só o LOD dos rivais foi carregado
      for (const k of ['near', 'far']) { const g = wb.group.userData[k] as THREE.Group | null; if (g) g.visible = false; }
      wb.group.userData.near = null; // sem troca de LOD daqui em diante
      wb.group.add(empty.group);
      const old = wb.dispose; wb.dispose = () => { empty.dispose(); old(); };
    }
    this.fireworks = new Fireworks(this.scene, spot.pos.clone().addScaledVector(spot.left, 60), new THREE.Vector3(120, 25, 120));
    this.post = 'car'; this.postT = 0; this.camInit = false;
    this.fx?.roar(1, 4);
    return true;
  }

  private startPodium(): void {
    const order = this.field.order();
    const entries = order.slice(0, 3).map((c) => {
      const b = this.bots.find((x) => x.car === c);
      const look = c.isPlayer ? this.opts.look : b!.look;
      return { look: { suit: look.color, accent: look.accent ?? '#ffffff', sponsor: look.sponsor }, code: c.isPlayer ? this.session.playerCode : b?.code ?? c.id };
    });
    this.winner?.group.removeFromParent(); this.winner?.dispose(); this.winner = null;
    this.podium = new PodiumStage(this.scene, this.opts.title ?? 'Grande Prêmio', entries);
    const spot = this.winnerSpot();
    // palco montado na própria reta (sem carros), de frente para a pista; o carro vencedor fica
    // estacionado na frente do pódio, como na cerimônia de verdade
    const pos = spot.pos.clone().addScaledVector(spot.left, 3.4);
    this.podium.group.position.copy(pos);
    this.podium.group.rotation.y = Math.atan2(-spot.left.x, -spot.left.z);
    if (this.winnerGroup) { this.winnerGroup.visible = true; this.winnerGroup.position.copy(spot.pos).addScaledVector(spot.left, -0.6); }
    this.scene.add(this.podium.group);
    this.podium.group.updateMatrixWorld(true);
    this.stageFrame.copy(this.podium.group.matrixWorld);
    this.post = 'podium'; this.postT = 0;
  }

  /** Câmeras e animação das etapas de replay / vencedor / pódio (sem física). */
  private cinematic(dt: number): void {
    this.postT += dt;
    let fov = 50;
    const cam = this.camera;
    if (this.post === 'replay' && this.replay) {
      const rp = this.replay;
      rp.t += dt;
      let sg = rp.segs[rp.seg];
      if (rp.t > sg.b) { rp.seg = (rp.seg + 1) % rp.segs.length; sg = rp.segs[rp.seg]; rp.t = sg.a; rp.cam = null; rp.mode = (rp.mode + 1) % 3; }
      const { p, b } = this.poseAt(rp.t);
      const g = this.car.group;
      g.position.set(p[0], p[1], p[2]); g.rotation.set(p[3], p[4], p[5]); g.updateMatrixWorld();
      this.car.update(-p[6], p[7]); this.car.setAero(0); this.car.setBraking(false);
      this.bots.forEach((bt, i) => {
        if (i * 5 >= b.length) return;
        bt.group.position.set(b[i * 5], b[i * 5 + 1], b[i * 5 + 2]); bt.group.rotation.x = b[i * 5 + 3]; bt.group.rotation.y = b[i * 5 + 4];
        const d2 = (b[i * 5] - p[0]) ** 2 + (b[i * 5 + 2] - p[2]) ** 2;
        const nearG = bt.group.userData.near as THREE.Group | null;
        if (nearG) { const close = d2 < 60 * 60; nearG.visible = close; (bt.group.userData.far as THREE.Group).visible = !close; }
        bt.label.visible = false; bt.group.visible = true;
      });
      const fw = new THREE.Vector3(Math.sin(p[4]), 0, Math.cos(p[4]));
      const side = new THREE.Vector3(fw.z, 0, -fw.x);
      const target = new THREE.Vector3(p[0], p[1] + 0.6, p[2]);
      if (rp.mode === 0) {
        // câmera de beira de pista: fica parada, o carro passa e ela gira e dá zoom
        if (!rp.cam || rp.cam.distanceTo(target) > 75) rp.cam = target.clone().addScaledVector(fw, 55 + p[8] * 0.6).addScaledVector(side, 13 * (rp.seg % 2 ? 1 : -1)).setY(p[1] + 2.4);
        cam.position.copy(rp.cam);
        const d = cam.position.distanceTo(target);
        fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(5.5 / d)), 9, 55);
      } else if (rp.mode === 1) {
        // helicóptero: alto, atrás e de lado
        cam.position.copy(target).addScaledVector(fw, -22).addScaledVector(side, 9).setY(p[1] + 15); fov = 42;
      } else {
        // câmera baixa ao lado da roda traseira
        cam.position.copy(target).addScaledVector(fw, -3.2).addScaledVector(side, 1.75).setY(p[1] + 0.32); fov = 64;
      }
      cam.lookAt(target);
    } else if (this.post === 'car' && this.winnerGroup && this.winner) {
      this.winner.update(this.postT, dt);
      this.fireworks?.update(dt);
      for (const bt of this.bots) if (bt.group !== this.winnerGroup) bt.group.visible = false;
      if (this.winnerGroup !== this.car.group) this.car.group.visible = false;
      const g = this.winnerGroup; const a = g.rotation.y + 0.75 + Math.sin(this.postT * 0.18) * 0.7;
      const r = 6.2 - Math.min(1.5, this.postT * 0.12);
      cam.position.set(g.position.x + Math.sin(a) * r, g.position.y + 0.35, g.position.z + Math.cos(a) * r);
      cam.lookAt(g.position.x, g.position.y + 1.45, g.position.z);
      fov = 46;
    } else if (this.post === 'podium' && this.podium) {
      this.podium.update(this.postT, dt);
      this.fireworks?.update(dt);
      const local = new THREE.Vector3(Math.sin(this.postT * 0.15) * 1.0, 2.6, 12.5 - Math.min(2.0, this.postT * 0.15)).applyMatrix4(this.stageFrame);
      const look = new THREE.Vector3(0, 1.35, 0).applyMatrix4(this.stageFrame);
      cam.position.copy(local); cam.lookAt(look);
      fov = 44;
    }
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 5); cam.updateProjectionMatrix(); }
    this.sun.position.copy(cam.position).addScaledVector(this.sunDir, 250);
    this.sun.target.position.copy(cam.position);
    this.engine?.update(4000, 0, 0, 0);
    this.botAudio?.update({ x: cam.position.x, z: cam.position.z, heading: 0, speed: 0 }, []);
    this.telemetryTimer += dt;
    if (this.telemetryTimer > 1 / 12 && this.lastTel) {
      this.telemetryTimer = 0;
      const label = this.post === 'replay' && this.replay ? `REPLAY · ${this.replay.segs[this.replay.seg].label}` : this.post === 'car' ? 'VITÓRIA' : this.post === 'podium' ? 'PÓDIO' : null;
      this.opts.onTelemetry({ ...this.lastTel, post: this.post, postLabel: label, podium: this.podiumRows, radio: null });
    }
  }

  /** Botão de voltar à pista (celular): mesmo efeito da tecla R. */
  recover(): void { if (!this.paused && this.phase === 'racing') this.resetCar(); }

  /** Só para conferência (?debug): avança a apresentação do grid até o tempo t (s). */
  debugIntro(t: number): void {
    if (this.phase !== 'intro' || !this.crew) return;
    const step = 1 / 30;
    while (this.phaseTime < t) { this.phaseTime += step; this.crew.update(step, this.camera.position); }
  }

  /** Só para conferência (?debug): vencedor no carro / pódio avançados até t (s). */
  debugPost(kind: 'car' | 'podium', t: number): void {
    if (kind === 'car' && this.post !== 'car') this.startWinnerCar();
    if (kind === 'podium' && this.post !== 'podium') this.startPodium();
    while (this.postT < t) this.cinematic(1 / 30);
  }

  skipIntro(): void {
    if (this.phase === 'intro') this.phaseTime = this.introTime;
  }

  minimap(): [number, number][] {
    return this.track.minimap();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.mirrors?.dispose();
    this.photo?.dispose();
    this.engine?.dispose();
    this.botAudio?.dispose();
    this.fx?.dispose();
    [this.sparks, this.smoke, this.spray].forEach((p) => p?.dispose());
    this.debris.dispose(); this.crashHud?.remove(); this.wreck?.dispose();
    this.skid?.dispose();
    this.rain?.dispose();
    this.input.detach();
    window.removeEventListener('resize', this.resize);
    this.bots.forEach((b) => { b.dispose(); b.label.material.map?.dispose(); b.label.material.dispose(); });
    this.extras.forEach((e) => e.dispose());
    this.pitBoxes.forEach((pb) => pb.dispose());
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => { (material as THREE.MeshStandardMaterial).map?.dispose(); material.dispose(); });
      }
    });
    this.scenery?.dispose();
    this.fireworks?.dispose(); this.podium?.dispose(); this.winner?.dispose(); this.crew?.dispose();
    this.disposed = true;
    this.scene.environment?.dispose();
    this.hdri?.texture.dispose();
    if (this.golden) { this.golden.sky.dispose(); this.golden.gold.texture.dispose(); if (this.scene.environment !== this.golden.gold.env) this.golden.gold.env.dispose(); }
    this.clouds?.dispose();
    this.postfx.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ------------------------------------------------------------------ mundo
  private buildWorld(lite: boolean): void {
    const night = this.session.night;
    const sky = new Sky();
    sky.scale.setScalar(10000);
    const u = sky.material.uniforms;
    const look = THEMES[this.track.theme];
    u.turbidity.value = look.turbidity;
    u.rayleigh.value = look.rayleigh;
    // halo do sol mais fechado (corona nítida) e menos névoa branca no horizonte: o céu deixava
    // a cena lavada e a pintura refletia branco
    u.turbidity.value = look.turbidity * 0.7;
    u.mieCoefficient.value = 0.0035;
    u.mieDirectionalG.value = 0.92;
    const phi = THREE.MathUtils.degToRad(90 - look.sunElevation);
    const theta = THREE.MathUtils.degToRad(look.sunAzimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(this.sunDir);

    if (night) {
      // noite de circuito iluminado (tipo corrida noturna de F1): céu azul-marinho com o brilho das
      // luzes do autódromo no horizonte, refletores quentes-neutros quase a pino e luz de céu
      // suficiente para as sombras não virarem breu (antes: fundo preto chapado, luz fria dura e
      // ambiente escuro = contraste forte, cara de "opaco")
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color(0x03060f) }, mid: { value: new THREE.Color(0x0b1426) }, glow: { value: new THREE.Color(0x4e4e5a) } },
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
        fragmentShader: 'uniform vec3 top, mid, glow; varying vec3 vDir; void main(){ float y = vDir.y; vec3 c = mix(mid, top, smoothstep(0.05, 0.6, y)); c = mix(c, glow, (1.0 - smoothstep(-0.02, 0.16, y)) * 0.9); gl_FragColor = vec4(c, 1.0); }',
      });
      const nightSky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 16), skyMat);
      nightSky.frustumCulled = false; nightSky.renderOrder = -1;
      this.scene.add(nightSky);
      this.scene.background = new THREE.Color(0x03060f);
      // reflexos/luz de céu: o mesmo céu + fileiras de refletores em volta (a pintura e o capacete
      // pegam o brilho das luzes do circuito, como na TV)
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat));
      const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.85).multiplyScalar(6) });
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        const lamp = new THREE.Mesh(new THREE.PlaneGeometry(14, 3), lampMat);
        lamp.position.set(Math.cos(a) * 80, 28, Math.sin(a) * 80); lamp.lookAt(0, 0, 0); envScene.add(lamp);
      }
      this.scene.environment = pmrem.fromScene(envScene, 0, 0.1, 400).texture;
      pmrem.dispose();
      this.scene.environmentIntensity = 0.85;
      this.scene.fog = new THREE.Fog(0x0a1120, 240, 1300);
      this.scene.add(new THREE.HemisphereLight(0x8fa3c8, 0x34353a, 1.35));
      this.sun.color.setHex(0xfff3e4); this.sun.intensity = 3.1;
      this.sunDir.set(0.25, 1, 0.15).normalize();
      this.track.setNight();
    } else {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const skyScene = new THREE.Scene();
      this.clouds = new CloudDome(this.sunDir, cloudLookFor(look.sunElevation, look.sunColor, look.turbidity, this.wet));
      skyScene.add(sky, this.clouds.mesh);
      this.scene.environment = pmrem.fromScene(skyScene, 0, 0.1, 20000).texture;
      pmrem.dispose();
      this.scene.add(sky);
      if (!this.wet) this.scene.add(this.clouds.mesh);
      this.scene.environmentIntensity = 0.9;
      this.scene.fog = new THREE.Fog(look.fog, look.fogNear * 1.5, look.fogFar * 1.8); // ar mais limpo: a névoa lavava a pista
      const hemi = new THREE.HemisphereLight(look.hemiSky, look.hemiGround, 0.7);
      this.scene.add(hemi);
      this.sun.color.setHex(look.sunColor); this.sun.intensity = look.sunIntensity;
      this.useHdri(this.wet ? 'wet' : this.track.theme, sky, hemi, look.sunIntensity);
      if (!this.wet) setupRenderer(this.renderer, look.exposure);
      if (this.wet) {
        // céu encoberto: sol fraco e difuso, névoa cinza mais perto
        this.scene.fog = new THREE.Fog(0x8f99a3, 90, 820);
        this.scene.background = new THREE.Color(0x8f99a3); this.scene.remove(sky);
        this.sun.color.setHex(0xdfe6ee); this.sun.intensity = 1.1;
        this.scene.add(new THREE.HemisphereLight(0xc9d2dc, 0x3a4048, 1.1));
      }
    }
    if (night) this.track.setDusk(1);
    if (night && this.wet) this.scene.fog = new THREE.Fog(0x070a10, 70, 520);
    this.sun.castShadow = true;
    this.sun.shadow.camera.layers.enable(SHADOW_PROXY_LAYER); // silhueta única dos rivais (só na sombra)
    const shadowSize = lite || this.mobile ? 1024 : 2048;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    this.scene.add(this.track.group);
    this.scenery = new Scenery(this.track.theme, this.track.samples, night, lite, this.track.startIndex, (x, z) => this.track.heightAt(x, z), this.track.bridges, this.track.arena);
    this.scene.add(this.scenery.group);
    this.scene.add(this.car.group);
    this.car.group.rotation.order = 'YXZ'; // arfagem/rolagem no referencial do carro

    // efeitos: faíscas do assoalho, fumaça de pneu, spray, chuva e vida em volta da pista
    this.sparks = new Sparks(lite ? 400 : 1200);
    this.smoke = new Particles(lite ? 120 : 260, 0.8, false, -0.6, 1.8);
    this.scene.add(this.sparks.points, this.smoke.points, this.debris.group);
    this.skid = new SkidMarks(); this.scene.add(this.skid.mesh);
    if (this.wet) {
      this.spray = new Particles(lite ? 400 : 1100, 0.9, false, 2.5, 1.2);
      this.rain = new Rain(lite ? 1200 : 2600);
      this.scene.add(this.spray.points, this.rain.lines);
    }
    const bb = this.track.minimap().reduce((b, [x, z]) => ({ minX: Math.min(b.minX, x), maxX: Math.max(b.maxX, x), minZ: Math.min(b.minZ, z), maxZ: Math.max(b.maxZ, z) }), { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 });
    const center = new THREE.Vector3((bb.minX + bb.maxX) / 2, 0, (bb.minZ + bb.maxZ) / 2);
    const span = Math.max(bb.maxX - bb.minX, bb.maxZ - bb.minZ) / 2;
    this.heli = new Helicopter(center, Math.max(150, span * 0.6));
    if (night) this.heli.setNight();
    this.scene.add(this.heli.group);
    if (!night && !this.wet) {
      this.birds = new Birds(center, span + 200); this.scene.add(this.birds.group);
      if (!lite) { this.leaves = new Leaves(50); this.scene.add(this.leaves.mesh); }
    }
  }

  /**
   * Troca o céu procedural pelo HDRI fotografado quando ele carrega: fundo, reflexos e luz
   * ambiente passam a vir do céu real, o sol direcional vai para onde está o sol da foto e a névoa
   * pega a cor do horizonte. O brilho é normalizado (céu médio = 1) para todos os circuitos
   * ficarem na mesma exposição, e o pôr do sol não estourar.
   */
  private useHdri(key: keyof typeof HDRI_FOR, sky: THREE.Object3D, hemi: THREE.HemisphereLight, sunIntensity: number): void {
    loadHdriSky(this.renderer, HDRI_FOR[key], { small: this.mobile }).then((h) => {
      if (this.disposed) { h.texture.dispose(); h.env.dispose(); return; }
      this.scene.environment?.dispose();
      this.scene.environment = h.env;
      this.scene.background = h.texture;
      this.hdri = h;
      const wet = key === 'wet';
      this.scene.backgroundIntensity = h.norm * (wet ? 0.85 : 1.0);
      this.scene.environmentIntensity = wet ? 0.75 : 0.62;
      // dia de foto: um pouco mais de exposição (a referência onboard é clara e neutra, sem estourar)
      if (!wet) this.renderer.toneMappingExposure *= 1.25;
      this.scene.remove(sky);
      if (this.clouds) { this.scene.remove(this.clouds.mesh); this.clouds.dispose(); this.clouds = null; }
      hemi.intensity = 0.12;
      // céu de foto tem uma área grande perto do sol acima do limiar do bloom: com o bloom cheio a
      // tela inteira ganhava um véu leitoso de frente para o sol (o "claro demais" do pôr do sol)
      this.postfx.setBloom(LOOK.render.bloom.strength * 0.35);
      // sol: direção e cor da foto; sol rente perde força (atravessa mais atmosfera)
      if (!wet && h.sunDir.y > 0.005) {
        this.sunDir.copy(h.sunDir);
        const elev = Math.asin(h.sunDir.y);
        this.sun.color.copy(h.sunColor).lerp(new THREE.Color(1, 1, 1), 0.25);
        this.sun.intensity = sunIntensity * THREE.MathUtils.clamp(0.55 + elev * 1.6, 0.55, 1.15);
      }
      const fog = this.scene.fog as THREE.Fog | null;
      if (fog) {
        const c = h.horizon.clone().multiplyScalar(h.norm * 0.72);
        const m = Math.max(c.r, c.g, c.b); if (m > 1) c.multiplyScalar(1 / m);
        fog.color.copy(c);
        if (!wet) { fog.near *= 1.3; fog.far *= 1.3; } // ar limpo de foto: névoa só lá longe
      }
      this.car.setEnvironment(this.scene.environment);
      if (!wet) this.prepareGoldenHour(h, sunIntensity);
    }).catch(() => { /* sem rede: fica o céu procedural */ });
  }

  // ------------------------------------------------------------------ hora dourada
  private golden: { sky: SkyBlend; gold: HdriSky; day: HdriSky; sunDay: THREE.Vector3; sunGold: THREE.Vector3; colDay: THREE.Color; colGold: THREE.Color; intDay: number; intGold: number; fogDay: THREE.Color; fogGold: THREE.Color; swapped: boolean; exposureDay: number } | null = null;
  private goldenK = 0;
  /** ?pordosol na URL: já começa no pôr do sol (teste/print). */
  private readonly goldenNow = location.search.includes('pordosol');

  /**
   * Carrega o céu de pôr do sol recolorido (hora dourada) e o gira para o sol ficar baixo e de
   * frente na reta principal. A troca acontece no meio da corrida (ou após 2 min de treino).
   */
  private prepareGoldenHour(day: HdriSky, sunIntensity: number): void {
    loadHdriSky(this.renderer, 'kloppenheim_06_puresky', { golden: true, small: this.mobile }).then((gold) => {
      if (this.disposed) { gold.texture.dispose(); gold.env.dispose(); return; }
      const st = this.track.samples[this.track.startIndex].tan;
      // sol na direção em que se corre a reta principal (de frente para o piloto), a ~5° de altura
      const yaw = Math.atan2(st.z, st.x) - Math.atan2(gold.sunDir.z, gold.sunDir.x);
      // sol baixo (~4°) bem na frente da reta, como na foto; a cor do céu continua a do HDRI
      const sunGold = rotY(gold.sunDir, yaw);
      sunGold.y = 0; sunGold.normalize(); sunGold.y = Math.tan(THREE.MathUtils.degToRad(4)); sunGold.normalize();
      const sky = new SkyBlend(day.texture, gold.texture, day.norm, gold.norm * 0.13, yaw); // céu em meio-tom: o AgX desbota o que passa do branco
      sky.mat.uniforms.sunG.value.copy(sunGold);
      this.scene.background = null;
      this.scene.add(sky.mesh);
      const fogGold = gold.horizon.clone().multiplyScalar(gold.norm * 0.42);
      const m = Math.max(fogGold.r, fogGold.g, fogGold.b); if (m > 1) fogGold.multiplyScalar(1 / m);
      this.golden = {
        sky, gold, day, swapped: false, exposureDay: 0,
        sunDay: this.sunDir.clone(), sunGold,
        colDay: this.sun.color.clone(), colGold: new THREE.Color(1, 0.72, 0.48),
        intDay: this.sun.intensity, intGold: sunIntensity * 0.75,
        fogDay: ((this.scene.fog as THREE.Fog | null)?.color ?? new THREE.Color()).clone(), fogGold,
      };
      (this.scene as THREE.Scene & { environmentRotation: THREE.Euler }).environmentRotation.set(0, 0, 0);
      if (this.goldenNow) this.goldenK = 1;
    }).catch(() => { /* sem o céu dourado: fica o de dia */ });
  }

  private updateGoldenHour(dt: number): void {
    const g = this.golden; if (!g) return;
    const race = this.session.kind === 'race';
    const progress = race ? (this.player.laps + Math.max(0, this.along) / this.track.length) / Math.max(1, this.session.laps) : this.simTime / 240;
    const target = this.goldenNow || progress >= 0.5 ? 1 : 0;
    this.goldenK = THREE.MathUtils.clamp(this.goldenK + Math.sign(target - this.goldenK) * dt / 30, 0, 1);
    const k = THREE.MathUtils.smoothstep(this.goldenK, 0, 1);
    g.sky.k = k;
    g.sky.mesh.position.copy(this.camera.position);
    this.sunDir.copy(g.sunDay).lerp(g.sunGold, k).normalize();
    this.sun.color.copy(g.colDay).lerp(g.colGold, k);
    this.sun.intensity = THREE.MathUtils.lerp(g.intDay, g.intGold, k);
    const fog = this.scene.fog as THREE.Fog | null;
    // névoa só meio caminho até o tom do horizonte dourado (a névoa cobre a tela toda: no tom cheio
    // virava uma camada laranja por cima de tudo)
    if (fog) fog.color.copy(g.fogDay).lerp(g.fogGold, k * 0.45);
    // fim de tarde: menos luz de céu nas sombras (contraluz). A luz de céu continua a do dia (o alto
    // do céu segue azulado no entardecer): quem esquenta é o sol, aos poucos. Antes, no meio da
    // transição, trocava o reflexo/ambiente inteiro para o céu laranja e o tone mapping de AgX para
    // ACES no mesmo quadro: a tela toda "mudava de filtro" de uma vez
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.62, 0.48, k);
    this.renderer.toneMappingExposure = (g.exposureDay || (g.exposureDay = this.renderer.toneMappingExposure)) * THREE.MathUtils.lerp(1, 0.92, k);
    this.track.setDusk(k);
  }

  /** Batida com física (energia, impulso, pico de G): soma no chassi e enfileira faísca/som/tranco do tipo. */
  private registerImpact(e: ImpactEvent, legacy: number, at: Vec2 | null = null): void {
    this.chassis.add(e);
    if (at) this.impactAt = at;
    this.lastImpact = e;
    const strength = Math.max(legacy, e.severity);
    if (strength >= this.impactQueued) this.impactKind = e.kind;
    this.impactQueued = Math.max(this.impactQueued, strength);
  }

  private label(code: string, color: string): THREE.Sprite {
    const c = document.createElement('canvas'); c.width = 128; c.height = 48;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0.75)'; g.fillRect(0, 6, 128, 36);
    g.fillStyle = color; g.fillRect(0, 6, 8, 36);
    g.fillStyle = '#fff'; g.font = 'bold 28px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(code, 68, 25);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
    s.scale.set(2.4, 0.9, 1); s.position.y = 2.1;
    return s;
  }

  private spawnBots(lite: boolean, profile: number[], from = 0, to = this.session.opponents.length): void {
    const L = this.track.length;
    const ops = this.session.opponents;
    ops.forEach((op, i) => {
      if (i < from || i >= to) return;
      let dist: number; let lateral: number;
      if (this.session.kind === 'race') {
        const slot = Math.max(0, this.session.grid.indexOf(op.id));
        dist = -(16 + slot * 8); lateral = slot % 2 === 0 ? 2.8 : -2.8;
      } else {
        dist = -L + 120 + i * ((L - 260) / Math.max(1, ops.length)); lateral = 0;
      }
      const car = makeCar(op.id, false, dist, lateral, op.pace, op.spread);
      if (this.session.kind !== 'race') car.speed = profile[this.field.sampleAt(dist)] * op.pace;
      this.field.cars.push(car);
      // carro físico: o mesmo FormulaVehicle do jogador, com a aderência/arrasto da equipe e um piloto virtual
      const spec = teamCar(op.teamGap ?? 0);
      const pk = spec.grip.toFixed(4);
      let prof = this.profiles.get(pk);
      if (!prof) { prof = carProfile(this.lineCurv, this.step, spec, this.wet); this.profiles.set(pk, prof); }
      const margin = op.driverGap !== undefined ? driverMargin(op.driverGap, op.difficulty ?? 0) : 1 - (0.958 - op.pace) * 1.5;
      // composto dos rivais: na chuva intermediário. No seco, na corrida, cada equipe escolhe a estratégia
      // (pneu da largada e volta da parada, ou nenhuma) pela posição de largada e pelo seu estilo
      const race = this.session.kind === 'race';
      const team = op.team ?? i % PIT.teams;
      const tp = race && !this.wet ? this.botStrategy(op.id, team) : null;
      const compound: Compound = this.wet ? 'inter' : tp ? tp.start : (['mid', 'hard', 'soft'] as const)[i % 3];
      const tyres = new TyreSet(compound, this.wet);
      // estilo do piloto: largada, linha, ataque, constância, erros e cuidado com o pneu (persona.ts)
      const persona = personaFor(op.id, op.age, op.rating);
      if (race) tyres.wearScale = WEAR_RACE_SCALE * persona.tyreWear;
      const fuel = race ? new FuelTank(L, this.session.laps) : undefined;
      const ai = new AIDriver(this.path, prof, spec, { margin, spread: (op.spread ?? 0.004) * persona.consistency }, Math.random, { tyres, fuel, persona, wet: this.wet });
      if (this.session.kind !== 'race') car.speed = prof[this.field.sampleAt(dist)] * margin * 0.97;
      ai.place(dist, lateral, car.speed);
      car.external = true;
      // perto da câmera: modelo completo do Blender; longe: versão simplificada (geometria compartilhada)
      const far = bakedCar(op.look, !lite, true, compound);
      // celular: só a versão simplificada (a completa de 11 equipes somava ~125 MB de malha e o iPhone travava no carregamento)
      const near = lite || this.mobile ? null : bakedCar(op.look, true, false, compound);
      const root = new THREE.Group(); root.add(far.group);
      if (near) { near.group.visible = false; root.add(near.group); }
      const baked = { group: root, dispose: () => { far.dispose(); near?.dispose(); } };
      root.userData.near = near?.group ?? null; root.userData.far = far.group;
      const label = this.label(op.code, op.look.color);
      const looks = near ? [far.damage, near.damage] : [far.damage];
      baked.group.add(label);
      baked.group.add(contactShadow());
      this.scene.add(baked.group);
      baked.group.rotation.order = 'YXZ'; // inclinação da rampa no referencial do carro
      // plano da equipe; durante a corrida o piloto antecipa se o pneu acabar antes (botPitDecision)
      const plan: { lap: number; to: Compound }[] = tp?.stop ? [{ lap: tp.stop.lap, to: tp.stop.to }] : [];
      const pitProf: PitProfile = !tp ? 'standard' : !tp.stop ? 'overcut' : tp.stop.lap <= 2 ? 'undercut' : tp.stop.lap >= 4 ? 'overcut' : 'standard';
      const pitTime = op.pitAvg ?? 2.4 + 0.9 * Math.min(1, (op.teamGap ?? 2) / 4.1); // média da equipe (carreira: com a fase da temporada)
      this.bots.push({ tyres: near ? [far.tyres, near.tyres] : [far.tyres], compound, car, group: baked.group, dispose: baked.dispose, label, color: op.look.color, look: op.look, code: op.code, prevLat: lateral, pDist: dist, pLat: lateral, latVel: 0, shadow: !lite, knock: 0, yaw: 0, yawV: 0, dmg: new CarDamage(), looks, basePace: op.pace, airY: 0, airVy: 0, ai, aAlong: ai.along, team, pitTime, plan, pitTo: null, pitCheck: -1, servicing: false, stops: 0, profile: pitProf, lastU: 0, stintLap: 0, why: '' });
    });
  }

  /** Setas de frenagem no asfalto: verde (aproximação), amarelo, vermelho (ponto de frenagem). */
  private buildArrows(profile: number[], line: number[]): void {
    const zones = brakeZones(profile, 14);
    if (!zones.length) return;
    const shape = new THREE.Shape();
    shape.moveTo(-1.1, 0); shape.lineTo(0, 0.9); shape.lineTo(1.1, 0); shape.lineTo(1.1, -0.45); shape.lineTo(0, 0.45); shape.lineTo(-1.1, -0.45);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI); // ponta para a frente (no sentido da corrida); antes apontava para trás
    const colors = [0x22d36b, 0xf5c518, 0xff2a1a];
    const per = 3;
    const meshes = colors.map((c) => new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      color: c, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16, toneMapped: false, side: THREE.DoubleSide,
    }), zones.length * per));
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0); const scale = new THREE.Vector3(1, 1, 1);
    const offsets = [[-26, -22, -18], [-14, -11, -8], [-5, -3, -1]]; // amostras de 2 m antes do ponto de frenagem
    zones.forEach((z, zi) => {
      offsets.forEach((list, ci) => list.forEach((off, k) => {
        const rel = ((z.brakeIndex + off) % this.n + this.n) % this.n;
        const s = this.track.samples[(rel + this.track.startIndex) % this.n];
        const pos = s.pos.clone().addScaledVector(s.left, line[rel]); pos.y = s.pos.y + 0.05; // no asfalto (a pista tem subida/descida; em y fixo as setas flutuavam)
        q.setFromAxisAngle(up, Math.atan2(s.tan.x, s.tan.z));
        m.compose(pos, q, scale);
        meshes[ci].setMatrixAt(zi * per + k, m);
      }));
    });
    meshes.forEach((mesh) => { mesh.instanceMatrix.needsUpdate = true; this.scene.add(mesh); });
  }

  /** Grid antes da largada com gente de verdade (humans.glb); sem o arquivo, os bonecos antigos. */
  private buildCrew(): void {
    if (!humansReady()) { this.buildMechanics(); return; }
    const look = this.opts.look;
    const near = [...this.bots].sort((a, b) => Math.abs(a.car.dist - this.player.dist) - Math.abs(b.car.dist - this.player.dist));
    const stress = location.search.includes('gridfull');
    this.crew = new GridCrew(this.car.group, { suit: look.color, accent: look.accent ?? '#ffffff', helmet: look.accent ?? '#ffffff', helmetAccent: look.color, code: this.session.playerCode },
      near.map((b) => ({ group: b.group, look: { suit: b.look.color, accent: b.look.accent ?? '#ffffff', helmet: b.look.accent ?? '#ffffff' } })), stress, this.mobile ? 3 : 7); // celular: mecânicos só nos 3 carros vizinhos
    if (!this.crew.ok) { this.crew.dispose(); this.crew = null; this.buildMechanics(); return; }
    this.introTime = GRID_INTRO_TIME;
    this.car.setDriverVisible(false);
  }

  /**
   * Garagens abertas com interior e, na corrida, a equipe de cada baia em prontidão com macacos,
   * pistolas e o jogo de pneus. Celular: só a baia do jogador tem gente (as outras, só material).
   */
  private buildPitBoxes(lite: boolean): void {
    const s = this.track.samples[this.track.startIndex];
    const root = new THREE.Group(); root.name = 'EVO26_PitBoxes';
    root.position.copy(s.pos); root.rotation.y = Math.atan2(s.tan.x, s.tan.z);
    const looks = TEAMS.map((t) => ({ name: t.name, color: t.color, accent: t.accent }));
    root.add(buildGarages(looks, lite || this.mobile));
    if (this.session.kind === 'race') {
      const mine = this.session.playerTeam ?? 0;
      for (let t = 0; t < PIT.teams; t++) {
        const box = new PitBox(t, looks[t % looks.length], t === mine, !this.mobile || t === mine);
        root.add(box.group); this.pitBoxes.push(box);
      }
    }
    this.scene.add(root);
  }

  private buildMechanics(): void {
    const look = this.opts.look;
    const spots: [number, number, number][] = [[1.6, 2.4, -2.4], [-1.6, 2.2, 2.6], [1.7, -2.2, -0.7], [-1.7, -1.9, 1.2], [0, 4.2, Math.PI]];
    for (const [x, z, ry] of spots) {
      // mecânicos com o macacão modelado no Blender (boné e cores da equipe); o boneco simples só se o arquivo faltar
      const f = makeDriver({ suit: look.color, accent: look.accent ?? '#ffffff', sponsor: look.sponsor }, 'Stand') ?? makeFigure({ suit: look.color, accent: look.accent ?? '#ffffff', helmet: '#15171b', mechanic: true });
      f.group.position.set(x, 0, z); f.group.rotation.y = ry;
      this.mechanics.add(f.group); this.extras.push(f);
    }
    this.scene.add(this.mechanics);
  }

  /** Resolução dinâmica: abaixo de ~45 fps reduz a nitidez; com folga, volta a subir. */
  private adaptResolution(dt: number): void {
    this.fpsTime += dt; this.fpsFrames++;
    if (this.fpsTime < 1.5) return;
    const fps = this.fpsFrames / this.fpsTime; this.fpsTime = 0; this.fpsFrames = 0;
    let next = this.pixelRatio;
    // só baixa depois de duas janelas lentas seguidas (um engasgo de carregamento não derruba a nitidez)
    this.slowWindows = fps < 48 ? this.slowWindows + 1 : 0;
    this.fastWindows = fps > 57 ? this.fastWindows + 1 : 0;
    if (this.slowWindows >= 2 && this.pixelRatio <= this.minPixelRatio && this.detailCut < 3) {
      // nitidez já no piso e ainda pesado: corta o que está LONGE (sombra e alcance dos rivais
      // distantes), nunca o carro do jogador nem o cockpit
      this.detailCut++; this.slowWindows = 0;
    } else if (this.slowWindows >= 2) {
      next = Math.max(this.minPixelRatio, this.pixelRatio - 0.25); this.slowWindows = 0;
      // não volta mais ao nível que pesou: antes subia e descia sem parar, e cada troca de
      // resolução realoca a tela (um tranco a cada poucos segundos)
      this.resCeiling = Math.max(next, this.pixelRatio - 0.125);
    } else if (this.fastWindows >= 4 && this.pixelRatio < Math.min(this.resCeiling, this.maxPixelRatio)) { next = Math.min(this.resCeiling, this.maxPixelRatio, this.pixelRatio + 0.125); this.fastWindows = 0; }
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      const el = this.renderer.domElement.parentElement;
      if (el) { this.renderer.setSize(el.clientWidth, el.clientHeight); this.postfx.setSize(el.clientWidth, el.clientHeight); }
    }
  }

  private samplePose(dist: number, lateral: number): { x: number; z: number; heading: number } {
    const L = this.track.length;
    const d = ((dist % L) + L) % L;
    const f = d / this.step; const i0 = Math.floor(f); const t = f - i0;
    const a = this.track.samples[(i0 + this.track.startIndex) % this.n];
    const b = this.track.samples[(i0 + 1 + this.track.startIndex) % this.n];
    const x = a.pos.x + (b.pos.x - a.pos.x) * t + (a.left.x + (b.left.x - a.left.x) * t) * lateral;
    const z = a.pos.z + (b.pos.z - a.pos.z) * t + (a.left.z + (b.left.z - a.left.z) * t) * lateral;
    return { x, z, heading: Math.atan2(a.tan.x + (b.tan.x - a.tan.x) * t, a.tan.z + (b.tan.z - a.tan.z) * t) };
  }

  private placePlayer(): void {
    let dist = -300; let lateral = 0;
    if (this.session.kind === 'race') {
      const slot = Math.max(0, this.session.grid.indexOf('player'));
      dist = -(16 + slot * 8); lateral = slot % 2 === 0 ? 2.8 : -2.8;
    } else if (this.session.kind === 'practice') {
      dist = -20; lateral = 2.8;
    } else if (this.session.kind === 'quali') {
      // classificação: o carro sai da garagem da equipe, desce o pit lane e entra na pista pela saída
      // do box (antes nascia no meio da pista e os carros em volta rápida batiam nele)
      dist = boxS((this.session.playerTeam ?? 0) % PIT.teams); lateral = PIT.box;
    }
    const p = this.samplePose(dist, lateral);
    this.state = { x: p.x, z: p.z, heading: p.heading, speed: 0, steer: 0, rpm: 4000, gear: 0, distance: 0 };
    this.player.dist = dist; this.player.lateral = lateral;
    const q = this.track.query(p.x, p.z);
    this.trackIndex = q.index;
    this.along = this.alongOf(q.index, p.x, p.z);
    this.gridPos.set(p.x, 0, p.z);
    this.mechanics.position.set(p.x, 0, p.z); this.mechanics.rotation.y = p.heading;
  }

  private alongOf(index: number, x: number, z: number): number {
    const s = this.track.samples[index];
    return s.dist + (x - s.pos.x) * s.tan.x + (z - s.pos.z) * s.tan.z;
  }

  /** R: volta para o centro da pista no ponto atual. */
  private resetCar(): void {
    const s = this.track.samples[this.trackIndex];
    this.state = { ...this.state, x: s.pos.x, z: s.pos.z, heading: Math.atan2(s.tan.x, s.tan.z), speed: 0, steer: 0 };
    this.along = this.alongOf(this.trackIndex, s.pos.x, s.pos.z);
    this.camInit = false;
  }

  private setLights(n: number): void {
    this.track.startLights.forEach((m, i) => { m.emissiveIntensity = i < n ? 3 : 0; m.color.setHex(i < n ? 0x550000 : 0x1a0505); });
  }

  // ---------------------------------------------------------------- simulação
  private physicsStep(dt: number): void {
    const q = this.track.query(this.state.x, this.state.z, this.trackIndex);
    const absLat = Math.abs(q.lateral);
    const env: SurfaceEnv = { grip: 1, extraDrag: 0 };
    const HW = q.sample.hw; // largura própria do circuito neste ponto
    const onKerb = q.sample.corner && absLat > HW && absLat < HW + KERB_WIDTH;
    const runoff = q.sample.corner && absLat < HW + KERB_WIDTH + 9;
    this.offTrack = absLat > HW + (q.sample.corner ? KERB_WIDTH : 0.3) + 0.6;
    const SF = EVO26.surfaces;
    if (onKerb) env.grip = SF.kerb.grip;
    this.onKerb = onKerb;
    this.kerbSide = onKerb ? Math.sign(q.lateral) : 0;
    this.onGravel = q.sample.corner && absLat > HW + KERB_WIDTH + GRAVEL_FROM && absLat < HW + KERB_WIDTH + GRAVEL_TO;
    if (this.onGravel) {
      // brita: menos aderência e um freio moderado (antes travava o carro: até ~2,5 g)
      env.grip = SF.gravel.grip; env.extraDrag = surfaceDrag(SF.gravel, this.state.speed);
    } else if (this.offTrack) {
      // grama / asfalto da área de escape: perde um pouco de velocidade e de aderência, sem parar
      if (runoff) { env.grip = SF.runoff.grip; env.extraDrag = SF.runoff.extraDrag; }
      else { env.grip = SF.grass.grip; env.extraDrag = surfaceDrag(SF.grass, this.state.speed); }
    }

    this.input.speed = Math.abs(this.state.speed);
    this.input.cornerNeed = this.cornerNeed(q.index);
    let input = this.input.read();
    if (this.phase === 'intro') input = { throttle: 0, brake: 0, steering: 0 };
    if (this.phase === 'finished') input = this.autopilot(q.index);
    // pit stop: pedido feito e chegando na entrada → piloto automático até o fim da blend line
    const ps = this.playerPitS();
    if (this.pitReq && !this.pitPilot?.pit && this.phase === 'racing' && ps > PIT.inStart - 420 && ps < PIT.inStart - 30) this.startPlayerPit();
    // sem pedir pelo B: o piloto que joga o carro na faixa de entrada (encostado à esquerda, depois
    // da linha dupla) também entra — o piloto automático do pit assume dali
    else if (!this.pitReq && !this.pitPilot?.pit && this.phase === 'racing' && (this.session.kind === 'race' || this.session.kind === 'quali') && !this.player.finishTime
      && ps > PIT.inStart - 5 && ps < PIT.inStart + 45 && q.lateral > PIT.edge - 0.6 + 0.04 * Math.max(0, ps - PIT.inStart)) {
      this.pitTo = this.pitSuggestion();
      this.say('boxmanual', `Entrou no box. ${this.tyreLabel(this.pitTo)[0].toUpperCase() + this.tyreLabel(this.pitTo).slice(1)} pronto.`, true);
      this.startPlayerPit();
    }
    if (this.session.kind === 'quali' && !this.garageStart) {
      this.garageStart = true;
      this.startPlayerPit();
      this.pitPilot!.pit = { box: boxS((this.session.playerTeam ?? 0) % PIT.teams), service: 0, served: true, stopped: true };
      this.pitMsg = { text: 'SAINDO DOS BOXES · PILOTO AUTOMÁTICO', until: Infinity };
    }
    const pilot = this.pitPilot?.pit ? this.pitPilot : null;
    // só para testes (?debug): um piloto virtual guia o carro do jogador
    if (this.debugAutoDrive && !pilot && this.phase === 'racing') {
      if (!this.debugDriver) { const spec = teamCar(0); this.debugDriver = new AIDriver(this.path, carProfile(this.lineCurv, this.step, spec, this.wet), spec, { margin: 0.95, spread: 0 }, Math.random); }
      const n = this.n; const pi = (q.index - this.track.startIndex + n) % n;
      const along = ((this.along - this.track.samples[this.track.startIndex].dist) % this.track.length + this.track.length) % this.track.length;
      input = this.debugDriver.driveFor({ ...this.state }, pi, along, q.lateral, dt);
    }
    // perto da borda o volante não joga o carro para fora (linha invisível, ver trackGuard)
    if (!pilot && this.phase !== 'finished') {
      const over = this.facingTrack(this.state, q.sample.tan) ? this.edgeOver(q.index) : null;
      if (over !== null) input = { ...input, steering: edgeSteer(input.steering, q.lateral, q.sample.hw, KERB_WIDTH, this.input.cornerNeed, over) };
    }
    const inLane = !!pilot && inPitRange(ps);
    if (inLane) { env.grip = 1; env.extraDrag = 0; this.offTrack = false; this.onGravel = false; }
    if (pilot) {
      const n = this.n; const pi = (q.index - this.track.startIndex + n) % n;
      const along = ((this.along - this.track.samples[this.track.startIndex].dist) % this.track.length + this.track.length) % this.track.length;
      input = pilot.driveFor({ ...this.state }, pi, along, q.lateral, dt);
    }
    // auxílio de frenagem (Ajustes, simulation/brakeAssist.ts): chegando rápido demais na curva, tira o
    // pé e freia sozinho o mínimo que precisa; o pé do piloto sempre pode frear mais
    this.assistOn = 0;
    // quanto o carro vem seguindo a linha de corrida: nela o auxílio freia no ponto dos rivais; fora, com folga
    { const n = this.n; const pi = (q.index - this.track.startIndex + n) % n; this.assistFollow = followLine(this.assistFollow, this.path.line, pi, q.lateral, dt); }
    if (!pilot && this.session.brakeAssist !== false && this.phase === 'racing' && !this.debugAutoDrive && this.assistOff <= 0
      && this.airY <= 0.04 && this.facingTrack(this.state, q.sample.tan)) {
      const n = this.n; const pi = (q.index - this.track.startIndex + n) % n;
      const grip = (this.wet ? EVO26.surfaces.wetFactor : 1) * this.thermal.grip * this.damage.gripMul * this.damage.rearGripMul;
      const a = brakeAssist(this.lineCurv, this.path.step, pi, 0, Math.abs(this.state.speed), this.assistLine, grip, this.gravity, { line: this.path.line, center: this.path.curv, lat: q.lateral, follow: this.assistFollow });
      if (a.brake > input.brake + 0.02 || a.throttleCap < input.throttle - 0.02) {
        this.assistOn = Math.max(a.brake, a.throttleCap < input.throttle ? 0.3 : 0);
        input = { ...input, brake: Math.max(input.brake, a.brake), throttle: Math.min(input.throttle, a.throttleCap) };
      }
    }
    // freio tem prioridade sobre o acelerador (corte de torque): som, combustível e HUD seguem o mesmo
    if (input.brake > 0.05 && input.throttle > 0) input = { ...input, throttle: 0 };
    this.braking = input.brake > 0;
    this.throttle = input.throttle;
    this.brakeIn = input.brake;
    // o volante gira primeiro (τ = 0,04 s); o bico e o chassi respondem depois pela física/suspensão
    this.steerIn += (input.steering - this.steerIn) * Math.min(1, dt / 0.04);
    this.updateStartProcedure(dt);
    if (this.wet) env.grip *= SF.wetFactor;
    this.aeroWake(env);
    this.activeAero(input, env, q.sample.corner, dt);
    // relevo: a gravidade freia na subida e empurra na descida; no fundo do vale a compressão
    // aumenta a carga nos pneus e na crista o carro fica leve (perde aderência)
    const el = this.track.elevAt(this.along);
    const v0 = this.state.speed;
    const g = this.gravity;
    // gravidade 3D (simulation/gravity3d.ts): g·sinθ ao longo da pista, m·g·cosθ + m·v²·κ_v na carga
    const g3 = gravity3D(el.grade, el.vc, v0, g);
    env.extraDrag += g3.parallel * Math.sign(v0 || 1);
    env.gravity = g;
    env.slopeCos = g3.slopeCos;
    env.compression = g3.compression;
    this.vComp = g3.compression;
    // termoquímica: pneus fora da janela escorregam mais, disco frio/superaquecido freia menos
    env.grip *= this.thermal.grip;
    env.downMul = (env.downMul ?? 1) * this.chassis.aeroMul; // carenagem amassada perde pressão
    env.brakeMul = this.thermal.brakeMul;
    // dano por peça: asa quebrada tira pressão (e esterço, se for a da frente), pneu murcho tira aderência e puxa
    const D = this.damage;
    env.downMul *= D.downMul; env.steerMul = D.steerMul;
    env.grip *= D.gripMul * D.rearGripMul;
    env.dragMul = (env.dragMul ?? 1) * D.dragMul; env.extraDrag += D.extraDrag;
    if (this.airY > 0.04) env.grip *= 0.05; // no ar: pneu sem chão
    // combustível: massa do tanque (inércia, carga nos pneus) e potência pelo modo/limp; unidade de potência danificada rende menos
    if (this.fuel) { env.extraMass = this.fuel.kg; this.tyres.mass = EVO26.vehicle.mass + this.fuel.kg; }
    // unidade de potência: água/óleo esquentam com a carga (acelerador × giro), mais no vácuo de outro
    // carro (ar quente, menos fluxo nos radiadores) e no modo ataque; o vento da velocidade esfria
    // (τ ≈ 18 s). Acima de 128 °C o mapa de proteção corta potência e o motor vai se desgastando.
    const spdPU = Math.abs(this.state.speed);
    const loadPU = this.throttle * Math.min(1, (this.state.rpm ?? 9000) / 12000);
    const heatPU = 1.1 * loadPU * (1 + 0.9 * this.slip) * (this.fuel?.mode === 'push' ? 1.25 : 1);
    this.puTemp += (heatPU - 0.04 * (this.puTemp - 88) * (0.25 + spdPU / 70)) * dt;
    if (this.puTemp > 128) D.overheat((this.puTemp - 128) / 12, dt);
    if (this.puTemp > 124 && !this.puWarned) { this.puWarned = true; this.say('puhot', 'Motor esquentando. Sai do vácuo um pouco, ou economia.', true); }
    if (this.puTemp < 116) this.puWarned = false;
    // assoalho: cada passagem rápida pela zebra raspa a prancha (gasta até 60%, sem quebrar)
    if (onKerb && spdPU > 25) { if (D.level.floor < 0.6) D.level.floor = Math.min(0.6, D.level.floor + 0.006 * dt * (spdPU / 50)); }
    env.powerMul = (this.fuel ? this.fuel.powerMul : 1) * D.powerMul * (this.puTemp > 128 ? 0.93 : 1);
    if (D.any) input = { ...input, steering: THREE.MathUtils.clamp(input.steering + D.steerPull, -1, 1), throttle: D.retired ? Math.min(input.throttle, 0.25) : input.throttle };
    this.assistOff = Math.max(0, this.assistOff - dt);
    env.assist = this.assistOff > 0 ? 0 : 1;
    // zebra: degraus a cada ~0,9 m; a carga no pneu oscila em f = v / passo e a aderência média cai
    if (onKerb) {
      this.kerbGripPhase += (Math.abs(this.state.speed) / EVO26.kerb.pitch) * dt * Math.PI * 2;
      env.grip *= 1 - EVO26.kerb.bumpGripLoss * (0.5 + 0.5 * Math.sin(this.kerbGripPhase));
    }
    const next = this.vehicle.step(this.state, input, dt, env);
    if (this.fuel && this.phase === 'racing') this.fuel.burn(Math.max(0, next.speed) * dt, input.throttle);
    // impulsos de batida: viram velocidade de lado e giro do próprio carro; quem segura depois são
    // os pneus (Pacejka), não um amortecedor artificial
    if (Math.abs(this.knockLat) > 0.01 || Math.abs(this.knockYaw) > 0.002) {
      this.applyImpulse(next, q.sample.left.x * this.knockLat, q.sample.left.z * this.knockLat, -this.knockYaw);
      if (Math.abs(this.knockLat) > 1 || Math.abs(this.knockYaw) > 0.3) this.assistOff = Math.max(this.assistOff, 1.2);
      this.knockLat = 0; this.knockYaw = 0;
    }
    this.contactCool = Math.max(0, this.contactCool - dt);
    // zebra inclinada: a face do concreto sobe para fora, então a força normal (peso + downforce) tem
    // uma componente lateral para dentro da pista. É o que "segura" o carro na saída da curva quando o
    // piloto encosta as rodas na zebra: o pneu morde e o carro volta para o trilho
    if (onKerb && !inLane && this.airY <= 0.04) {
      const vk = Math.abs(next.speed);
      const aN = this.gravity * g3.slopeCos + EVO26.vehicle.downforceK * (env.downMul ?? 1) * vk * vk;
      const dv = -this.kerbSide * aN * Math.sin(EVO26.kerb.bank) * dt;
      this.applyImpulse(next, q.sample.left.x * dv, q.sample.left.z * dv, 0);
    }

    if (!inLane) this.trackGuard(next, q.index, ps, dt);
    if (!pilot && this.assistOff <= 0 && this.airY <= 0.04) straightCalm(next, input.steering, dt);

    // colisão com os muros: contorno real do carro contra o guard-rail (impulso com massa infinita)
    let nq = this.track.query(next.x, next.z, q.index);
    if (!inLane) this.wallHit(next, nq);
    nq = this.track.query(next.x, next.z, nq.index);
    // segurança: se o centro passou do limite (passo grande), recoloca como antes
    const limitL = nq.sample.wallL - 0.9, limitR = -(nq.sample.wallR - 0.9);
    if (!inLane && (nq.lateral > limitL || nq.lateral < limitR)) {
      const push = THREE.MathUtils.clamp(nq.lateral, limitR, limitL) - nq.lateral;
      next.x += nq.sample.left.x * push; next.z += nq.sample.left.z * push;
      if (Math.sign(this.knockLat) === Math.sign(-push)) this.knockLat *= -0.2;
    }
    // no ar (roda com roda): queda livre e aterrissagem
    if (this.airY > 0) {
      this.airVy -= 9.81 * dt; this.airY += this.airVy * dt;
      if (this.airY <= 0) {
        const vy = -this.airVy; this.airY = 0; this.airVy = 0; this.airPeak = 0;
        if (vy > 1.5) {
          const E = 0.5 * EVO26.vehicle.mass * vy * vy; const pk = peakG(vy, 0.08);
          const res = this.damage.hit({ zone: 'floor', energy: E, g: pk });
          for (const z of ['frontWheelL', 'frontWheelR', 'rearWheelL', 'rearWheelR'] as Zone[]) res.changes.push(...this.damage.hit({ zone: z, energy: E * 0.3, g: pk }).changes);
          if (res.changes.length) this.refreshDamage(null);
          this.lastCrash = this.lastCrashAny = { kind: 'GRAVITY_AIRBORNE_LANDING', zone: 'floor', jn: EVO26.vehicle.mass * vy, dv: vy, energy: E, peakG: pk, parts: res.changes.map((x) => `${x.part} ${Math.round(x.to * 100)}%`), puncture: null, t: this.simTime };
          this.registerImpact(impactFromContact('GRAVITY_AIRBORNE_LANDING', vy, E, EVO26.vehicle.mass * vy, pk), Math.min(0.7, vy / 7));
          this.kick(-vy * 0.05, 0, 0.02);
        }
      }
    }

    // distância contínua do jogador (para posição e voltas)
    const along = this.alongOf(nq.index, next.x, next.z);
    let dAlong = along - this.along;
    if (dAlong > this.track.length / 2) dAlong -= this.track.length;
    if (dAlong < -this.track.length / 2) dAlong += this.track.length;
    this.along = along;
    const prevDist = this.player.dist;
    this.player.dist += dAlong;
    this.player.lateral = nq.lateral;
    this.player.speed = next.speed;

    this.state = next;
    if (pilot) this.playerPitService(pilot, dt);
    if (this.phase === 'racing' || this.phase === 'finished') this.collideAll();
    this.crashStep(dt);

    if ((this.phase === 'grid' || this.phase === 'lights') && !this.jumpStart && this.gridPos.distanceTo(new THREE.Vector3(this.state.x, 0, this.state.z)) > 1.2) {
      this.jumpStart = true;
    }

    this.trackIndex = nq.index;
    this.simTime += dt;
    const rel = (nq.index - this.track.startIndex + this.n) % this.n;
    const events = this.timer.update(rel / this.n, this.simTime, false, dt); // sair da pista não invalida a volta
    if (this.jumpStart && this.timer.lap === 1) this.timer.invalidate('jump-start');
    for (const e of events) if (e.type === 'lap' && this.phase !== 'finished') this.opts.onLap(e);

    this.field.track(this.player, prevDist, this.simTime);
    if (this.timer.bestLap !== null) this.player.bestLap = this.timer.bestLap;
    this.field.step(dt, this.simTime, this.phase === 'racing' || this.phase === 'finished');
    this.stepBots(dt);
    for (const b of this.bots) {
      if (b.ai) continue;
      if (Math.abs(b.knock) > 0.01) {
        b.car.lateral = THREE.MathUtils.clamp(b.car.lateral + b.knock * dt, -6.2, 6.2);
        b.knock -= Math.sign(b.knock) * Math.min(Math.abs(b.knock), 10 * dt);
      }
      if (b.yaw !== 0 || b.yawV !== 0) { // guinada amortecida (o piloto corrige)
        b.yawV += (-b.yaw * 40 - b.yawV * 7) * dt; b.yaw += b.yawV * dt;
        if (Math.abs(b.yaw) < 1e-4 && Math.abs(b.yawV) < 1e-3) b.yaw = b.yawV = 0;
      }
    }
    this.checkSessionEnd();
  }

  /**
   * Rivais físicos: cada um decide a faixa (linha, ultrapassagem, espaço para o vizinho), sente o
   * vácuo/ar sujo, a subida/descida e a gravidade, o dano do carro, e anda pela física (AIDriver).
   */
  private stepBots(dt: number): void {
    const running = this.phase === 'racing' || this.phase === 'finished';
    const L = this.track.length; const lapped = true; // distância física na pista: retardatário (uma volta atrás) é carro de verdade para quem vem
    const cars = this.field.cars; const g = this.gravity;
    const startD = this.track.samples[this.track.startIndex].dist;
    for (const b of this.bots) {
      const ai = b.ai; if (!ai) continue;
      const car = b.car; const idx = ai.index;
      const lane = laneChoice(car, cars, ai.line[idx], L, lapped, ai.profile[idx] * ai.traits.margin, dt, ai.laneOpts(this.session.kind === 'race'));
      const v = ai.state.speed;
      const env: Partial<SurfaceEnv> = { extraDrag: 0 };
      // vácuo (menos arrasto atrás de outro carro na reta) e ar sujo (menos aderência colado na curva)
      if (running && lane.gap < SLIP_DIST && v > 25) {
        const f = 1 - lane.gap / SLIP_DIST;
        if (this.path.corner[idx]) env.grip = 1 - 0.07 * f; else env.dragMul = 1 - SLIP_DRAG * f;
      }
      // relevo: gravidade freia na subida e empurra na descida; vale comprime, crista alivia
      const el = this.track.elevAt(car.dist + startD);
      const g3 = gravity3D(el.grade, el.vc, v, g);
      env.extraDrag! += g3.parallel * Math.sign(v || 1);
      env.slopeCos = g3.slopeCos;
      env.compression = g3.compression;
      if (b.airY > 0.04) env.grip = (env.grip ?? 1) * 0.05; // no ar: pneu sem chão
      const D = b.dmg;
      if (this.session.kind === 'race' && running) this.botPitDecision(b, ai, car);
      if (D.any) { ai.dmg = { grip: D.gripMul * D.rearGripMul, down: D.downMul, drag: D.dragMul, steer: D.steerMul, pull: D.steerPull, extraDrag: D.extraDrag, retired: D.retired }; ai.powerMul = D.powerMul; }
      // largada: cada rival solta o carro com o próprio tempo de reação depois de apagarem as luzes
      const go = running && !(this.session.kind === 'race' && this.phase === 'racing' && this.simTime - this.sessionStart < ai.react);
      ai.step(dt, { running: go, attack: Math.abs(car.overtake) > 0.5 && lane.gap < 30, offset: lane.offset, hold: lane.hold, cap: lane.cap, finished: car.finishTime !== null, wet: this.wet, env, gravity: g });
      // distância contínua (posição, voltas, checkpoints)
      let da = ai.along - b.aAlong;
      if (da > L / 2) da -= L; else if (da < -L / 2) da += L;
      b.aAlong = ai.along;
      const prev = car.dist;
      car.dist += da; car.lateral = ai.lateral; car.speed = ai.state.speed;
      this.field.track(car, prev, this.simTime);
      if (ai.pit) this.botPitService(b, ai, dt);
      // raspou/bateu no guard-rail: dano pela energia de esmagamento e faísca
      const vn = ai.tel.wall;
      if (vn > 2) {
        const E = 0.5 * EVO26.vehicle.mass * vn * vn;
        const res = D.hit({ zone: ai.tel.wallSide > 0 ? 'sideL' : 'sideR', energy: E, g: wallG(vn), source: 'wall' });
        if (res.changes.length) this.refreshDamage(b);
        if (vn > 6) ai.assistOff = 1.2;
        const s = ai.state;
        this.sparkAt({ x: s.x + this.path.lx[ai.index] * ai.tel.wallSide * 0.95, z: s.z + this.path.lz[ai.index] * ai.tel.wallSide * 0.95 }, Math.min(150, 10 + E / 300), { x: s.x, z: s.z, heading: 0, vx: 0, vz: 0, w: 0, m: 1, I: 1 });
      }
    }
  }

  /**
   * Estratégia do rival, uma vez por volta ~350 m antes da entrada do box, pela pontuação U_pit
   * (pneu, dano, janela do perfil, undercut, tráfego na volta). Nunca na última volta.
   */
  private botPitDecision(b: BotView, ai: AIDriver, car: FieldCar): void {
    if (ai.pit || car.finishTime !== null || b.dmg.retired) return;
    const s = ai.pitS;
    if (s < PIT.inStart - 420 || s > PIT.inStart - 330) return;
    const L = this.track.length;
    const lapNow = Math.floor(car.dist / L) + 1; // volta em andamento (a parada fecha esta volta)
    if (b.pitCheck === lapNow) return;
    b.pitCheck = lapNow;
    if (lapNow >= this.session.laps) return;
    // U_pit (plano do Victor): 0,9·(100 − pneu%) + 1,2·dano% + 25·janela + 20·undercut − 30·tráfego.
    // Sem reabastecimento, o combustível não entra (só peso). Para se U ≥ 65, asa > 40% ou pneu < 22%.
    const lv = b.dmg.level;
    const tyrePct = 100 * (1 - (ai.tyres?.wearAvg ?? 0));
    const wingLv = Math.max(lv.wingFL, lv.wingFR, lv.nose);
    const dmgPct = 100 * Math.max(wingLv > 0.25 ? wingLv : 0, b.dmg.suspBent); // arranhão na asa não leva ao box
    const target = b.plan.length ? b.plan[0].lap : -9;
    const win = lapNow === target ? 1 : Math.abs(lapNow - target) === 1 ? 0.5 : 0;
    // undercut: carro logo à frente (< 1,5 s) que ainda não parou — parar antes para passar no box
    const gapS = 1.5 * Math.max(30, Math.abs(ai.state.speed));
    const ahead = this.bots.find((o) => o !== b && o.stops <= b.stops && o.car.dist > car.dist && o.car.dist - car.dist < gapS)
      ?? (this.player.dist > car.dist && this.player.dist - car.dist < gapS && this.pitStops <= b.stops ? this.player : null);
    const undercut = b.profile === 'undercut' && b.stops === 0 && ahead ? 1 : b.profile === 'standard' && ahead && win > 0 ? 0.5 : 0;
    // tráfego na volta ao pista: perda do box ≈ 21 s de corrida; 2+ carros perto de onde sai = tráfego
    const loss = 21 * Math.max(40, Math.abs(ai.state.speed) * 0.8);
    const rejoin = car.dist - loss;
    const near = this.bots.filter((o) => o !== b && Math.abs(o.car.dist - rejoin) < 70).length + (Math.abs(this.player.dist - rejoin) < 70 ? 1 : 0);
    const traffic = near >= 2 && b.profile !== 'undercut' ? 1 : 0;
    const U = 0.9 * (100 - tyrePct) + 1.2 * dmgPct + 25 * win + 20 * undercut - 30 * traffic;
    b.lastU = U;
    const wing = wingLv > 0.4 || b.dmg.suspBent > 0.3;
    // pneu: segue o plano da equipe, mas o piloto antecipa se o pneu vai acabar antes da volta marcada
    // (sem plano de parada, só entra se o pneu acabou e ainda faltam 2+ voltas). Undercut: carro colado
    // à frente e a parada planejada é na próxima volta → para agora. Tráfego na saída → estica uma volta
    // se o pneu deixar.
    const wear = ai.tyres?.wearAvg ?? 0;
    const onTyre = Math.max(1, lapNow - b.stintLap);
    const perLap = Math.max(0.12, wear / onTyre);
    const plannedLap = b.plan.length ? b.plan[0].lap : null;
    let why = shouldStopNow({ lapNow, laps: this.session.laps, plannedLap, wear, wearPerLap: perLap });
    if (!why && plannedLap === lapNow + 1 && undercut > 0 && lapNow >= 2) why = 'plan';
    if (why === 'plan' && traffic && wear + perLap < 0.82 && lapNow + 1 < this.session.laps) why = null;
    if (!why && !wing) return;
    b.why = wing ? 'dano' : why === 'plan' ? 'plano' : 'pneu';
    const left = this.session.laps - lapNow;
    const planned = b.plan.length > 0 && Math.abs(b.plan[0].lap - lapNow) <= 1;
    const to: Compound = planned ? b.plan[0].to : this.wet ? 'inter' : left <= 1 ? 'soft' : left <= 2 ? 'mid' : 'hard';
    b.pitTo = to;
    this.say(`rivalbox-${b.code}-${b.stops}`, `${b.code} entrou no box, vai colocar ${compoundLabel(to)}.`, false);
    ai.pit = { box: boxS(b.team), service: 0, served: false, stopped: false };
  }

  /** Parada do rival na baia: troca de pneus (média da equipe + porca presa às vezes) e reparo. */
  private botPitService(b: BotView, ai: AIDriver, dt: number): void {
    const pit = ai.pit!;
    const light = this.track.boxLights[b.team % PIT.teams];
    if (!pit.stopped || pit.served) return;
    if (!b.servicing) {
      b.servicing = true;
      const rep = b.dmg.repairInPit();
      const nose = rep.parts.includes('nose');
      // roteiro real da parada (pitCrew.ts): média da equipe na fase atual, erros e troca de bico
      const plan = rollPitStop(crewFrom(b.pitTime), { nose, susp: Math.max(0, rep.seconds - (nose ? 5.5 : 0)) });
      const t = plan.total;
      this.logStop(b.team, b.code, plan);
      if (rep.parts.length) { b.looks.forEach((l) => { l.reset(); l.apply(b.dmg); }); ai.dmg = { grip: 1, down: 1, drag: 1, steer: 1, pull: 0, extraDrag: 0, retired: false }; }
      const to = b.pitTo ?? b.compound;
      ai.tyres?.refit(to); b.tyres.forEach((k) => k.setCompound(to)); b.compound = to;
      pit.service = t;
      if (light) { light.red.emissiveIntensity = 3; light.green.emissiveIntensity = 0; }
      this.pitBoxes[b.team % PIT.teams]?.begin(to, plan, b, this.tmpV.set(ai.state.x, 0, ai.state.z));
    }
    pit.service -= dt;
    const box = this.pitBoxes[b.team % PIT.teams];
    if (box?.owner === b) box.progress(Math.max(0, pit.service));
    if (pit.service <= 0) {
      if (box?.owner === b) box.release();
      pit.served = true; b.servicing = false; b.stops++; b.stintLap = Math.floor(b.car.dist / this.track.length) + 1;
      if (b.plan.length && b.plan[0].to === b.pitTo) b.plan.shift();
      else if (b.plan.length && Math.abs(b.plan[0].lap - (Math.floor(b.car.dist / this.track.length) + 1)) <= 1) b.plan.shift();
      if (light) { light.red.emissiveIntensity = 0; light.green.emissiveIntensity = 3; setTimeout(() => { light.green.emissiveIntensity = 0; }, 2500); }
    }
  }

  /** Depois da bandeirada: o carro segue a pista devagar sozinho. */
  private autopilot(index: number) {
    const ahead = this.track.samples[(index + 8) % this.n];
    const want = Math.atan2(ahead.pos.x - this.state.x, ahead.pos.z - this.state.z);
    const diff = Math.atan2(Math.sin(want - this.state.heading), Math.cos(want - this.state.heading));
    const fast = this.state.speed > 30;
    return { throttle: fast ? 0 : 0.35, brake: fast ? 0.3 : 0, steering: THREE.MathUtils.clamp(-diff * 3, -1, 1) };
  }

  /**
   * Volante que a curva à frente pede (teclado inteligente, InputController.keyboardSteer): pela
   * curvatura mais forte da pista nos próximos ~0,45 s (cornerSteerNeed). + = direita; 0 na reta.
   */
  private cornerNeed(trackIndex: number): number {
    const n = this.n; const P = this.path;
    const pi = (trackIndex - this.track.startIndex + n) % n;
    const v = Math.abs(this.state.speed);
    const look = Math.max(6, Math.ceil((8 + v * 0.45) / P.step));
    let k = 0;
    for (let j = 0; j <= look; j++) { const c = P.curv[(pi + j) % n]; if (Math.abs(c) > Math.abs(k)) k = c; }
    return cornerSteerNeed(k, v);
  }

  /**
   * Esteira aerodinâmica do carro da frente (mesma linha, até 28 m): na reta o vácuo tira até
   * 18% do arrasto (+12–18 km/h no fim da reta para emparelhar na freada); nas curvas o ar sujo tira até ~7% da
   * aderência quando colado. Os rivais têm o mesmo efeito na IA (field.ts).
   */
  private aeroWake(env: SurfaceEnv): void {
    this.slip = 0;
    if (this.phase !== 'racing' || this.state.speed < 25) return;
    const L = this.track.length; const wrap = true; // vácuo também atrás de retardatário
    let best = Infinity;
    for (const b of this.bots) {
      let dd = b.car.dist - this.player.dist;
      if (wrap) dd -= Math.round(dd / L) * L;
      if (dd < CAR_LEN || dd > SLIP_DIST || Math.abs(b.car.lateral - this.player.lateral) > 1.6) continue;
      best = Math.min(best, dd);
    }
    if (best === Infinity) return;
    const f = 1 - best / SLIP_DIST; this.slip = f;
    const corner = this.track.samples[this.trackIndex].corner;
    if (corner) env.grip *= 1 - 0.07 * f;
    else env.dragMul = (env.dragMul ?? 1) * (1 - SLIP_DRAG * f); // até −18% de C_D: +12–18 km/h no fim da reta
  }

  /**
   * Aerodinâmica ativa (conceito do regulamento 2026): flaps da asa dianteira e traseira abrem
   * em "modo reta" (pé cravado, volante reto, acima de ~180 km/h, fora de curva) cortando ~28%
   * do arrasto e ~40% da pressão; qualquer freada, esterço ou curva fecha na hora ("modo curva"),
   * devolvendo a pressão total que gruda o carro. Fecha mais rápido do que abre (segurança).
   */
  private activeAero(input: { throttle: number; brake: number; steering: number }, env: SurfaceEnv, corner: boolean, dt: number): void {
    const v = this.state.speed;
    const straight = this.phase === 'racing' && v > 50 && input.throttle > 0.9 && input.brake === 0 && Math.abs(input.steering) < 0.18 && !corner && !this.offTrack;
    const target = straight ? 1 : 0;
    const rate = straight ? 2.2 : 7;
    this.aeroOpen += Math.max(-rate * dt, Math.min(rate * dt, target - this.aeroOpen));
    env.dragMul = (1 - 0.28 * this.aeroOpen) * (env.dragMul ?? 1); // mantém o vácuo (aeroWake)
    env.downMul = 1 - 0.4 * this.aeroOpen;
  }

  /** Choque na carroceria: dy (m/s pra cima), rolagem e arfagem (rad/s) na mola da suspensão. */
  private kick(dy: number, roll: number, pitch: number): void {
    this.heaveV += dy; this.kRollV += roll * 30; this.kPitchV += pitch * 30;
  }

  // ------------------------------------------------------------------ batidas (contact.ts / damage.ts)
  /**
   * Contato entre todos os carros (jogador e rivais, e rivais entre si), como corpos rígidos:
   * impulso no ponto de contato com restituição e atrito, roda com roda lançando o carro de trás,
   * dano por peça e faísca no ponto. Fórmulas no documento "Física de batidas, toques, choques e raspadas".
   */
  /**
   * Aplica um impulso por massa (Δv no mundo, m/s) e um Δ de giro (rad/s, + = para a direita)
   * no estado do carro: vira velocidade para a frente, de lado e giro no referencial do carro.
   */
  /**
   * Linha invisível na borda da pista (15/12, pedido do Victor): quando a roda de fora chega na linha
   * branca e o carro ainda vai para fora, a trajetória é dobrada de volta para dentro — o carro corre
   * "no trilho", com as rodas até em cima da zebra, sem perder velocidade. Tem limite: segura até ~2,4 g
   * a mais e some quando a curva é feita bem acima da velocidade dela (13% a 38% acima) ou depois de
   * batida forte. Ou seja, só sai da pista quem força demais: ratada, curva rápida demais, volante cravado.
   * Fica desligada na entrada do box (lado esquerdo), para o carro poder entrar no pit lane.
   */
  private trackGuard(st: VehicleState, index: number, ps: number, dt: number): void {
    this.guardOn = 0;
    if (this.phase === 'grid' || this.phase === 'intro' || this.airY > 0.04 || this.assistOff > 0) return;
    const v = Math.abs(st.speed);
    if (v < 4) return;
    const q = this.track.query(st.x, st.z, index); const sm = q.sample;
    if (q.lateral > 0 && ps > PIT.inStart - 90 && ps < PIT.inStart + 60) return; // faixa de entrada do box
    if (!this.facingTrack(st, sm.tan)) return; // rodado / de lado / de ré: o piloto manobra livre
    const over = this.edgeOver(q.index, v);
    if (over === null) return;
    this.guardOn = trackGuard(st, sm.left, q.lateral, sm.hw, KERB_WIDTH, over, dt, this.wet);
  }

  /** a linha invisível e o limite do volante na borda só valem com o carro no sentido da pista (trackGuard.facingTrack) */
  private facingTrack(st: VehicleState, tan: { x: number; z: number }): boolean {
    return facingTrack(st.heading, st.speed, tan);
  }

  /** velocidade ÷ velocidade da curva neste trecho (a linha invisível cede acima dela); null quando não vale */
  private edgeOver(index: number, v = Math.abs(this.state.speed)): number | null {
    if (this.phase === 'grid' || this.phase === 'intro' || this.airY > 0.04 || this.assistOff > 0) return null;
    const n = this.n; const pi = (index - this.track.startIndex + n) % n;
    let k = 0; for (let j = -3; j <= 3; j++) { const c = this.path.curv[(pi + j + n) % n]; if (Math.abs(c) > Math.abs(k)) k = c; }
    return v / cornerSpeed(k, DEFAULT_LINE);
  }

  private applyImpulse(st: VehicleState, dvx: number, dvz: number, dYaw: number): void {
    const h = st.heading;
    const fwd = dvx * Math.sin(h) + dvz * Math.cos(h);
    const lat = -dvx * Math.cos(h) + dvz * Math.sin(h);
    const was = st.speed;
    st.speed = was >= 0 ? Math.max(0, was + fwd) : was + fwd;
    st.vy = (st.vy ?? 0) + lat;
    st.yawRate = (st.yawRate ?? 0) + dYaw;
  }

  private collideAll(): void {
    const L = this.track.length;
    const wrap = true; // batida com retardatário: mesma pista, voltas diferentes
    const refs: (CarRef | null)[] = [this.playerRef(), ...this.bots.map((b) => this.botRef(b))];
    const dists = [this.player.dist, ...this.bots.map((b) => b.car.dist)];
    const lats = [this.player.lateral, ...this.bots.map((b) => b.car.lateral)];
    for (let i = 0; i < refs.length; i++) {
      for (let j = i + 1; j < refs.length; j++) {
        let dd = dists[j] - dists[i];
        if (wrap) dd -= Math.round(dd / L) * L;
        if (Math.abs(dd) > 6.5 || Math.abs(lats[j] - lats[i]) > 2.6) continue;
        const a = refs[i], b = refs[j];
        if (a && b) this.contactPair(a, b);
      }
    }
  }

  private playerRef(): CarRef {
    const s = this.track.samples[this.trackIndex];
    const h = this.state.heading; const f = forwardOf(h);
    const left = { x: s.left.x, z: s.left.z };
    // velocidade de verdade do carro: frente + deriva (vy, para a direita) + giro (yawRate, + = direita)
    const vy = this.state.vy ?? 0; const rx = -Math.cos(h), rz = Math.sin(h);
    return {
      body: { x: this.state.x, z: this.state.z, heading: h, vx: f.x * this.state.speed + rx * vy, vz: f.z * this.state.speed + rz * vy, w: -(this.state.yawRate ?? 0), m: EVO26.vehicle.mass, I: EVO26.chassis.yawInertia, outline: damagedOutline(this.damage.level.wingFL < 1, this.damage.level.wingFR < 1) },
      fwd: f, left, tan: { x: s.tan.x, z: s.tan.z }, bot: null, dmg: this.damage,
    };
  }

  private botRef(b: BotView): CarRef {
    if (b.ai) {
      const st = b.ai.state; const h = st.heading; const f = forwardOf(h);
      const vy = st.vy ?? 0; const rx = -Math.cos(h), rz = Math.sin(h); const i = b.ai.index;
      return {
        body: { x: st.x, z: st.z, heading: h, vx: f.x * st.speed + rx * vy, vz: f.z * st.speed + rz * vy, w: -(st.yawRate ?? 0), m: EVO26.vehicle.mass, I: EVO26.chassis.yawInertia, outline: damagedOutline(b.dmg.level.wingFL < 1, b.dmg.level.wingFR < 1) },
        fwd: f, left: { x: this.path.lx[i], z: this.path.lz[i] }, tan: { x: this.path.tx[i], z: this.path.tz[i] }, bot: b, dmg: b.dmg,
      };
    }
    const p = this.samplePose(b.car.dist, b.car.lateral);
    const tan = forwardOf(p.heading); const left = leftOf(p.heading);
    return {
      body: { x: p.x, z: p.z, heading: p.heading + b.yaw, vx: tan.x * b.car.speed + left.x * b.knock, vz: tan.z * b.car.speed + left.z * b.knock, w: b.yawV, m: EVO26.vehicle.mass, I: EVO26.chassis.yawInertia, outline: damagedOutline(b.dmg.level.wingFL < 1, b.dmg.level.wingFR < 1) },
      fwd: tan, left, tan, bot: b, dmg: b.dmg,
    };
  }

  /** Devolve ao carro a variação de velocidade (na base frente/lado dele), de guinada e a separação. */
  private pushCar(c: CarRef, dv: Vec2, dw: number, sep: Vec2): void {
    const { fwd, left } = c;
    const det = fwd.x * left.z - fwd.z * left.x;
    let dS: number, dK: number;
    if (Math.abs(det) > 0.35) { dS = (dv.x * left.z - dv.z * left.x) / det; dK = (fwd.x * dv.z - fwd.z * dv.x) / det; }
    else { dS = dot(dv, fwd); dK = dot(dv, left) - dS * dot(fwd, left); }
    const along = dot(sep, c.tan); const side = dot(sep, c.left);
    if (!c.bot) {
      this.applyImpulse(this.state, dv.x, dv.z, -dw); void dS; void dK;
      this.state.x += sep.x; this.state.z += sep.z;
      this.player.dist += along; this.along += along;
    } else if (c.bot.ai) {
      // rival físico: o impulso vira velocidade e giro do carro dele; quem segura depois são os pneus
      const ai = c.bot.ai;
      this.applyImpulse(ai.state, dv.x, dv.z, -dw);
      ai.state.x += sep.x; ai.state.z += sep.z; ai.prev.x += sep.x; ai.prev.z += sep.z;
      if (Math.hypot(dv.x, dv.z) > 1.5 || Math.abs(dw) > 0.3) ai.assistOff = Math.max(ai.assistOff, 1.2);
      void dS; void dK;
    } else {
      const b = c.bot;
      b.car.speed = Math.max(0, b.car.speed + dS); b.knock += dK; b.yawV += dw;
      b.car.dist += along; b.car.lateral += side;
    }
    // mantém o corpo do resolvedor em dia (o mesmo carro pode tocar mais de um)
    c.body.vx += dv.x; c.body.vz += dv.z; c.body.w += dw; c.body.x += sep.x; c.body.z += sep.z;
  }

  private contactPair(a: CarRef, b: CarRef): void {
    // roda com roda tem prioridade: a roda dianteira de um encaixada atrás da traseira do outro
    // (a asa já passou ao lado): o contato é pneu com pneu, na direção do carro da frente
    let c: Contact | null = null; let za: Zone = 'floor', zb: Zone = 'floor';
    const launches: [CarRef, number][] = [];
    for (const [rear, front] of [[a, b], [b, a]] as const) {
      const w = wheelInterlock(rear.body, front.body);
      if (!w || c) continue;
      const fw = forwardOf(front.body.heading);
      const n = rear === a ? fw : { x: -fw.x, z: -fw.z };
      c = { n, p: w.p, depth: Math.min(0.05, w.depth) };
      const zr: Zone = w.side > 0 ? 'frontWheelL' : 'frontWheelR'; const zf: Zone = w.sideB > 0 ? 'rearWheelL' : 'rearWheelR';
      [za, zb] = rear === a ? [zr, zf] : [zf, zr];
      launches.push([rear, w.closing]);
    }
    if (!c) {
      c = carContact(a.body, b.body);
      if (!c) return;
      const la = toLocal(a.body, c.p), lb = toLocal(b.body, c.p);
      za = zoneAt(la.u, la.s); zb = zoneAt(lb.u, lb.s);
    }
    // toque leve de lado (< 2,5 m/s): e = 0,08 e atrito suave, sem efeito pinball (contact.lightTouch)
    const mat = launches.length ? { ...pairMaterial(za, zb), light: false } : lightTouch(a.body, b.body, c, pairMaterial(za, zb));
    let r = collisionImpulse(a.body, b.body, c, mat);
    // asa que quebra só transmite impulso até a energia de ruptura dela (aí solta e o carro segue)
    if (r) {
      let need = Infinity;
      for (const [ref, z] of [[a, za], [b, zb]] as const) {
        if (z !== 'frontWingL' && z !== 'frontWingR') continue;
        const part = z === 'frontWingL' ? 'wingFL' : 'wingFR';
        const [warn, brk] = PART_LIMITS[part];
        need = Math.min(need, warn + (brk - warn) * (1 - ref.dmg.level[part]));
      }
      if (r.crush / 2 > need) r = scaleImpulse(r, Math.sqrt((need * 1.01) / (r.crush / 2)));
    }
    const sep = separation(a.body, b.body, { ...c, depth: c.depth + 0.004 });
    const zero = { x: 0, z: 0 };
    this.pushCar(a, r?.dvA ?? zero, r?.dwA ?? 0, sep.a);
    this.pushCar(b, r?.dvB ?? zero, r?.dwB ?? 0, sep.b);
    const speed = Math.max(Math.hypot(a.body.vx, a.body.vz), Math.hypot(b.body.vx, b.body.vz));
    for (const [rear, closing] of launches) this.launch(rear, closing, speed);
    if (!r) {
      // encostados sem se aproximar: raspam lado a lado (faísca e risco na pintura)
      if (Math.abs(dot({ x: a.body.vx - b.body.vx, z: a.body.vz - b.body.vz }, { x: -c.n.z, z: c.n.x })) > 3) this.sparkAt(c.p, 40, a.body);
      if (!a.bot || !b.bot) this.scrape = Math.max(this.scrape, 0.6);
      return;
    }
    const E = r.crush / 2; // carros de mesma massa: cada um esmaga metade (o resto do atrito vira calor)
    const idA = a.bot ? a.bot.code : 'player', idB = b.bot ? b.bot.code : 'player';
    this.crashEvent(a, za, zb, E, r, Math.hypot(r.dvA.x, r.dvA.z), mat.crush, c.p, 'CAR_TO_CAR_CONTACT', idB);
    this.crashEvent(b, zb, za, E, r, Math.hypot(r.dvB.x, r.dvB.z), mat.crush, c.p, 'CAR_TO_CAR_CONTACT', idA);
    this.sparkAt(c.p, Math.min(220, 8 + E / 250 + Math.abs(r.jt * r.slide) / 400), a.body);
    if (mat.light) this.rubberPuff(c.p); // pneu raspando no outro: fiapo de borracha queimada
  }

  /** Raspão leve roda com roda: duas ou três baforadas curtas de fumaça de borracha no ponto. */
  private rubberPuff(p: Vec2): void {
    const y = this.car.group.position.y + 0.3;
    for (let i = 0; i < 3; i++) {
      this.tmpV.set((Math.random() - 0.5) * 2, 0.4 + Math.random() * 0.6, (Math.random() - 0.5) * 2);
      this.smoke.emit(this.tmp.set(p.x, y, p.z), this.tmpV, 0.5 + Math.random() * 0.4);
    }
  }

  /** Um carro recebeu um impulso: dano por peça, evento de batida (som, tranco) e rádio. */
  private crashEvent(c: CarRef, zone: Zone, other: Zone, E: number, r: ImpulseResult, dv: number, crush: number, p: Vec2, kind: ImpactKind = 'CAR_TO_CAR_CONTACT', source = 'car'): void {
    const pk = peakG(dv, crush);
    const res = c.dmg.hit({ zone, energy: E, otherZone: other, slide: r.slide, jn: r.jn, g: pk, source });
    if (res.changes.length || res.puncture) this.refreshDamage(c.bot);
    const info: CrashInfo = { kind, zone, jn: r.jn, dv, energy: E, peakG: pk, parts: res.changes.map((x) => `${x.part} ${Math.round(x.to * 100)}%`), puncture: res.puncture, t: this.simTime };
    if (c.bot) {
      if (pk > 8) c.bot.car.mistake = Math.max(c.bot.car.mistake, 1 + pk / 20); // tira o pé depois da pancada
      if (this.isNearCam(c.bot)) this.lastCrashAny = info;
      return;
    }
    this.lastCrash = info; this.lastCrashAny = info;
    this.registerImpact(impactFromContact(kind, dv, E, r.jn, pk), Math.min(0.55, dv / 8), p);
    if (res.puncture) this.say('puncture', `Furo no pneu ${CORNER_NAME[res.puncture]}! Box, box.`, true, 10);
    for (const ch of res.changes) {
      if (!ch.broke) continue;
      if (ch.part === 'wingFL' || ch.part === 'wingFR') this.say('fwing', 'Perdemos a asa dianteira. O carro vai sair de frente, cuidado na freada.', true, 10);
      else if (ch.part === 'wingR') this.say('rwing', 'Asa traseira danificada. Traseira solta na tração.', true, 10);
      else if (ch.part.startsWith('susp')) this.say('susp', 'Eixo quebrado! Traz devagar para o box (tecla B), o carro reserva já está pronto.', true, 10);
    }
  }

  private isNearCam(b: BotView): boolean {
    return b.group.visible && b.group.position.distanceToSquared(this.camera.position) < 120 * 120;
  }

  /** Roda com roda: o carro de trás é lançado para cima (contact.tyreLaunch). */
  private launch(c: CarRef, closing: number, speed: number): void {
    const L = tyreLaunch(closing, speed);
    if (L.dvz <= 0) return;
    if (c.bot) { c.bot.airVy = Math.max(c.bot.airVy, L.dvz); c.bot.airY = Math.max(c.bot.airY, 0.001); return; }
    this.airVy = Math.max(this.airVy, L.dvz); this.airY = Math.max(this.airY, 0.001);
    this.airPeak = Math.max(this.airPeak, L.height);
    if (L.flight) this.say('launch', 'Roda com roda! O carro decolou, segura o volante reto.', true, 8);
  }

  /** Chuva de faíscas no ponto de contato (mundo), com a velocidade do carro. */
  private sparkAt(p: Vec2, n: number, body: Body2D): void {
    if (!this.sparks) return;
    const y = this.car.group.position.y;
    for (let i = 0; i < n; i++) {
      this.tmp.set(p.x + (Math.random() - 0.5) * 0.3, y + 0.15 + Math.random() * 0.3, p.z + (Math.random() - 0.5) * 0.3);
      this.tmpV.set(body.vx * (0.4 + Math.random() * 0.3) + (Math.random() - 0.5) * 9, 0.8 + Math.random() * 4, body.vz * (0.4 + Math.random() * 0.3) + (Math.random() - 0.5) * 9);
      this.sparks.emit(this.tmp, this.tmpV, 0.25 + Math.random() * 0.5);
    }
  }

  /** Muro (guard-rail) contra o contorno real do carro do jogador: impulso com massa infinita. */
  private wallHit(next: VehicleState, nq: { lateral: number; sample: { left: { x: number; z: number }; tan: { x: number; z: number }; wallL: number; wallR: number } }): void {
    const s = nq.sample; const left = { x: s.left.x, z: s.left.z };
    // saída do muro: encostado (tocou há menos de 0,35 s) e acelerando devagar, o bico escorrega no
    // guard-rail e o carro gira até ficar paralelo, para o lado em que segue a pista. De bico no
    // muro, sem isso, só dava para sair de ré
    this.wallTouch = Math.max(0, this.wallTouch - this.fixedDt);
    // Só com o bico apontando PARA o muro: apontando para fora (o piloto já esterçou para voltar à
    // pista) a ajuda girava o carro de volta para o muro a cada raspada da traseira e o carro
    // "enganchava" no guard-rail
    const fw = forwardOf(next.heading);
    const intoWall = fw.x * this.wallNx + fw.z * this.wallNz > 0.03;
    if (this.wallTouch > 0 && intoWall && this.throttle > 0.1 && Math.abs(next.speed) < 20) {
      // gira para o sentido da corrida (até 150° de desvio): rodado de bico no muro, antes alinhava
      // de ré na pista quando o bico passava de 90° e o piloto ainda tinha de dar a volta inteira
      const dir = Math.cos(next.heading - this.wallTan) >= -0.87 ? this.wallTan : this.wallTan + Math.PI;
      const diff = Math.atan2(Math.sin(dir - next.heading), Math.cos(dir - next.heading));
      next.heading += Math.sign(diff) * Math.min(Math.abs(diff), 1.4 * this.throttle * this.fixedDt);
    }
    for (const side of [1, -1]) {
      const off = side > 0 ? s.wallL : -s.wallR;
      if (Math.abs(off - nq.lateral) > 3.2) continue;
      const n = { x: left.x * side, z: left.z * side };
      const wp = { x: next.x + left.x * (off - nq.lateral), z: next.z + left.z * (off - nq.lateral) };
      const f = forwardOf(next.heading);
      const vy = next.vy ?? 0; const rgt = { x: -Math.cos(next.heading), z: Math.sin(next.heading) };
      const body: Body2D = { x: next.x, z: next.z, heading: next.heading, vx: f.x * next.speed + rgt.x * vy, vz: f.z * next.speed + rgt.z * vy, w: -(next.yawRate ?? 0), m: EVO26.vehicle.mass, I: EVO26.chassis.yawInertia };
      const c = wallContact(body, n, wp);
      if (!c) continue;
      next.x -= n.x * c.depth; next.z -= n.z * c.depth;
      const tanSpeed = Math.abs(dot({ x: body.vx, z: body.vz }, { x: s.tan.x, z: s.tan.z }));
      if (tanSpeed > 3) { this.scrape = 1; this.sparkAt(c.p, 6, body); }
      const r = wallImpulse(body, c.p, n, 'armco');
      this.wallTouch = 0.35; this.wallTan = Math.atan2(s.tan.x, s.tan.z); this.wallNx = n.x; this.wallNz = n.z;
      if (!r) continue;
      // impulso vira frente, deriva e giro do próprio carro (pneus Pacejka seguram depois); batida
      // forte desliga a assistência de estabilidade por 1,2 s para o carro rodar de verdade
      this.applyImpulse(next, r.dvA.x, r.dvA.z, -r.dwA);
      if (r.closing > 4) this.assistOff = Math.max(this.assistOff, 1.2);
      const loss = Math.hypot(r.dvA.x, r.dvA.z);
      this.kick(0, Math.min(0.05, loss * 0.004) * -side, loss * 0.002);
      if (r.closing > 1.2) {
        const loc = toLocal(body, c.p);
        const zone = zoneAt(loc.u, loc.s);
        const res = this.damage.hit({ zone, energy: r.crush, otherZone: 'sideL', slide: tanSpeed, jn: r.jn, g: r.peakG, source: 'wall' });
        if (res.changes.length || res.puncture) this.refreshDamage(null);
        this.lastCrash = this.lastCrashAny = { kind: 'BARRIER_WALL_HIT', zone, jn: r.jn, dv: loss, energy: r.crush, peakG: r.peakG, parts: res.changes.map((x) => `${x.part} ${Math.round(x.to * 100)}%`), puncture: res.puncture, t: this.simTime };
        this.registerImpact(impactFromContact('BARRIER_WALL_HIT', loss, r.crush, r.jn, r.peakG), Math.min(0.6, loss / 10), c.p);
        this.sparkAt(c.p, Math.min(200, 10 + r.energy / 400), body);
      }
    }
  }

  /** Atualiza o dano visível (peças tortas/soltas, pneus) de um carro; peça solta vira detrito. */
  private refreshDamage(b: BotView | null): void {
    if (!b) {
      this.car.setDamage(this.damage, (p, deb) => this.spawnDebris(deb, this.car.group, { x: Math.sin(this.state.heading) * this.state.speed, z: Math.cos(this.state.heading) * this.state.speed }, p));
      return;
    }
    const looks = b.looks;
    const main = looks[looks.length - 1];
    for (const l of looks) l.apply(b.dmg, l === main ? (p, deb) => this.spawnDebris(deb, b.group, { x: Math.sin(b.group.rotation.y) * b.car.speed, z: Math.cos(b.group.rotation.y) * b.car.speed }, p) : undefined);
  }

  private spawnDebris(deb: THREE.Object3D, car: THREE.Object3D, v: Vec2, part: VisualPart): void {
    if (part.startsWith('wheel')) return; // roda presa pelo cabo de segurança: não sai voando
    car.updateMatrixWorld(true);
    deb.applyMatrix4(car.matrixWorld);
    const up = part.startsWith('mirror') ? 1.5 : 3;
    this.debris.add(deb, new THREE.Vector3(v.x * 0.75 + (Math.random() - 0.5) * 6, up + Math.random() * 3, v.z * 0.75 + (Math.random() - 0.5) * 6), car.position.y);
  }

  /** Detritos e dano dos rivais (vazamento, ritmo) e queda dos carros lançados, a cada passo. */
  private crashStep(dt: number): void {
    this.damage.step(dt);
    this.leakTimer -= dt;
    const refreshLeaks = this.leakTimer <= 0;
    if (refreshLeaks) this.leakTimer = 0.25;
    if (refreshLeaks && Object.values(this.damage.leak).some((x) => x > 0)) this.refreshDamage(null);
    for (const b of this.bots) {
      b.dmg.step(dt);
      if (b.dmg.any) {
        if (!b.ai) b.car.pace = b.basePace * b.dmg.paceMul;
        if (refreshLeaks && Object.values(b.dmg.leak).some((x) => x > 0)) this.refreshDamage(b);
      }
      if (b.airY > 0) {
        b.airVy -= 9.81 * dt; b.airY += b.airVy * dt;
        if (b.airY <= 0) {
          const vy = -b.airVy; b.airY = 0; b.airVy = 0;
          if (vy > 2) { const E = 0.5 * EVO26.vehicle.mass * vy * vy; if (b.dmg.hit({ zone: 'floor', energy: E, g: peakG(vy, 0.08) }).changes.length) this.refreshDamage(b); }
        }
      }
      // rival empurrado contra o guard-rail (rivais físicos: o próprio AIDriver bate no muro)
      if (!b.ai && Math.abs(b.knock) > 1.5) {
        const L = this.track.length; const d = ((b.car.dist % L) + L) % L;
        const sm = this.track.samples[(Math.floor(d / this.step) + this.track.startIndex) % this.n];
        const lim = Math.sign(b.car.lateral) > 0 ? sm.wallL - 1.0 : -(sm.wallR - 1.0);
        if (Math.sign(b.knock) === Math.sign(b.car.lateral) && Math.abs(b.car.lateral) >= Math.abs(lim) - 0.05) {
          const vn = Math.abs(b.knock); const E = 0.5 * EVO26.vehicle.mass * vn * vn * (1 - 0.01);
          const res = b.dmg.hit({ zone: b.car.lateral > 0 ? 'sideL' : 'sideR', energy: E, g: wallG(vn), source: 'wall' });
          if (res.changes.length) this.refreshDamage(b);
          b.car.lateral = lim; b.knock = -0.2 * b.knock; b.car.mistake = Math.max(b.car.mistake, 1.5);
          const p = this.samplePose(b.car.dist, lim + Math.sign(lim) * 0.95);
          this.sparkAt(p, Math.min(150, 10 + E / 300), { x: p.x, z: p.z, heading: 0, vx: 0, vz: 0, w: 0, m: 1, I: 1 });
        }
      }
    }
    // detrito atropelado: chute na peça, faísca, chance de furo
    if (this.debris.count) {
      const f = forwardOf(this.state.heading);
      if (Math.abs(this.state.speed) > 8 && this.debris.runOver(this.state.x, this.state.z, f.x * this.state.speed, f.z * this.state.speed)) {
        const corner = this.steerIn > 0 ? 'FR' : 'FL';
        this.registerImpact(impactEvent('DEBRIS_WING_STRIKE', 3), 0.25);
        if (this.damage.debrisStrike(corner)) { this.refreshDamage(null); this.say('puncture', `Passamos por cima de detrito, furo no pneu ${CORNER_NAME[corner]}!`, true, 10); }
      }
      for (const b of this.bots) {
        if (b.car.speed < 8 || !b.group.visible) continue;
        const p = b.group.position;
        if (this.debris.runOver(p.x, p.z, Math.sin(b.group.rotation.y) * b.car.speed, Math.cos(b.group.rotation.y) * b.car.speed)) {
          if (b.dmg.debrisStrike(Math.random() < 0.5 ? 'FL' : 'FR')) this.refreshDamage(b);
        }
      }
    }
  }

  /** Painel de conferência (só com ?debug): números do último impacto e o dano por peça. */
  private buildCrashHud(): void {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;right:8px;top:200px;z-index:50;font:12px/1.35 monospace;color:#fff;background:rgba(0,0,0,.62);padding:6px 9px;border-radius:4px;pointer-events:none;white-space:pre;max-width:46vw';
    document.body.appendChild(d); this.crashHud = d;
  }

  private updateCrashHud(): void {
    const d = this.crashHud; if (!d) return;
    const c = this.lastCrashAny;
    const dmg = Object.entries(this.damage.level).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join('  ');
    const tyres = (Object.entries(this.damage.pressure) as [Corner, number][]).filter(([, v]) => v < 0.99).map(([k, v]) => `pneu ${k} ${Math.round(v * 100)}%`).join('  ');
    const lines = c ? [
      `IMPACTO ${c.kind}  zona ${c.zone}  (${(this.simTime - c.t).toFixed(1)} s atrás)`,
      `jn ${Math.round(c.jn).toLocaleString('pt-BR')} N·s   Δv ${c.dv.toFixed(1)} m/s   E ${(c.energy / 1000).toFixed(1)} kJ   pico ${c.peakG.toFixed(1)} g`,
      c.parts.length ? `peças: ${c.parts.join('  ')}` : 'peças: sem dano', c.puncture ? `FURO ${c.puncture}` : '',
    ] : ['sem impactos'];
    lines.push(`meu carro: ${dmg || 'inteiro'} ${tyres}`.trim(), `downforce ${Math.round(this.damage.downMul * 100)}%  aderência ${Math.round(this.damage.gripMul * 100)}%${this.airY > 0 ? `  NO AR ${this.airY.toFixed(2)} m` : ''}`);
    d.textContent = lines.filter(Boolean).join('\n');
  }

  /**
   * Batidas montadas para conferência (só com ?debug): coloca o primeiro rival junto do jogador
   * com as velocidades do exemplo. Tipos: traseira, quina, lateral, roda, muro.
   */
  stageCrash(kind: 'traseira' | 'quina' | 'lateral' | 'roda' | 'muro' | 'levou' | 'rivais' | 'saida', botIndex = 0): void {
    const b = this.bots[botIndex]; if (!b) return;
    const v = 55;
    // conserto para a próxima batida montada
    this.damage.reset(); this.car.setDamage(null); b.dmg.reset(); b.looks.forEach((l) => l.reset());
    this.airY = this.airVy = this.airPeak = 0; b.airY = b.airVy = 0; this.lastCrash = this.lastCrashAny = null;
    const setPlayer = (lat: number, speed: number, yaw = 0) => {
      const p = this.samplePose(this.player.dist, lat);
      this.state = { ...this.state, x: p.x, z: p.z, heading: p.heading + yaw, speed, steer: 0, vy: 0, yawRate: 0 };
      this.player.lateral = lat; this.knockLat = 0; this.knockYaw = 0;
      const q = this.track.query(p.x, p.z, this.trackIndex); this.trackIndex = q.index; this.along = this.alongOf(q.index, p.x, p.z);
    };
    const setBot = (gap: number, lat: number, speed: number, knock = 0) => {
      b.car.dist = this.player.dist + gap; b.car.lateral = lat; b.car.speed = speed; b.knock = knock; b.yaw = 0; b.yawV = 0;
      b.pDist = b.car.dist; b.pLat = lat;
      if (b.ai) { b.ai.place(b.car.dist, lat, speed); b.aAlong = b.ai.along; if (knock) { const l = leftOf(b.ai.state.heading); this.applyImpulse(b.ai.state, l.x * knock, l.z * knock, 0); } }
    };
    const lat0 = 0;
    if (kind === 'traseira') { setPlayer(lat0, v + 20); setBot(10, lat0, v); }
    else if (kind === 'quina') { setPlayer(lat0, v + 20); setBot(10, lat0 + 0.6, v); }
    else if (kind === 'levou') { setPlayer(lat0, v); setBot(-14, lat0 + 0.5, v + 20); }
    else if (kind === 'lateral') { setPlayer(lat0, v); this.knockLat = 6; setBot(0.8, lat0 + 2.7, v, -3); } // jogador fecha a porta em cima do rival
    else if (kind === 'roda') { setPlayer(lat0, v + 9); setBot(4.6, lat0 + 1.58, v); } // roda dianteira 1,2 m atrás da traseira do outro
    else if (kind === 'rivais') {
      // dois rivais entre si, à frente do jogador: o de trás acerta a quina traseira do outro
      const o = this.bots[botIndex + 1]; if (!o) return;
      o.dmg.reset(); o.looks.forEach((l) => l.reset()); o.airY = o.airVy = 0;
      setPlayer(lat0, v);
      setBot(20, lat0 - 0.5, v + 25);
      o.car.dist = this.player.dist + 29.5; o.car.lateral = lat0 - 0.5 + 0.7; o.car.speed = v; o.knock = 0; o.yaw = 0; o.yawV = 0; o.pDist = o.car.dist; o.pLat = o.car.lateral; if (o.ai) { o.ai.place(o.car.dist, o.car.lateral, v); o.aAlong = o.ai.along; }
    }
    else if (kind === 'saida') {
      // encostado no muro esquerdo, devagar, para conferir que acelera virando de volta para a pista
      setPlayer(0, 0);
      const s = this.track.samples[this.trackIndex];
      setPlayer(s.wallL - 1.0, 15, 6 * Math.PI / 180);
      setBot(-60, 0, v);
    }
    else if (kind === 'muro') {
      setPlayer(0, 0);
      const s = this.track.samples[this.trackIndex];
      setPlayer(s.wallL - 2.4, 200 / 3.6, 15 * Math.PI / 180);
      setBot(-60, 0, v);
    }
  }

  private checkSessionEnd(): void {
    if (this.resultSent) return;
    const k = this.session.kind;
    // classificação: quando o relógio zera, a volta que já estava em andamento vale (bandeira
    // quadriculada, como na F1): termina a volta e só então a sessão acaba
    if (k === 'quali' && this.finishedAt === null && this.simTime - this.sessionStart >= this.session.duration) {
      const onTrack = this.pitState === 'ON_TRACK' && this.timer.lapStart !== null;
      if (this.qualiFlagLap === null && onTrack) {
        this.qualiFlagLap = this.timer.lap; this.qualiFlagAt = this.simTime;
        this.say('chequered', 'Tempo zerado, bandeira quadriculada. Termina esta volta, ela vale!', true);
      } else if (this.qualiFlagLap === null || this.timer.lap > this.qualiFlagLap || !onTrack || this.simTime - this.qualiFlagAt > 240) {
        this.finishedAt = this.simTime; this.phase = 'finished';
      }
    }
    if (k === 'race' && this.finishedAt === null && this.player.finishTime !== null) {
      this.finishedAt = this.simTime; this.phase = 'finished';
    }
    if (this.finishedAt !== null && this.post === null) { this.post = 'flag'; this.mark('finish', this.finishedAt, 9); }
  }

  private finish(): void {
    if (this.resultSent) return;
    this.resultSent = true;
    const kind = this.session.kind;
    if (kind === 'quali') {
      const order = this.field.qualiOrder();
      const pole = order[0]?.bestLap ?? null;
      this.opts.onFinish({ kind, tyre: this.tyres.compound, rows: order.map((c) => ({ id: c.id, time: c.bestLap, gap: c.bestLap !== null && pole !== null ? c.bestLap - pole : null, laps: c.laps, best: c.bestLap })) });
    } else {
      const order = this.field.order();
      const leader = order[0];
      this.opts.onFinish({
        kind, stops: this.stopLog.slice(), rows: order.map((c) => ({
          id: c.id, time: c.finishTime, gap: c.finishTime !== null ? this.field.gapToLeader(c, leader) : null, laps: c.laps,
          best: c.isPlayer ? this.timer.bestLap : c.bestLap,
        })),
      });
    }
  }

  private updateStartProcedure(dt: number): void {
    if (this.phase === 'racing' || this.phase === 'finished') return;
    this.phaseTime += dt;
    if (this.phase === 'intro' && this.phaseTime >= this.introTime) {
      this.phase = 'grid'; this.phaseTime = 0; this.camInit = false;
      if (this.crew) { this.crew.dispose(); this.crew = null; this.car.setDriverVisible(true); }
      this.say('grid', this.playerPlan ? `Grid pronto. Estratégia: ${this.planText(this.playerPlan)}. Larga limpo nas luzes.` : 'Grid pronto. Embreagem no ponto de mordida, larga limpo nas luzes.', true);
      this.scene.remove(this.mechanics);
      this.car.setCockpit(this.cameraMode === 'cockpit');
      this.engine?.setInterior(this.cameraMode === 'cockpit');
      this.botAudio?.setInterior(this.cameraMode === 'cockpit');
    }
    if (this.phase === 'grid' && this.phaseTime > 1.5) {
      this.phase = 'lights'; this.phaseTime = 0;
      this.lightsOutAt = 5 + 0.4 + Math.random() * 2.2;
    }
    if (this.phase === 'lights') {
      const on = Math.min(5, Math.floor(this.phaseTime) + 1);
      if (on !== this.lightsOn) { this.lightsOn = on; this.setLights(on); }
      if (this.phaseTime >= this.lightsOutAt) {
        this.phase = 'racing'; this.lightsOn = 0; this.setLights(0); this.sessionStart = this.simTime;
        this.fx?.roar(1, 3.5); this.excite = 1;
      }
    }
  }

  /** FOV vertical para um ângulo horizontal fixo (a lente não muda com o formato da tela). */
  private hfov(deg: number): number {
    const a = Math.max(0.5, this.camera.aspect);
    return Math.min(75, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(deg / 2)) / a))); // celular em pé: não vira olho de peixe
  }

  private readonly resize = (): void => {
    const width = Math.max(1, this.mount.clientWidth);
    const height = Math.max(1, this.mount.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.postfx?.setSize(width, height);
  };

  private tower(): TowerRow[] {
    const op = (id: string) => this.session.opponents.find((o) => o.id === id);
    const colorOf = (id: string) => { const l = id === 'player' ? this.opts.look : op(id)?.look; return l ? hudColor(l) : '#888'; };
    const codeOf = (id: string) => (id === 'player' ? this.session.playerCode : op(id)?.code ?? '---');
    if (this.session.kind !== 'race') {
      const order = this.field.qualiOrder();
      const pole = order[0]?.bestLap ?? null;
      return order.map((c) => ({
        id: c.id, code: codeOf(c.id), color: colorOf(c.id), isPlayer: c.isPlayer, best: c.bestLap,
        gap: c.bestLap !== null && pole !== null ? c.bestLap - pole : null, out: c.bestLap === null, finished: false,
      }));
    }
    const order = this.field.order();
    return order.map((c) => {
      const b = c.isPlayer ? null : this.bots.find((x) => x.car === c);
      return {
        id: c.id, code: codeOf(c.id), color: colorOf(c.id), isPlayer: c.isPlayer, best: c.bestLap,
        gap: this.field.gapToLeader(c, order[0]), out: false, finished: c.finishTime !== null,
        tyre: c.isPlayer ? this.tyres.compound : b?.compound, stops: c.isPlayer ? this.pitStops : b?.stops ?? 0,
        inPit: c.isPlayer ? !!this.pitPilot?.pit : !!b?.ai?.pit,
      };
    });
  }

  /** Arfagem (squat na largada, mergulho na freada), rolagem nas curvas e temperatura dos freios. */
  private updateDynamics(dt: number): void {
    if (this.paused || dt <= 0) return;
    const s = this.state;
    const accel = (s.speed - this.prevSpeed) / dt;
    let dh = s.heading - this.prevHeading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const lat = (dh / dt) * s.speed;
    this.prevSpeed = s.speed; this.prevHeading = s.heading;
    // balanço orgânico (doc EVO-26, Bloco 2): mola + amortecedor de 2,6 Hz / ζ 1,0 no chassi.
    // roll ∝ G lateral, com a barra estabilizadora endurecendo em alta (metade do roll a 300 km/h);
    // pitch: mergulho progressivo do bico na frenagem (−1,4° a ~5 g, 340 → 85 km/h) e leve
    // levantada na arrancada. Só o carro balança: a câmera não gira o horizonte.
    const vAbs = Math.abs(s.speed);
    const arb = 1 - 0.45 * THREE.MathUtils.smoothstep(vAbs, 40, 85);
    // carro pesado (pedido do Victor, 13/12): monoposto real rola ~0,5–1° a 5 g. Antes 2,3° com
    // ζ 0,7 e o tecla-solta-tecla do volante fazia o carro gingar como se fosse leve. Agora rola
    // pouco e o amortecimento é crítico (ζ 1: assenta sem voltar)
    const rollT = THREE.MathUtils.clamp(lat * 0.0003 * arb, -0.016, 0.016);
    // freada (13/12, Victor): o bico deita e a traseira sobe já a partir de ~3 g e fica assim até o fim
    // da freada (antes só chegava a 1,4° no começo, a 6 g, e caía para 0,5° no meio da freada)
    const pitchT = THREE.MathUtils.clamp(-accel * 0.0009, -0.008, 1.6 * Math.PI / 180);
    const wB = 2 * Math.PI * 2.6, zB = 1.0;
    // integra em passos de ≤ 1/240 s: com o quadro lento (dt grande) o Euler explícito explodia e o
    // carro "capotava" sem parar na tela (rolagem/arfagem → ±∞), principalmente na saída do box
    const nSub = Math.min(60, Math.max(1, Math.ceil(dt * 240))), h = dt / nSub;
    for (let i = 0; i < nSub; i++) {
      this.rollV += (-wB * wB * (this.roll - rollT) - 2 * zB * wB * this.rollV) * h; this.roll += this.rollV * h;
      this.pitchV += (-wB * wB * (this.pitch - pitchT) - 2 * zB * wB * this.pitchV) * h; this.pitch += this.pitchV * h;
    }
    if (!Number.isFinite(this.roll) || !Number.isFinite(this.pitch)) { this.roll = this.pitch = this.rollV = this.pitchV = 0; }
    this.roll = THREE.MathUtils.clamp(this.roll, -0.06, 0.06); this.pitch = THREE.MathUtils.clamp(this.pitch, -0.06, 0.06);
    this.car.setDriverLoad(lat / 9.81, accel / 9.81);
    // freios e pneus em °C (Etapa 5): o brilho dos discos e o aviso do rádio vêm da temperatura real
    this.thermal.step(dt, { speed: s.speed, brakeDecel: this.braking ? Math.max(0, -accel) : 0, driveAccel: Math.max(0, accel), latAcc: lat, slip: s.slip ?? 0 });
    this.brakeHeat = this.thermal.glow;
    // suspensão: mola + amortecedor da carroceria (~3 Hz, amortecimento 0,35) excitada pela zebra
    const v = Math.abs(s.speed);
    if (this.onKerb && v > 3) {
      // a zebra tem degraus a cada ~0,9 m: cada degrau é uma pancada no lado de dentro
      this.kerbPhase += THREE.MathUtils.clamp(v / 0.9, 18, 28) * dt; // pulsos de 18–28 Hz
      if (this.kerbPhase >= 1) {
        this.kerbPhase -= Math.floor(this.kerbPhase);
        const a = Math.min(1, v / 50);
        this.kerbBump = 0.5 + 0.5 * a; this.kerbBumpSign = -this.kerbBumpSign;
        hapticPulse(0.35 + 0.65 * a);
        this.heaveV += (0.08 + Math.random() * 0.06) * a;
        this.kRollV += this.kerbSide * (0.2 + Math.random() * 0.12) * a;
        this.kPitchV += (Math.random() - 0.5) * 0.25 * a;
      }
    }
    if (this.onGravel && v > 2) { // pedras: trepidação contínua
      const a = Math.min(1, v / 30) * dt * 60;
      if (Math.random() < 0.3) hapticPulse(0.25 * Math.min(1, v / 30));
      this.heaveV += (Math.random() - 0.4) * 0.05 * a; this.kRollV += (Math.random() - 0.5) * 0.2 * a; this.kPitchV += (Math.random() - 0.5) * 0.12 * a;
    }
    const spring = (x: number, xv: number, w: number, z: number, target = 0): [number, number] => {
      const n = Math.min(60, Math.max(1, Math.ceil(dt * 240))), h = dt / n; // passos curtos: estável com quadro lento
      for (let i = 0; i < n; i++) { xv += (-w * w * (x - target) - 2 * z * w * xv) * h; x += xv * h; }
      if (!Number.isFinite(x) || !Number.isFinite(xv)) return [target, 0];
      return [x, xv];
    };
    const W = 2 * Math.PI * 3;
    [this.heave, this.heaveV] = spring(this.heave, this.heaveV, W, 0.35);
    [this.kRoll, this.kRollV] = spring(this.kRoll, this.kRollV, W * 1.2, 0.4, this.onKerb ? this.kerbSide * 0.012 : 0); // lado em cima da zebra fica mais alto
    [this.kPitch, this.kPitchV] = spring(this.kPitch, this.kPitchV, W, 0.45);
    this.heave = THREE.MathUtils.clamp(this.heave, -0.03, 0.06);
    this.kRoll = THREE.MathUtils.clamp(this.kRoll, -0.05, 0.05);
    this.kPitch = THREE.MathUtils.clamp(this.kPitch, -0.04, 0.04);
    if (this.onKerb && !this.kerbWas && s.speed > 20) this.kerbHits++;
    this.kerbWas = this.onKerb;
  }

  private emitBurst(_pool: unknown, rate: number, dt: number, at: (i: number) => void): void {
    const n = Math.floor(rate * dt + Math.random());
    for (let i = 0; i < n; i++) at(i);
  }

  /**
   * Roda travada ou patinando (tyres.ts): fumaça branca saindo do contato do pneu, mais densa quanto
   * mais rápido a borracha arrasta, e marca preta no asfalto. Na chuva não sai fumaça nem marca.
   */
  private tyreSmokeAndMarks(dt: number, forward: THREE.Vector3): void {
    if (!this.wheelObjs.length) {
      for (const k of ['FL', 'FR', 'RL', 'RR']) { const o = this.car.group.getObjectByName('Tyre_' + k); if (o) this.wheelObjs.push(o); }
      if (this.wheelObjs.length !== 4) { this.wheelObjs = []; return; }
    }
    const tw = this.tyres.wheels; const v = Math.abs(this.state.speed);
    const ground = this.car.group.position.y;
    tw.forEach((w, i) => {
      const o = this.wheelObjs[i];
      o.getWorldPosition(this.tmp); this.tmp.y = ground + 0.012;
      const slideV = Math.abs(Math.abs(w.omega) * 0.355 - v);
      const active = (w.locked || w.spinning) && slideV > 1.5 && !this.paused && !this.wet && !this.offTrack;
      this.skid?.add(i, this.tmp, forward, i < 2 ? 0.3 : 0.34, active ? Math.min(1, slideV / 25) : 0);
      if (!active) return;
      const rate = Math.min(90, 10 + slideV * 2.2) * (w.spinning && v < 3 ? 1.6 : 1);
      this.emitBurst(this.smoke, rate, dt, () => {
        const p = this.tmp2.copy(this.tmp); p.y += 0.06; p.x += (Math.random() - 0.5) * 0.25; p.z += (Math.random() - 0.5) * 0.25;
        this.tmpV.set((Math.random() - 0.5) * 1.6, 0.4 + Math.random() * 0.9, (Math.random() - 0.5) * 1.6).addScaledVector(forward, this.state.speed * 0.25);
        this.smoke.emit(p, this.tmpV, 1.0 + Math.random() * 1.4);
      });
    });
  }

  /** Faíscas, fumaça, spray, chuva, torcida e sons de zebra/raspão/batida. */
  private updateEffects(dt: number, forward: THREE.Vector3): void {
    const s = this.state; const speed = Math.abs(s.speed);
    const car = this.car.group;
    const local = (x: number, y: number, z: number) => car.localToWorld(this.tmp.set(x, y, z));
    // faíscas de titânio do assoalho: zebra, freada forte com compressão, ondulações em alta
    let sparkRate = 0;
    if (this.onKerb && speed > 22) sparkRate += 260;
    if (this.braking && speed > 55) sparkRate += 70;
    // prancha raspando: altura do assoalho pela compressão do downforce + ondulações (contact.plankScrape),
    // faísca proporcional à potência de atrito μ·N·v; na freada o bico mergulha e encosta mais
    const bump = 0.004 * (0.5 + 0.5 * Math.sin(this.simTime * 3.1)) + 0.003 * Math.max(0, Math.sin(this.simTime * 7.3 + 1)) + (this.braking && speed > 40 ? 0.004 : 0);
    const plank = plankScrape(speed, bump, EVO26.vehicle.downforceK * this.damage.downMul);
    sparkRate += plank.sparksPerSec;
    // fundo de depressão em alta (Eau Rouge / S do Senna): compressão máxima, o assoalho bate no asfalto
    if (this.vComp > 0.45 && speed > 55) sparkRate += 520 * Math.min(1, (this.vComp - 0.45) / 0.6);
    this.emitBurst(this.sparks, sparkRate, dt, () => {
      const f = socket('Socket_Skid_Sparks_Floor', this.tmp2);
      const p = local(f.x + (Math.random() - 0.5) * 0.9, f.y, f.z - 1.2 - Math.random() * 0.6); // blocos do assoalho, atrás do socket central
      this.tmpV.copy(forward).multiplyScalar(s.speed * (0.45 + Math.random() * 0.25));
      this.tmpV.x += (Math.random() - 0.5) * 6; this.tmpV.z += (Math.random() - 0.5) * 6; this.tmpV.y = 0.6 + Math.random() * 2.6;
      this.sparks.emit(p, this.tmpV, 0.25 + Math.random() * 0.4);
    });
    // fumaça de pneu: largada (patinagem leve) e travadas
    const launch = this.phase === 'racing' && this.simTime - this.sessionStart < 1.6 && this.throttle > 0.5 && this.session.kind === 'race';
    const smokeRate = (launch ? 18 : 0) + (this.impactQueued > 0 ? 80 : 0) + (this.onGravel && speed > 4 ? 40 + speed * 2 : 0);
    this.tyreSmokeAndMarks(dt, forward);
    this.emitBurst(this.smoke, smokeRate, dt, () => {
      const p = local((Math.random() < 0.5 ? 1 : -1) * 0.78, 0.25, -1.7);
      this.tmpV.set((Math.random() - 0.5) * 1.5, 0.3 + Math.random() * 0.8, (Math.random() - 0.5) * 1.5).addScaledVector(forward, s.speed * 0.2);
      this.smoke.emit(p, this.tmpV, 1.2 + Math.random() * 1.2);
    });
    // batida: chuva de faíscas + estilhaços, som e rádio
    if (this.impactQueued > 0) {
      const a = Math.min(1, this.impactQueued);
      const at = this.impactAt; this.impactAt = null;
      for (let i = 0; i < (at ? 12 : 40 * a + 10); i++) { // no ponto de contato a faísca já saiu (sparkAt); aqui só estilhaços
        const p = at ? this.tmp.set(at.x + (Math.random() - 0.5) * 0.4, car.position.y + 0.2 + Math.random() * 0.3, at.z + (Math.random() - 0.5) * 0.4) : local((Math.random() - 0.5) * 1.6, 0.2 + Math.random() * 0.4, 1.5 + Math.random() * 0.8);
        this.tmpV.set((Math.random() - 0.5) * 10, 1 + Math.random() * 5, (Math.random() - 0.5) * 10).addScaledVector(forward, s.speed * 0.5);
        this.sparks.emit(p, this.tmpV, 0.3 + Math.random() * 0.5);
      }
      this.fx?.impact(a, this.impactKind);
      // câmera estável: tranco só a partir de 8 g de pico (batida de verdade), proporcional ao pico
      const g = this.lastImpact?.peakG ?? 0;
      if (g >= 8) this.camShake = Math.max(this.camShake, THREE.MathUtils.clamp(0.25 + (g - 8) / 30, 0.25, 1));
      hapticImpact(a);
      if (a > 0.35) this.say('contact', 'Contato reportado. Verifica a sensação da asa dianteira e do assoalho.', true, 20);
      this.impactQueued = 0;
    }
    if (this.scrape > 0.4 && speed > 8) {
      hapticPulse(0.4); // raspando no muro
      this.emitBurst(this.sparks, 300, dt, () => {
        const p = local((Math.random() < 0.5 ? 1 : -1) * 1.0, 0.15, (Math.random() - 0.5) * 3);
        this.tmpV.copy(forward).multiplyScalar(s.speed * 0.6); this.tmpV.y = 1 + Math.random() * 2;
        this.sparks.emit(p, this.tmpV, 0.3);
      });
    }
    // spray de água: "rabo de galo" atrás do jogador e dos rivais perto da câmera
    const cam = this.camera.position;
    if (this.spray) {
      const sprayFrom = (g: THREE.Object3D, v: number, fw: THREE.Vector3) => {
        if (v < 12) return;
        this.emitBurst(this.spray!, v * 5, dt, () => {
          const p = g.localToWorld(socket(Math.random() < 0.5 ? 'Socket_Spray_RearLeft_405mm' : 'Socket_Spray_RearRight_405mm', this.tmp));
          p.y += 0.05;
          this.tmpV.copy(fw).multiplyScalar(v * (0.35 + Math.random() * 0.2));
          this.tmpV.x += (Math.random() - 0.5) * 3; this.tmpV.z += (Math.random() - 0.5) * 3; this.tmpV.y = 1.5 + Math.random() * 3.5;
          this.spray!.emit(p, this.tmpV, 0.8 + Math.random() * 0.7);
        });
      };
      sprayFrom(car, s.speed, forward);
      for (const b of this.bots) {
        if (!b.group.visible || b.group.position.distanceToSquared(cam) > 160 * 160) continue;
        b.group.updateMatrixWorld();
        sprayFrom(b.group, b.car.speed, this.tmpV.clone().set(Math.sin(b.group.rotation.y), 0, Math.cos(b.group.rotation.y)));
      }
      this.spray.update(dt);
      this.rain!.update(dt, cam);
    } else {
      // faíscas dos rivais em alta velocidade (assoalho raspando nas ondulações)
      for (const b of this.bots) {
        if (b.car.speed < 40 || !b.group.visible || b.group.position.distanceToSquared(cam) > 120 * 120) continue;
        const bp = plankScrape(b.car.speed, 0.004 * (0.5 + 0.5 * Math.sin(this.simTime * 2.3 + b.car.dist)) + 0.003 * Math.max(0, Math.sin(this.simTime * 6.1 + b.car.dist * 0.7)), EVO26.vehicle.downforceK * b.dmg.downMul);
        if (bp.sparksPerSec <= 0) continue;
        b.group.updateMatrixWorld();
        const fw = new THREE.Vector3(Math.sin(b.group.rotation.y), 0, Math.cos(b.group.rotation.y));
        this.emitBurst(this.sparks, bp.sparksPerSec * 0.6, dt, () => {
          const p = b.group.localToWorld(this.tmp.set((Math.random() - 0.5) * 0.9, 0.03, -1.3));
          this.tmpV.copy(fw).multiplyScalar(b.car.speed * 0.5); this.tmpV.y = 0.5 + Math.random() * 2;
          this.sparks.emit(p, this.tmpV, 0.3 + Math.random() * 0.3);
        });
      }
    }
    this.sparks.update(dt); this.smoke.update(dt);
    this.debris.update(dt);
    this.leaves?.update(dt, cam, this.simTime);
    this.updateHeli(dt);
    this.birds?.update(dt, this.simTime);

    // torcida: proximidade da arquibancada e explosão na passagem do #26
    let best = 1e9, bestI = -1;
    this.track.standPoints.forEach((p, i) => { const d = Math.hypot(p.x - s.x, p.z - s.z); if (d < best) { best = d; bestI = i; } });
    let crowd = THREE.MathUtils.clamp(1 - (best - 20) / 180, 0, 1);
    // lado da arquibancada em relação ao carro (para a torcida vir do lado certo)
    let crowdPan = 0;
    if (bestI >= 0) {
      const sp = this.track.standPoints[bestI]; const d = Math.max(1, best);
      crowdPan = THREE.MathUtils.clamp(-(((sp.x - s.x) / d) * Math.cos(s.heading) - ((sp.z - s.z) / d) * Math.sin(s.heading)) * 0.8, -0.8, 0.8);
    }
    // estádio de futebol (Metrópole Aurora): barulho do jogo alto ao passar e grito de gol
    const ar = this.scenery?.arenaSound;
    if (ar) {
      const d = Math.hypot(ar.x - s.x, ar.z - s.z); const near = THREE.MathUtils.clamp(1 - (d - 140) / 520, 0, 1);
      if (near > crowd) {
        crowd = near;
        crowdPan = THREE.MathUtils.clamp(-(((ar.x - s.x) / Math.max(1, d)) * Math.cos(s.heading) - ((ar.z - s.z) / Math.max(1, d)) * Math.sin(s.heading)) * 0.8, -0.8, 0.8);
      }
      if (ar.goals !== this.arenaGoals) { if (this.arenaGoals >= 0 && d < 900) this.fx?.goal(0.35 + 0.65 * near); this.arenaGoals = ar.goals; }
    }
    if (best < 50 && speed > 40 && bestI !== this.lastStand && this.phase === 'racing') {
      this.lastStand = bestI; this.fx?.roar(0.45 + 0.4 * crowd, 1.8); this.excite = Math.max(this.excite, 0.7);
    }
    if (best > 120) this.lastStand = -1;
    // torcida grita também quando os rivais passam (mais alto quanto mais perto de você)
    if (this.phase === 'racing') {
      this.standCool.length = this.track.standPoints.length;
      this.track.standPoints.forEach((sp, i) => {
        if ((this.standCool[i] ?? 0) > this.simTime) return;
        const dp = Math.hypot(sp.x - s.x, sp.z - s.z);
        if (dp > 320) return;
        for (const b of this.bots) {
          const pos = b.group.position;
          if (b.car.speed > 35 && Math.hypot(pos.x - sp.x, pos.z - sp.z) < 30) {
            this.fx?.roar(Math.max(0.15, 0.7 * (1 - dp / 320)), 1.6);
            this.excite = Math.max(this.excite, 0.5 * (1 - dp / 320));
            this.standCool[i] = this.simTime + 3.5;
            break;
          }
        }
      });
    }
    if (this.phase === 'finished' && this.lastPhase !== 'finished') {
      this.fx?.roar(1, 5); this.excite = 1;
      this.say('flag', this.session.kind === 'race' ? 'Bandeirada! Ótimo trabalho, traz o carro pra volta de desaceleração.' : 'Fim da sessão. Bom trabalho.', true);
    }
    this.lastPhase = this.phase;
    this.excite = Math.max(this.phase === 'lights' ? 0.4 : 0, this.excite - dt * 0.35);
    this.track.update(this.simTime, this.excite);
    this.scenery?.update(this.simTime);
    this.fx?.update({ crowd, crowdPan, cockpit: this.cameraMode === 'cockpit', kerb: this.onKerb ? 1 : 0, speed, scrape: speed > 5 ? this.scrape : 0, wet: this.wet, heli: this.heli ? this.heli.group.position.distanceTo(this.camera.position) : 9999 });
    this.scrape = Math.max(0, this.scrape - dt * 6);
  }

  /**
   * Helicóptero de TV: alterna entre ponta, meio e fundo do pelotão a cada ~18 s e corre para
   * qualquer disputa (dois carros colados) para mostrar a ultrapassagem.
   */
  private heliTarget: { group: THREE.Object3D; car: FieldCar } | null = null;
  private heliHold = 0;
  private heliCheck = 0;
  private updateHeli(dt: number): void {
    if (!this.heli) return;
    if (this.bots.length === 0 || this.phase === 'intro') { this.heli.update(this.simTime); return; }
    this.heliHold -= dt; this.heliCheck -= dt;
    if (this.heliCheck <= 0) {
      this.heliCheck = 0.5;
      const all = [{ group: this.car.group as THREE.Object3D, car: this.player }, ...this.bots.map((b) => ({ group: b.group as THREE.Object3D, car: b.car }))]
        .sort((a, b) => b.car.dist - a.car.dist);
      // disputa: carro de trás a menos de 12 m do da frente, ao lado ou chegando
      let duel: typeof all[number] | null = null;
      for (let i = 1; i < all.length && !duel; i++) {
        const gap = all[i - 1].car.dist - all[i].car.dist;
        if (gap > 0 && gap < 12 && all[i].car.speed > 25) duel = all[i];
      }
      if (duel && duel !== this.heliTarget && (this.heliHold <= 0 || !this.heliTarget)) { this.heliTarget = duel; this.heliHold = 7; }
      else if (this.heliHold <= 0) {
        const seg = Math.floor(this.simTime / 18) % 3; // 0 ponta, 1 meio, 2 fundo
        this.heliTarget = all[seg === 0 ? 0 : seg === 1 ? Math.floor(all.length / 2) : all.length - 1];
        this.heliHold = 4;
      }
    }
    const t = this.heliTarget;
    if (!t) { this.heli.update(this.simTime); return; }
    this.heli.follow(t.group.position, t.group.rotation.y, dt, this.simTime);
  }

  /** Desenha um rival físico na posição/direção da física (interpolada entre passos). */
  private placeBotPhys(b: BotView, ai: AIDriver, alpha: number, frameDt: number, camPos: THREE.Vector3): void {
    const s = ai.state, pv = ai.prev;
    const jump = Math.abs(s.x - pv.x) + Math.abs(s.z - pv.z) > 8;
    const x = jump ? s.x : pv.x + (s.x - pv.x) * alpha;
    const z = jump ? s.z : pv.z + (s.z - pv.z) * alpha;
    let dh = s.heading - pv.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const h = jump ? s.heading : pv.heading + dh * alpha;
    const be = this.track.elevAt(b.car.dist + this.track.samples[this.track.startIndex].dist);
    const bv = Math.abs(s.speed);
    const bDefl = 0.0067 + (0.0052 * bv * bv * 200) / 330000;
    const bWear = ai.tyres?.wearAvg ?? 0;
    for (const t of b.tyres) { t.spin(0, this.paused ? 0 : (bv / 0.357) * frameDt); t.setState(0, bDefl, bWear, 0, 0); }
    const pb = this.pitBoxes[b.team % PIT.teams];
    const lifted = pb?.owner === b ? pb.lift : 0;
    for (const t of b.tyres) t.setHiddenWheels(pb?.owner === b ? pb.wheelsOff : NO_WHEELS_OFF);
    b.group.position.set(x, be.y - bDefl + b.airY + lifted, z);
    // arfagem na freada/aceleração e rolagem na curva (transferência de carga), pequenas como num fórmula
    const ax = (ai.tel.throttle - ai.tel.brake * 3) * 0.004;
    const roll = THREE.MathUtils.clamp(-(s.yawRate ?? 0) * s.speed * 0.0009, -0.03, 0.03);
    b.group.rotation.set(-Math.atan(be.grade) - ax, h, roll);
    const d2 = (x - camPos.x) ** 2 + (z - camPos.z) ** 2;
    const far = (this.mobile ? [420, 330, 260, 200] : [900, 600, 420, 300])[this.detailCut];
    b.group.visible = d2 < far * far;
    const nearG = b.group.userData.near as THREE.Group | null;
    if (nearG) { const close = d2 < 60 * 60; nearG.visible = close; (b.group.userData.far as THREE.Group).visible = !close; }
    const shD = [70, 45, 30, 0][this.detailCut];
    const sh = b.shadow && d2 < shD * shD;
    if (sh !== b.group.userData.sh) { b.group.userData.sh = sh; b.group.traverse((o) => { if (o instanceof THREE.Mesh && o.userData.shadowProxy) o.castShadow = sh; }); }
    b.label.visible = d2 < 140 * 140 && d2 > 16;
  }

  /** Fração da volta atual já andada (0 na linha de largada). */
  private lapFrac(): number { const L = this.track.length; return (((this.along - this.track.samples[this.track.startIndex].dist) % L) + L) % L / L; }

  /** Metros da linha de largada até o carro do jogador (negativo = antes da linha). */
  private playerPitS(): number { return pitRel(this.along - this.track.samples[this.track.startIndex].dist, this.track.length); }

  private pitFov = 50;
  private pitCamOn = false;
  private pitCamK = false;
  private setPitCam(on: boolean): void {
    this.pitCamOn = on; this.pitCamK = false; this.camInit = false;
    const cockpit = this.cameraMode === 'cockpit' && !on;
    this.car.setCockpit(cockpit); this.engine?.setInterior(cockpit); this.botAudio?.setInterior(cockpit);
  }
  /**
   * Câmeras do pit stop: na entrada e na baia, câmera alta do lado das garagens (~35° de cima) que
   * acompanha o carro pela fast lane; depois do serviço, câmera larga do lado da pista mostrando a
   * saída, a blend line e quem vem pela reta. No handoff volta para a câmera escolhida.
   */
  private pitCamFov(frameDt: number): number | null {
    const pit = this.pitPilot?.pit;
    const ps = this.playerPitS();
    // classificação: depois de sair da baia a câmera volta a ser a do jogador (cockpit/perseguição)
    const quOut = this.session.kind === 'quali' && ps > boxS((this.session.playerTeam ?? 0) % PIT.teams) + 10;
    if (!pit || quOut || ps < PIT.inStart + 30 || ps > PIT.blendEnd) { if (this.pitCamOn) this.setPitCam(false); return null; }
    if (!this.pitCamOn) this.setPitCam(true);
    const q0 = this.track.samples[this.track.startIndex];
    const at = (sv: number, d: number, y: number) => this.tmpV.copy(q0.pos).addScaledVector(q0.tan, sv).addScaledVector(q0.left, d).setY(q0.pos.y + y);
    const car = this.car.group.position;
    let pos: THREE.Vector3; let look: THREE.Vector3;
    const sb = boxS((this.session.playerTeam ?? 0) % PIT.teams);
    if ((!pit.served && (pit.stopped || ps > sb - 28)) || (this.session.kind === 'quali' && ps < sb + 10)) {
      // chegada e parada: câmera baixa do lado da fast lane, de frente-quarto — equipe, macacos e garagem ao fundo
      pos = at(sb + 6.2, PIT.lane - 0.8, 1.75).clone();
      look = at(sb - 0.6, PIT.box + 0.6, 0.55).clone();
      if (!pit.stopped || pit.served) look.lerp(car, 0.45);
      this.pitFov = 52;
    } else if (!pit.served) {
      pos = at(ps - 15, PIT.wall + 1.5, 7.5).clone(); look = car.clone(); this.pitFov = 50; // alto, sobre o muro dos boxes (~35° de cima)
    } else {
      pos = at(ps - 16, PIT.wall - 7, 3.4).clone(); look = at(ps + 34, PIT.edge + 2, 0.5).clone(); this.pitFov = this.hfov(92);
    }
    const k = this.pitCamK ? 1 - Math.exp(-frameDt * 3) : 1;
    this.pitCamK = true;
    this.camera.position.lerp(pos, k);
    this.camera.lookAt(look);
    return this.pitFov;
  }

  /** Compostos que podem ir no box (chuva: intermediário e de chuva). */
  pitOptions(): Compound[] { return this.wet ? ['inter', 'wet'] : ['soft', 'mid', 'hard']; }

  /** Estratégia de um rival na largada, pela posição no grid (classificação) e pelo estilo da equipe. */
  private botStrategy(id: string, team: number): TyrePlan {
    const grid = this.session.grid;
    const pos = Math.max(0, grid.indexOf(id));
    const p = choosePlan(this.session.laps, pos, Math.max(2, grid.length), teamStyle(team, Math.random), Math.random, this.stratTaken);
    this.stratTaken.set(planKey(p), (this.stratTaken.get(planKey(p)) ?? 0) + 1);
    return p;
  }

  /** Plano do engenheiro para o jogador, com o pneu que ele escolheu para largar. */
  private makePlayerPlan(): void {
    if (this.session.kind !== 'race' || this.wet) return;
    const c = this.tyres.compound;
    if (c !== 'soft' && c !== 'mid' && c !== 'hard') return;
    const grid = this.session.grid;
    const pos = Math.max(0, grid.indexOf('player'));
    this.playerPlan = choosePlan(this.session.laps, pos, Math.max(2, grid.length), { aggression: 0.5, gamble: 0.5 }, Math.random, new Map(), c);
  }

  /** Texto da estratégia para o rádio. */
  private planText(p: TyrePlan): string {
    return p.stop ? `largamos de ${compoundLabel(p.start)} e paramos no fim da volta ${p.stop.lap} para o ${compoundLabel(p.stop.to)}` : `largamos de ${compoundLabel(p.start)} e vamos tentar sem parar, cuidando do pneu`;
  }

  /** Sugestão do engenheiro: o pneu do plano, ou o que aguenta as voltas que faltam. Nada é obrigatório. */
  private pitSuggestion(): Compound {
    if (this.wet) return 'inter';
    if (this.session.kind === 'quali') return 'soft'; // volta rápida: macio novo
    const lap = this.player.laps + 1;
    const st = this.playerPlan?.stop;
    if (st && this.pitStops === 0 && Math.abs(st.lap - lap) <= 1) return st.to;
    const left = this.session.laps - this.player.laps - 1;
    return left <= 1 ? 'soft' : left <= 2 ? 'mid' : 'hard';
  }

  /** Engenheiro sobre o pneu: volta da parada do plano, pneu caindo, pneu no fim. */
  private tyreCalls(): void {
    if (this.wet || this.pitReq || this.pitPilot?.pit) return;
    const lap = this.player.laps + 1, laps = this.session.laps;
    if (lap >= laps) return;
    const wear = this.tyres.wearAvg;
    const onTyre = Math.max(0.3, lap - this.playerStintLap - 1 + this.lapFrac());
    const perLap = Math.max(0.12, wear / onTyre);
    const st = this.playerPlan?.stop;
    if (st && this.pitStops === 0 && lap === st.lap && this.lapFrac() > 0.35) {
      this.say(`plan${lap}`, `Volta da parada do plano: box no fim desta volta para o ${compoundLabel(st.to)}. Tecla B para confirmar.`, true);
    } else if (wear > 0.86) {
      this.say('cliff', 'O pneu acabou, a traseira vai escapar. Box, box, tecla B.', true, 25);
    } else if (wear + perLap > 0.86 && (!st || this.pitStops > 0 || st.lap > lap)) {
      this.say(`tyrelow${lap}`, `Pneu caindo, ${Math.round(100 * (1 - wear))} por cento. Se quiser, antecipamos a parada nesta volta.`, false);
    }
  }

  private logStop(team: number, who: string, plan: PitStopPlan): void {
    this.stopLog.push({ team: team % PIT.teams, who, tyres: +plan.tyres.toFixed(2), total: +plan.total.toFixed(2), issues: plan.issues.map((i) => i.kind) });
  }

  /**
   * Tecla B / botão BOX: pede a parada nesta volta. Apertar B de novo NÃO cancela (só confirma);
   * para cancelar é a tecla N ou o botão CANCELAR do painel do box.
   */
  togglePit(): void {
    if ((this.session.kind !== 'race' && this.session.kind !== 'quali') || this.phase !== 'racing' || this.pitPilot?.pit) return;
    if (this.pitReq) { this.say('boxok', 'Box confirmado, estamos esperando.', true, 3); return; }
    this.pitReq = true;
    this.pitTo = this.pitSuggestion(); this.say('box', `Box, box. Box nesta volta. Sugestão: ${this.tyreLabel(this.pitTo)}. N cancela.`, true, 1);
  }

  /** Tecla N / botão CANCELAR: desiste da parada pedida (antes de entrar no pit lane). */
  cancelPit(): void {
    if (!this.pitReq || this.pitPilot?.pit) return;
    this.pitReq = false;
    this.say('boxno', 'Entendido, box cancelado. Fica na pista.', true, 1);
  }

  choosePitTyre(c: Compound): void { if (this.pitReq || this.pitPilot?.pit) this.pitTo = c; }

  private tyreLabel(c: Compound): string { return ({ soft: 'macio', mid: 'médio', hard: 'duro', inter: 'intermediário', wet: 'chuva' } as Record<Compound, string>)[c]; }

  /** Integridade (1 = inteira) da asa dianteira, suspensão, assoalho e unidade de potência. */
  partIntegrity(): { wing: number; susp: number; floor: number; pu: number } {
    const L = this.damage.level; const ok = (v: number) => Math.max(0, 1 - Math.min(1, v));
    return { wing: ok(Math.max(L.wingFL, L.wingFR, L.nose)), susp: ok(Math.max(L.suspFL, L.suspFR, L.suspRL, L.suspRR)), floor: ok(L.floor), pu: ok(L.pu) };
  }

  /** Máquina de estados do pit do jogador (nomes do plano). */
  get pitState(): PitState {
    const pit = this.pitPilot?.pit;
    if (!pit) return 'ON_TRACK';
    if (!pit.served) return pit.stopped ? 'PIT_BOX_SERVICE' : 'PIT_AUTO_ENTRY';
    return this.playerPitS() < PIT.outEnd ? 'PIT_AUTO_EXIT_WIDE' : 'PIT_MERGE_HANDOFF';
  }

  private startPlayerPit(): void {
    if (!this.pitPilot) {
      const spec = teamCar(0);
      const prof = carProfile(this.lineCurv, this.step, spec, this.wet);
      this.pitPilot = new AIDriver(this.path, prof, spec, { margin: 0.97, spread: 0 }, Math.random);
    }
    this.pitReq = false;
    this.pitPilot.pit = { box: boxS(this.session.playerTeam ?? 0), service: 0, served: false, stopped: false };
    this.pitMsg = { text: 'PILOTO AUTOMÁTICO DO PIT ATIVO', until: Infinity };
  }

  /** Na baia: macacos, 4 pistolas (tempo médio da equipe), conserto e pneus novos; depois sai sozinho até a pista. */
  private playerPitService(pilot: AIDriver, dt: number): void {
    const pit = pilot.pit!;
    const light = this.track.boxLights[(this.session.playerTeam ?? 0) % PIT.teams];
    if (pit.stopped && !pit.served) {
      this.state = { ...this.state, speed: 0, vy: 0, yawRate: 0, gear: 1 }; // parado no macaco, em primeira
      if (!this.pitServicing) {
        this.pitServicing = true;
        let t = 0;
        if (this.damage.axleBroken) {
          // eixo quebrado não se conserta: o carro fica na garagem e o piloto pula no reserva
          t += SPARE_CAR_TIME;
          this.leaveWreck();
          this.damage.reset(); this.chassis = new ChassisIntegrity();
          this.car.setDamage(null); this.refreshDamage(null);
          this.say('spare', 'Eixo quebrado não tem conserto. Desce e pula no carro reserva!', true);
          this.pitMsg = { text: 'TROCA PARA O CARRO RESERVA', until: Infinity };
        }
        const rep = this.damage.repairInPit();
        const nose = rep.parts.includes('nose');
        if (rep.parts.length) { this.car.setDamage(null); this.refreshDamage(null); this.say('repair', nose ? 'Trocando o bico.' : 'Reforçando a suspensão.', true); }
        // roteiro real da parada (pitCrew.ts): média da equipe na fase atual, erros e troca de bico
        const plan = rollPitStop(crewFrom(this.session.playerPitTime ?? 2.9), { nose, susp: Math.max(0, rep.seconds - (nose ? 5.5 : 0)) });
        t += plan.total; this.pitPlan = plan; this.pitIssueSaid = 0;
        this.logStop(this.session.playerTeam ?? 0, 'player', plan);
        const to = this.pitTo ?? this.pitSuggestion();
        this.tyres.refit(to); this.car.tyreSkin.setCompound(to); this.usedCompounds.add(to); this.playerStintLap = this.player.laps + 1;
        pit.service = t;
        this.pitMsg = { text: `${t > SPARE_CAR_TIME ? 'CARRO RESERVA · ' : 'PIT STOP · '}${this.tyreLabel(to).toUpperCase()}`, until: Infinity };
        if (light) { light.red.emissiveIntensity = 3; light.green.emissiveIntensity = 0; }
        this.pitBoxes[(this.session.playerTeam ?? 0) % PIT.teams]?.begin(to, plan, 'player', this.tmpV.set(this.state.x, 0, this.state.z));
        this.pitT0 = this.simTime + (t - plan.total);
      }
      pit.service -= dt;
      const box = this.pitBoxes[(this.session.playerTeam ?? 0) % PIT.teams];
      if (box?.owner === 'player') box.progress(Math.min(this.pitPlan?.total ?? 0, Math.max(0, pit.service)));
      // o engenheiro avisa o problema na hora em que acontece (roda presa, pistola, porca, macaco)
      const P = this.pitPlan; const el = this.simTime - this.pitT0;
      if (P && this.pitIssueSaid < P.issues.length) {
        const iss = P.issues[this.pitIssueSaid];
        const w = P.wheels[Math.max(0, iss.wheel)];
        const when = iss.kind === 'nose' || iss.kind === 'susp' ? 0.3 : iss.kind === 'jack' ? P.rearUp - iss.extra : iss.kind === 'crossthread' ? w.nutOn - iss.extra + 0.4 : w.on - 0.2;
        if (el >= Math.min(when, P.total - 0.5)) { this.pitIssueSaid++; if (iss.kind !== 'nose' && iss.kind !== 'susp') this.say('pitissue' + this.pitIssueSaid, iss.text + '!', true); }
      }
      if (pit.service <= 0) {
        if (box?.owner === 'player') box.release();
        pit.served = true; this.pitServicing = false; this.pitStops++;
        if (this.pitPlan) this.pitMsg = { text: `PARADO ${this.pitPlan.total.toFixed(1).replace('.', ',')} s · PNEUS ${this.pitPlan.tyres.toFixed(2).replace('.', ',')} s`, until: this.simTime + 3 };
        if (light) { light.red.emissiveIntensity = 0; light.green.emissiveIntensity = 3; setTimeout(() => { light.green.emissiveIntensity = 0; }, 2500); }
        const tt = this.pitPlan?.tyres ?? 0;
        this.say('go', tt && tt < (this.session.playerPitTime ?? 2.9) - 0.1 ? `Vai, vai, vai! ${tt.toFixed(1).replace('.', ',')} segundos, parada top!` : 'Vai, vai, vai! Cuidado com o pneu frio.', true);
      }
    }
    // saída aberta (PIT_AUTO_EXIT_WIDE) → blend line (PIT_MERGE_HANDOFF: aviso) → controle devolvido
    const ps = this.playerPitS();
    if (pit.served && ps > PIT.outEnd && !this.handoffWarned) {
      this.handoffWarned = true;
      this.pitMsg = { text: 'PREPARE-SE · ASSUMA O ACELERADOR', until: Infinity };
      this.fx?.beep(1);
    }
    if (pit.served && ps > PIT.blendEnd) {
      pilot.pit = null; this.pitTo = null; this.handoffWarned = false;
      this.pitMsg = { text: 'CONTROLE ATIVO — ACELERE!', until: this.simTime + 2.8 };
      this.fx?.beep(2);
      this.fx?.radio('Controle com você.', true);
    }
  }

  /** Deixa o carro do eixo quebrado (sem piloto, com o dano) dentro da garagem, ao lado da baia. */
  private leaveWreck(): void {
    this.wreck?.group.removeFromParent(); this.wreck?.dispose();
    const w = bakedCar(this.opts.look, true, this.mobile, (this.session.setup ?? DEFAULT_SETUP).tyre, true);
    w.damage.apply(this.damage.copy());
    const h = this.state.heading; const into = PIT.garage - PIT.box + 3; // da área de trabalho para dentro da garagem
    w.group.position.set(this.state.x + Math.cos(h) * into, this.car.group.position.y, this.state.z - Math.sin(h) * into);
    w.group.rotation.set(0, h + Math.PI, 0); // empurrado de ré para dentro
    this.scene.add(w.group);
    this.wreck = { group: w.group, dispose: w.dispose };
  }

  /** Tecla M: troca o modo de mistura (padrão → ataque → economia). */
  /** Ajustes mudados com o jogo pausado: vale na hora. */
  setBrakeAssist(on: boolean): void { this.session.brakeAssist = on; }

  /** Tecla F (pedido do Victor, 17/12): liga/desliga o auxílio de frenagem no meio da corrida. */
  toggleBrakeAssist(): void {
    const on = this.session.brakeAssist === false;
    this.session.brakeAssist = on;
    this.assistMsgUntil = this.simTime + 2.5;
    this.say('assist', on ? 'Auxílio de frenagem ligado.' : 'Auxílio de frenagem desligado. Freada é com você.', true);
    this.opts.onBrakeAssist?.(on);
  }

  cycleFuelMode(): void {
    if (!this.fuel) return;
    const order: FuelMode[] = ['standard', 'push', 'lift'];
    this.fuel.mode = order[(order.indexOf(this.fuel.mode) + 1) % order.length];
    const txt = { standard: 'Mistura padrão.', push: 'Modo ataque. Gasta mais, cuidado com o combustível.', lift: 'Modo economia. Tira o pé antes da freada.' }[this.fuel.mode];
    this.say('fuelmode', txt, true);
  }

  /** Mensagem do engenheiro: voz (se houver áudio) + legenda. `every` = intervalo mínimo por tipo (s). */
  private say(key: string, text: string, priority = false, every = 1e9): void {
    const last = this.said.get(key);
    if (last !== undefined && this.simTime - last < every) return;
    if (this.fx && !this.fx.radio(text, priority)) return;
    if (!this.fx && !priority && this.simTime < this.radioUntil) return;
    this.said.set(key, this.simTime);
    this.radioText = text; this.radioUntil = this.simTime + Math.max(3.5, text.length * 0.07);
  }

  /** Chamadas de rádio conforme a situação (roda a ~12 Hz). */
  private radioCalls(tower: TowerRow[]): void {
    if (this.paused || this.phase === 'intro') return;
    this.radioCheck += 1 / 12;
    const kind = this.session.kind;
    if (kind !== 'race' && this.simTime > 1.5) {
      this.say('open', this.wet ? 'Chuva fraca na pista. Cuidado com as zebras e com o spray.' : 'Pista livre. Pode acelerar.', true);
    }
    if (this.phase !== 'racing') return;
    const sinceStart = this.simTime - this.sessionStart;
    if (kind === 'race' && this.wet && sinceStart > 8) this.say('wet', 'Chuva fraca na curva quatro. Atenção com as zebras e o spray.', false);
    if (this.brakeHeat > 1.05) this.say('brakes', 'Atenção à temperatura dos freios dianteiros.', false, 45);
    // combustível: aviso de que não termina no modo atual, e limp mode
    if (this.fuel && kind === 'race') {
      const left = Math.max(0, this.session.laps - this.player.laps - this.lapFrac());
      if (this.fuel.limp) this.say('limp', 'Combustível crítico, motor protegido. Traz o carro até o fim.', true, 40);
      else if (left > 0.5 && this.fuel.forecast(left) < 0.01) this.say('fuel', 'Combustível não fecha a corrida. Modo economia, tecla M.', false, 50);
    }
    if (this.kerbHits >= 6) { this.say('kerbs', 'Cuidado com as zebras, o assoalho está batendo.', false, 60); this.kerbHits = 0; }
    if (kind !== 'race' || this.radioCheck < 1) return;
    this.radioCheck = 0;
    const pos = tower.findIndex((r) => r.isPlayer) + 1;
    if (this.lastPos && pos && sinceStart > 6) {
      if (pos < this.lastPos) { this.say('gain', `Por dentro livre, mantém limpo. P ${pos}.`, false, 12); this.fx?.roar(0.5, 1.5); this.excite = Math.max(this.excite, 0.6); }
      else if (pos > this.lastPos) this.say('lose', 'Perdemos uma posição. Defende a linha na freada.', false, 15);
    }
    this.lastPos = pos;
    const totalLaps = this.session.laps;
    if (totalLaps > 1 && this.player.laps + 1 === totalLaps) { this.say('final', 'Última volta. Traz pra casa.', true); }
    this.tyreCalls();
    const me = tower[pos - 1]; const ahead = tower[pos - 2];
    if (me && ahead && me.gap !== null && ahead.gap !== null) {
      const gap = me.gap - ahead.gap;
      if (gap > 0.05 && gap < 0.6) this.say('ahead', `Carro à frente a ${gap.toFixed(1).replace('.', ',')}. Vácuo, cuidado com a linha de dentro na próxima curva.`, false, 30);
    }
  }

  private lastFrame = 0;
  private readonly mirrorLod: THREE.Group[] = [];
  private readonly mirrorBoxVis: boolean[] = [];
  private readonly render = (now?: number): void => {
    // teto de ~60 quadros/s: em monitor de 120/144 Hz a placa de vídeo desenhava o dobro à toa (ventoinha a mil)
    if (now !== undefined) { const el = now - this.lastFrame, iv = 1000 / 60; if (el < iv - 1.5) return; this.lastFrame = el > 3 * iv ? now : now - (el % iv); }
    const frameDt = Math.min(this.clock.getDelta(), 0.1); // até 10 fps o tempo de jogo acompanha o relógio (antes, abaixo de 20 fps a corrida inteira ficava em câmera lenta)
    if (this.post !== null && this.post !== 'flag') {
      if (!this.paused) this.cinematic(frameDt);
      this.adaptResolution(frameDt);
      this.postfx.setSpeed(0);
      this.postfx.render();
      return;
    }
    this.accumulator += frameDt;
    if (this.paused) this.accumulator = 0;
    while (this.accumulator >= this.fixedDt) {
      // guarda o estado anterior para interpolar entre passos de física (movimento liso em qualquer taxa de quadros)
      this.prevX = this.state.x; this.prevZ = this.state.z; this.prevHeading2 = this.state.heading;
      for (const b of this.bots) { b.pDist = b.car.dist; b.pLat = b.car.lateral; }
      this.physicsStep(this.fixedDt);
      this.accumulator -= this.fixedDt;
    }
    const alpha = this.paused ? 1 : THREE.MathUtils.clamp(this.accumulator / this.fixedDt, 0, 1);

    const s = this.state;
    this.updateDynamics(frameDt);
    let dh = s.heading - this.prevHeading2; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const near = Math.abs(s.x - this.prevX) + Math.abs(s.z - this.prevZ) < 5;
    const rx = near ? this.prevX + (s.x - this.prevX) * alpha : s.x;
    const rz = near ? this.prevZ + (s.z - this.prevZ) * alpha : s.z;
    const rh = near ? this.prevHeading2 + dh * alpha : s.heading;
    const elv = this.track.elevAt(this.along);
    // o pneu achata com a carga (tyres.ts): o carro desce o tanto que os pneus amassam
    const tw = this.tyres.wheels;
    const defl = (tw[0].deflection + tw[1].deflection + tw[2].deflection + tw[3].deflection) / 4;
    // rebaixamento aerodinâmico: o downforce comprime a suspensão (−18 mm a 250 km/h, ∝ v²)
    const sv = Math.abs(s.speed) / 69.4; const squat = Math.min(0.026, 0.018 * sv * sv);
    // relevo: no fundo da depressão a suspensão comprime (até −12 mm), na crista estica (+8 mm)
    const vcomp = THREE.MathUtils.clamp(this.vComp, -0.7, 1.6) * 0.0075;
    const myBox = this.pitBoxes[(this.session.playerTeam ?? 0) % PIT.teams];
    const mine = myBox?.owner === 'player';
    this.car.tyreSkin.setHiddenWheels(mine ? myBox.wheelsOff : NO_WHEELS_OFF);
    this.car.group.position.set(rx, elv.y + Math.max(0, this.heave) - defl - squat - vcomp + this.airY + (mine ? myBox.lift : 0), rz);
    // deriva: em curva o carro anda com o bico um pouco para dentro (ângulo de deriva dos pneus)
    const slipTarget = 0; // a deriva real (vy) já vem da física; o giro visual extra fazia o carro parecer derrapar
    this.bodySlip += (slipTarget - this.bodySlip) * Math.min(1, frameDt * 6);
    const airPitch = this.airY > 0 && this.airPeak > 0 ? -0.14 * Math.min(1, this.airY / Math.max(0.2, this.airPeak)) : 0; // no ar o bico sobe (lançado pela roda de trás do outro)
    this.car.group.rotation.set(this.pitch + this.kPitch + airPitch - Math.atan(elv.grade), rh + this.bodySlip, this.roll + this.kRoll);
    this.sparks.ground = elv.y; this.smoke.ground = elv.y;
    this.car.group.updateMatrixWorld();
    this.car.update(-s.steer, s.distance, -this.steerIn, s.distanceRear ?? s.distance, this.paused ? [0, 0, 0, 0] : tw.map((w) => w.omega), frameDt);
    tw.forEach((w, i) => this.car.tyreSkin.setState(i, defl, w.wear, w.graining, w.blister));
    this.car.setRoadFeel(s.speed, this.onKerb, this.kerbSide, frameDt);
    this.car.setAero(this.aeroOpen);
    const rainBlink = this.wet && Math.sin(this.simTime * 9) > 0.2;
    this.car.setBraking(this.braking || rainBlink);
    this.car.setBrakeGlow(THREE.MathUtils.smoothstep(this.brakeHeat, 0.25, 1));

    const camPos = this.camera.position;
    if (this.pitBoxes.length) {
      this.camera.updateMatrixWorld();
      this.pitFrustum.setFromProjectionMatrix(this.tmpM.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
      for (const pb of this.pitBoxes) pb.update(frameDt, camPos, this.pitFrustum);
    }
    for (const b of this.bots) {
      if (b.ai) { this.placeBotPhys(b, b.ai, alpha, frameDt, camPos); continue; }
      const jump = Math.abs(b.car.dist - b.pDist) > 30;
      const dist = jump ? b.car.dist : b.pDist + (b.car.dist - b.pDist) * alpha;
      const lat = jump ? b.car.lateral : b.pLat + (b.car.lateral - b.pLat) * alpha;
      const p = this.samplePose(dist, lat);
      // velocidade lateral suavizada (antes vinha do delta por quadro e fazia o carro "tremer")
      const rawLat = jump ? 0 : (b.car.lateral - b.pLat) / this.fixedDt;
      b.latVel += (rawLat - b.latVel) * Math.min(1, frameDt * 6);
      const be = this.track.elevAt(dist + this.track.samples[this.track.startIndex].dist);
      // pneus dos rivais: giro pela velocidade, achatamento pela downforce e desgaste pela distância
      const bv = Math.abs(b.car.speed);
      const bDefl = 0.0067 + (0.0052 * bv * bv * 200) / 330000;
      const life = { soft: 55000, mid: 80000, hard: 110000, inter: 45000, wet: 35000 }[b.compound];
      const bWear = Math.min(1, Math.max(0, b.car.dist) / life);
      for (const t of b.tyres) { t.spin(0, this.paused ? 0 : (bv / 0.357) * frameDt); t.setState(0, bDefl, bWear, 0, 0); }
      b.group.position.set(p.x, be.y - bDefl + b.airY, p.z);
      b.group.rotation.x = -Math.atan(be.grade);
      b.group.rotation.y = p.heading + Math.atan2(b.latVel, Math.max(b.car.speed, 5)) + b.yaw;
      const d2 = (p.x - camPos.x) ** 2 + (p.z - camPos.z) ** 2;
      const far = (this.mobile ? [420, 330, 260, 200] : [900, 600, 420, 300])[this.detailCut];
      b.group.visible = d2 < far * far; // rival muito longe (pontinho na névoa) não é desenhado; mais perto se o aparelho apertar
      const nearG = b.group.userData.near as THREE.Group | null;
      if (nearG) { const close = d2 < 60 * 60; nearG.visible = close; (b.group.userData.far as THREE.Group).visible = !close; }
      const shD = [70, 45, 30, 0][this.detailCut];
      const sh = b.shadow && d2 < shD * shD; // sombra só dos rivais perto (fora da área de sombra não aparece mesmo)
      if (sh !== b.group.userData.sh) { b.group.userData.sh = sh; b.group.traverse((o) => { if (o instanceof THREE.Mesh && o.userData.shadowProxy) o.castShadow = sh; }); }
      b.label.visible = d2 < 140 * 140 && d2 > 16;
    }

    const forward = new THREE.Vector3(Math.sin(s.heading), 0, Math.cos(s.heading));
    const carPos = this.car.group.position;
    const k = this.camInit ? 1 - Math.exp(-frameDt * 7) : 1;
    let fov = 62;
    if (this.phase === 'intro' && this.crew) {
      this.crew.update(frameDt, this.camera.position);
      if (this.crew.seated) this.car.setDriverVisible(true);
      // câmera de TV: primeiro no piloto (conversa e capacete), depois abre para ele entrar no carro
      const t = this.phaseTime; const T = this.introTime;
      const f = this.crew.focus(this.tmpV.set(0, 0, 0));
      const wide = THREE.MathUtils.smoothstep(t, 6.0, 8.2);
      const target = f.clone().lerp(new THREE.Vector3(carPos.x, carPos.y + 0.8, carPos.z), wide * 0.6);
      const side = new THREE.Vector3(Math.cos(s.heading), 0, -Math.sin(s.heading)); // esquerda do carro
      const a = 0.95 - (t / T) * 0.9;
      const r = THREE.MathUtils.lerp(2.6, 5.2, wide);
      const dir = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(forward, Math.sin(a));
      this.camera.position.set(target.x + dir.x * r, target.y + 0.15 + wide * 1.2, target.z + dir.z * r);
      this.camera.lookAt(target);
      fov = THREE.MathUtils.lerp(36, 44, wide);
    } else if (this.phase === 'intro') {
      // câmera de TV girando em volta do carro no grid
      const a = s.heading + Math.PI * 0.75 - (this.phaseTime / this.introTime) * Math.PI * 0.9;
      const r = 7.5 - this.phaseTime * 0.35;
      this.camera.position.set(carPos.x + Math.sin(a) * r, carPos.y + 1.5 + this.phaseTime * 0.12, carPos.z + Math.cos(a) * r);
      this.camera.lookAt(carPos.x, carPos.y + 0.6, carPos.z);
      fov = 48;
    } else if (this.pitCamFov(frameDt) !== null) {
      fov = this.pitFov;
    } else if (this.cameraMode === 'onboard') {
      // onboard alta: logo atrás e acima do capacete, bico e as duas rodas dianteiras no quadro.
      // Presa ao carro (segue guinada sem atraso) mas sem rolagem/molas: leitura fiel da curva
      // a câmera segue a guinada com ~0,15 s de atraso: o carro gira no quadro e mostra a curva
      if (!this.camInit) this.camHeading = s.heading;
      let dch = s.heading - this.camHeading; dch = Math.atan2(Math.sin(dch), Math.cos(dch));
      this.camHeading += dch * (1 - Math.exp(-frameDt * 6.5));
      const cf = this.tmp2.set(Math.sin(this.camHeading), 0, Math.cos(this.camHeading));
      // altura e lente de câmera onboard real: logo atrás do capacete, ~1,5 m do chão,
      // lente de ~82° na horizontal (antes era grande-angular e "encolhia" a pista)
      // calibrada pela foto de referência onboard: logo atrás do capacete, Halo no pé do quadro e
      // horizonte alto (olha quase reto, a pista ocupa a tela)
      const eye = this.tmpV.set(carPos.x - cf.x * 1.0, carPos.y + 1.36 + this.heave * 0.2, carPos.z - cf.z * 1.0);
      this.camera.position.copy(eye);
      // sensação de velocidade sem borrão: vibração fina do asfalto que cresce com a velocidade
      // e a lente abrindo um pouco (82° parado → ~92° a 340 km/h)
      const v01 = Math.min(1, Math.abs(s.speed) / 95);
      this.camera.position.y += Math.sin(this.simTime * 53) * 0.006 * v01 + Math.sin(this.simTime * 31.7) * 0.004 * v01;
      this.camera.lookAt(carPos.x + cf.x * 20, carPos.y + 0.15, carPos.z + cf.z * 20);
      fov = this.hfov(82 + 10 * v01 * v01);
    } else if (this.cameraMode === 'tcam') {
      // câmera sobre a cabeça do piloto (T-cam): capacete e halo no quadro, pista à frente
      // estabilizada: segue posição e direção do carro, mas não a rolagem/molas (não "dança")
      const eye = this.tmpV.set(carPos.x - forward.x * 0.04, carPos.y + 1.08 + this.heave * 0.3, carPos.z - forward.z * 0.04);
      this.camera.position.copy(eye);
      if (this.onKerb) this.camera.position.y += (Math.random() - 0.5) * 0.004;
      this.camera.lookAt(eye.x + forward.x * 22, eye.y - 3.1, eye.z + forward.z * 22);
      fov = this.hfov(88);
    } else if (this.cameraMode === 'cockpit') {
      // câmera do piloto estabilizada: presa ao carro, sem balanço contínuo. Só pancada grande
      // (batida, toque forte) dá um tranco curto que some em ~0,3 s
      const eye = this.car.group.localToWorld(this.car.cockpitEye.clone());
      this.camera.position.copy(eye);
      this.camera.lookAt(this.car.group.localToWorld(this.car.cockpitTarget.clone()));
      if (this.kerbBump > 0.01) {
        // zebra: cada degrau é um "tum" seco na cabeça do piloto (sobe e inclina para o lado da zebra)
        const D = Math.PI / 180, b = this.kerbBump;
        this.camera.position.y += 0.012 * b;
        this.camera.rotateX(-0.5 * D * b);
        this.camera.rotateZ((this.kerbSide * 0.6 + this.kerbBumpSign * 0.35) * D * b);
      }
      if (this.camShake > 0.01) {
        const D = Math.PI / 180, k2 = this.camShake * 3 * D;
        this.camera.rotateX((Math.random() - 0.5) * k2);
        this.camera.rotateZ((Math.random() - 0.5) * k2);
        this.camera.position.y += (Math.random() - 0.5) * 0.02 * this.camShake;
      }
      // lente abre levemente com a velocidade (+7° a ~300 km/h): a pista "estica" nas retas
      const vf = Math.min(1, Math.abs(s.speed) / 85);
      fov = this.hfov(CarModel.COCKPIT_HFOV + 7 * vf * vf);
    } else {
      const back = this.cameraMode === 'tv' ? 4.6 : 6.2;
      const up = this.cameraMode === 'tv' ? 0.95 : 1.75;
      const desired = carPos.clone().addScaledVector(forward, -back).add(new THREE.Vector3(0, up, 0));
      this.camera.position.lerp(desired, k);
      this.camera.lookAt(carPos.clone().addScaledVector(forward, 5).add(new THREE.Vector3(0, 0.75, 0)));
      fov = 58 + Math.min(14, Math.abs(s.speed) * 0.14);
    }
    // câmera livre para conferência visual (só com ?debug na URL)
    const dbg = (window as unknown as { __fcCam?: { pos: number[]; look: number[] } }).__fcCam;
    if (dbg && location.search.includes('debug')) { this.camera.position.fromArray(dbg.pos); this.camera.lookAt(new THREE.Vector3().fromArray(dbg.look)); fov = 60; }
    this.camInit = this.phase !== 'intro';
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * (this.phase === 'intro' ? 1 : Math.min(1, frameDt * 4));
      this.camera.updateProjectionMatrix();
    }

    this.camShake *= Math.exp(-frameDt * 10);
    this.kerbBump *= Math.exp(-frameDt * 40);
    if (this.onKerb && !this.paused && this.cameraMode !== 'cockpit') {
      const amp = 0.004 * Math.min(1, Math.abs(s.speed) / 50); // tremor leve na zebra: câmera estável
      this.camera.position.y += (Math.random() - 0.5) * amp; this.camera.position.x += (Math.random() - 0.5) * amp * 0.5;
    }
    if (!this.paused) this.updateEffects(frameDt, forward);
    this.recordFrame();
    this.sun.position.copy(carPos).addScaledVector(this.sunDir, 250);
    this.sun.target.position.copy(carPos);
    this.clouds?.update(this.simTime, this.camera.position);
    this.updateGoldenHour(frameDt);

    this.botAudio?.update(
      { x: s.x, z: s.z, heading: s.heading, speed: this.paused ? 0 : s.speed },
      this.bots.map((b) => ({ x: b.group.position.x, z: b.group.position.z, heading: b.group.rotation.y, speed: this.paused ? 0 : b.car.speed, rpm: this.paused || b.car.speed < 0.3 ? 4200 : engineRpm(b.car.speed).rpm })),
    );
    this.engine?.update(this.paused ? 4000 : s.rpm, this.paused ? 0 : this.throttle, Math.abs(s.speed), this.paused ? 0 : s.slip ?? 0);
    const t = this.timer;
    const lapTime = t.lapStart === null ? null : this.simTime - t.lapStart;
    const gear = s.gear === -1 ? 'R' : s.gear === 0 ? 'N' : String(s.gear);
    const rpmFrac = THREE.MathUtils.clamp((s.rpm - 4000) / 8000, 0, 1);
    this.displayTimer += frameDt;
    if (this.displayTimer > 0.1) {
      this.displayTimer = 0;
      const delta = t.bestLap !== null && t.lastLap !== null ? t.lastLap - t.bestLap : 0;
      const lapNo = this.session.kind === 'race' ? Math.min(this.session.laps, this.player.laps + 1) : Math.max(1, t.lap);
      const pad = (n: number) => String(n).padStart(2, '0');
      this.car.updateDisplay({
        gear, speed: Math.abs(s.speed) * 3.6, rpmFrac, rpm: s.rpm, drs: this.aeroOpen > 0.5,
        lap: this.session.kind === 'race' ? `${pad(lapNo)}/${pad(this.session.laps)}` : pad(lapNo),
        lapTime: formatLap(lapTime), delta: `${delta >= 0 ? '+' : '-'}${Math.abs(delta).toFixed(3)}`,
        brakeC: this.thermal.disc, tyreC: (this.thermal.tyreF + this.thermal.tyreR) / 2,
        tyreLife: 1 - this.tyres.wearAvg, fuel: this.fuel?.pct, parts: this.partIntegrity(),
        status: this.pitPilot?.pit ? 'AUTO PIT PILOT' : this.fuel?.limp ? 'LIMP' : this.puTemp > 124 || this.damage.level.pu > 0.5 ? 'PU HOT' : 'READY',
      });
    }
    this.telemetryTimer += frameDt;
    if (this.telemetryTimer > 1 / 12) {
      this.telemetryTimer = 0;
      const tower = this.session.kind === 'practice' ? [] : this.tower();
      this.radioCalls(tower);
      const totalLaps = this.session.kind === 'race' ? this.session.laps : 0;
      const tel: Telemetry = {
        speed: Math.abs(s.speed) * 3.6, gear, rpm: s.rpm, rpmFrac, throttle: this.paused ? 0 : this.throttle, brake: this.paused ? 0 : this.brakeIn,
        lap: this.session.kind === 'race' ? Math.min(totalLaps, this.player.laps + 1) : Math.max(1, t.lap), totalLaps,
        lapTime, lastLap: t.lastLap, bestLap: t.bestLap, offTrack: this.offTrack, x: s.x, z: s.z, heading: s.heading,
        lapValid: t.valid, sectors: [...t.currentSectors], bestSectors: [...t.bestSectors],
        phase: this.phase, lightsOn: this.lightsOn, jumpStart: this.jumpStart, paused: this.paused,
        position: tower.findIndex((r) => r.isPlayer) + 1, tower,
        timeLeft: this.session.kind === 'quali' ? Math.max(0, this.session.duration - (this.simTime - this.sessionStart)) : null,
        flag: this.qualiFlagLap !== null,
        cars: this.bots.map((b) => ({ x: b.group.position.x, z: b.group.position.z, color: b.color })),
        radio: this.simTime < this.radioUntil ? this.radioText : null,
        slipstream: this.slip,
        aero: this.aeroOpen,
        assist: this.assistOn > 0.05,
        assistToggle: this.simTime < this.assistMsgUntil ? this.session.brakeAssist !== false : null,
        tyres: {
          label: this.tyres.spec.label, color: this.tyres.spec.color,
          wheels: this.tyres.wheels.map((w) => ({ t: w.temp, wear: w.wear, win: THREE.MathUtils.clamp((w.temp - this.tyres.spec.window) / this.tyres.spec.halfWidth, -1, 1), slide: w.locked || w.spinning })),
        },
        pit: this.session.kind === 'race' || this.session.kind === 'quali' ? {
          req: this.pitReq, auto: !!this.pitPilot?.pit, to: this.pitTo, options: this.pitOptions(), stops: this.pitStops,
          msg: this.pitMsg && this.simTime < this.pitMsg.until ? this.pitMsg.text : null,
          service: this.pitPilot?.pit?.stopped && !this.pitPilot.pit.served ? Math.max(0, this.pitPilot.pit.service) : null,
          stage: !this.pitPilot?.pit ? null : this.pitPilot.pit.served ? 'out' : this.pitServicing ? 'service' : 'in',
          state: this.pitState,
        } : null,
        parts: this.session.kind === 'race' ? this.partIntegrity() : null,
        fuel: this.fuel ? { pct: this.fuel.pct, mode: FUEL_MODES[this.fuel.mode].label, forecast: this.fuel.forecast(Math.max(0, totalLaps - this.player.laps - this.lapFrac())), limp: this.fuel.limp } : null,
        post: this.post, postLabel: null, podium: null,
      };
      this.lastTel = tel;
      this.opts.onTelemetry(tel);
      this.updateCrashHud();
    }

    this.adaptResolution(frameDt);
    // retrovisor (imagem de 384 px): rivais na versão leve. A versão "near" de cada rival custava
    // ~35 chamadas de desenho a mais no espelho (1.186 chamadas por quadro na largada, mais que a tela)
    const swapped = this.mirrorLod;
    swapped.length = 0;
    for (const b of this.bots) {
      const nearG = b.group.userData.near as THREE.Group | null;
      if (nearG?.visible) { nearG.visible = false; (b.group.userData.far as THREE.Group).visible = true; swapped.push(b.group); }
    }
    // boxes no espelho: só a estrutura (o equipamento das baias some na imagem pequena)
    const boxVis = this.mirrorBoxVis; boxVis.length = 0;
    for (const pb of this.pitBoxes) { boxVis.push(pb.group.visible); if (!pb.busy) pb.group.visible = false; }
    this.mirrors?.update(this.renderer, this.scene, (this.cameraMode === 'cockpit' || this.cameraMode === 'onboard') && this.phase !== 'intro');
    this.pitBoxes.forEach((pb, i) => { pb.group.visible = boxVis[i]; });
    for (const g of swapped) { (g.userData.near as THREE.Group).visible = true; (g.userData.far as THREE.Group).visible = false; }
    this.postfx.setSpeed(this.cameraMode === 'tv' ? 0 : Math.abs(this.state.speed));
    const cockpit = this.cameraMode === 'cockpit' && this.phase !== 'intro' && !this.pitCamOn;
    const photo = !!this.photo?.loaded && cockpit;
    if (cockpit !== this.cockpitOn) {
      this.cockpitOn = cockpit;
      const dbg = (window as unknown as { __fcPhotoWheel?: { pos: number[]; tilt: number } }).__fcPhotoWheel;
      this.car.setPhotoWheel(cockpit, dbg ? new THREE.Vector3().fromArray(dbg.pos) : PHOTO_WHEEL, dbg?.tilt ?? PHOTO_WHEEL_TILT);
    }
    if (photo) {
      this.photo!.place(this.camera);
      this.photo!.setGain(PHOTO_GAIN / this.renderer.toneMappingExposure);
      this.photo!.mesh.visible = true;
      this.car.setPhotoHidden(true);
    }
    // túnel (circuito de rua): luz do dia cai ~80% em ~0,3 s ao entrar e volta na saída
    this.tunnelK += ((this.track.samples[this.trackIndex]?.tunnel ? 1 : 0) - this.tunnelK) * Math.min(1, frameDt * 3.5);
    const tk = this.tunnelK > 0.01 ? this.tunnelK : 0;
    let saved: number[] | null = null;
    if (tk) {
      this.hemis ??= (() => { const h: THREE.HemisphereLight[] = []; this.scene.traverse((o) => { if (o instanceof THREE.HemisphereLight) h.push(o); }); return h; })();
      saved = [this.sun.intensity, this.scene.environmentIntensity, ...this.hemis.map((h) => h.intensity)];
      this.sun.intensity *= 1 - 0.85 * tk; this.scene.environmentIntensity *= 1 - 0.7 * tk;
      for (const h of this.hemis) h.intensity *= 1 - 0.7 * tk;
    }
    this.postfx.render();
    if (saved) { this.sun.intensity = saved[0]; this.scene.environmentIntensity = saved[1]; this.hemis!.forEach((h, i) => { h.intensity = saved![2 + i]; }); }
    if (photo) { this.car.setPhotoHidden(false); this.photo!.mesh.visible = false; }
  };
  private tunnelK = 0;
  private hemis: THREE.HemisphereLight[] | null = null;
}

/** Cor da equipe na torre de tempos: cores quase pretas (fundo do HUD) usam o acento. */
function hudColor(l: { color: string; accent?: string }): string {
  const n = parseInt(l.color.slice(1), 16);
  const y = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return y < 0.3 && l.accent ? l.accent : l.color;
}
