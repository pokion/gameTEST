import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/protocol';
import type { AppConfig } from '../config.js';
import { logger } from '../logger.js';

export type GameSocketServer = Server<ClientToServerEvents, ServerToClientEvents>;

export function createSocketServer(httpServer: HttpServer, appConfig: AppConfig): GameSocketServer {
  const io: GameSocketServer = new Server(httpServer, {
    cors: {
      origin: appConfig.clientOrigin,
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    logger.info('Klient połączony z Socket.IO', {
      socketId: socket.id,
      remoteAddress: socket.handshake.address,
    });

    socket.on('disconnect', (reason) => {
      logger.info('Klient rozłączony z Socket.IO', {
        socketId: socket.id,
        reason,
      });
    });
  });

  return io;
}