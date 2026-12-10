import type { DriverInput, SurfaceEnv, VehicleModel, VehicleState } from './types';
import { EVO26 } from './params';
import { TyreSet } from './tyres';

/**
 * Modelo de monoposto simplificado (bicicleta + limite de aderência com downforce).
 * Unidades SI. Não é uma física validada: é uma base jogável e calibrada "a olho"
 * para números de ordem de grandeza corretos (≈330 km/h, ~5 g de frenagem/curva em alta).
 */
// parâmetros: fonte única em ./params (também exportada em public/models/evo26-params.json)
const V = EVO26.vehicle;
const G = V.gravity;
const MASS = V.mass;
const POWER = V.power;
const WHEELBASE = EVO26.geometry.wheelbase;
const MU = V.mu;
const DOWNFORCE_K = V.downforceK;
const DRAG_K = V.dragK;
const ROLLING = V.rolling;
const GEAR_TOP = V.gearTop;
const REDLINE = V.redline;
/** Velocidade final (m/s) em 8ª, limitada pelo arrasto/relação final. Os bots usam o mesmo valor. */
export const V_LIMIT = GEAR_TOP[8] * 0.97; // ~332 km/h a ~11.600 rpm: abaixo do corte, sem engasgar o som
/** Potência por massa (W/kg = m²/s³), compartilhada com o perfil de velocidade dos bots. */
export const POWER_PER_KG = POWER / MASS;

/**
 * Marcha e rotação pela velocidade, como num câmbio real: em cada marcha o giro é proporcional
 * à velocidade e sobe até ~11.600 rpm; na troca cai para onde a marcha seguinte "pega"
 * (≈ 8.300 → 10.500 rpm conforme a marcha). Em 1ª, abaixo do giro de largada, a embreagem patina.
 */
export function engineRpm(speed: number, throttle = 1): { gear: number; rpm: number } {
  let gear = 1;
  while (gear < 8 && speed > GEAR_TOP[gear] * 0.97) gear++;
  let rpm = (REDLINE * Math.max(0, speed)) / GEAR_TOP[gear];
  if (gear === 1) rpm = Math.max(rpm, 4000 + 3500 * Math.min(1, Math.max(0, throttle)));
  return { gear, rpm: clamp(rpm, 4000, REDLINE) };
}

/** Acerto do carro (tela de setup). Valores neutros = 0.5 / 'mid'. */
export interface CarSetup {
  frontWing: number;   // 0..1 mais asa = mais aderência na entrada, mais arrasto
  rearWing: number;    // 0..1
  brakeBias: number;   // 0..1 (0.56 é o ideal deste carro)
  tyre: TyreCompound;
}
export type TyreCompound = 'soft' | 'mid' | 'hard' | 'inter' | 'wet';
export const TYRE_GRIP: Record<TyreCompound, number> = { soft: 1.04, mid: 1, hard: 0.965, inter: 0.9, wet: 0.84 };
export const DEFAULT_SETUP: CarSetup = { frontWing: 0.5, rearWing: 0.5, brakeBias: 0.56, tyre: 'mid' };

/** Converte o acerto em coeficientes; o efeito é pequeno (±3–5%) para não quebrar o equilíbrio. */
export function setupCoefficients(setup: CarSetup) {
  const wing = (setup.frontWing + setup.rearWing) / 2; // 0..1
  const balance = setup.frontWing - setup.rearWing;    // >0 sai de traseira, <0 sai de frente
  return {
    mu: MU * TYRE_GRIP[setup.tyre] * (1 - Math.abs(balance) * 0.06),
    downforceK: DOWNFORCE_K * (0.82 + wing * 0.36),
    dragK: DRAG_K * (0.88 + wing * 0.24),
    brakeEff: 1 - Math.min(0.25, Math.abs(setup.brakeBias - 0.56) * 0.6),
  };
}

export class FormulaVehicle implements VehicleModel {
  private readonly mu: number;
  private readonly downforceK: number;
  private readonly dragK: number;
  private readonly brakeEff: number;
  private readonly muBase: number;
  private readonly bias: number;
  /** aceleração longitudinal e lateral do passo anterior (transferência de carga) */
  private ax = 0;
  private ay = 0;

  /**
   * Com `tyres`, a aderência vem dos quatro pneus (carga vertical, Pacejka, temperatura, desgaste,
   * travamento e patinação: ./tyres). Sem, é o modelo simples de antes (rivais e testes antigos).
   */
  constructor(setup: CarSetup = DEFAULT_SETUP, readonly tyres?: TyreSet) {
    const c = setupCoefficients(setup);
    this.mu = c.mu; this.downforceK = c.downforceK; this.dragK = c.dragK; this.brakeEff = c.brakeEff;
    this.muBase = c.mu / TYRE_GRIP[setup.tyre];
    this.bias = setup.brakeBias;
  }

