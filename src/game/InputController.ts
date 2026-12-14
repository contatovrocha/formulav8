import type { DriverInput } from '../simulation/types';

const CAPTURED = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '];

/** Estado dos controles de toque (pedais e volante na tela), escrito pela UI. */
export const touchInput = { throttle: 0, brake: 0, steering: 0, analog: false };

/**
 * Giro do volante (−1..1, + = direita) para seguir uma curva de curvatura `k` (1/m, + = esquerda) na
 * velocidade `v` (m/s): esterço de bicicleta δ = L·κ, ×1,1 a 1,6 com a velocidade (deriva dos pneus,
 * o carro sai um pouco de frente em alta), dividido pelo esterço máximo nessa velocidade.
 */
export function cornerSteerNeed(k: number, v: number): number {
  if (Math.abs(k) < 1 / 1500) return 0; // até curvas bem abertas, de pé embaixo
  const geom = 0.44 / (1 + v / 30);
  return Math.max(-1, Math.min(1, (-k * 3.4 * (1.1 + 0.5 * Math.min(1, v / 85))) / geom));
}

/** volante do teclado na reta, em aceleração lateral (m/s²): início, ganho por segundo segurando e teto */
const ACC_START = 10, ACC_RATE = 34, ACC_CAP = 48;

/** Giro do volante (0..1) que dá a aceleração lateral `a` (m/s²) na velocidade `v` (mesmo modelo de cornerSteerNeed, sem zona morta). */
export function steerForAccel(a: number, v: number): number {
  const geom = 0.44 / (1 + v / 30);
  return Math.min(1, ((a / (v * v)) * 3.4 * (1.1 + 0.5 * Math.min(1, v / 85))) / geom);
}

export class InputController {
  onKey: ((key: string) => void) | null = null;
  private readonly pressed = new Set<string>();
  private touchSteer = 0;
  /** volante do teclado: giro atual (−1..1) */
  private kbOut = 0;
  /** tempo segurando a tecla (s) */
  private kbHold = 0;
  /**
   * Giro do volante (−1..1, + = direita) que a curva à frente pede na velocidade atual, escrito pela
   * corrida antes de cada leitura; 0 na reta.
   */
  cornerNeed = 0;
  /** velocidade do carro (m/s), escrita pela corrida antes de cada leitura: em alta o volante gira mais devagar */
  speed = 0;
  private lastRead = performance.now();

