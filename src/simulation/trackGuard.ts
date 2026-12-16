import type { VehicleState } from './types';

/** Até quanto a linha invisível segura (m/s² a mais de aceleração para dentro), ~4 g. */
export const GUARD_ACC = 40;

/**
 * Linha invisível na borda da pista: quando a roda de fora chega na linha branca e o carro ainda vai
 * para fora, dobra o rumo de volta (a velocidade gira junto, sem perder rapidez) e amortece o giro que
 * empurra para fora. `left` = vetor unitário para a esquerda da pista, `lateral` = posição (+ = esquerda),
 * `hw` = meia largura do asfalto, `over` = velocidade ÷ velocidade da curva no trecho.
 * Segura inteira até 15% acima da velocidade da curva e cede até 42% acima. Devolve a força usada (0..1).
 */
export function trackGuard(st: VehicleState, left: { x: number; z: number }, lateral: number, hw: number, kerbW: number, over: number, dt: number, wet = false): number {
  const v = Math.abs(st.speed);
  if (v < 4) return 0;
  const side = lateral >= 0 ? 1 : -1;
  const d = Math.abs(lateral) - (hw - 1.15); // roda de fora encostando na linha branca
  if (d <= 0 || Math.abs(lateral) > hw + kerbW + 1.0) return 0; // já saiu: não puxa de volta
  const f = Math.min(1, Math.max(0, (1.42 - over) / 0.27)) * (wet ? 0.75 : 1);
  if (f <= 0) return 0;
  const t = Math.min(1, d / 0.8); const w = t * t * (3 - 2 * t); // mais firme perto da borda
  const h = st.heading, vy = st.vy ?? 0;
  const vx = st.speed * Math.sin(h) - vy * Math.cos(h), vz = st.speed * Math.cos(h) + vy * Math.sin(h);
  const u = (vx * left.x + vz * left.z) * side; // velocidade indo para fora (m/s)
  if (u <= 0) return 0;
  const dv = Math.min(u, GUARD_ACC * f * w * dt);
  const inX = -side * left.x, inZ = -side * left.z;
  const dir = Math.sign(Math.cos(h) * inX - Math.sin(h) * inZ) || 1;
  st.heading = h + dir * (dv / Math.max(v, 6));
  // heading -= yawRate·dt: giro com o sinal de `dir` leva o rumo para fora
  const yr = st.yawRate ?? 0;
  if (Math.sign(yr) === dir && st.speed >= 0) st.yawRate = yr * (1 - Math.min(1, 7 * f * w * dt));
  return f * w;
}

/**
 * Volante perto da borda: o giro para o lado de fora vai sendo limitado a partir de ~2,6 m da linha
 * branca (o carro não se joga sozinho para fora), mas nunca abaixo do que a curva à frente pede
 * (`need`, + = direita), para contornar colado na zebra de dentro. Cede igual à linha invisível quando
 * a velocidade passa da curva. `steer` + = direita, `lateral` + = esquerda.
 */
export function edgeSteer(steer: number, lateral: number, hw: number, kerbW: number, need: number, over: number): number {
  const side = lateral >= 0 ? 1 : -1; const outSign = -side;
  if (steer * outSign <= 0 || Math.abs(lateral) > hw + kerbW + 1.0) return steer;
  const d = Math.abs(lateral) - (hw - 2.6);
  if (d <= 0) return steer;
  const f = Math.min(1, Math.max(0, (1.42 - over) / 0.27));
  const t = Math.min(1, d / 1.6); const w = t * t * (3 - 2 * t);
  const needOut = Math.sign(need) === outSign ? Math.abs(need) : 0;
  const lim = Math.max(needOut, Math.abs(steer) * (1 - w * f));
  return outSign * Math.min(Math.abs(steer), lim);
}

/**
 * Reta sem balanço: com o volante solto (e o carro sem derrapar de verdade), o giro e a deriva que
 * sobram da curva são amortecidos (~0,2 s), para o carro entrar na reta firme, sem rebolar de um lado
 * para o outro. Em derrapagem forte não age: aí quem segura é o contra-esterço do piloto.
 */
export function straightCalm(st: VehicleState, steer: number, dt: number): void {
  if (Math.abs(steer) > 0.02 || st.speed < 15) return;
  const r = st.yawRate ?? 0, vy = st.vy ?? 0;
  if (Math.abs(vy) > 2.5 || Math.abs(r) > 0.6) return;
  const k = Math.min(1, 5 * dt);
  st.yawRate = r * (1 - k);
  st.vy = vy * (1 - k * 0.6);
}

/**
 * O carro aponta no sentido da pista (até ~78° de desvio) e anda para a frente? A linha invisível
 * (trackGuard) e o limite do volante na borda (edgeSteer) leem o volante no referencial da pista:
 * com o carro rodado (de ré, depois de levar uma batida) eles travavam justamente o lado que faz o
 * carro dar a volta e voltar, e o piloto ficava sem conseguir virar. `tan` = sentido da pista.
 */
export function facingTrack(heading: number, speed: number, tan: { x: number; z: number }): boolean {
  if (speed < 0) return false;
  return Math.sin(heading) * tan.x + Math.cos(heading) * tan.z > 0.2;
}
