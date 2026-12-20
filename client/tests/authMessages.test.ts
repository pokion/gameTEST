import { describe, expect, it } from 'vitest';
import { getAuthErrorMessage } from '../src/ui/authMessages';

describe('getAuthErrorMessage', () => {
  it('zwraca osobne komunikaty po polsku dla wymaganych kodów', () => {
    expect(getAuthErrorMessage({ code: 'USERNAME_TAKEN' })).toContain('zajęta');
    expect(getAuthErrorMessage({ code: 'INVALID_CREDENTIALS' })).toContain(
      'Nieprawidłowa'
    );
    expect(getAuthErrorMessage({ code: 'RATE_LIMITED' })).toContain('prób');
    expect(getAuthErrorMessage({ code: 'INVALID_PAYLOAD' })).toContain(
      'nieprawidłowe'
    );
    expect(getAuthErrorMessage({ code: 'NETWORK' })).toContain('połączyć');
  });

  it('zwraca komunikat dla błędu nieznanego', () => {
    expect(getAuthErrorMessage({ code: 'SOMETHING_ELSE' })).toContain('nieznany');
    expect(getAuthErrorMessage(null)).toContain('nieznany');
  });
});