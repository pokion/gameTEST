import { PASSWORD_MIN_LENGTH, USERNAME_REGEX } from '@shared/constants';
import type { AuthApiError } from '../net/authApi';

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  USERNAME_TAKEN: 'Ta nazwa użytkownika jest już zajęta.',
  INVALID_CREDENTIALS: 'Nieprawidłowa nazwa użytkownika lub hasło.',
  RATE_LIMITED: 'Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.',
  INVALID_PAYLOAD: 'Dane logowania lub rejestracji są nieprawidłowe.',
  NETWORK: 'Nie udało się połączyć z serwerem. Sprawdź połączenie sieciowe.',
  NOT_AUTHENTICATED: 'Sesja wygasła lub brak autoryzacji. Zaloguj się ponownie.',
  INTERNAL: 'Wystąpił nieoczekiwany błąd serwera.',
};

export function getAuthErrorMessage(err: unknown): string {
  const authErr = err as Partial<AuthApiError> | undefined;
  const code = authErr?.code;
  if (code && code in AUTH_ERROR_MESSAGES) {
    return AUTH_ERROR_MESSAGES[code];
  }
  return 'Wystąpił nieznany błąd. Spróbuj ponownie.';
}

export function validateCredentials(
  username: string,
  password: string
): string | null {
  const trimmedUsername = username.trim();

  if (!USERNAME_REGEX.test(trimmedUsername)) {
    return 'Nazwa użytkownika musi mieć 3–20 znaków i zawierać tylko litery, cyfry lub podkreślnik.';
  }

  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Hasło musi mieć co najmniej ${PASSWORD_MIN_LENGTH} znaków.`;
  }

  return null;
}