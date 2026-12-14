import type { DriverInput, SurfaceEnv, VehicleModel, VehicleState } from './types';
import { EVO26 } from './params';
import { lateralLeft, peakSlip, slip3, slipZone } from './tyre';
import type { TyreSet } from './tyres';

/**
 * Monoposto por modelo bicicleta dinâmico com pneus de Pacejka (ver a classe abaixo).
 * Unidades SI. Não é física validada em pista: valores de ordem de grandeza coerentes com um
 * fórmula (≈330 km/h, ~5 g de frenagem/curva em alta), calibrados para jogo.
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
export const V_LIMIT = GEAR_TOP[8] * 0.97; // ~346 km/h a ~11.600 rpm (só no vácuo; sozinho o arrasto segura em ~335): abaixo do corte, sem engasgar o som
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

const CH = EVO26.chassis;
const TY = EVO26.tyre;
const A_CG = WHEELBASE * (1 - CH.frontWeight); // centro de massa → eixo dianteiro (m)
const B_CG = WHEELBASE * CH.frontWeight;       // centro de massa → eixo traseiro (m)
const PEAK_F = peakSlip(TY.front);
const PEAK_R = peakSlip(TY.rear);
/** limite da zona de aderência (13°): acima disso o carro escapa e o amortecimento lateral não age */
const SLIP_LIMIT_RAD = 13 * Math.PI / 180;
/** amortecimento lateral (1/s por "g" de carga vertical) e fração convertida em velocidade à frente */
export const LAT_DAMP = 0.35;
const LAT_TO_FWD = 0.5;
/** contra-esterço: deriva da frente mínima (rad), mordida além do alinhamento e velocidade das mãos (rad/s) */
/** até onde o volante leva a deriva da frente (fração do pico, logo abaixo: o piloto sente o limite) */
const STEER_PEAK = 0.9;
const CS_MIN = 0.045;
const CS_BITE = 0.8; // além do alinhamento: a frente morde no pico e freia o giro
const CS_RATE = 1.6;
const CS_HOLD = 0.45;
/** acima deste freio o acelerador é ignorado */
const BRAKE_CUT = 0.05;
const SUB_DT = 1 / 500; // passo interno de 2 ms (estável com a inércia real de giro)

/**
 * Modelo bicicleta dinâmico com pneus de Pacejka (unidades SI):
 *   m·(dvx/dt − vy·r) = Fx_tras + Fx_diant·cos δ − Fy_diant·sin δ − arrasto
 *   m·(dvy/dt + vx·r) = Fy_diant·cos δ + Fx_diant·sin δ + Fy_tras
 *   Iz·dr/dt          = a·(Fy_diant·cos δ + Fx_diant·sin δ) − b·Fy_tras
 * Carga em cada eixo: peso parado + pressão aerodinâmica (½ρv²ClA, aqui k·v² por kg) ± transferência
 * na aceleração/freada (m·ax·h/L). Cada eixo respeita o círculo de atrito. O volante é limitado
 * logo abaixo do pico do pneu dianteiro (como um piloto que sente o limite); passar do limite
 * vem de chegar rápido demais, frear em curva ou acelerar cedo: aí o carro escorrega de verdade.
 */
export class FormulaVehicle implements VehicleModel {
  private readonly mu: number;
  private readonly downforceK: number;
  private readonly dragK: number;
  private readonly brakeEff: number;
  private readonly bias: number;
  private csHold = 0; // s restantes de contra-esterço segurado
  private csSign = 0;
  private ax = 0; // aceleração longitudinal do passo anterior (transferência de carga)
  private readonly muBase: number;
  /** forças por eixo do último subpasso (para o estado dos pneus) */
  private readonly last = { speed: 0, fxF: 0, fxR: 0, fyF: 0, fyR: 0, kappaR: 0 };

  /**
   * Com `tyres` (carro do jogador) a capacidade de cada eixo vem dos quatro pneus (./tyres: carga
   * por roda com gravidade, composto, temperatura, desgaste) e uma roda pode travar; sem, vale o
   * μ do acerto (rivais e testes).
   */
  constructor(setup: CarSetup = DEFAULT_SETUP, readonly tyres?: TyreSet) {
    const c = setupCoefficients(setup);
    this.mu = c.mu; this.downforceK = c.downforceK; this.dragK = c.dragK; this.brakeEff = c.brakeEff;
    this.bias = setup.brakeBias;
    this.muBase = c.mu / TYRE_GRIP[setup.tyre];
  }

