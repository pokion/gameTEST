import { describe, expect, it, vi } from 'vitest';
import { login, register, type AuthApiError } from '../src/net/authApi';

describe('authApi', () => {
  it('wysyła POST /api/register i zwraca AuthResponse', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({
        token: 'tok-123',
        userId: 'u-1',
        username: 'farmer_1',
      }),
    } as Response);

    const res = await register(
      { username: 'farmer_1', password: 'secretpassword' },
      { baseUrl: 'http://localhost:3000/', fetchImpl: fetchMock }
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/register',
      expect.objectContaining({ method: 'POST' })
    );
    expect(res).toEqual({
      token: 'tok-123',
      userId: 'u-1',
      username: 'farmer_1',
    });
  });

  it('wysyła POST /api/login i rzuca { code, message } przy błędzie HTTP', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        error: 'INVALID_CREDENTIALS',
        message: 'Bad login',
      }),
    } as Response);

    try {
      await login(
        { username: 'farmer_1', password: 'wrongpassword' },
        { baseUrl: 'http://localhost:3000', fetchImpl: fetchMock }
      );
      expect.fail('Oczekiwano błędu');
    } catch (err) {
      const apiErr = err as AuthApiError;
      expect(apiErr.code).toBe('INVALID_CREDENTIALS');
      expect(apiErr.message).toBe('Bad login');
    }
  });

  it('rzuca kod NETWORK przy błędzie sieci', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Failed to fetch'));

    try {
      await login(
        { username: 'farmer_1', password: 'secretpassword' },
        { baseUrl: 'http://localhost:3000', fetchImpl: fetchMock }
      );
      expect.fail('Oczekiwano błędu NETWORK');
    } catch (err) {
      const apiErr = err as AuthApiError;
      expect(apiErr.code).toBe('NETWORK');
    }
  });
});