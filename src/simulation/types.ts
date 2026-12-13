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
  /** velocidade lateral no referencial do carro (m/s, + = para a direita): o carro desliza de lado */
  vy?: number;
  /** velocidade de giro do carro (rad/s, + = girando para a direita) */
  yawRate?: number;
  /** distância rodada pelas rodas traseiras (patinam na largada, travam na freada) */
  distanceRear?: number;
  /** escorregamento das traseiras κ = (ω·r − v)/v (+ patinando, − travando) */
  wheelSlip?: number;
  /** ângulos de deriva dianteiro e traseiro (rad), para telemetria/prancha */
  alphaF?: number;
  alphaR?: number;
  /** zona da curva de deriva: 0 aderência ótima (≤ 7°), 1 limite (7–13°, vibra), 2 escapando (> 13°) */
  slipZone?: number;
}

export interface SurfaceEnv {
  grip: number;      // multiplicador de aderência (1 = asfalto)
  extraDrag: number; // desaceleração extra (m/s²)
  /** Aerodinâmica ativa (regulamento 2026): multiplicadores de arrasto e de pressão aerodinâmica. */
  dragMul?: number;
  downMul?: number;
  /** Eficiência do freio pela temperatura dos discos (1 = janela ideal). */
  brakeMul?: number;
  /** Limite de esterço (1 = normal; asa dianteira quebrada = carro sai de frente). */
  steerMul?: number;
  /** Gravidade (m/s²), cosseno da inclinação e carga extra da curvatura vertical (vale +, crista −). Só no modo com pneus. */
  gravity?: number;
  slopeCos?: number;
  compression?: number;
  /** Massa extra além do carro com piloto (kg): combustível no tanque. */
  extraMass?: number;
  /** Multiplicador de potência (mistura de combustível, limp mode, unidade de potência danificada). */
  powerMul?: number;
  /** Assistência de estabilidade (0 = desligada logo após uma batida, para o carro rodar de verdade). */
  assist?: number;
}

export interface VehicleModel {
  step(state: VehicleState, input: DriverInput, dt: number, env: SurfaceEnv): VehicleState;
}
