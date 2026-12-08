export function formatLap(t: number | null | undefined): string {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export function formatSector(t: number | null | undefined): string {
  return t === null || t === undefined ? '--.---' : t.toFixed(3);
}
