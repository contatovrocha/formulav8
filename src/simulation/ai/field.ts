/**
 * Pelotão de bots (adversários controlados pelo computador) e classificação.
 * Os bots andam sobre a linha de corrida seguindo o perfil de velocidade —
 * é uma IA cinemática simples, não a mesma física do carro do jogador.
 * Puro (sem Three.js): roda igual no navegador ou num servidor.
 */
export const CHECKPOINTS = 24;

export interface FieldCar {
  id: string;
  isPlayer: boolean;
  dist: number;        // distância total percorrida desde a linha (negativo = atrás da linha)
  lateral: number;     // + = esquerda
  speed: number;       // m/s
  pace: number;        // fração da velocidade-limite (bots)
  overtake: number;    // deslocamento lateral extra ao ultrapassar
  jitter: number;      // variação da volta atual
  spread: number;      // amplitude da variação (±), constância do carro/piloto
  lapStart: number | null;
  lastLap: number | null;
  bestLap: number | null;
  laps: number;        // voltas completas cronometradas
  cpTimes: number[];   // tempo em cada checkpoint (índice global)
  finishTime: number | null;
  mistake: number;     // segundos restantes de um erro (perde ritmo)
  /** carro com física própria (AIDriver): o Field só cronometra, quem move é a física */
  external?: boolean;
}

export function makeCar(id: string, isPlayer: boolean, dist: number, lateral: number, pace = 1, spread = 0.01): FieldCar {
  return { id, isPlayer, dist, lateral, speed: 0, pace, overtake: 0, jitter: 0, spread, lapStart: null, lastLap: null, bestLap: null, laps: 0, cpTimes: [], finishTime: null, mistake: 0 };
}

export interface FieldConfig {
  length: number;
  step: number;          // espaçamento das amostras (m)
  profile: number[];     // velocidade-limite por amostra
  line: number[];        // linha de corrida por amostra
  laps: number | null;   // corrida: nº de voltas; classificação: null
  random?: () => number;
  vmax?: number;        // velocidade final (m/s), para separar retas de curvas no ritmo
}

const wrapIdx = (i: number, n: number) => ((i % n) + n) % n;

export class Field {
  readonly cars: FieldCar[] = [];
  private readonly random: () => number;
  constructor(readonly cfg: FieldConfig) {
    this.random = cfg.random ?? Math.random;
  }

  sampleAt(dist: number): number {
    const n = this.cfg.profile.length;
    return wrapIdx(Math.floor(dist / this.cfg.step), n);
  }

  /** Atualiza tempos de volta/checkpoints de um carro após ele andar de `prev` até `car.dist`. */
  track(car: FieldCar, prev: number, time: number): void {
    const L = this.cfg.length; const cp = L / CHECKPOINTS;
    const a = Math.floor(prev / cp); const b = Math.floor(car.dist / cp);
    for (let k = a + 1; k <= b; k++) {
      if (k < 0) continue;
      car.cpTimes[k] = time;
      if (k % CHECKPOINTS === 0) {
        if (car.lapStart !== null) {
          const lap = time - car.lapStart;
          car.lastLap = lap; car.laps++;
          if (!car.isPlayer && (car.bestLap === null || lap < car.bestLap)) car.bestLap = lap;
        }
        car.lapStart = time;
        car.jitter = (this.random() - 0.5) * 2 * car.spread; // forma varia de volta para volta (fundo do grid oscila mais)
        if (this.cfg.laps !== null && k / CHECKPOINTS >= this.cfg.laps && car.finishTime === null) car.finishTime = time;
      }
    }
  }

