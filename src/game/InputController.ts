import type { DriverInput } from '../simulation/types';

const CAPTURED = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '];

/** Estado dos controles de toque (pedais e volante na tela), escrito pela UI. */
export const touchInput = { throttle: 0, brake: 0, steering: 0, analog: false };

export class InputController {
  onKey: ((key: string) => void) | null = null;
  private readonly pressed = new Set<string>();
  private touchSteer = 0;
  /** volante do teclado: quanto a tecla já girou (0..1 com sinal), antes da curva de resposta */
  private kbTurn = 0;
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
      this.kbTurn = 0;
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
   * Volante no teclado (PC): segurar a tecla gira o volante aos poucos, e quanto mais tempo segura,
   * mais ele gira; soltar devolve ao centro. Antes a tecla levava o volante ao batente em ~0,3 s e um
   * toque curto já jogava o carro para fora (a 290 km/h, 0,25 s de tecla = 18° de rumo).
   * Tempo até o batente: ~0,5 s devagar (grampo, manobra) até ~1,4 s acima de ~290 km/h. A resposta
   * é suave no começo (curva ^1,7): toques curtos fazem correções finas, giro grande só segurando.
   */
  private keyboardSteer(key: number, dt: number): number {
    const fast = Math.min(1, Math.max(0, (this.speed - 8) / 72));
    const tFull = 0.5 + 0.9 * fast;
    const u = this.kbTurn;
    if (key !== 0 && Math.sign(key) === Math.sign(u || key)) {
      this.kbTurn = Math.sign(key) * Math.min(1, Math.abs(u) + dt / tFull);
    } else {
      // soltou (ou trocou de lado): volta ao centro em ~0,2 s, sem passar para o outro lado
      const back = Math.max(0, Math.abs(u) - dt / 0.2);
      this.kbTurn = Math.sign(u) * back;
      if (back === 0 && key !== 0) this.kbTurn = Math.sign(key) * dt / tFull;
    }
    const a = Math.abs(this.kbTurn);
    return a > 0.001 ? Math.sign(this.kbTurn) * Math.pow(a, 1.7) : 0;
  }

  private has(...keys: string[]): boolean {
    return keys.some((key) => this.pressed.has(key));
  }
}
