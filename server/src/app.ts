import cors from 'cors';
import express, { type Express } from 'express';
import { PROTOCOL_VERSION } from '@shared/constants';
import type { AppConfig } from './config.js';

export function createApp(appConfig: AppConfig): Express {
  const app = express();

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

  return app;
}