import type { DriverInput, SurfaceEnv, VehicleModel, VehicleState } from './types';

/**
 * Modelo de monoposto simplificado (bicicleta + limite de aderência com downforce).
 * Unidades SI. Não é uma física validada: é uma base jogável e calibrada "a olho"
 * para números de ordem de grandeza corretos (≈330 km/h, ~5 g de frenagem/curva em alta).
 */
const G = 9.81;
const MASS = 800;            // kg
const POWER = 650_000;       // W
const WHEELBASE = 3.6;       // m
const MU = 1.35;             // aderência do pneu slick
const DOWNFORCE_K = 0.0042;  // (m/s²) extras por (m/s)²
const DRAG_K = 0.00085;      // arrasto aerodinâmico (1/m)
const ROLLING = 0.2;         // m/s²
const GEAR_TOP = [0, 22, 31, 40, 49, 59, 69, 80, 93]; // velocidade máxima de cada marcha (m/s)

export class FormulaVehicle implements VehicleModel {
  step(s: VehicleState, input: DriverInput, dt: number, env: SurfaceEnv): VehicleState {
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const v = s.speed;
    const absV = Math.abs(v);

    // direção: menos ângulo em alta, suavizada e com retorno ao centro
    const maxSteer = 0.34 / (1 + absV / 20);
    const target = clamp(input.steering, -1, 1) * maxSteer;
    const rate = (input.steering === 0 ? 3.2 : 1.8) * maxSteer + 0.2;
    const steer = s.steer + clamp(target - s.steer, -rate * dt, rate * dt);

    const gripAcc = MU * env.grip * (G + DOWNFORCE_K * absV * absV);
    let yawRate = (v * Math.tan(steer)) / WHEELBASE;
    let scrub = 0;
    const aLat = Math.abs(v * yawRate);
    if (aLat > gripAcc) {
      yawRate *= gripAcc / aLat; // saída de frente
      scrub = (aLat - gripAcc) * 0.12;
    }

    let speed = v;
    if (v >= 0) {
      const drive = throttle * Math.min(gripAcc * 0.8, POWER / (MASS * Math.max(absV, 4)));
      const braking = brake * gripAcc;
      const drag = DRAG_K * v * v + (v > 0.1 ? ROLLING + env.extraDrag : 0);
      speed = Math.max(0, v + (drive - braking - drag - scrub) * dt);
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
    else if (speed > 0.3 || throttle > 0) {
      gear = 1;
      while (gear < 8 && speed > GEAR_TOP[gear] * 0.97) gear++;
      const lo = gear === 1 ? 0 : GEAR_TOP[gear - 1] * 0.9;
      const hi = GEAR_TOP[gear];
      rpm = 4500 + clamp((speed - lo) / (hi - lo), 0, 1) * 7500;
    }

    const slip = Math.min(1, scrub / 6 + (brake > 0.9 && absV > 20 ? 0.15 : 0));
    return { x, z, heading, speed, steer, rpm, gear, distance: s.distance + speed * dt, slip };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
