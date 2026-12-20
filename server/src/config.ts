import 'dotenv/config';

export interface AppConfig {
  port: number;
  dbPath: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  clientOrigin: string;
  timeScale: number;
  trustProxy: number | false;
  authRateLimitMax: number;
  authRateLimitDisabled: boolean;
}

function parsePort(raw: string | undefined): number {
  if (!raw || raw.trim() === '') return 3000;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`Nieprawidłowa wartość PORT: "${raw}"`);
  }
  return value;
}

function parseTimeScale(raw: string | undefined): number {
  if (!raw || raw.trim() === '') return 1;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Nieprawidłowa wartość TIME_SCALE: "${raw}"`);
  }
  return value;
}

function parseTrustProxy(raw: string | undefined): number | false {
  if (!raw || raw.trim() === '') return false;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'false') return false;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Nieprawidłowa wartość TRUST_PROXY: "${raw}"`);
  }
  return value === 0 ? false : value;
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (!raw || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Nieprawidłowa wartość ${name}: "${raw}"`);
  }
  return value;
}

function parseBoolean(raw: string | undefined): boolean {
  if (!raw) return false;
  return raw.trim().toLowerCase() === 'true' || raw.trim() === '1';
}

function requireJwtSecret(raw: string | undefined): string {
  if (!raw || raw.trim() === '') {
    throw new Error('Brak wymaganej zmiennej środowiskowej JWT_SECRET');
  }
  if (raw.length < 16) {
    throw new Error('JWT_SECRET musi mieć co najmniej 16 znaków');
  }
  return raw;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: parsePort(env.PORT),
    dbPath: env.DB_PATH && env.DB_PATH.trim() !== '' ? env.DB_PATH : './data/game.sqlite',
    jwtSecret: requireJwtSecret(env.JWT_SECRET),
    jwtExpiresIn: env.JWT_EXPIRES_IN && env.JWT_EXPIRES_IN.trim() !== '' ? env.JWT_EXPIRES_IN : '7d',
    clientOrigin: env.CLIENT_ORIGIN && env.CLIENT_ORIGIN.trim() !== '' ? env.CLIENT_ORIGIN : 'http://localhost:5173',
    timeScale: parseTimeScale(env.TIME_SCALE),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    authRateLimitMax: parsePositiveInt(env.AUTH_RATE_LIMIT_MAX, 20, 'AUTH_RATE_LIMIT_MAX'),
    authRateLimitDisabled: parseBoolean(env.AUTH_RATE_LIMIT_DISABLED),
  };
}

export const config: AppConfig = loadConfig();