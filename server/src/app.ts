import cors from 'cors';
import express, { type Express } from 'express';
import { PROTOCOL_VERSION } from '@shared/constants';
import { createAuthRouter } from './auth/authRoutes.js';
import type { AppConfig } from './config.js';
import type { SqliteDatabase } from './db/database.js';

export function createApp(appConfig: AppConfig, db: SqliteDatabase): Express {
  const app = express();

  app.set('trust proxy', appConfig.trustProxy);

  app.use(
    cors({
      origin: appConfig.clientOrigin,
      credentials: true,
    })
  );
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      protocol: PROTOCOL_VERSION,
    });
  });

  app.use(
    '/api',
    createAuthRouter(db, {
      jwtSecret: appConfig.jwtSecret,
      jwtExpiresIn: appConfig.jwtExpiresIn,
      rateLimitMax: appConfig.authRateLimitMax,
      rateLimitDisabled: appConfig.authRateLimitDisabled,
    })
  );

  return app;
}