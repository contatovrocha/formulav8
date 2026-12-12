/**
 * Combustível (sem reabastecimento, como na F1 desde 2010): o carro larga com o tanque da corrida
 * inteira e fica mais leve a cada metro. Modos de mistura trocam consumo por potência.
 * Puro (sem Three.js).
 */
export type FuelMode = 'standard' | 'push' | 'lift';

export const FUEL_MODES: Record<FuelMode, { label: string; perLap: number; power: number }> = {
  standard: { label: 'STANDARD', perLap: 0.175, power: 1.0 },   // termina 5 voltas com ~12%
  push: { label: 'PUSH', perLap: 0.21, power: 1.03 },            // ataque/defesa: +3% de potência
  lift: { label: 'LIFT & COAST', perLap: 0.135, power: 0.96 },   // economia
};

/** Tanque cheio (kg). Cerca de 0,03 s por kg numa volta: largar pesado custa ~2 s na 1ª volta. */
export const FUEL_CAPACITY = 70;

/**
 * Consumo médio do acelerador numa volta (fração): o consumo por metro é proporcional a
 * (0,35 + 0,65 × acelerador), normalizado para dar o `perLap` do modo numa volta típica.
 */
const AVG_LOAD = 0.35 + 0.65 * 0.85; // medido numa corrida inteira com 22 carros (acelerador médio ~0,85)

export class FuelTank {
  kg: number;
  mode: FuelMode = 'standard';
  constructor(readonly lapLength: number, readonly laps: number, readonly capacity = FUEL_CAPACITY) {
    // tanque para a corrida (no treino/classificação, o suficiente para as voltas da sessão)
    this.kg = capacity;
  }

  get pct(): number { return this.kg / this.capacity; }

  /** Multiplicador de potência: modo de mistura e proteção com o tanque quase seco. */
  get powerMul(): number {
    if (this.kg <= 0) return 0;                 // pane seca: o motor apaga
    const limp = this.pct < 0.05 ? 0.75 : 1;    // limp mode: corta 25% do giro/potência
    return FUEL_MODES[this.mode].power * limp;
  }

  get limp(): boolean { return this.pct < 0.05; }

  /** Gasta o combustível de `ds` metros com o acelerador em `throttle` (0..1). */
  burn(ds: number, throttle: number): void {
    if (ds <= 0) return;
    const perM = (FUEL_MODES[this.mode].perLap * this.capacity) / this.lapLength;
    this.kg = Math.max(0, this.kg - perM * ds * (0.35 + 0.65 * Math.max(0, Math.min(1, throttle))) / AVG_LOAD);
  }

  /**
   * Previsão no fim da corrida (fração do tanque; negativo = não termina) no modo atual,
   * a partir das voltas que faltam.
   */
  forecast(lapsLeft: number): number {
    return this.pct - lapsLeft * FUEL_MODES[this.mode].perLap;
  }
}
