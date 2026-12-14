import { markChanged } from './cloud';
import type { CareerSave, CareerSaveV1, DriverProfile } from './types';

export const SAVE_KEY = 'formula-career-save-v1'; // mesma chave: saves antigos continuam sendo encontrados
const BEST_KEY = 'formula-career-bestlap-v1';

/** Converte qualquer versão conhecida para a atual. Retorna null se não reconhecer. */
export function migrateSave(raw: unknown): CareerSave | null {
  if (typeof raw !== 'object' || raw === null || !('version' in raw) || !('driver' in raw)) return null;
  const v = (raw as { version: unknown }).version;
  if (v === 1) {
    const old = raw as CareerSaveV1;
    return {
      version: 2,
      driver: { ...old.driver, color: old.driver.color ?? '#c8102e', points: old.driver.points ?? 0 },
      stats: { validLaps: 0, bestLap: null },
    };
  }
  if (v === 2) return raw as CareerSave;
  return null;
}

export function loadCareer(): CareerSave | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const save = migrateSave(JSON.parse(raw));
    if (save && JSON.parse(raw).version !== save.version) localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    return save;
  } catch {
    return null;
  }
}

export function saveCareer(driver: DriverProfile, stats = loadCareer()?.stats ?? { validLaps: 0, bestLap: null }): void {
  try {
    const save: CareerSave = { version: 2, driver, stats };
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    markChanged();
  } catch { /* armazenamento indisponível */ }
}

export function recordLap(lapTime: number): void {
  const save = loadCareer();
  if (!save) return;
  const best = save.stats.bestLap === null ? lapTime : Math.min(save.stats.bestLap, lapTime);
  saveCareer(save.driver, { validLaps: save.stats.validLaps + 1, bestLap: best });
}

export function clearCareer(): void {
  try { localStorage.removeItem(SAVE_KEY); localStorage.removeItem(BEST_KEY); markChanged(); } catch { /* ignore */ }
}

export function loadBestLap(): number | null {
  try {
    const v = Number(localStorage.getItem(BEST_KEY));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}

export function saveBestLap(t: number): void {
  try { localStorage.setItem(BEST_KEY, String(t)); markChanged(); } catch { /* ignore */ }
}