  step(s: VehicleState, input: DriverInput, dt: number, env: SurfaceEnv): VehicleState {
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const v = s.speed;
    const absV = Math.abs(v);

    const g = env.gravity ?? G;
    const downAcc = this.downforceK * (env.downMul ?? 1) * absV * absV;
    let gripAcc = this.mu * env.grip * (g + downAcc);
    let tyreFx = 0;
    const ty = this.tyres;
    if (ty && v >= 0) {
      const limiter = clamp((V_LIMIT - absV) / 1.5, 0, 1);
      const r = ty.step(dt, this.muBase, {
        speed: v, latAcc: this.ay, longAcc: this.ax,
        brakePedal: brake, brakeMul: env.brakeMul ?? 1, brakeBias: this.bias,
        engineForce: throttle * limiter * POWER / Math.max(absV, 4),
        downforce: MASS * downAcc, gravity: g, slopeCos: env.slopeCos ?? 1, compression: env.compression ?? 0,
        surfaceGrip: env.grip, wet: ty.wet,
      });
      gripAcc = r.latCap;
      tyreFx = r.fx;
    }

    // direção: menos ângulo em alta, resposta rápida e retorno ao centro.
    // Assistência: o ângulo máximo fica logo abaixo do limite de aderência (97%),
    // então volante cheio contorna a curva no limite da aero sem arrastar a frente nem derrapar.
    const geomSteer = 0.44 / (1 + absV / 30); // trava maior: grampos e curvas fechadas completas
    const gripSteer = Math.atan((0.97 * gripAcc * WHEELBASE) / Math.max(absV * absV, 1)); // até o limite de aderência (a guinada é limitada abaixo, sem rodar)
    const maxSteer = Math.min(geomSteer, gripSteer);
    const target = clamp(input.steering, -1, 1) * maxSteer;
    const rate = input.steering === 0 ? 5 * maxSteer + 0.1 : 4.5 * maxSteer + 0.1; // volante responde direto ao comando
    const steer = s.steer + clamp(target - s.steer, -rate * dt, rate * dt);

    let yawRate = (v * Math.tan(steer)) / WHEELBASE;
    let scrub = 0;
    const aLat = Math.abs(v * yawRate);
    if (aLat > gripAcc) {
      yawRate *= gripAcc / aLat; // saída de frente
      scrub = (aLat - gripAcc) * 0.04;
    }

    let speed = v;
    if (v >= 0) {
      // limitador na 8ª marcha (~342 km/h): mesma velocidade final dos rivais com ou sem asa aberta
      const limiter = clamp((V_LIMIT - absV) / 1.5, 0, 1);
      const drive = throttle * limiter * Math.min(gripAcc * 0.8, POWER / (MASS * Math.max(absV, 4)));
      const braking = brake * gripAcc * this.brakeEff * (env.brakeMul ?? 1);
      const drag = this.dragK * (env.dragMul ?? 1) * v * v + (v > 0.1 ? ROLLING + env.extraDrag : 0);
      const tyreAcc = ty ? tyreFx / MASS : drive - braking;
      speed = Math.max(0, v + (tyreAcc - drag - scrub) * dt);
      this.ax = (speed - v) / dt;
      if (speed < 0.05 && brake > 0.5 && throttle === 0) speed = -0.06; // engata ré
    } else if (throttle > 0) {
      speed = Math.min(0, v + 14 * dt);
    } else if (brake > 0) {
      speed = Math.max(-7, v - 5 * brake * dt);
    } else {
      speed = Math.min(0, v + 3 * dt);
    }

    // direita = heading diminui (frente = (sin h, cos h), +x fica à esquerda na tela)
    const heading = s.heading - yawRate * dt;
    const x = s.x + Math.sin(heading) * speed * dt;
    const z = s.z + Math.cos(heading) * speed * dt;

    let gear = 0; let rpm = 4000;
    if (speed < -0.05) { gear = -1; rpm = 5000 + absV * 600; }
    else if (speed > 0.3 || throttle > 0) ({ gear, rpm } = engineRpm(speed, throttle));

    this.ay = v * yawRate;
    let slip = Math.min(1, scrub / 10 + (brake > 0.9 && absV > 40 ? 0.1 : 0));
    if (ty) { // cantada de pneu: roda travada ou patinando
      let lockSpin = 0;
      for (const w of ty.wheels) if (w.locked || w.spinning) lockSpin = Math.max(lockSpin, Math.min(1, 0.45 + Math.abs(w.omega * 0.36 - absV) / 40));
      slip = Math.max(Math.min(1, scrub / 10), lockSpin);
    } // menos cantada de pneu: só no limite de verdade
    return { x, z, heading, speed, steer, rpm, gear, distance: s.distance + speed * dt, slip };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
