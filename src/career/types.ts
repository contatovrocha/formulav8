export type RacingCategory = 'F4' | 'F3' | 'F2' | 'F1';

export const CATEGORY_LABEL: Record<RacingCategory, string> = { F4: 'F4', F3: 'F3', F2: 'F2', F1: 'F1' };
export const CATEGORY_NAME: Record<RacingCategory, string> = {
  F4: 'Fórmula 4', F3: 'Fórmula 3', F2: 'Fórmula 2', F1: 'Fórmula Elite',
};

export interface DriverProfile {
  name: string;
  nationality: string;
  number: number;
  category: RacingCategory;
  reputation: number;
  createdAt: string;
  color?: string;
  points?: number;
  /** sua foto (URL ou imagem salva), recorte 600×800 como a dos outros pilotos */
  photo?: string;
}

export interface CareerStats {
  validLaps: number;
  bestLap: number | null;
}

export interface CareerSaveV1 {
  version: 1;
  driver: DriverProfile;
}

export interface CareerSave {
  version: 2;
  driver: DriverProfile;
  stats: CareerStats;
}
