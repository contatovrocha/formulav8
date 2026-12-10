/**
 * EVO-26 · fonte única dos parâmetros físicos (SI: m, s, kg, N, W, °C).
 *
 * Tudo o que a simulação, as colisões e as superfícies usam vem daqui. O mesmo objeto é gravado
 * em public/models/evo26-params.json (npm run params) para o pacote de exportação (GLB + JSON),
 * de modo que o Blender, o jogo e uma futura engine nativa leiam os mesmos números.
 *
 * Não é física validada em túnel/pista: são valores de ordem de grandeza coerentes com um
 * monoposto de fórmula, calibrados para jogo.
 */
export const EVO26 = {
  /** trava de geometria do carro (mm do projeto convertidos para m) */
  geometry: {
    totalLength: 5.63,        // 5630 = 1229 + 3400 + 1001
    frontOverhang: 1.229,
    wheelbase: 3.4,
    rearOverhang: 1.001,
    tyreDiameter: 0.72,
    tyreWidthFront: 0.365,
    tyreWidthRear: 0.405,
    brakeDisc: 0.27,
    /** caixa de colisão em planta (comprimento × largura entre as faces externas dos pneus) */
    collisionLength: 4.6,
    collisionWidth: 1.9,
  },
  vehicle: {
    gravity: 9.81,            // m/s²
    mass: 800,                // kg com piloto
    power: 552_000,           // W (750 cv)
    mu: 1.35,                 // aderência do slick no asfalto seco
    downforceK: 0.0052,       // (m/s²) extras por (m/s)²
    dragK: 0.00085,           // 1/m
    rolling: 0.2,             // m/s²
    gearTop: [0, 22, 32, 42, 52, 62, 72, 83, 95], // m/s no corte de cada marcha (8 marchas)
    redline: 12000,           // rpm
  },
  /** aderência (multiplicador do mu) e arrasto extra (m/s²) por superfície */
  surfaces: {
    kerb: { grip: 0.93 },
    runoff: { grip: 0.9, extraDrag: 0.2 },                                  // área de escape asfaltada
    grass: { grip: 0.72, dragMax: 0.9, dragPerV: 0.3, dragPerV2: 0.0009 },
    gravel: { grip: 0.68, dragMax: 1.5, dragPerV: 0.4, dragPerV2: 0.0011 },
    wetFactor: 0.84,
  },
  /**
   * Física de contato (docs: "Física de batidas, toques, choques e raspadas"). O carro é um corpo
   * rígido no plano: massa, inércia de guinada e contorno em planta; cada contato é um impulso com
   * restituição (e) e atrito de Coulomb (mu) no ponto de contato.
   */
  collision: {
    /** restituição da batida traseira (0 = plástica, 1 = elástica) */
    restitutionRear: 0.3,
    yawInertia: 1150,         // kg·m² (raio de giração ≈ 1,2 m: massa concentrada no centro)
    pitchInertia: 1300,       // kg·m²
    /** contorno em planta, convexo, no referencial do carro: [esquerda (m), frente (m)] a partir do centro entre-eixos */
    outline: [[0.99, 2.62], [0.62, 2.94], [-0.62, 2.94], [-0.99, 2.62], [-0.99, -2.08], [-0.5, -2.69], [0.5, -2.69], [0.99, -2.08]],
    axleFront: 1.7,           // m à frente do centro
    axleRear: -1.7,
    wheelTrack: 0.79,         // m do centro ao meio do pneu
    /** coeficientes por tipo de contato: restituição, atrito, tempo de esmagamento (s) */
    pairs: {
      noseToRear: { e: 0.15, mu: 0.3, crush: 0.12 },
      sideToSide: { e: 0.3, mu: 0.35, crush: 0.1 },
      tyreToBody: { e: 0.45, mu: 0.6, crush: 0.08 },
      tyreToTyre: { e: 0.5, mu: 0.9, crush: 0.03 },
    },
    /** barreiras: restituição, atrito, recuo da barreira (m) */
    barriers: {
      concrete: { e: 0.1, mu: 0.35, give: 0 },
      armco: { e: 0.2, mu: 0.3, give: 0.6 },
      tyres: { e: 0.3, mu: 0.5, give: 1.5 },
      tecpro: { e: 0.15, mu: 0.4, give: 1.3 },
    },
    /** deformação do próprio carro (m) conforme onde bate */
    crushDepth: { nose: 0.7, side: 0.25, rear: 0.4 },
    /** roda com roda: atrito pneu-pneu, duração do contato (s), Δv vertical (m/s) que vira voo */
    tyreLift: { mu: 0.9, contactTime: 0.03, flight: 3.5 },
    /** prancha: altura estática (m), mola equivalente (N/m), atrito dos patins de titânio, faíscas por joule */
    plank: { rideHeight: 0.03, spring: 800_000, mu: 0.45, skidStiffness: 600_000, sparksPerJ: 0.0012 },
  },
} as const;

export type Evo26Params = typeof EVO26;

/** Arrasto extra (m/s²) de grama/brita na velocidade v: cresce com v e não freia o carro parado. */
export function surfaceDrag(s: { dragMax: number; dragPerV: number; dragPerV2: number }, v: number): number {
  const a = Math.abs(v);
  return Math.min(s.dragMax, a * s.dragPerV) + s.dragPerV2 * a * a;
}
