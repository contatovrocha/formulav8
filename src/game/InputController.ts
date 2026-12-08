import type { DriverInput } from '../simulation/types';

const CAPTURED = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '];

/** Estado dos controles de toque (pedais e volante na tela), escrito pela UI. */
export const touchInput = { throttle: 0, brake: 0, steering: 0, analog: false };

export class InputController {
  onKey: ((key: string) => void) | null = null;
  private readonly pressed = new Set<string>();
  private touchSteer = 0;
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
    } else {
      const want = touchInput.steering !== 0 ? touchInput.steering : steering; // teclado também entra aos poucos
      const rate = (want === 0 || Math.sign(want) !== Math.sign(this.touchSteer) ? 7 : 3.6) * dt;
      this.touchSteer += Math.max(-rate, Math.min(rate, want - this.touchSteer));
      steering = Math.abs(this.touchSteer) > 0.001 ? this.touchSteer : 0;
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

  private has(...keys: string[]): boolean {
    return keys.some((key) => this.pressed.has(key));
  }
}
