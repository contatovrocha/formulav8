import type { RacingCategory } from './types';

export const CATEGORY_ORDER: RacingCategory[] = ['F4', 'F3', 'F2', 'F1'];

export function nextCategory(current: RacingCategory): RacingCategory | null {
  const index = CATEGORY_ORDER.indexOf(current);
  return CATEGORY_ORDER[index + 1] ?? null;
}

export function canPromote(input: {
  championshipPosition: number;
  reputation: number;
}): boolean {
  return input.championshipPosition <= 3 && input.reputation >= 60;
}