  /** Avança os bots. `running=false` segura todos parados (grid/luzes). */
  step(dt: number, time: number, running: boolean, all = false): void {
    const { profile, line, length } = this.cfg;
    for (const car of this.cars) {
      if (car.isPlayer || (car.external && !all)) continue;
      if (!running) { car.speed = 0; continue; }
      const idx = this.sampleAt(car.dist);
      const finished = car.finishTime !== null;
      // ritmo do piloto/equipe pesa nas curvas (aderência, freada, coragem); nas retas o carro é o
      // mesmo do jogador: só ~1/4 da diferença (motor/arrasto do acerto)
      const vmax = this.cfg.vmax ?? 96;
      const straight = Math.min(1, profile[idx] / vmax) ** 3;
      const pace = 1 - (1 - car.pace - car.jitter) * (1 - 0.75 * straight);
      let target = profile[idx] * pace * (finished ? 0.55 : 1);

      // carro à frente na mesma faixa
      let ahead: FieldCar | null = null; let gap = Infinity;
      for (const o of this.cars) {
        if (o === car) continue;
        let d = o.dist - car.dist;
        d -= Math.round(d / length) * length * (this.cfg.laps === null ? 1 : 0);
        if (d <= 0 || d > 40) continue;
        if (Math.abs(o.lateral - car.lateral) > 2.3) continue;
        if (d < gap) { gap = d; ahead = o; }
      }
      if (ahead && ahead.speed < target * 1.01) {
        // mais rápido que o da frente: sai do vácuo pelo lado com mais espaço e tenta passar;
        // sem espaço, segue colado (sem tirar o pé) esperando a próxima reta ou freada
        const roomL = 5.6 - ahead.lateral, roomR = ahead.lateral + 5.6; // (campo cinemático antigo: só cronometra os rivais físicos)
        const side = car.overtake !== 0 ? Math.sign(car.overtake) : roomL >= roomR ? 1 : -1;
        const room = side > 0 ? roomL : roomR;
        if (room > 2.4 && gap < 34) car.overtake = side * 3.0;
        else if (gap < 8) target = Math.min(target, ahead.speed);
      } else if (!ahead) {
        car.overtake *= Math.exp(-dt * 0.6);
      }

      let want = Math.max(-5.6, Math.min(5.6, line[idx] + car.overtake));
      // carro lado a lado: deixa um carro de espaço (não fecha a porta em cima dele)
      for (const o of this.cars) {
        if (o === car) continue;
        let d = o.dist - car.dist;
        d -= Math.round(d / length) * length * (this.cfg.laps === null ? 1 : 0);
        if (Math.abs(d) > 6.5) continue;
        if (o.lateral >= car.lateral) want = Math.min(want, o.lateral - 2.15);
        else want = Math.max(want, o.lateral + 2.15);
      }
      // vácuo: até 25 m atrás na mesma linha o carro ganha velocidade (menos arrasto);
      // ar sujo: muito colado nas curvas perde aderência
      if (ahead && gap < 40) {
        const slow = profile[idx] < 70;
        if (slow) { if (gap < 25) target *= 1 - 0.02 * (1 - gap / 25); }
        else target *= 1 + 0.05 * (1 - gap / 40); // vácuo forte na reta: é aí que se ultrapassa
      }
      // erro de pilotagem ocasional (freada longa, saída larga): embaralha o pelotão como numa corrida real
      if (car.mistake > 0) { car.mistake -= dt; target *= 0.9; }
      else if (profile[idx] < 60 && this.random() < dt * 0.012) car.mistake = 1.2 + this.random() * 1.3;
      const ls = 3.2 * dt;
      car.lateral += Math.max(-ls, Math.min(ls, want - car.lateral));

      if (car.speed < target) {
        // aceleração do mesmo carro: tração no começo, depois potência menos arrasto
        const acc = Math.max(0.5, Math.min(10.6, 690 / Math.max(car.speed, 4)) - 0.00085 * 0.72 * car.speed * car.speed);
        car.speed = Math.min(target, car.speed + acc * dt);
      } else {
        car.speed = Math.max(target, car.speed - 45 * dt);
      }
      const prev = car.dist;
      car.dist += car.speed * dt;
      this.track(car, prev, time);
    }
  }

  /** Ordem atual: quem terminou (por tempo), depois por distância. */
  order(): FieldCar[] {
    return [...this.cars].sort((a, b) => {
      if (a.finishTime !== null || b.finishTime !== null) {
        if (a.finishTime === null) return 1;
        if (b.finishTime === null) return -1;
        return a.finishTime - b.finishTime;
      }
      return b.dist - a.dist;
    });
  }

  /** Diferença para o líder em segundos, pelo último checkpoint em comum. */
  gapToLeader(car: FieldCar, leader: FieldCar): number | null {
    if (car === leader) return 0;
    if (car.finishTime !== null && leader.finishTime !== null) return car.finishTime - leader.finishTime;
    const k = car.cpTimes.length - 1;
    if (k < 0 || leader.cpTimes[k] === undefined || car.cpTimes[k] === undefined) return null;
    return car.cpTimes[k] - leader.cpTimes[k];
  }

  /** Classificação: ordem pela melhor volta. */
  qualiOrder(): FieldCar[] {
    return [...this.cars].sort((a, b) => (a.bestLap ?? Infinity) - (b.bestLap ?? Infinity));
  }

  /** Simula sem renderizar até `untilTime` (ou até todos terminarem na corrida). */
  fastForward(time: number, untilTime: number, dt = 1 / 20): number {
    let t = time;
    while (t < untilTime) {
      this.step(dt, t, true, true);
      t += dt;
      if (this.cfg.laps !== null && this.cars.every((c) => c.isPlayer || c.finishTime !== null)) break;
    }
    return t;
  }
}