  step(s: VehicleState, input: DriverInput, dt: number, env: SurfaceEnv): VehicleState {
    let st = s;
    const n = Math.max(1, Math.ceil(dt / SUB_DT));
    for (let i = 0; i < n; i++) st = this.sub(st, input, dt / n, env);
    if (this.tyres) {
      this.tyres.update(dt, this.last);
      // cantada de pneu também quando uma roda trava
      if (this.tyres.wheels.some((w) => w.locked)) st = { ...st, slip: Math.max(st.slip ?? 0, 0.6) };
    }
    return st;
  }

  private sub(s: VehicleState, input: DriverInput, dt: number, env: SurfaceEnv): VehicleState {
    const brake = clamp(input.brake, 0, 1);
    // freio tem prioridade (como o corte de torque do carro real ao pisar no freio): com acelerador e
    // freio apertados juntos (comum no celular, um dedo em cada botão) o motor empurrava contra o freio
    // traseiro e o carro não descia de ~60 km/h. Agora pisou no freio, o motor corta
    const throttle = brake > BRAKE_CUT ? 0 : clamp(input.throttle, 0, 1);
    let vx = s.speed; let vy = s.vy ?? 0; let r = s.yawRate ?? 0;
    const absV = Math.abs(vx);

    // ---- cargas nos eixos (N)
    // massa do momento: carro + piloto + combustível que ainda está no tanque (2ª lei: F = m·a)
    const M = MASS + (env.extraMass ?? 0);
    const IZ = CH.yawInertia * (M / MASS);
    const down = MASS * this.downforceK * (env.downMul ?? 1) * vx * vx; // força aerodinâmica: não depende do peso
    const transfer = (M * this.ax * CH.cgHeight) / WHEELBASE; // + acelerando (traseira carrega)
    const g = env.gravity ?? G;
    // carga vertical: F_z = m·g⊥ + ½ρC_L·A·v², com g⊥ = g·cosθ·(1 + compressão do relevo) (gravity3d.ts)
    const gPerp = g * (env.slopeCos ?? 1) * (1 + (env.compression ?? 0));
    const fz0F = M * gPerp * B_CG / WHEELBASE + down * CH.aeroBalance;
    const fz0R = M * gPerp * A_CG / WHEELBASE + down * (1 - CH.aeroBalance);
    const fzF = Math.max(0.15 * fz0F, fz0F - transfer);
    const fzR = Math.max(0.15 * fz0R, fz0R + transfer);
    // sensibilidade à carga: o eixo que ganha carga não ganha aderência na mesma proporção
    const muAt = (fz: number, fz0: number) => this.mu * env.grip * (1 - TY.loadSensitivity * (fz / fz0 - 1));
    let dF = muAt(fzF, fz0F) * fzF;
    let dR = muAt(fzR, fz0R) * TY.rear.grip * fzR;
    // pneus por roda: capacidade real (estado do pneu) e a de um pneu bom (o que o piloto dosa)
    const ty = this.tyres;
    let dFnom = dF, dRnom = dR;
    if (ty) {
      ty.prepare(this.muBase, { ax: this.ax, ay: vx * r, downforce: down, gravity: g, slopeCos: env.slopeCos ?? 1, compression: env.compression ?? 0, surfaceGrip: env.grip });
      dF = ty.axle.capF; dR = ty.axle.capR * TY.rear.grip;
      dFnom = ty.axle.nomF; dRnom = ty.axle.nomR * TY.rear.grip;
    }

    // curvas lentas mais grudadas: aderência mecânica extra que some até ~200 km/h (params.lowSpeedGrip)
    const mech = lowSpeedGripMul(absV);
    dF *= mech; dR *= mech; dFnom *= mech; dRnom *= mech;

    // ---- volante: trava geométrica e limite logo abaixo do pico de deriva dianteiro
    const geomSteer = 0.44 / (1 + absV / 30);
    const betaF = absV > 3 ? Math.atan2(vy + A_CG * r, Math.max(vx, 0.1)) : 0;
    let target = clamp(input.steering, -1, 1) * geomSteer;
    if (absV > 3) target = clamp(target, betaF - STEER_PEAK * PEAK_F * (env.steerMul ?? 1), betaF + STEER_PEAK * PEAK_F * (env.steerMul ?? 1)); // asa dianteira quebrada: frente segura menos
    // contra-esterço (drift): com a traseira escapando (bico apontando para fora da trajetória), o
    // volante virado para o lado da derrapagem alinha as rodas da frente com a trajetória delas
    // (e, enquanto o carro ainda gira para fora, um pouco além, mordendo para frear o giro) na proporção do comando, como as mãos de um piloto segurando o carro.
    // Quando a derrapagem acaba o alvo volta ao centro sozinho: segurar a tecla não joga o carro
    // para o outro lado (pêndulo) e o piloto dosa o drift com o volante e o acelerador
    const inSign = Math.sign(input.steering);
    // (frente indo para um lado e o carro girando para o outro: numa curva normal os dois têm o mesmo sinal)
    // e o corpo já derrapando (> 3°). Sem giro para fora (r ≈ 0, entrada de curva freando) não é
    // contra-esterço: antes isso travava o volante no centro na freada (o carro não virava)
    const bodySlip = Math.abs(Math.atan2(vy, Math.max(Math.abs(vx), 0.1)));
    let counter = absV > 8 && bodySlip > 0.05 && Math.abs(betaF) > CS_MIN && inSign === Math.sign(betaF) && inSign !== 0 && Math.sign(r) === -inSign && Math.abs(r) > 0.05;
    // segurou o carro: enquanto a mesma tecla continua apertada logo depois (até 0,45 s), as rodas
    // seguem a trajetória em vez de virar tudo para o outro lado (sem pêndulo de teclado)
    if (counter) { this.csHold = CS_HOLD; this.csSign = inSign; }
    else if (this.csHold > 0 && inSign === this.csSign && (bodySlip > 0.02 || Math.abs(r) > 0.4)) { counter = absV > 8; this.csHold -= dt; } // só enquanto ainda derrapa ou gira forte (numa sequência de curvas o volante volta a valer na hora)
    else this.csHold = 0;
    if (counter) target = Math.sign(betaF) * Math.min(0.5, Math.abs(input.steering) * (Math.abs(betaF) + CS_BITE * PEAK_F * Math.min(1, Math.abs(betaF) / 0.12) * clamp(-r * Math.sign(betaF) / 0.25, 0, 1)));
    // volante com peso: em alta o piloto gira mais devagar (~0,25 s até o batente), o carro entra na
    // curva redondo em vez de dar um tranco de giro; devagar segue rápido para manobrar
    const heavy = clamp((absV - 20) / 40, 0, 1);
    // no limite (deriva 7–13°) o volante pesa: o piloto gira ~25% mais devagar
    const limitZone = Math.max(slipZone(s.alphaF ?? 0), slipZone(s.alphaR ?? 0)) >= 1 ? 0.75 : 1;
    const rate = counter ? CS_RATE : (input.steering === 0 ? 5 * geomSteer + 0.1 : 4.5 * geomSteer + 0.1) * (1 - 0.45 * heavy) * limitZone;
    const steer = clamp(s.steer + clamp(target - s.steer, -rate * dt, rate * dt), -0.5, 0.5);

    let x = s.x; let z = s.z; let heading = s.heading;
    let alphaF = 0; let alphaR = 0; let kappa = 0; let slip = 0;

    if (vx >= 0) {
      // ---- forças longitudinais por eixo (freio com divisão do acerto e ABS; tração só atrás)
      const limiter = clamp((V_LIMIT - absV) / 1.5, 0, 1);
      const driveWant = throttle * limiter * POWER * (env.powerMul ?? 1) / Math.max(absV, 4);
      const brakeWant = brake * (dFnom + dRnom) * (ty ? 1 : this.brakeEff) * (env.brakeMul ?? 1);
      let fxF = -Math.min(brakeWant * this.bias, dF * 0.98);
      // ---- deriva e força lateral (Pacejka), dinâmica acima de ~3 m/s
      const dyn = clamp((absV - 2) / 3, 0, 1);
      const u = Math.max(vx, 0.5);
      alphaF = steer - Math.atan2(vy + A_CG * r, u);
      alphaR = -Math.atan2(vy - B_CG * r, u);
      // devagar (< ~3 m/s) o carro rola como bicicleta: a deriva calculada com u ≈ 0,5 m/s é ruído
      // e virava força lateral enorme + corte do controle de tração, que travava o carro parado com o
      // volante virado (ex.: saindo do muro). As forças laterais entram junto com a dinâmica
      let fyF = dF * slip3(alphaF, TY.front, PEAK_F) * dyn;
      let fyR = dR * slip3(alphaR, TY.rear, PEAK_R) * dyn;
      // ABS com prioridade lateral (como o piloto modulando o pedal na entrada de curva): o freio
      // dianteiro usa só o que sobra do círculo de atrito depois da força de curva pedida; em linha
      // reta (fyF ≈ 0) freia tudo. Sem isso, freio + volante no teclado = carro reto pela tangente
      fxF = -Math.min(-fxF, lateralLeft(dF, Math.min(Math.abs(fyF), dF * 0.85)));
      // círculo de atrito: frear/acelerar tira força lateral
      const rearBrake = brakeWant * (1 - this.bias);
      const fxRWant = driveWant - rearBrake;
      // controle de tração/ABS: a traseira guarda aderência lateral; se ela começa a escorregar de
      // lado (deriva perto do pico), o torque é cortado antes de o carro rodar
      const tc = clamp((1.15 - Math.abs(alphaR * dyn) / PEAK_R) / 0.45, 0, 1);
      // freio traseiro idem: com a traseira perto do pico de deriva o ABS alivia antes de ela soltar
      const absR = clamp((1.05 - Math.abs(alphaR * dyn) / PEAK_R) / 0.5, 0, 1);
      const fxRCap = lateralLeft(dR, Math.min(Math.abs(fyR), dR * 0.97)) * (fxRWant > 0 ? tc : absR);
      let fxR = clamp(fxRWant, -fxRCap, fxRCap);
      // tração limitada: na largada (devagar) as traseiras patinam de verdade; andando, o controle
      // de tração segura o escorregamento perto do pico (κ ≈ 0,12)
      kappa = fxRWant > fxRCap ? (absV < 12 ? Math.min(0.6, TY.peakSlipRatio * (1 + 3 * (fxRWant - fxRCap) / Math.max(fxRCap, 1))) : 0.12)
        : fxRWant < -fxRCap ? -Math.min(0.15, TY.peakSlipRatio * (1 + 4 * (-fxRWant - fxRCap) / Math.max(fxRCap, 1)))
        : TY.peakSlipRatio * fxR / Math.max(dR, 1);
      if (ty) {
        // travamento por roda: o pedal pede o que um pneu bom daria (com a curva já em uso); se o
        // pneu real tem menos, a roda trava, arrasta a 78% e quase não segura de lado
        if (brakeWant > 0 && absV > 2) {
          const latF = Math.min(Math.abs(fyF), dF * 0.85);
          const wantF = Math.min(brakeWant * this.bias, lateralLeft(dFnom, Math.min(Math.abs(fyF), dFnom * 0.85)));
          const bf = ty.brakeAxle(0, wantF, lateralLeft(dF, latF), absV);
          fxF = -bf.force; fyF *= bf.lateral;
          if (fxRWant < 0) {
            const latR = Math.min(Math.abs(fyR), dR * 0.97);
            const wantR = Math.min(-fxRWant, lateralLeft(dRnom, Math.min(Math.abs(fyR), dRnom * 0.97)) * absR);
            const br = ty.brakeAxle(1, wantR, lateralLeft(dR, latR), absV);
            if (ty.wheels[2].locked || ty.wheels[3].locked) { fxR = -br.force; fyR *= br.lateral; }
          }
        } else ty.release();
      }
      fyF = Math.sign(fyF) * Math.min(Math.abs(fyF), lateralLeft(dF, fxF));
      fyR = Math.sign(fyR) * Math.min(Math.abs(fyR), lateralLeft(dR, fxR));
      const drag = MASS * this.dragK * (env.dragMul ?? 1) * vx * vx + M * (vx > 0.1 ? ROLLING + env.extraDrag : 0);
      const cs = Math.cos(steer); const sn = Math.sin(steer);
      const fLat = fyF * cs + fxF * sn;
      const dvx = (fxR + fxF * cs - fyF * sn - drag) / M + vy * r;
      const dvy = (fLat + fyR) / M - vx * r;
      const dr = (A_CG * fLat - B_CG * fyR) / IZ;
      const L = this.last; L.speed = vx; L.fxF = fxF; L.fxR = fxR; L.fyF = fyF; L.fyR = fyR; L.kappaR = kappa;
      this.ax = dvx - vy * r;
      vx = Math.max(0, vx + dvx * dt);
      vy += dvy * dt * dyn; r += dr * dt * dyn;
      // amortecimento lateral progressivo (fim do "efeito sabão"): com o pneu na zona de aderência
      // (≤ 13°), a velocidade lateral residual morre na proporção da carga vertical F_z e a parte que
      // some vira velocidade para a frente, na direção do bico (o pneu carregado "puxa" o carro)
      if (vx > 3 && Math.abs(alphaR) < SLIP_LIMIT_RAD && Math.abs(alphaF) < SLIP_LIMIT_RAD) {
        const load = (fzF + fzR) / (M * g);
        const vy1 = vy * Math.exp(-LAT_DAMP * load * dt);
        const gain = vy * vy - vy1 * vy1;
        vx = Math.sqrt(vx * vx + LAT_TO_FWD * gain);
        vy = vy1;
      }
      // assistência de estabilidade (jogo de teclado): o giro do carro não passa ~15% do que a
      // aderência total sustenta (r = a_lat / v); sem isso, digital no talo roda o carro na grama
      const rLim = ((dF + dR) / M / Math.max(vx, 3)) * 1.15;
      if (Math.abs(r) > rLim) r -= Math.sign(r) * (Math.abs(r) - rLim) * Math.min(1, 10 * dt) * (env.assist ?? 1);
      // devagar: rola como bicicleta (sem deriva), para manobrar parado sem instabilidade
      const rKin = (vx * Math.tan(steer)) / WHEELBASE;
      // vy cinemático = B·r (traseira sem deriva, como bicicleta); zerar vy aqui criava deriva falsa
      // na traseira em curva fechada e o controle de tração cortava o motor (carro não saía do lugar)
      r = dyn * r + (1 - dyn) * rKin; vy = dyn * vy + (1 - dyn) * B_CG * rKin;
      if (vx < 0.05 && brake > 0.5 && throttle === 0) vx = -0.06; // engata ré
      slip = Math.max(0, Math.abs(alphaF) / PEAK_F - 1, Math.abs(alphaR) / PEAK_R - 1) * 1.5 + Math.max(0, Math.abs(kappa) - 0.2);
    } else {
      // ré: simples e cinemática
      if (throttle > 0) vx = Math.min(0, vx + 14 * dt);
      else if (brake > 0) vx = Math.max(-7, vx - 5 * brake * dt);
      else vx = Math.min(0, vx + 3 * dt);
      vy = 0; r = (vx * Math.tan(steer)) / WHEELBASE; this.ax = 0;
    }

    // direita = heading diminui (frente = (sin h, cos h); direita = (−cos h, sin h))
    heading -= r * dt;
    const fx = Math.sin(heading); const fzv = Math.cos(heading);
    x += (fx * vx - fzv * vy) * dt;
    z += (fzv * vx + fx * vy) * dt;

    let gear = 0; let rpm = 4000;
    if (vx < -0.05) { gear = -1; rpm = 5000 + Math.abs(vx) * 600; }
    else if (vx > 0.3 || throttle > 0) ({ gear, rpm } = engineRpm(vx * (1 + Math.max(0, kappa)), throttle));

    return {
      x, z, heading, speed: vx, steer, rpm, gear,
      distance: s.distance + vx * dt,
      distanceRear: (s.distanceRear ?? s.distance) + vx * (1 + kappa) * dt + (vx < 1 && kappa > 0.2 ? 6 * kappa * dt : 0),
      slip: Math.min(1, slip), vy, yawRate: r, wheelSlip: kappa, alphaF, alphaR,
      slipZone: Math.max(slipZone(alphaF), slipZone(alphaR)),
    };
  }
}

/** Multiplicador de aderência mecânica das curvas lentas (1 + extra, some em lowSpeedFade m/s). */
export function lowSpeedGripMul(speed: number): number {
  return 1 + V.lowSpeedGrip * Math.max(0, 1 - Math.abs(speed) / V.lowSpeedFade);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
