import type { AuthRequest, AuthResponse, ErrorCode } from '@shared/protocol';
import { SERVER_URL } from '../env';

export type AuthErrorCode = ErrorCode | 'NETWORK';

export interface AuthApiError {
  code: AuthErrorCode;
  message?: string;
}

export interface AuthApiOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

interface ErrorBody {
  error?: string;
  code?: string;
  message?: string;
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

async function postAuth(
  path: '/api/register' | '/api/login',
  payload: AuthRequest,
  options: AuthApiOptions = {}
): Promise<AuthResponse> {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? SERVER_URL);
  const fetchFn = options.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchFn(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const authErr: AuthApiError = {
      code: 'NETWORK',
      message: err instanceof Error ? err.message : undefined,
    };
    throw authErr;
  }

  let body: ErrorBody | AuthResponse | null = null;
  try {
    body = (await response.json()) as ErrorBody | AuthResponse;
  } catch {
    body = null;
  }

  if (!response.ok) {
    const errBody = body as ErrorBody | null;
    const rawCode = errBody?.error ?? errBody?.code ?? 'INTERNAL';
    const authErr: AuthApiError = {
      code: rawCode as AuthErrorCode,
      message: errBody?.message,
    };
    throw authErr;
  }

  return body as AuthResponse;
}

export function register(
  payload: AuthRequest,
  options?: AuthApiOptions
): Promise<AuthResponse> {
  return postAuth('/api/register', payload, options);
}

export function login(
  payload: AuthRequest,
  options?: AuthApiOptions
): Promise<AuthResponse> {
  return postAuth('/api/login', payload, options);
}