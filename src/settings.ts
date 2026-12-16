import type { Difficulty } from './career/teams';

export type Quality = 'leve' | 'alta';

export interface Settings {
  quality: Quality;
  sound: boolean;
  volume: number; // 0..1
  difficulty: Difficulty;
  brakeArrows: boolean;
  brakeAssist: boolean; // auxílio de frenagem: freia sozinho antes da curva quando chega rápido demais
  vibration: boolean; // vibração do celular em zebra e batidas
  gravity: number;    // m/s² (Terra 9,81; muda a carga nos pneus, a aderência e as subidas)
}

export const GRAVITIES = [
  { id: 'terra', label: 'TERRA', g: 9.81 },
  { id: 'marte', label: 'MARTE', g: 3.71 },
  { id: 'lua', label: 'LUA', g: 1.62 },
  { id: 'jupiter', label: 'JÚPITER', g: 24.79 },
] as const;

const KEY = 'formula-career-settings-v1';

/** Celulares atuais aguentam o modo completo; a resolução se ajusta sozinha ao desempenho. */
function detectQuality(): Quality {
  const cores = navigator.hardwareConcurrency ?? 4;
  return cores <= 2 ? 'leve' : 'alta';
}
const QUALITY_VERSION = 2; // sobe quando a detecção muda: refaz a escolha salva

export function loadSettings(): Settings {
  const base: Settings = { quality: detectQuality(), sound: true, volume: 1, difficulty: 'medio', brakeArrows: true, brakeAssist: true, vibration: true, gravity: 9.81 };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<Settings> & { qv?: number };
    if (saved.qv !== QUALITY_VERSION) delete saved.quality;
    return { ...base, ...saved };
  } catch {
    return base;
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...s, qv: QUALITY_VERSION })); } catch { /* ignore */ }
}
