import { describe, expect, it } from 'vitest';
import { isUniqueConstraintError } from '../src/db/repositories/usersRepo.js';

describe('isUniqueConstraintError', () => {
  it('zwraca true wyłącznie dla SQLITE_CONSTRAINT_UNIQUE i SQLITE_CONSTRAINT_PRIMARYKEY', () => {
    expect(isUniqueConstraintError({ code: 'SQLITE_CONSTRAINT_UNIQUE' })).toBe(true);
    expect(isUniqueConstraintError({ code: 'SQLITE_CONSTRAINT_PRIMARYKEY' })).toBe(true);
  });

  it('zwraca false dla pozostałych błędów ograniczeń i wartości niebędących błędem', () => {
    expect(isUniqueConstraintError({ code: 'SQLITE_CONSTRAINT_FOREIGNKEY' })).toBe(false);
    expect(isUniqueConstraintError({ code: 'SQLITE_CONSTRAINT_CHECK' })).toBe(false);
    expect(isUniqueConstraintError({ code: 'SQLITE_CONSTRAINT' })).toBe(false);
    expect(isUniqueConstraintError(new Error('generic'))).toBe(false);
    expect(isUniqueConstraintError(null)).toBe(false);
  });
});