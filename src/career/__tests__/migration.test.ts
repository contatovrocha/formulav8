import { describe, expect, it } from 'vitest';
import { migrateSave } from '../localSave';

describe('migração de save', () => {
  it('converte v1 para v2 sem perder o piloto', () => {
    const v1 = { version: 1, driver: { name: 'Ana', nationality: 'Brasil', number: 7, category: 'F4', reputation: 10, createdAt: '2026-01-01' } };
    const v2 = migrateSave(v1);
    expect(v2?.version).toBe(2);
    expect(v2?.driver.name).toBe('Ana');
    expect(v2?.driver.color).toBeTruthy();
    expect(v2?.stats.validLaps).toBe(0);
  });
  it('rejeita dados desconhecidos', () => {
    expect(migrateSave({ foo: 1 })).toBeNull();
    expect(migrateSave(null)).toBeNull();
  });
});
