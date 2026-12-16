/**
 * Medidor de tracinhos diagonais (estilo painel de jogo de corrida): rótulo em itálico com um traço
 * em degradê embaixo e uma fileira de barrinhas inclinadas. As acesas vão do âmbar ao vermelho e as
 * duas da ponta brilham em verde. Com `color`, todas as acesas ficam na cor dada (equipe, pneu).
 */
import type { ReactNode } from 'react';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const mix = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
const AMBER = [255, 196, 0], PINK = [255, 42, 85];
const heat = (k: number) => `rgb(${mix(AMBER, PINK, Math.min(1, k * 1.6)).join(',')})`;

export function Slash({ v, n = 18, label, value, color, tip = true, className = '' }: {
  /** 0..1 */
  v: number; n?: number; label?: ReactNode; value?: ReactNode; color?: string; tip?: boolean; className?: string;
}) {
  const on = Math.round(clamp01(v) * n);
  return (
    <div className={`sl ${label ? '' : 'bare'} ${color ? 'mono' : ''} ${className}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamp01(v) * 100)}
      aria-label={typeof label === 'string' ? label : undefined} style={color ? { ['--sc' as string]: color } : undefined}>
      {label && <span className="sl-l">{label}</span>}
      <span className="sl-t">
        {Array.from({ length: n }, (_, i) => {
          if (i >= on) return <i key={i} />;
          const isTip = tip && i >= on - 2 && on >= 3;
          return <i key={i} className={isTip ? 'tip' : 'on'} style={isTip ? undefined : { background: color ?? heat(i / Math.max(1, n - 1)) }} />;
        })}
      </span>
      {value !== undefined && <b className="sl-v">{value}</b>}
    </div>
  );
}
