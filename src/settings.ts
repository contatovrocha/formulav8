import type { Difficulty } from './career/teams';

export type Quality = 'leve' | 'alta';

export interface Settings {
  quality: Quality;
  sound: boolean;
  volume: number; // 0..1
  difficulty: Difficulty;
  brakeArrows: boolean;
}

const KEY = 'formula-career-settings-v1';

function detectQuality(): Quality {
  const cores = navigator.hardwareConcurrency ?? 4;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  return mobile || cores <= 4 ? 'leve' : 'alta';
}

export function loadSettings(): Settings {
  const base: Settings = { quality: detectQuality(), sound: true, volume: 0.7, difficulty: 'medio', brakeArrows: true };
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...base, ...JSON.parse(raw) } : base;
  } catch {
    return base;
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
