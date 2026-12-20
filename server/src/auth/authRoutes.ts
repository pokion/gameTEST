import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { PASSWORD_MIN_LENGTH, USERNAME_REGEX } from '@shared/constants';
import type { AuthRequest, AuthResponse, ErrorCode } from '@shared/protocol';
import type { SqliteDatabase } from '../db/database.js';
import {
  createUserWithFarm,
  findUserByUsername,
  updateLastLoginAt,
  UsernameTakenError,
} from '../db/repositories/usersRepo.js';
import { logger } from '../logger.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from './password.js';
import { signAccessToken } from './tokens.js';

export interface AuthRouterOptions {
  jwtSecret: string;
  jwtExpiresIn: string;
  rateLimitMax?: number;
  rateLimitDisabled?: boolean;
}

function sendError(res: Response, status: number, error: ErrorCode, message?: string): void {
  res.status(status).json(message ? { error, message } : { error });
}

function parseAuthBody(body: unknown): AuthRequest | null {
  if (!body || typeof body !== 'object') return null;
  const candidate = body as { username?: unknown; password?: unknown };

  if (typeof candidate.username !== 'string' || typeof candidate.password !== 'string') {
    return null;
  }

  if (!USERNAME_REGEX.test(candidate.username)) {
    return null;
  }

  if (candidate.password.length < PASSWORD_MIN_LENGTH) {
    return null;
  }

  return {
    username: candidate.username,
    password: candidate.password,
  };
}

export function createAuthRouter(db: SqliteDatabase, options: AuthRouterOptions): Router {
  const router = Router();

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: options.rateLimitMax ?? 20,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => Boolean(options.rateLimitDisabled),
    handler: (_req, res) => {
      sendError(res, 429, 'RATE_LIMITED', 'Zbyt wiele prób uwierzytelniania. Spróbuj ponownie później.');
    },
  });

  router.post('/register', authLimiter, async (req: Request, res: Response) => {
    const parsed = parseAuthBody(req.body);
    if (!parsed) {
      sendError(res, 400, 'INVALID_PAYLOAD', 'Nieprawidłowy format nazwy użytkownika lub hasła.');
      return;
    }

    try {
      const passwordHash = await hashPassword(parsed.password);
      const created = createUserWithFarm(db, {
        username: parsed.username,
        passwordHash,
      });

      const token = signAccessToken(created.userId, options.jwtSecret, options.jwtExpiresIn);
      const response: AuthResponse = {
        token,
        userId: created.userId,
        username: created.username,
      };

      logger.info('Zarejestrowano nowego użytkownika', { userId: created.userId });
      res.status(201).json(response);
    } catch (err) {
      if (err instanceof UsernameTakenError) {
        sendError(res, 409, 'USERNAME_TAKEN', 'Nazwa użytkownika jest już zajęta.');
        return;
      }

      logger.error('Błąd podczas rejestracji użytkownika', {
        error: err instanceof Error ? err.message : String(err),
      });
      sendError(res, 500, 'INTERNAL', 'Wewnętrzny błąd serwera.');
    }
  });

  router.post('/login', authLimiter, async (req: Request, res: Response) => {
    const parsed = parseAuthBody(req.body);
    if (!parsed) {
      sendError(res, 400, 'INVALID_PAYLOAD', 'Nieprawidłowy format nazwy użytkownika lub hasła.');
      return;
    }

    try {
      const user = findUserByUsername(db, parsed.username);
      if (!user) {
        await verifyDummyPassword(parsed.password);
        sendError(res, 401, 'INVALID_CREDENTIALS', 'Nieprawidłowa nazwa użytkownika lub hasło.');
        return;
      }

      const valid = await verifyPassword(parsed.password, user.passwordHash);
      if (!valid) {
        sendError(res, 401, 'INVALID_CREDENTIALS', 'Nieprawidłowa nazwa użytkownika lub hasło.');
        return;
      }

      updateLastLoginAt(db, user.id);

      const token = signAccessToken(user.id, options.jwtSecret, options.jwtExpiresIn);
      const response: AuthResponse = {
        token,
        userId: user.id,
        username: user.username,
      };

      logger.info('Zalogowano użytkownika', { userId: user.id });
      res.status(200).json(response);
    } catch (err) {
      logger.error('Błąd podczas logowania użytkownika', {
        error: err instanceof Error ? err.message : String(err),
      });
      sendError(res, 500, 'INTERNAL', 'Wewnętrzny błąd serwera.');
    }
  });

  return router;
}