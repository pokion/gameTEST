import { describe, expect, it } from 'vitest';
import { PASSWORD_MIN_LENGTH } from '@shared/constants';
import { validateCredentials } from '../src/ui/authMessages';

describe('validateCredentials', () => {
  it('akceptuje poprawną nazwę użytkownika i hasło', () => {
    expect(validateCredentials('farmer_01', '12345678')).toBeNull();
  });

  it('odrzuca zbyt krótką lub niepoprawną nazwę użytkownika', () => {
    expect(validateCredentials('ab', '12345678')).not.toBeNull();
    expect(validateCredentials('jan kowalski', '12345678')).not.toBeNull();
    expect(validateCredentials('jan-kowalski', '12345678')).not.toBeNull();
  });

  it('odrzuca zbyt krótkie hasło', () => {
    const shortPassword = 'a'.repeat(PASSWORD_MIN_LENGTH - 1);
    const err = validateCredentials('farmer_01', shortPassword);
    expect(err).toContain(String(PASSWORD_MIN_LENGTH));
  });
});