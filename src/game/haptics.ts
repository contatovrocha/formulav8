/**
 * Vibração do celular (Vibration API). Funciona no Chrome/Android; iPhone (Safari) não suporta
 * e a chamada simplesmente não faz nada. Cada vibração nova substitui a anterior, então as
 * batidas têm prioridade sobre o "tum-tum" da zebra por um instante.
 */
let enabled = true;
let busyUntil = 0; // até quando uma vibração de batida não deve ser cortada pela zebra
let lastPulse = 0;

const can = () => enabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
const now = () => performance.now();

export function setHapticsEnabled(on: boolean): void {
  enabled = on;
  if (!on && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(0);
}

/** Pulso curto: um degrau da zebra, uma pedra da brita. a = 0..1. */
export function hapticPulse(a: number): void {
  if (!can()) return;
  const t = now();
  if (t < busyUntil || t - lastPulse < 45) return; // no máx. ~22 pulsos/s: o motor do celular não acompanha mais que isso
  lastPulse = t;
  navigator.vibrate(Math.round(10 + 22 * Math.min(1, a)));
}

/** Batida: tranco forte e um "eco" mais fraco, proporcional à intensidade (0..1). */
export function hapticImpact(a: number): void {
  if (!can()) return;
  a = Math.min(1, Math.max(0, a));
  const hit = Math.round(40 + 160 * a);
  const pattern = a > 0.5 ? [hit, 40, Math.round(hit * 0.5), 30, Math.round(hit * 0.25)] : [hit, 30, Math.round(hit * 0.4)];
  navigator.vibrate(pattern);
  busyUntil = now() + pattern.reduce((s, x) => s + x, 0);
}
