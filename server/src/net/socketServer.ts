import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/protocol';
import type { AppConfig } from '../config.js';
import type { SqliteDatabase } from '../db/database.js';
import { logger } from '../logger.js';
import { createSocketAuthMiddleware, type SocketData } from './auth.js';
import { registerMeHandler } from './handlers/meHandler.js';

export type GameSocketServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export function createSocketServer(
  httpServer: HttpServer,
  appConfig: AppConfig,
  db: SqliteDatabase
): GameSocketServer {
  const io: GameSocketServer = new Server(httpServer, {
    cors: {
      origin: appConfig.clientOrigin,
      credentials: true,
    },
  });

  io.use(createSocketAuthMiddleware(appConfig.jwtSecret));

  io.on('connection', (socket) => {
    logger.info('Klient połączony z Socket.IO', {
      socketId: socket.id,
      userId: socket.data.userId,
      remoteAddress: socket.handshake.address,
    });

    registerMeHandler(socket, db);

    socket.on('disconnect', (reason) => {
      logger.info('Klient rozłączony z Socket.IO', {
        socketId: socket.id,
        userId: socket.data.userId,
        reason,
      });
    });
  });

  return io;
}