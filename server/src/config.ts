import 'dotenv/config';

export interface AppConfig {
  port: number;
  dbPath: string;
  jwtSecret: string;
  clientOrigin: string;
  timeScale: number;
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

function requireJwtSecret(raw: string | undefined): string {
  if (!raw || raw.trim() === '') {
    throw new Error('Brak wymaganej zmiennej środowiskowej JWT_SECRET');
  }
  return raw;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: parsePort(env.PORT),
    dbPath: env.DB_PATH && env.DB_PATH.trim() !== '' ? env.DB_PATH : './data/game.sqlite',
    jwtSecret: requireJwtSecret(env.JWT_SECRET),
    clientOrigin: env.CLIENT_ORIGIN && env.CLIENT_ORIGIN.trim() !== '' ? env.CLIENT_ORIGIN : 'http://localhost:5173',
    timeScale: parseTimeScale(env.TIME_SCALE),
  };
}

export const config: AppConfig = loadConfig();