  private readonly down = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (!this.pressed.has(key) && !event.repeat) this.onKey?.(key);
    this.pressed.add(key);
    if (CAPTURED.includes(key)) event.preventDefault();
  };
  private readonly up = (event: KeyboardEvent) => this.pressed.delete(event.key.toLowerCase());
  private readonly clear = () => this.pressed.clear();

  attach(): void {
    window.addEventListener('keydown', this.down, { passive: false });
    window.addEventListener('keyup', this.up);
    window.addEventListener('blur', this.clear);
  }

  detach(): void {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    window.removeEventListener('blur', this.clear);
  }

  read(): DriverInput {
    let throttle = this.has('w', 'arrowup') ? 1 : 0;
    let brake = this.has('s', 'arrowdown', ' ') ? 1 : 0;
    let steering = (this.has('d', 'arrowright') ? 1 : 0) - (this.has('a', 'arrowleft') ? 1 : 0);

    throttle = Math.max(throttle, touchInput.throttle);
    brake = Math.max(brake, touchInput.brake);
    // toque: o botão é digital, então o volante vai entrando aos poucos (~0,3 s até o batente)
    // e volta mais rápido — evita esterçar tudo de uma vez e sair de traseira/frente no celular
    const now = performance.now(); const dt = Math.min(0.05, (now - this.lastRead) / 1000); this.lastRead = now;
    if (touchInput.analog) {
      // volante na tela ou inclinação do celular: valor proporcional, só suavizado (sem rampa)
      this.touchSteer += (touchInput.steering - this.touchSteer) * Math.min(1, dt * 18);
      steering = steering !== 0 ? steering : Math.abs(this.touchSteer) > 0.01 ? this.touchSteer : 0;
    } else if (touchInput.steering !== 0 || Math.abs(this.touchSteer) > 0.001) {
      // botões de toque: entra aos poucos (~0,3 s até o batente) e volta mais rápido
      const want = touchInput.steering;
      const rate = (want === 0 || Math.sign(want) !== Math.sign(this.touchSteer) ? 7 : 3.6) * dt;
      this.touchSteer += Math.max(-rate, Math.min(rate, want - this.touchSteer));
      steering = Math.abs(this.touchSteer) > 0.001 ? this.touchSteer : 0;
      this.kbOut = 0; this.kbHold = 0;
    } else {
      steering = this.keyboardSteer(steering, dt);
    }

    const pad = navigator.getGamepads?.().find((p) => p && p.connected);
    if (pad) {
      const axis = pad.axes[0] ?? 0;
      if (Math.abs(axis) > 0.08) steering = Math.sign(axis) * ((Math.abs(axis) - 0.08) / 0.92);
      throttle = Math.max(throttle, pad.buttons[7]?.value ?? 0);
      brake = Math.max(brake, pad.buttons[6]?.value ?? 0);
    }
    return { throttle, brake, steering };
  }

  /**
   * Volante no teclado (PC). Nas retas: segurar a tecla gira o volante aos poucos (quanto mais tempo,
   * mais gira; ~0,35 s até o batente devagar, ~0,7 s em alta), um toque curto faz uma correção fina. Nas curvas: segurando a tecla para o lado da curva,
   * o volante vai em ~0,15 s até o giro que a curva à frente pede (`cornerNeed`, escrito pela corrida a
   * partir da curvatura da pista) e acompanha a curva enquanto a tecla segue apertada; segurando mais,
   * fecha um pouco mais (progressivo), para apertar a trajetória.
   * Soltar devolve ao centro em ~0,2 s.
   */
  private keyboardSteer(key: number, dt: number): number {
    const v = Math.max(8, this.speed);
    const out = this.kbOut;
    let next: number;
    if (key !== 0 && out !== 0 && Math.sign(key) !== Math.sign(out)) {
      // trocou de lado: passa pelo centro em ~0,08 s e já começa a virar para o outro lado
      this.kbHold = 0;
      next = Math.sign(out) * Math.max(0, Math.abs(out) - dt / 0.08);
    } else if (key !== 0) {
      this.kbHold += dt;
      // reta (15/12: "não obedece, não consigo dosar"): o volante entra na hora e o efeito cresce em
      // proporção ao tempo de tecla, medido em aceleração lateral — começa em ~0,7 g (correção fina),
      // soma ~3 g por segundo segurando e para em ~4,5 g. Antes a curva era explosiva: 0,15 s de tecla
      // a 300 km/h deslocava 1,6 m e 0,6 s deslocava 17 m (mais que a pista inteira)
      const aLat = Math.min(ACC_CAP, ACC_START + ACC_RATE * this.kbHold);
      const prog = Math.min(1, steerForAccel(aLat, v) * Math.min(1, this.kbHold / 0.06));
      // curva: o giro que a curva à frente pede (aprovado): vai em ~0,15 s e segurando fecha até +60%
      const fast = Math.min(1, Math.max(0, (this.speed - 8) / 72));
      const progCorner = Math.pow(Math.min(1, this.kbHold / (0.5 + 0.9 * fast)), 1.7);
      const need = Math.sign(this.cornerNeed) === Math.sign(key) ? Math.min(1, Math.abs(this.cornerNeed)) : 0;
      const straightPart = prog * (1 - Math.min(1, need / 0.15));
      const target = Math.min(1, Math.max(need * (1 + 0.6 * progCorner), straightPart));
      const a = Math.abs(out);
      next = Math.sign(key) * (target > a ? Math.min(target, a + dt / 0.12) : Math.max(target, a - dt / 0.25));
    } else {
      // soltou: volta ao centro em ~0,12 s
      this.kbHold = 0;
      next = Math.sign(out) * Math.max(0, Math.abs(out) - dt / 0.12);
    }
    this.kbOut = next;
    return Math.abs(next) > 0.001 ? next : 0;
  }

  private has(...keys: string[]): boolean {
    return keys.some((key) => this.pressed.has(key));
  }
}
