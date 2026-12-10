export interface DriverInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  steering: number; // -1 (esquerda) .. 1 (direita)
}

export interface VehicleState {
  x: number;
  z: number;
  heading: number; // rad; frente = (sin h, cos h)
  speed: number;   // m/s (negativo = ré)
  steer: number;   // ângulo das rodas dianteiras (rad, + = direita)
  rpm: number;
  gear: number;    // -1 ré, 0 neutro, 1..8
  distance: number; // distância rodada (m), usada para girar as rodas
  slip?: number;    // 0..1 quanto passou do limite de aderência (som de pneu)
}

export interface SurfaceEnv {
  grip: number;      // multiplicador de aderência (1 = asfalto)
  extraDrag: number; // desaceleração extra (m/s²)
  /** Aerodinâmica ativa (regulamento 2026): multiplicadores de arrasto e de pressão aerodinâmica. */
  dragMul?: number;
  downMul?: number;
  /** Eficiência do freio pela temperatura dos discos (1 = janela ideal). */
  brakeMul?: number;
  /** Gravidade (m/s²), cosseno da inclinação e carga extra da curvatura vertical (vale +, crista −). Só no modo com pneus. */
  gravity?: number;
  slopeCos?: number;
  compression?: number;
}

export interface VehicleModel {
  step(state: VehicleState, input: DriverInput, dt: number, env: SurfaceEnv): VehicleState;
}
